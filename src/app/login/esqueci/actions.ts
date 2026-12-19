"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentTenantId } from "@/lib/tenant";
import { enviarEmail, templateRedefinirSenha, ASSUNTO_REDEFINIR_SENHA } from "@/lib/email";

// Esqueci minha senha (17/12/2026). O link e gerado aqui (admin.generateLink,
// tipo recovery) e enviado pela Resend, como os outros e-mails da loja: nao
// depende do SMTP do Supabase nem da lista de "Redirect URLs" do painel.
// O link aponta para /auth/confirmar?token_hash=..., que abre a sessao e
// leva para /login/nova-senha.
// Resposta sempre igual (exista a conta ou nao): ninguem descobre e-mails.
// Limite: 1 pedido a cada 2 minutos por e-mail (pela trilha email_messages).
// 18/12/2026 (M1): o link so sai para conta DESTA loja - equipe/revenda/
// fornecedor (profiles) ou cliente/corporativo (customers) do tenant atual.
// Conta do Auth sem vinculo com a loja (plataforma, teste, orfa) nao recebe
// nada, e a mensagem na tela continua a mesma.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INTERVALO_MS = 2 * 60 * 1000;

export type RespostaEsqueci = { ok: boolean; mensagem: string };

// 19/12/2026: texto mais claro, decisao do Joaquim (opcao 1). A tela continua
// sem dizer se o e-mail e cliente (OWASP/LGPD); quem nao recebe o link ve os
// botoes "Criar minha conta" e "Falar no WhatsApp" (SenhaForms.tsx).
const MENSAGEM_PADRAO =
  "Se este e-mail tiver conta na Nuvem de Papel, o link para criar uma nova senha chega em até 5 minutos. " +
  "Confira a caixa de entrada e o spam. O link vale por 1 hora.";

function baseDoSite(): string {
  const fixa = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
  if (fixa) return fixa;
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

// e-mail com _ ou % nao pode virar curinga no ilike
function semCuringa(email: string): string {
  return email.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// true se o e-mail e da equipe ou cliente da loja atual. Erro de leitura =
// false (na duvida, nao manda link).
async function ehContaDaLoja(admin: ReturnType<typeof createAdminClient>, email: string): Promise<boolean> {
  const tenant = getCurrentTenantId();
  const padrao = semCuringa(email);
  for (const tabela of ["profiles", "customers"] as const) {
    const { data, error } = await admin
      .from(tabela)
      .select("id")
      .eq("tenant_id", tenant)
      .ilike("email", padrao)
      .limit(1);
    if (error) {
      console.error(`[esqueci-senha] leitura de ${tabela} falhou: ${error.message.slice(0, 120)}`);
      return false;
    }
    if (data && data.length > 0) return true;
  }
  return false;
}

export async function pedirLinkRedefinicao(emailBruto: string): Promise<RespostaEsqueci> {
  const email = String(emailBruto ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return { ok: false, mensagem: "Digite um e-mail válido." };
  }

  try {
    const admin = createAdminClient();

    const desde = new Date(Date.now() - INTERVALO_MS).toISOString();
    const { data: recente } = await admin
      .from("email_messages")
      .select("id")
      .eq("subject", ASSUNTO_REDEFINIR_SENHA)
      .contains("to_emails", [email])
      .gte("created_at", desde)
      .limit(1);
    if (recente && recente.length > 0) return { ok: true, mensagem: MENSAGEM_PADRAO };

    if (!(await ehContaDaLoja(admin, email))) return { ok: true, mensagem: MENSAGEM_PADRAO };

    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
    const token = data?.properties?.hashed_token;
    if (error || !token) return { ok: true, mensagem: MENSAGEM_PADRAO };

    const link = `${baseDoSite()}/auth/confirmar?token_hash=${encodeURIComponent(token)}&type=recovery`;
    const t = templateRedefinirSenha(link);
    const r = await enviarEmail(email, t.assunto, t.html, {
      htmlTrilha: t.htmlTrilha,
      relatedEntity: "auth_recovery",
    });
    if (!r.ok) console.error(`[esqueci-senha] envio falhou: ${r.motivo ?? "?"}`);
  } catch (e) {
    console.error("[esqueci-senha] erro:", e instanceof Error ? e.message.slice(0, 200) : "?");
  }
  return { ok: true, mensagem: MENSAGEM_PADRAO };
}
