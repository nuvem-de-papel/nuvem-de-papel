import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { enviarEmail, type AnexoEnvio } from "@/lib/email";
import { DESTINO_PADRAO, ENTIDADE_CONTATO, ENTIDADE_TRABALHE, TETO_POR_HORA, passouDoLimite } from "@/lib/formulario-site";

// Parte de servidor dos formularios publicos (24/12/2026): limite de envios e
// o e-mail para a caixa da loja. CONTATO_DESTINO troca o endereco (opcional).

export function destinoFormularios(): string {
  return (process.env.CONTATO_DESTINO || DESTINO_PADRAO).trim().toLowerCase();
}

function ipDoPedido(): string {
  const h = headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "sem-ip";
}

// Teto geral: os dois formularios juntos, na ultima hora (vale entre instancias).
async function tetoGeralAtingido(): Promise<boolean> {
  const admin = createAdminClient();
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await admin
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .in("related_entity", [ENTIDADE_CONTATO, ENTIDADE_TRABALHE])
    .gte("created_at", desde);
  if (error) {
    console.error("[formulario] contagem falhou:", error.message);
    return false;
  }
  return (count ?? 0) >= TETO_POR_HORA;
}

export type Envio = {
  entidade: typeof ENTIDADE_CONTATO | typeof ENTIDADE_TRABALHE;
  assunto: string;
  html: string;
  replyTo: string;
  anexos?: AnexoEnvio[];
};

export async function enviarFormulario(e: Envio): Promise<{ ok: true } | { ok: false; erro: string }> {
  const ocupado = "Recebemos muitas mensagens agora. Tente de novo em alguns minutos ou fale com a loja pelo WhatsApp.";
  if (passouDoLimite(ipDoPedido())) return { ok: false, erro: ocupado };
  if (await tetoGeralAtingido()) return { ok: false, erro: ocupado };
  const r = await enviarEmail(destinoFormularios(), e.assunto, e.html, {
    replyTo: e.replyTo,
    relatedEntity: e.entidade,
    anexos: e.anexos,
  });
  if (!r.ok) {
    console.error(`[formulario] ${e.entidade} nao enviado: ${r.motivo}`);
    return { ok: false, erro: "Não conseguimos enviar agora. Tente de novo ou fale com a loja pelo WhatsApp." };
  }
  return { ok: true };
}
