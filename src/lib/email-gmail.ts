import "server-only";

// Conta Gmail no portal (19/12/2026, decisão C "completo"): lê a Caixa de
// entrada por IMAP e envia por SMTP, com a SENHA DE APP do Google (exige a
// verificação em 2 etapas ligada na conta). A senha chega cifrada
// (email-cripto) e só é aberta aqui, no servidor.
// Os endereços dos servidores podem ser trocados por variável só no teste
// local (servidor falso em 127.0.0.1); em produção valem os do Google.

import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { simpleParser, type AddressObject } from "mailparser";

export type CredGmail = { usuario: string; senha: string };

export type MensagemExterna = {
  remoteId: string;
  messageId: string | null;
  inReplyTo: string | null;
  data: string;
  deEmail: string;
  deNome: string | null;
  para: string[];
  cc: string[];
  assunto: string;
  html: string | null;
  texto: string | null;
  anexos: { nome: string; tipo: string | null; dados: Buffer }[];
};

export type EnvioExterno = {
  deEmail: string;
  deNome: string | null;
  para: string[];
  cc: string[];
  cco: string[];
  assunto: string;
  html: string;
  inReplyTo: string | null;
  anexos: { nome: string; tipo: string | null; url: string; tamanho: number | null }[];
};

const MAX_POR_RODADA = 50;
const DIAS_PRIMEIRA_BUSCA = 30;
const MAX_ANEXO_RECEBIDO = 25 * 1024 * 1024;

function imapConfig(cred: CredGmail) {
  return {
    host: process.env.GMAIL_IMAP_HOST || "imap.gmail.com",
    port: Number(process.env.GMAIL_IMAP_PORT || 993),
    secure: process.env.GMAIL_IMAP_SECURE !== "0",
    auth: { user: cred.usuario, pass: cred.senha },
    logger: false as const,
    socketTimeout: 60000,
  };
}

function smtp(cred: CredGmail) {
  const porta = Number(process.env.GMAIL_SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: process.env.GMAIL_SMTP_HOST || "smtp.gmail.com",
    port: porta,
    secure: process.env.GMAIL_SMTP_SECURE !== "0",
    ignoreTLS: process.env.GMAIL_SMTP_SECURE === "0",
    auth: { user: cred.usuario, pass: cred.senha },
    connectionTimeout: 20000,
  });
}

export function explicarErroGmail(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const resp = (e as { responseText?: string; response?: string })?.responseText
    || (e as { response?: string })?.response || "";
  const tudo = `${msg} ${resp}`;
  if (/auth|credential|invalid|535|AUTHENTICATIONFAILED/i.test(tudo)) {
    return "O Google recusou o login. Confira o e-mail e a senha de app (16 letras), com a verificação em 2 etapas ligada.";
  }
  if (/timeout|ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(tudo)) {
    return "Sem resposta do Google agora. Tente de novo em alguns minutos.";
  }
  return `Falha no Gmail: ${tudo.slice(0, 160)}`;
}

// Só confere se o login entra (usado ao conectar a conta).
export async function testarGmail(cred: CredGmail): Promise<{ ok: true } | { ok: false; erro: string }> {
  const cliente = new ImapFlow(imapConfig(cred));
  try {
    await cliente.connect();
    await cliente.logout();
    return { ok: true };
  } catch (e) {
    try {
      cliente.close();
    } catch {}
    return { ok: false, erro: explicarErroGmail(e) };
  }
}

function enderecos(a: AddressObject | AddressObject[] | undefined): string[] {
  const lista = Array.isArray(a) ? a : a ? [a] : [];
  return lista
    .flatMap((x) => x.value)
    .map((v) => (v.address || "").toLowerCase())
    .filter(Boolean);
}

// Busca as mensagens novas da Caixa de entrada.
// Estado: { uidValidity, ultimoUid }. Primeira vez: últimos 30 dias, até 50.
export async function buscarGmail(
  cred: CredGmail,
  estado: { uidValidity?: string; ultimoUid?: number }
): Promise<{ mensagens: MensagemExterna[]; estado: { uidValidity: string; ultimoUid: number } }> {
  const cliente = new ImapFlow(imapConfig(cred));
  await cliente.connect();
  const trava = await cliente.getMailboxLock("INBOX");
  try {
    const caixa = cliente.mailbox;
    const validade = String(caixa && typeof caixa === "object" ? caixa.uidValidity : "");
    let ultimo = estado.uidValidity === validade ? estado.ultimoUid ?? 0 : 0;

    let uids: number[];
    if (ultimo > 0) {
      const achados = await cliente.search({ uid: `${ultimo + 1}:*` }, { uid: true });
      uids = (achados || []).filter((u) => u > ultimo);
    } else {
      const desde = new Date(Date.now() - DIAS_PRIMEIRA_BUSCA * 86400000);
      uids = (await cliente.search({ since: desde }, { uid: true })) || [];
    }
    uids.sort((a, b) => a - b);
    // primeira vez: as mais novas; depois: em ordem, para não pular nenhuma
    uids = ultimo > 0 ? uids.slice(0, MAX_POR_RODADA) : uids.slice(-MAX_POR_RODADA);

    const mensagens: MensagemExterna[] = [];
    for (const uid of uids) {
      const item = await cliente.fetchOne(String(uid), { source: true, internalDate: true }, { uid: true });
      if (!item || !item.source) continue;
      const p = await simpleParser(item.source);
      const de = p.from?.value?.[0];
      mensagens.push({
        remoteId: `INBOX:${validade}:${uid}`,
        messageId: p.messageId || null,
        inReplyTo: typeof p.inReplyTo === "string" ? p.inReplyTo : null,
        data: new Date(p.date || item.internalDate || Date.now()).toISOString(),
        deEmail: (de?.address || "desconhecido@invalido").toLowerCase(),
        deNome: de?.name || null,
        para: enderecos(p.to),
        cc: enderecos(p.cc),
        assunto: p.subject || "",
        html: typeof p.html === "string" ? p.html : null,
        texto: p.text || null,
        anexos: (p.attachments || [])
          .filter((a) => a.content && a.content.length <= MAX_ANEXO_RECEBIDO)
          .map((a) => ({ nome: a.filename || "anexo", tipo: a.contentType || null, dados: a.content })),
      });
      if (uid > ultimo) ultimo = uid;
    }
    if (uids.length === 0 && ultimo === 0) {
      // caixa vazia nos últimos 30 dias: marca o topo para não buscar tudo de novo
      ultimo = Math.max(0, Number(caixa && typeof caixa === "object" ? caixa.uidNext : 1) - 1);
    }
    return { mensagens, estado: { uidValidity: validade, ultimoUid: ultimo } };
  } finally {
    trava.release();
    await cliente.logout().catch(() => undefined);
  }
}

// Envia pelo SMTP do Google. O Gmail guarda sozinho a cópia em "Enviados".
export async function enviarGmail(cred: CredGmail, m: EnvioExterno): Promise<string> {
  const info = await smtp(cred).sendMail({
    from: m.deNome ? { name: m.deNome, address: m.deEmail } : m.deEmail,
    to: m.para,
    cc: m.cc.length ? m.cc : undefined,
    bcc: m.cco.length ? m.cco : undefined,
    subject: m.assunto,
    html: m.html,
    ...(m.inReplyTo ? { inReplyTo: m.inReplyTo, references: [m.inReplyTo] } : {}),
    attachments: m.anexos.map((a) => ({
      filename: a.nome,
      contentType: a.tipo || undefined,
      href: a.url,
    })),
  });
  return info.messageId || "";
}
