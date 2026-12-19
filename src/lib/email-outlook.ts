import "server-only";

// Conta Hotmail/Outlook no portal (19/12/2026, decisão C "completo").
// A Microsoft não aceita mais senha para IMAP em conta pessoal: o acesso é
// pelo botão "Entrar com a Microsoft" (OAuth 2.0) e pela API Microsoft Graph.
// Precisa do app registrado no Microsoft Entra (MS_CLIENT_ID e
// MS_CLIENT_SECRET na Vercel). Os tokens ficam cifrados (email-cripto).
// MS_LOGIN_URL e MS_GRAPH_URL só mudam no teste local (servidor falso).

import type { EnvioExterno, MensagemExterna } from "@/lib/email-gmail";

export type CredOutlook = { refresh: string; access?: string; expira?: number };

export const ESCOPOS_OUTLOOK = "offline_access User.Read Mail.ReadWrite Mail.Send";
const MAX_ANEXO_RECEBIDO = 25 * 1024 * 1024;
const LIMITE_ENVIO_DIRETO = 3 * 1024 * 1024; // acima disso, envio em partes
const PEDACO = 320 * 1024 * 10; // múltiplo de 320 KiB (regra da Graph)
const DIAS_PRIMEIRA_BUSCA = 30;
const MAX_PAGINAS = 6;

function login(): string {
  return (process.env.MS_LOGIN_URL || "https://login.microsoftonline.com/common/oauth2/v2.0").replace(/\/+$/, "");
}
function graph(): string {
  return (process.env.MS_GRAPH_URL || "https://graph.microsoft.com/v1.0").replace(/\/+$/, "");
}

export function outlookConfigurado(): boolean {
  return Boolean(process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);
}

export function urlAutorizar(state: string, redirectUri: string): string {
  const q = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID || "",
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: ESCOPOS_OUTLOOK,
    state,
    prompt: "select_account",
  });
  return `${login()}/authorize?${q.toString()}`;
}

type RespToken = { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };

async function pedirToken(campos: Record<string, string>): Promise<CredOutlook> {
  const resp = await fetch(`${login()}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MS_CLIENT_ID || "",
      client_secret: process.env.MS_CLIENT_SECRET || "",
      scope: ESCOPOS_OUTLOOK,
      ...campos,
    }).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const j = (await resp.json().catch(() => ({}))) as RespToken;
  if (!resp.ok || !j.access_token || !j.refresh_token) {
    throw new Error(`login Microsoft recusado: ${(j.error_description || `http ${resp.status}`).slice(0, 160)}`);
  }
  return {
    refresh: j.refresh_token,
    access: j.access_token,
    expira: Date.now() + Math.max(60, (j.expires_in || 3600) - 120) * 1000,
  };
}

export function trocarCodigo(code: string, redirectUri: string): Promise<CredOutlook> {
  return pedirToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
}

// Devolve um token válido; renovado = true quando a credencial mudou e
// precisa ser gravada de novo (a Microsoft troca o refresh token).
export async function tokenValido(cred: CredOutlook): Promise<{ cred: CredOutlook; renovado: boolean }> {
  if (cred.access && cred.expira && cred.expira > Date.now()) return { cred, renovado: false };
  const nova = await pedirToken({ grant_type: "refresh_token", refresh_token: cred.refresh });
  return { cred: nova, renovado: true };
}

async function g<T>(token: string, caminho: string, init: RequestInit = {}): Promise<T> {
  const url = caminho.startsWith("http") ? caminho : `${graph()}${caminho}`;
  const resp = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
    signal: AbortSignal.timeout(60000),
  });
  if (!resp.ok) {
    const corpo = await resp.text().catch(() => "");
    throw new Error(`Graph ${resp.status}: ${corpo.slice(0, 160)}`);
  }
  if (resp.status === 202 || resp.status === 204) return {} as T;
  const texto = await resp.text();
  return (texto ? JSON.parse(texto) : {}) as T;
}

export async function enderecoDaConta(token: string): Promise<{ email: string; nome: string | null }> {
  const eu = await g<{ mail?: string; userPrincipalName?: string; displayName?: string }>(token, "/me");
  return { email: (eu.mail || eu.userPrincipalName || "").toLowerCase(), nome: eu.displayName || null };
}

type GEnd = { emailAddress?: { address?: string; name?: string } };
type GMsg = {
  id: string;
  "@removed"?: unknown;
  subject?: string;
  from?: GEnd;
  toRecipients?: GEnd[];
  ccRecipients?: GEnd[];
  body?: { contentType?: string; content?: string };
  receivedDateTime?: string;
  internetMessageId?: string;
  hasAttachments?: boolean;
};

const SELECT =
  "id,subject,from,toRecipients,ccRecipients,body,receivedDateTime,internetMessageId,hasAttachments";

// Busca as mensagens novas da Caixa de entrada pela consulta "delta" da
// Graph. Estado: { link } (deltaLink ou nextLink pendente).
export async function buscarOutlook(
  token: string,
  estado: { link?: string }
): Promise<{ mensagens: MensagemExterna[]; estado: { link: string } }> {
  let url = estado.link;
  if (!url) {
    const desde = new Date(Date.now() - DIAS_PRIMEIRA_BUSCA * 86400000).toISOString();
    url =
      `/me/mailFolders/inbox/messages/delta?$select=${SELECT}` +
      `&$filter=${encodeURIComponent(`receivedDateTime ge ${desde}`)}`;
  }
  const mensagens: MensagemExterna[] = [];
  let proximo = url;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const r = await g<{ value?: GMsg[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string }>(
      token,
      proximo,
      { headers: { Prefer: 'odata.maxpagesize=50, outlook.body-content-type="html"' } }
    );
    for (const m of r.value ?? []) {
      if (m["@removed"]) continue;
      const anexos: MensagemExterna["anexos"] = [];
      if (m.hasAttachments) {
        const lista = await g<{ value?: { "@odata.type"?: string; name?: string; contentType?: string; size?: number; contentBytes?: string }[] }>(
          token,
          `/me/messages/${encodeURIComponent(m.id)}/attachments`
        );
        for (const a of lista.value ?? []) {
          if (a["@odata.type"] !== "#microsoft.graph.fileAttachment" || !a.contentBytes) continue;
          if ((a.size || 0) > MAX_ANEXO_RECEBIDO) continue;
          anexos.push({ nome: a.name || "anexo", tipo: a.contentType || null, dados: Buffer.from(a.contentBytes, "base64") });
        }
      }
      const html = m.body?.contentType === "html" ? m.body.content || null : null;
      mensagens.push({
        remoteId: m.id,
        messageId: m.internetMessageId || null,
        inReplyTo: null,
        data: m.receivedDateTime || new Date().toISOString(),
        deEmail: (m.from?.emailAddress?.address || "desconhecido@invalido").toLowerCase(),
        deNome: m.from?.emailAddress?.name || null,
        para: (m.toRecipients ?? []).map((x) => (x.emailAddress?.address || "").toLowerCase()).filter(Boolean),
        cc: (m.ccRecipients ?? []).map((x) => (x.emailAddress?.address || "").toLowerCase()).filter(Boolean),
        assunto: m.subject || "",
        html,
        texto: html ? null : m.body?.content || null,
        anexos,
      });
    }
    if (r["@odata.deltaLink"]) return { mensagens, estado: { link: r["@odata.deltaLink"] } };
    if (!r["@odata.nextLink"]) break;
    proximo = r["@odata.nextLink"];
  }
  // parou no limite de páginas: continua dali na próxima rodada
  return { mensagens, estado: { link: proximo } };
}

const dest = (lista: string[]) => lista.map((address) => ({ emailAddress: { address } }));

// Envia pela Graph. Até 3 MB de anexos: sendMail direto. Acima: cria o
// rascunho, sobe cada anexo (grande em partes) e manda (limite 25 MB).
export async function enviarOutlook(token: string, m: EnvioExterno): Promise<void> {
  const arquivos: { nome: string; tipo: string | null; dados: Buffer }[] = [];
  for (const a of m.anexos) {
    const r = await fetch(a.url, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`anexo ${a.nome} indisponível (${r.status})`);
    arquivos.push({ nome: a.nome, tipo: a.tipo, dados: Buffer.from(await r.arrayBuffer()) });
  }
  const total = arquivos.reduce((s, a) => s + a.dados.length, 0);
  const mensagem = {
    subject: m.assunto,
    body: { contentType: "HTML", content: m.html },
    toRecipients: dest(m.para),
    ccRecipients: dest(m.cc),
    bccRecipients: dest(m.cco),
  };
  const anexoGraph = (a: { nome: string; tipo: string | null; dados: Buffer }) => ({
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: a.nome,
    contentType: a.tipo || "application/octet-stream",
    contentBytes: a.dados.toString("base64"),
  });

  if (total <= LIMITE_ENVIO_DIRETO) {
    await g(token, "/me/sendMail", {
      method: "POST",
      body: JSON.stringify({ message: { ...mensagem, attachments: arquivos.map(anexoGraph) }, saveToSentItems: true }),
    });
    return;
  }

  const rascunho = await g<{ id: string }>(token, "/me/messages", { method: "POST", body: JSON.stringify(mensagem) });
  const base = `/me/messages/${encodeURIComponent(rascunho.id)}`;
  for (const a of arquivos) {
    if (a.dados.length < LIMITE_ENVIO_DIRETO) {
      await g(token, `${base}/attachments`, { method: "POST", body: JSON.stringify(anexoGraph(a)) });
      continue;
    }
    const sessao = await g<{ uploadUrl: string }>(token, `${base}/attachments/createUploadSession`, {
      method: "POST",
      body: JSON.stringify({ AttachmentItem: { attachmentType: "file", name: a.nome, size: a.dados.length } }),
    });
    for (let ini = 0; ini < a.dados.length; ini += PEDACO) {
      const fim = Math.min(ini + PEDACO, a.dados.length);
      // a URL de upload já leva a autorização: não mandar o token nela
      const r = await fetch(sessao.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Range": `bytes ${ini}-${fim - 1}/${a.dados.length}`,
        },
        body: new Uint8Array(a.dados.subarray(ini, fim)),
        signal: AbortSignal.timeout(120000),
      });
      if (!r.ok) throw new Error(`envio do anexo ${a.nome} parou (${r.status})`);
    }
  }
  await g(token, `${base}/send`, { method: "POST" });
}

// Origem pública da requisição (host que o navegador usou). Na Vercel vem em
// x-forwarded-host; no `next start` o req.url troca 127.0.0.1 por localhost e
// a volta da Microsoft caía num host sem a sessão.
export function origemPublica(req: { url: string; headers: Headers }): string {
  const url = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host).split(",")[0].trim();
  const proto = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")).split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host) || !/^https?$/.test(proto)) return url.origin;
  return `${proto}://${host}`;
}
