import "server-only";

// Busca das contas externas (Gmail e Outlook) e limpeza do Lixo
// (19/12/2026). Roda:
//  - a cada ~5 min pela VPS-A (POST /api/email/sync com CRON_SECRET);
//  - 1 vez por dia pelo Vercel Cron (reserva, plano Hobby);
//  - no botão "Atualizar" da tela (só as contas que o usuário vê).
// A mensagem entra em email_messages e o gatilho da 0064 aplica as regras
// (pasta do cliente / Spam). Mexer no portal (apagar, mover) NÃO mexe na
// caixa original do Google/Microsoft: lá a mensagem continua.

import { createAdminClient } from "@/lib/supabase/admin";
import { cifrar, decifrar } from "@/lib/email-cripto";
import { nomeParaCaminho } from "@/lib/email-anexos";
import { buscarGmail, explicarErroGmail, type CredGmail, type MensagemExterna } from "@/lib/email-gmail";
import { buscarOutlook, tokenValido, type CredOutlook } from "@/lib/email-outlook";

export type ResultadoSync = { conta: string; ok: boolean; novas: number; erro?: string };

type ContaSync = {
  id: string;
  tenant_id: string;
  kind: string;
  address: string;
  credentials_enc: string | null;
  sync_state: Record<string, unknown> | null;
};

async function guardar(
  admin: ReturnType<typeof createAdminClient>,
  conta: ContaSync,
  m: MensagemExterna
): Promise<boolean> {
  const anexos: { filename: string; content_type: string | null; size: number; storage_path?: string }[] = [];
  const pasta = `contas/${conta.id}/${nomeParaCaminho(m.remoteId).slice(0, 60)}-${Date.now()}`;
  for (const [i, a] of m.anexos.entries()) {
    const caminho = `${pasta}/${i + 1}-${nomeParaCaminho(a.nome)}`;
    const up = await admin.storage
      .from("email-attachments")
      .upload(caminho, a.dados, { contentType: a.tipo || "application/octet-stream", upsert: true });
    anexos.push({
      filename: a.nome,
      content_type: a.tipo,
      size: a.dados.length,
      ...(up.error ? {} : { storage_path: caminho }),
    });
  }
  const { error } = await admin.from("email_messages").insert({
    tenant_id: conta.tenant_id,
    account_id: conta.id,
    direction: "inbound",
    status: "received",
    source: "system",
    from_email: m.deEmail,
    from_name: m.deNome,
    to_emails: m.para,
    cc_emails: m.cc,
    subject: m.assunto,
    html: m.html,
    text: m.texto,
    external_message_id: m.messageId || `${conta.kind}:${conta.id}:${m.remoteId}`,
    in_reply_to: m.inReplyTo,
    remote_id: m.remoteId,
    attachments: anexos,
    created_at: m.data,
  });
  if (error) {
    // duplicada (já buscada antes): tira os anexos que subiram à toa
    const caminhos = anexos.map((a) => a.storage_path).filter((c): c is string => !!c);
    if (caminhos.length) await admin.storage.from("email-attachments").remove(caminhos);
    if (error.code !== "23505") throw new Error(error.message);
    return false;
  }
  return true;
}

export async function sincronizarConta(contaId: string): Promise<ResultadoSync> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("email_accounts")
    .select("id, tenant_id, kind, address, credentials_enc, sync_state")
    .eq("id", contaId)
    .eq("active", true)
    .maybeSingle();
  const conta = data as ContaSync | null;
  if (!conta) return { conta: contaId, ok: false, novas: 0, erro: "conta inativa ou inexistente" };
  if (conta.kind === "empresa") return { conta: conta.address, ok: true, novas: 0 }; // chega pelo webhook
  if (!conta.credentials_enc) return { conta: conta.address, ok: false, novas: 0, erro: "sem conexão" };

  try {
    let mensagens: MensagemExterna[];
    let estado: Record<string, unknown>;
    if (conta.kind === "gmail") {
      try {
        const r = await buscarGmail(decifrar<CredGmail>(conta.credentials_enc), conta.sync_state ?? {});
        mensagens = r.mensagens;
        estado = r.estado;
      } catch (e) {
        throw new Error(explicarErroGmail(e));
      }
    } else {
      const { cred, renovado } = await tokenValido(decifrar<CredOutlook>(conta.credentials_enc));
      if (renovado) await admin.from("email_accounts").update({ credentials_enc: cifrar(cred) }).eq("id", conta.id);
      const r = await buscarOutlook(cred.access as string, (conta.sync_state ?? {}) as { link?: string });
      mensagens = r.mensagens;
      estado = r.estado;
    }
    let novas = 0;
    for (const m of mensagens) if (await guardar(admin, conta, m)) novas++;
    await admin
      .from("email_accounts")
      .update({ sync_state: estado, last_sync_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() })
      .eq("id", conta.id);
    return { conta: conta.address, ok: true, novas };
  } catch (e) {
    const erro = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await admin.from("email_accounts").update({ last_error: erro, last_sync_at: new Date().toISOString() }).eq("id", conta.id);
    return { conta: conta.address, ok: false, novas: 0, erro };
  }
}

export async function sincronizarTodas(): Promise<ResultadoSync[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("email_accounts")
    .select("id")
    .eq("active", true)
    .in("kind", ["gmail", "outlook"])
    .not("credentials_enc", "is", null);
  const resultados: ResultadoSync[] = [];
  for (const c of data ?? []) resultados.push(await sincronizarConta(c.id));
  return resultados;
}

// Lixo: o que está lá há mais de 30 dias sai de vez (linha e anexos).
export async function limparLixo(dias = 30): Promise<{ apagadas: number }> {
  const admin = createAdminClient();
  const limite = new Date(Date.now() - dias * 86400000).toISOString();
  const { data } = await admin
    .from("email_messages")
    .select("id, attachments")
    .eq("folder", "trash")
    .lt("trashed_at", limite)
    .limit(200);
  let apagadas = 0;
  for (const m of data ?? []) {
    const caminhos = ((m.attachments ?? []) as { storage_path?: string }[])
      .map((a) => a.storage_path)
      .filter((c): c is string => !!c);
    if (caminhos.length) {
      const { error } = await admin.storage.from("email-attachments").remove(caminhos);
      if (error) continue;
    }
    const { error } = await admin.from("email_messages").delete().eq("id", m.id);
    if (!error) apagadas++;
  }
  return { apagadas };
}
