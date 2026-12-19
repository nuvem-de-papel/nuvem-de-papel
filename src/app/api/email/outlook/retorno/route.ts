import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { usuarioEmail } from "@/lib/email-acesso";
import { cifrar, decifrar } from "@/lib/email-cripto";
import { enderecoDaConta, origemPublica, trocarCodigo } from "@/lib/email-outlook";

// Volta do login da Microsoft: confere o state, troca o código pelos tokens,
// descobre o endereço e grava a conta (dono = quem conectou) com os tokens
// cifrados. Conta que já existe de outra pessoa só o master reconecta.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // host que o navegador usou: a volta da Microsoft precisa cair no mesmo host da sessão
  const origem = origemPublica(req);
  const volta = new URL("/email", origem);
  const sair = (aviso: string) => {
    volta.searchParams.set("aviso", aviso);
    const r = NextResponse.redirect(volta);
    r.cookies.set("np_ms_nonce", "", { path: "/api/email/outlook", maxAge: 0 });
    return r;
  };

  const u = await usuarioEmail();
  if (!u) return NextResponse.redirect(new URL("/login?next=/email", origem));
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state") || "";
  if (!code) return sair("outlook_cancelado");

  let dados: { u?: string; n?: string; t?: number };
  try {
    dados = decifrar(state);
  } catch {
    return sair("outlook_invalido");
  }
  const nonce = req.cookies.get("np_ms_nonce")?.value;
  if (dados.u !== u.id || !nonce || dados.n !== nonce || !dados.t || Date.now() - dados.t > 600000) {
    return sair("outlook_invalido");
  }

  try {
    const redirectUri = `${origem}/api/email/outlook/retorno`;
    const cred = await trocarCodigo(code, redirectUri);
    const eu = await enderecoDaConta(cred.access as string);
    if (!eu.email) return sair("outlook_sem_endereco");

    const admin = createAdminClient();
    // comparação exata em minúsculas (ilike trataria "_" como curinga)
    const { data: contas } = await admin
      .from("email_accounts")
      .select("id, owner_user_id, kind, address")
      .eq("tenant_id", u.tenantId);
    const existente = (contas ?? []).find((c) => c.address.toLowerCase() === eu.email) ?? null;
    let contaId: string;
    if (existente) {
      if (existente.kind !== "outlook" || (existente.owner_user_id !== u.id && !u.master)) {
        return sair("conta_de_outra_pessoa");
      }
      await admin
        .from("email_accounts")
        .update({ credentials_enc: cifrar(cred), active: true, last_error: null, updated_at: new Date().toISOString() })
        .eq("id", existente.id);
      contaId = existente.id;
    } else {
      const { data: nova, error } = await admin
        .from("email_accounts")
        .insert({
          tenant_id: u.tenantId,
          kind: "outlook",
          address: eu.email,
          display_name: eu.nome,
          owner_user_id: u.id,
          credentials_enc: cifrar(cred),
        })
        .select("id")
        .single();
      if (error || !nova) return sair("outlook_falhou");
      contaId = nova.id;
    }
    await admin.from("audit_log").insert({
      tenant_id: u.tenantId,
      actor_user_id: u.id,
      action: "email.conta_conectada",
      entity: "email_accounts",
      entity_id: contaId,
      after: { kind: "outlook", address: eu.email },
    });
    volta.searchParams.set("conta", contaId);
    return sair("conta_conectada");
  } catch (e) {
    console.error("[outlook] retorno:", e instanceof Error ? e.message : e);
    return sair("outlook_falhou");
  }
}
