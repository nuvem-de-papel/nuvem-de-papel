import "server-only";

// Envio pelo cliente de e-mail (19/12/2026). A mensagem já está gravada em
// email_messages (outbound, pasta Enviados, status queued). Aqui ela sai
// pela conta dela:
//  - empresa (contato@): API da Resend, anexos por link (campo path);
//  - gmail: SMTP do Google com a senha de app;
//  - outlook: Microsoft Graph.
// Deu certo: status sent. Deu errado: status failed + motivo, e a mensagem
// aparece na "Caixa de saída" com o botão "Tentar de novo".

import { createAdminClient } from "@/lib/supabase/admin";
import { apiResend, remetenteBruto, resendConfigurado } from "@/lib/email";
import { cifrar, decifrar } from "@/lib/email-cripto";
import { enviarGmail, explicarErroGmail, type CredGmail, type EnvioExterno } from "@/lib/email-gmail";
import { enviarOutlook, tokenValido, type CredOutlook } from "@/lib/email-outlook";

export type AnexoGuardado = {
  filename: string;
  content_type: string | null;
  size: number | null;
  storage_path?: string;
};

type Linha = {
  id: string;
  account_id: string;
  status: string;
  to_emails: string[];
  cc_emails: string[];
  bcc_emails: string[];
  subject: string;
  html: string | null;
  in_reply_to: string | null;
  attachments: AnexoGuardado[];
};

type Conta = {
  id: string;
  kind: "empresa" | "gmail" | "outlook";
  address: string;
  display_name: string | null;
  credentials_enc: string | null;
};

export async function despacharMensagem(
  id: string,
  opcoes: { tentativa?: boolean } = {}
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const admin = createAdminClient();
  const { data: m } = await admin
    .from("email_messages")
    .select("id, account_id, status, to_emails, cc_emails, bcc_emails, subject, html, in_reply_to, attachments")
    .eq("id", id)
    .eq("direction", "outbound")
    .maybeSingle();
  const msg = m as Linha | null;
  if (!msg) return { ok: false, erro: "Mensagem não encontrada." };
  if (!["queued", "failed"].includes(msg.status)) return { ok: false, erro: "Esta mensagem já saiu." };

  const { data: c } = await admin
    .from("email_accounts")
    .select("id, kind, address, display_name, credentials_enc")
    .eq("id", msg.account_id)
    .maybeSingle();
  const conta = c as Conta | null;
  if (!conta) return { ok: false, erro: "Conta da mensagem não encontrada." };

  const falhar = async (motivo: string) => {
    await admin
      .from("email_messages")
      .update({ status: "failed", error: motivo.slice(0, 300), updated_at: new Date().toISOString() })
      .eq("id", msg.id);
    return { ok: false as const, erro: motivo };
  };

  // links assinados (1 h) para a Resend / Google / Microsoft buscarem os anexos
  const anexos: EnvioExterno["anexos"] = [];
  for (const a of msg.attachments ?? []) {
    if (!a.storage_path) continue;
    const { data: s, error } = await admin.storage.from("email-attachments").createSignedUrl(a.storage_path, 3600);
    if (error || !s) return falhar(`Anexo ${a.filename} não encontrado no armazenamento.`);
    anexos.push({ nome: a.filename, tipo: a.content_type, url: s.signedUrl, tamanho: a.size });
  }

  const envio: EnvioExterno = {
    deEmail: conta.address,
    deNome: conta.display_name,
    para: msg.to_emails ?? [],
    cc: msg.cc_emails ?? [],
    cco: msg.bcc_emails ?? [],
    assunto: msg.subject,
    html: msg.html || "",
    inReplyTo: msg.in_reply_to,
    anexos,
  };
  if (envio.para.length + envio.cc.length + envio.cco.length === 0) return falhar("Sem destinatário.");

  try {
    let externoId: string | null = null;
    if (conta.kind === "empresa") {
      if (!resendConfigurado()) return falhar("E-mail não configurado (RESEND_API_KEY ausente).");
      const resp = await fetch(`${apiResend()}/emails`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          // nova tentativa ganha chave nova: a Resend guardaria a falha antiga
          "Idempotency-Key": opcoes.tentativa ? `${msg.id}-${Date.now()}` : msg.id,
        },
        body: JSON.stringify({
          from: remetenteBruto(),
          to: envio.para,
          ...(envio.cc.length ? { cc: envio.cc } : {}),
          ...(envio.cco.length ? { bcc: envio.cco } : {}),
          subject: envio.assunto,
          html: envio.html,
          ...(envio.inReplyTo ? { headers: { "In-Reply-To": envio.inReplyTo, References: envio.inReplyTo } } : {}),
          ...(anexos.length ? { attachments: anexos.map((a) => ({ filename: a.nome, path: a.url })) } : {}),
        }),
        signal: AbortSignal.timeout(60000),
      });
      const corpo = (await resp.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null;
      if (!resp.ok || !corpo?.id) return falhar(corpo?.message || corpo?.name || `Resend http ${resp.status}`);
      externoId = corpo.id;
    } else if (!conta.credentials_enc) {
      return falhar("Conta sem conexão. Conecte de novo em Contas.");
    } else if (conta.kind === "gmail") {
      try {
        await enviarGmail(decifrar<CredGmail>(conta.credentials_enc), envio);
      } catch (e) {
        return falhar(explicarErroGmail(e));
      }
    } else {
      const { cred, renovado } = await tokenValido(decifrar<CredOutlook>(conta.credentials_enc));
      if (renovado) {
        await admin.from("email_accounts").update({ credentials_enc: cifrar(cred) }).eq("id", conta.id);
      }
      await enviarOutlook(cred.access as string, envio);
    }

    await admin
      .from("email_messages")
      .update({
        status: "sent",
        error: null,
        ...(externoId ? { resend_id: externoId } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", msg.id);
    return { ok: true };
  } catch (e) {
    return falhar(e instanceof Error ? e.message.slice(0, 250) : "falha de rede");
  }
}
