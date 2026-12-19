"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  UUID_RE,
  contasVisiveis,
  mensagemPermitida,
  podeVerConta,
  usuarioEmail,
  type UsuarioEmail,
} from "@/lib/email-acesso";
import { nomeParaCaminho, prefixoUpload, validarAnexos } from "@/lib/email-anexos";
import { despacharMensagem, type AnexoGuardado } from "@/lib/email-envio";
import { sincronizarConta } from "@/lib/email-sync";

// Ações do cliente de e-mail (19/12/2026). Regra de ouro: toda ação confere
// o usuário (gestor ativo) E a conta da mensagem/pasta/regra (podeVerConta).
// Master vê todas as contas da loja; os outros só as suas e as liberadas.
// Escrita via service_role (RLS das tabelas novas não tem policy).

export type ResultadoAcao = { ok: true; aviso?: string; id?: string } | { ok: false; erro: string };
export type ResultadoRascunho =
  | { ok: true; id: string; anexos: { caminho: string; nome: string; tamanho: number }[] }
  | { ok: false; erro: string };

function listaAnexos(anexos: AnexoGuardado[]) {
  return anexos
    .filter((a) => !!a.storage_path)
    .map((a) => ({ caminho: a.storage_path as string, nome: a.filename, tamanho: a.size ?? 0 }));
}

const BUCKET = "email-attachments";
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const SEM_PERMISSAO: ResultadoAcao = { ok: false, erro: "Sem permissão para esta ação." };
const MAX_IDS = 200;

function enderecos(lista: unknown): string[] | null {
  if (!Array.isArray(lista)) return [];
  const limpos = lista.map((e) => String(e ?? "").trim().toLowerCase()).filter(Boolean);
  if (limpos.some((e) => !EMAIL_RE.test(e) || e.length > 254)) return null;
  return Array.from(new Set(limpos));
}

function htmlParaTexto(html: string): string {
  return html
    .replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function caminhos(anexos: unknown): string[] {
  return ((anexos ?? []) as AnexoGuardado[]).map((a) => a.storage_path).filter((c): c is string => !!c);
}

async function auditar(u: UsuarioEmail, acao: string, id: string | null, depois: Record<string, unknown>) {
  await createAdminClient().from("audit_log").insert({
    tenant_id: u.tenantId,
    actor_user_id: u.id,
    action: acao,
    entity: "email_messages",
    entity_id: id,
    after: depois,
  });
}

// Linhas pedidas, só as de contas que o usuário vê (as outras somem).
async function mensagensPermitidas<T extends Record<string, unknown>>(
  u: UsuarioEmail,
  ids: string[],
  colunas: string
): Promise<(T & { id: string; account_id: string })[]> {
  const validos = Array.from(new Set((ids ?? []).filter((i) => UUID_RE.test(i ?? "")))).slice(0, MAX_IDS);
  if (validos.length === 0) return [];
  const { data } = await createAdminClient()
    .from("email_messages")
    .select(`id, account_id, tenant_id, ${colunas}`)
    .in("id", validos);
  const linhas = (data ?? []) as unknown as (T & { id: string; account_id: string; tenant_id: string })[];
  const vistas = new Set((await contasVisiveis(u)).map((c) => c.id));
  return linhas.filter((l) => l.tenant_id === u.tenantId && vistas.has(l.account_id));
}

// ---------------------------------------------------------------- anexos

// O navegador manda o arquivo direto para o Storage (link de envio
// assinado), sem passar pela função da Vercel (limite de 4,5 MB). Cada
// arquivo fica numa pasta própria: envio/<usuario>/<aleatório>/<nome>.
export async function prepararUploads(
  arquivos: { nome: string; tamanho: number }[]
): Promise<{ ok: true; envios: { caminho: string; token: string; url: string }[] } | { ok: false; erro: string }> {
  const u = await usuarioEmail();
  if (!u) return { ok: false, erro: "Sem permissão para esta ação." };
  const lista = (arquivos ?? []).map((a) => ({
    nome: (String(a?.nome ?? "").split(/[\\/]/).pop() || "anexo").slice(0, 150),
    tamanho: Number(a?.tamanho) || 0,
  }));
  if (lista.length === 0) return { ok: false, erro: "Nenhum arquivo." };
  const erro = validarAnexos(lista);
  if (erro) return { ok: false, erro };
  const admin = createAdminClient();
  const envios: { caminho: string; token: string; url: string }[] = [];
  for (const a of lista) {
    const caminho = `${prefixoUpload(u.id)}${randomBytes(8).toString("hex")}/${nomeParaCaminho(a.nome)}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(caminho);
    if (error || !data) return { ok: false, erro: "Falha ao preparar o envio do arquivo." };
    envios.push({ caminho: data.path, token: data.token, url: data.signedUrl });
  }
  return { ok: true, envios };
}

// Confere os arquivos que o navegador subiu: precisam estar na pasta do
// próprio usuário e existir. O tamanho vem do Storage (não do navegador).
async function conferirUploads(
  u: UsuarioEmail,
  itens: { caminho: string; nome: string }[]
): Promise<{ ok: true; anexos: AnexoGuardado[] } | { ok: false; erro: string }> {
  const admin = createAdminClient();
  const prefixo = prefixoUpload(u.id);
  const anexos: AnexoGuardado[] = [];
  for (const it of itens ?? []) {
    const caminho = String(it?.caminho ?? "");
    if (!caminho.startsWith(prefixo) || caminho.includes("..") || caminho.split("/").length !== 4) {
      return { ok: false, erro: "Anexo inválido." };
    }
    const pasta = caminho.slice(0, caminho.lastIndexOf("/"));
    const arquivo = caminho.slice(caminho.lastIndexOf("/") + 1);
    const { data } = await admin.storage.from(BUCKET).list(pasta, { limit: 5 });
    const achado = (data ?? []).find((f) => f.name === arquivo);
    if (!achado) return { ok: false, erro: `O arquivo ${it.nome || arquivo} não terminou de subir.` };
    const meta = (achado.metadata ?? {}) as { size?: number; mimetype?: string };
    anexos.push({
      filename: (String(it.nome || arquivo).split(/[\\/]/).pop() || arquivo).slice(0, 150),
      content_type: meta.mimetype ?? null,
      size: Number(meta.size) || 0,
      storage_path: caminho,
    });
  }
  return { ok: true, anexos };
}

// Encaminhar com os anexos da mensagem original: copia cada arquivo para a
// pasta do usuário (a original pode ser apagada depois sem quebrar esta).
async function copiarAnexosOriginais(
  u: UsuarioEmail,
  mensagemId: string | undefined,
  indices: number[] | undefined
): Promise<{ ok: true; anexos: AnexoGuardado[] } | { ok: false; erro: string }> {
  if (!mensagemId || !indices?.length) return { ok: true, anexos: [] };
  const orig = await mensagemPermitida<{ attachments: AnexoGuardado[] }>(u, mensagemId, "attachments");
  if (!orig) return { ok: false, erro: "Mensagem original não encontrada." };
  const admin = createAdminClient();
  const anexos: AnexoGuardado[] = [];
  for (const i of Array.from(new Set(indices))) {
    const a = (orig.attachments ?? [])[i];
    if (!a?.storage_path) continue;
    const destino = `${prefixoUpload(u.id)}${randomBytes(8).toString("hex")}/${nomeParaCaminho(a.filename)}`;
    const { error } = await admin.storage.from(BUCKET).copy(a.storage_path, destino);
    if (error) return { ok: false, erro: `Falha ao copiar o anexo ${a.filename}.` };
    anexos.push({ ...a, storage_path: destino });
  }
  return { ok: true, anexos };
}

// ----------------------------------------------------------------- envio

export type Composicao = {
  contaId: string;
  para: string[];
  cc?: string[];
  cco?: string[];
  assunto: string;
  html: string;
  anexos?: { caminho: string; nome: string }[];
  encaminharDe?: { mensagemId: string; indices: number[] };
  respostaA?: string;
  rascunhoId?: string;
};

type Preparada = {
  conta: { id: string; kind: string; address: string; display_name: string | null; conectada: boolean };
  linha: Record<string, unknown>;
  anexos: AnexoGuardado[];
};

async function preparar(u: UsuarioEmail, c: Composicao, rascunho: boolean): Promise<Preparada | { erro: string }> {
  if (!UUID_RE.test(c?.contaId ?? "")) return { erro: "Escolha a conta que envia." };
  const conta = (await contasVisiveis(u)).find((x) => x.id === c.contaId && x.active);
  if (!conta) return { erro: "Conta não encontrada." };
  const para = enderecos(c.para);
  const cc = enderecos(c.cc);
  const cco = enderecos(c.cco);
  if (!para || !cc || !cco) return { erro: "Há um endereço de e-mail inválido." };
  const total = para.length + cc.length + cco.length;
  if (!rascunho && total === 0) return { erro: "Informe pelo menos um destinatário." };
  if (total > 50) return { erro: "No máximo 50 destinatários por mensagem." };
  const assunto = String(c.assunto ?? "").trim().slice(0, 300);
  const html = String(c.html ?? "");
  if (html.length > 1_000_000) return { erro: "O texto da mensagem é grande demais." };
  if (!rascunho && !assunto && !htmlParaTexto(html)) return { erro: "Escreva um assunto ou um texto." };

  const novos = await conferirUploads(u, c.anexos ?? []);
  if (!novos.ok) return { erro: novos.erro };
  const copiados = await copiarAnexosOriginais(u, c.encaminharDe?.mensagemId, c.encaminharDe?.indices);
  if (!copiados.ok) return { erro: copiados.erro };
  const anexos = [...copiados.anexos, ...novos.anexos];
  const erroAnexos = validarAnexos(anexos.map((a) => ({ nome: a.filename, tamanho: a.size ?? 0 })));
  if (erroAnexos) return { erro: erroAnexos };

  let inReplyTo: string | null = null;
  let threadId: string | null = null;
  if (c.respostaA) {
    const orig = await mensagemPermitida<{ external_message_id: string | null; thread_id: string | null }>(
      u,
      c.respostaA,
      "external_message_id, thread_id"
    );
    if (!orig) return { erro: "Mensagem original não encontrada." };
    inReplyTo = orig.external_message_id;
    threadId = orig.thread_id ?? orig.external_message_id;
  }

  return {
    conta,
    anexos,
    linha: {
      tenant_id: u.tenantId,
      account_id: conta.id,
      direction: "outbound",
      source: "manual",
      from_email: conta.address,
      from_name: conta.display_name,
      to_emails: para,
      cc_emails: cc,
      bcc_emails: cco,
      subject: assunto,
      html,
      text: htmlParaTexto(html),
      in_reply_to: inReplyTo,
      thread_id: threadId,
      attachments: anexos,
      actor_user_id: u.id,
    },
  };
}

// Rascunho só pode ser usado por quem vê a conta dele e enquanto é rascunho.
async function rascunhoDoUsuario(u: UsuarioEmail, id: string | undefined) {
  if (!id) return null;
  const r = await mensagemPermitida<{ status: string; attachments: AnexoGuardado[] }>(u, id, "status, attachments");
  return r && r.status === "draft" ? r : null;
}

export async function enviarMensagem(c: Composicao): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const p = await preparar(u, c, false);
  if ("erro" in p) return { ok: false, erro: p.erro };
  if (p.conta.kind !== "empresa" && !p.conta.conectada) {
    return { ok: false, erro: "Esta conta não está conectada. Conecte de novo em Contas." };
  }
  const admin = createAdminClient();
  let id: string;
  const rascunho = await rascunhoDoUsuario(u, c.rascunhoId);
  if (c.rascunhoId && !rascunho) return { ok: false, erro: "Rascunho não encontrado." };
  if (rascunho) {
    const { error } = await admin
      .from("email_messages")
      .update({ ...p.linha, status: "queued", folder: "sent", created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", c.rascunhoId as string)
      .eq("status", "draft");
    if (error) return { ok: false, erro: "Falha ao registrar a mensagem." };
    id = c.rascunhoId as string;
  } else {
    const { data, error } = await admin
      .from("email_messages")
      .insert({ ...p.linha, status: "queued", folder: "sent" })
      .select("id")
      .single();
    if (error || !data) return { ok: false, erro: "Falha ao registrar a mensagem." };
    id = data.id;
  }
  await auditar(u, "email.enviado", id, {
    conta: p.conta.address,
    destinatarios: ((p.linha.to_emails as string[]).length + (p.linha.cc_emails as string[]).length + (p.linha.bcc_emails as string[]).length),
    anexos: p.anexos.length,
  });
  const r = await despacharMensagem(id);
  revalidatePath("/email");
  if (!r.ok) return { ok: true, id, aviso: `Não saiu agora (${r.erro}). Ficou na Caixa de saída para tentar de novo.` };
  return { ok: true, id };
}

export async function salvarRascunho(c: Composicao): Promise<ResultadoRascunho> {
  const u = await usuarioEmail();
  if (!u) return { ok: false, erro: "Sem permissão para esta ação." };
  const p = await preparar(u, c, true);
  if ("erro" in p) return { ok: false, erro: p.erro };
  const admin = createAdminClient();
  if (c.rascunhoId) {
    const r = await rascunhoDoUsuario(u, c.rascunhoId);
    if (!r) return { ok: false, erro: "Rascunho não encontrado." };
    const { error } = await admin
      .from("email_messages")
      .update({ ...p.linha, updated_at: new Date().toISOString() })
      .eq("id", c.rascunhoId)
      .eq("status", "draft");
    if (error) return { ok: false, erro: "Falha ao salvar o rascunho." };
    // anexo tirado do rascunho: sai do Storage também
    const ficam = new Set(caminhos(p.anexos));
    const saem = caminhos(r.attachments).filter((x) => !ficam.has(x));
    if (saem.length) await admin.storage.from(BUCKET).remove(saem);
    return { ok: true, id: c.rascunhoId, anexos: listaAnexos(p.anexos) };
  }
  const { data, error } = await admin
    .from("email_messages")
    .insert({ ...p.linha, status: "draft", folder: "drafts" })
    .select("id")
    .single();
  if (error || !data) return { ok: false, erro: "Falha ao salvar o rascunho." };
  return { ok: true, id: data.id, anexos: listaAnexos(p.anexos) };
}

export async function descartarRascunho(id: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const r = await rascunhoDoUsuario(u, id);
  if (!r) return { ok: false, erro: "Rascunho não encontrado." };
  const admin = createAdminClient();
  const arq = caminhos(r.attachments);
  if (arq.length) await admin.storage.from(BUCKET).remove(arq);
  await admin.from("email_messages").delete().eq("id", id).eq("status", "draft");
  revalidatePath("/email");
  return { ok: true };
}

// Arquivo que subiu mas não entrou na mensagem (tirado antes de enviar).
export async function descartarUpload(caminho: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!caminho?.startsWith(prefixoUpload(u.id)) || caminho.includes("..")) return { ok: false, erro: "Anexo inválido." };
  const { count } = await createAdminClient()
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .contains("attachments", [{ storage_path: caminho }]);
  if (count) return { ok: true }; // já faz parte de rascunho/mensagem
  await createAdminClient().storage.from(BUCKET).remove([caminho]);
  return { ok: true };
}

// Caixa de saída: mensagem que falhou ou ficou na fila.
export async function tentarDeNovo(id: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const m = await mensagemPermitida<{ direction: string; status: string }>(u, id, "direction, status");
  if (!m || m.direction !== "outbound" || !["queued", "failed"].includes(m.status)) {
    return { ok: false, erro: "Mensagem não está na Caixa de saída." };
  }
  const r = await despacharMensagem(id, { tentativa: true });
  revalidatePath("/email");
  return r.ok ? { ok: true } : { ok: false, erro: `Ainda não saiu: ${r.erro}` };
}

// Botão "Atualizar": busca agora as contas Gmail/Outlook que o usuário vê.
export async function atualizarCaixa(contaId: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!(await podeVerConta(u, contaId))) return SEM_PERMISSAO;
  const r = await sincronizarConta(contaId);
  revalidatePath("/email");
  if (!r.ok) return { ok: false, erro: r.erro ?? "Falha ao buscar." };
  return { ok: true, aviso: r.novas ? `${r.novas} mensagem(ns) nova(s).` : "Nenhuma mensagem nova." };
}

// ------------------------------------------------------ estado da mensagem

export async function marcarLido(ids: string[], lido = true): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const ok = (await mensagensPermitidas(u, ids, "direction")).map((m) => m.id);
  if (!ok.length) return { ok: false, erro: "Mensagem não encontrada." };
  const { error } = await createAdminClient()
    .from("email_messages")
    .update({ read_at: lido ? new Date().toISOString() : null })
    .in("id", ok);
  if (error) return { ok: false, erro: "Falha ao marcar." };
  revalidatePath("/email");
  return { ok: true };
}

export async function marcarEstrela(id: string, valor: boolean): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!(await mensagemPermitida(u, id, "id"))) return { ok: false, erro: "Mensagem não encontrada." };
  const { error } = await createAdminClient().from("email_messages").update({ starred: !!valor }).eq("id", id);
  if (error) return { ok: false, erro: "Falha ao marcar." };
  revalidatePath("/email");
  return { ok: true };
}

type Movivel = { folder: string; folder_id: string | null; status: string; direction: string; folder_before: string | null };
const PASTAS_FIXAS = ["inbox", "archive", "spam", "trash"] as const;

// destino: "inbox" | "archive" | "spam" | "trash" | id de pasta criada.
// Ir para o Lixo guarda de onde veio (folder_before) para o "Restaurar".
export async function moverPara(ids: string[], destino: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const linhas = await mensagensPermitidas<Movivel>(u, ids, "folder, folder_id, status, direction, folder_before");
  if (!linhas.length) return { ok: false, erro: "Mensagem não encontrada." };
  const admin = createAdminClient();
  let pastaConta: string | null = null;
  if (!(PASTAS_FIXAS as readonly string[]).includes(destino)) {
    if (!UUID_RE.test(destino ?? "")) return { ok: false, erro: "Pasta inválida." };
    const { data } = await admin.from("email_folders").select("account_id").eq("id", destino).maybeSingle();
    if (!data) return { ok: false, erro: "Pasta não encontrada." };
    pastaConta = data.account_id;
  }
  let movidas = 0;
  for (const m of linhas) {
    if (m.status === "draft" && destino !== "trash") continue; // rascunho só vai para o Lixo
    if (pastaConta && m.account_id !== pastaConta) continue; // pasta é de outra conta
    let patch: Record<string, unknown>;
    if (destino === "trash") {
      if (m.folder === "trash") continue;
      patch = {
        folder: "trash",
        folder_id: null,
        trashed_at: new Date().toISOString(),
        folder_before: m.folder === "custom" ? `custom:${m.folder_id}` : m.folder,
      };
    } else if (pastaConta) {
      patch = { folder: "custom", folder_id: destino, trashed_at: null, folder_before: null };
    } else {
      patch = { folder: destino, folder_id: null, trashed_at: null, folder_before: null };
    }
    const { error } = await admin.from("email_messages").update(patch).eq("id", m.id);
    if (!error) movidas++;
  }
  revalidatePath("/email");
  if (!movidas) return { ok: false, erro: "Nada foi movido (rascunho ou pasta de outra conta)." };
  return { ok: true, aviso: `${movidas} mensagem(ns) movida(s).` };
}

export async function restaurar(ids: string[]): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const linhas = (await mensagensPermitidas<Movivel>(u, ids, "folder, folder_id, status, direction, folder_before")).filter(
    (m) => m.folder === "trash"
  );
  if (!linhas.length) return { ok: false, erro: "Nada no Lixo para restaurar." };
  const admin = createAdminClient();
  for (const m of linhas) {
    const padrao = m.status === "draft" ? "drafts" : m.direction === "outbound" ? "sent" : "inbox";
    let patch: Record<string, unknown> = { folder: m.folder_before || padrao, folder_id: null };
    if (m.folder_before?.startsWith("custom:")) {
      const pasta = m.folder_before.slice(7);
      const { data } = await admin.from("email_folders").select("id").eq("id", pasta).maybeSingle();
      patch = data ? { folder: "custom", folder_id: pasta } : { folder: padrao, folder_id: null };
    }
    await admin
      .from("email_messages")
      .update({ ...patch, trashed_at: null, folder_before: null })
      .eq("id", m.id);
  }
  revalidatePath("/email");
  return { ok: true };
}

async function apagarLinhas(u: UsuarioEmail, linhas: { id: string; attachments?: unknown; subject?: unknown }[]) {
  const admin = createAdminClient();
  let apagadas = 0;
  for (const m of linhas) {
    const arq = caminhos(m.attachments);
    if (arq.length) {
      const { error } = await admin.storage.from(BUCKET).remove(arq);
      if (error) continue; // sem arquivo órfão: se o Storage falha, a linha fica
    }
    const { error } = await admin.from("email_messages").delete().eq("id", m.id);
    if (!error) {
      apagadas++;
      await auditar(u, "email.apagado", m.id, { assunto: String(m.subject ?? "").slice(0, 120) });
    }
  }
  return apagadas;
}

// Apagar de vez: só o que já está no Lixo.
export async function apagarDefinitivo(ids: string[]): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const linhas = (await mensagensPermitidas<{ folder: string; attachments: unknown; subject: string }>(
    u,
    ids,
    "folder, attachments, subject"
  )).filter((m) => m.folder === "trash");
  if (!linhas.length) return { ok: false, erro: "Só dá para apagar de vez o que está no Lixo." };
  const n = await apagarLinhas(u, linhas);
  revalidatePath("/email");
  return { ok: true, aviso: `${n} mensagem(ns) apagada(s).` };
}

export async function esvaziarLixo(contaId: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!(await podeVerConta(u, contaId))) return SEM_PERMISSAO;
  const { data } = await createAdminClient()
    .from("email_messages")
    .select("id, attachments, subject")
    .eq("account_id", contaId)
    .eq("folder", "trash")
    .limit(500);
  const n = await apagarLinhas(u, data ?? []);
  revalidatePath("/email");
  return { ok: true, aviso: `${n} mensagem(ns) apagada(s).` };
}

// Spam: move e cria a regra "remetente → Spam" na conta (as próximas desse
// remetente já chegam no Spam). "Não é spam" desfaz as duas coisas.
export async function marcarSpam(ids: string[]): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const linhas = await mensagensPermitidas<{ direction: string; from_email: string }>(u, ids, "direction, from_email");
  const recebidas = linhas.filter((m) => m.direction === "inbound");
  if (!recebidas.length) return { ok: false, erro: "Só mensagens recebidas vão para o Spam." };
  const r = await moverPara(recebidas.map((m) => m.id), "spam");
  if (!r.ok) return r;
  const admin = createAdminClient();
  const pares = new Map<string, { conta: string; remetente: string }>();
  for (const m of recebidas) {
    const remetente = String(m.from_email ?? "").trim().toLowerCase();
    if (remetente) pares.set(`${m.account_id}|${remetente}`, { conta: m.account_id, remetente });
  }
  for (const { conta, remetente } of Array.from(pares.values())) {
    // mesma pessoa com regra de pasta: a regra vira Spam (índice único)
    const { data: ja } = await admin
      .from("email_rules")
      .select("id")
      .eq("account_id", conta)
      .eq("match_type", "remetente")
      .ilike("pattern", remetente.replace(/[\\%_]/g, (c) => `\\${c}`))
      .maybeSingle();
    if (ja) {
      await admin.from("email_rules").update({ action: "spam", folder_id: null, active: true }).eq("id", ja.id);
    } else {
      await admin.from("email_rules").insert({
        tenant_id: u.tenantId,
        account_id: conta,
        match_type: "remetente",
        pattern: remetente,
        action: "spam",
        created_by: u.id,
      });
    }
  }
  revalidatePath("/email");
  return { ok: true, aviso: "Movida para o Spam. As próximas desse remetente também vão para lá." };
}

export async function naoSpam(ids: string[]): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const linhas = (await mensagensPermitidas<{ folder: string; from_email: string }>(u, ids, "folder, from_email")).filter(
    (m) => m.folder === "spam"
  );
  if (!linhas.length) return { ok: false, erro: "Nada no Spam." };
  const r = await moverPara(linhas.map((m) => m.id), "inbox");
  if (!r.ok) return r;
  const admin = createAdminClient();
  for (const m of linhas) {
    await admin
      .from("email_rules")
      .delete()
      .eq("account_id", m.account_id)
      .eq("match_type", "remetente")
      .eq("action", "spam")
      .eq("pattern", String(m.from_email ?? "").trim().toLowerCase());
  }
  revalidatePath("/email");
  return { ok: true, aviso: "Voltou para a Entrada." };
}

// ---------------------------------------------------------------- anexos

export async function baixarAnexo(
  id: string,
  storagePath: string
): Promise<{ ok: boolean; url?: string; erro?: string }> {
  const u = await usuarioEmail();
  if (!u) return { ok: false, erro: "Sem permissão para esta ação." };
  const m = await mensagemPermitida<{ attachments: AnexoGuardado[] }>(u, id, "attachments");
  if (!m || !caminhos(m.attachments).includes(storagePath)) return { ok: false, erro: "Anexo não encontrado." };
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUrl(storagePath, 3600);
  if (error || !data) return { ok: false, erro: "Falha ao gerar o link." };
  return { ok: true, url: data.signedUrl };
}

// "Baixar todos": links assinados; o .zip é montado no navegador.
export async function linksDosAnexos(
  id: string
): Promise<{ ok: true; arquivos: { nome: string; url: string }[] } | { ok: false; erro: string }> {
  const u = await usuarioEmail();
  if (!u) return { ok: false, erro: "Sem permissão para esta ação." };
  const m = await mensagemPermitida<{ attachments: AnexoGuardado[] }>(u, id, "attachments");
  const lista = (m?.attachments ?? []).filter((a) => !!a.storage_path);
  if (!lista.length) return { ok: false, erro: "Mensagem sem anexos guardados." };
  const admin = createAdminClient();
  const arquivos: { nome: string; url: string }[] = [];
  for (const [i, a] of lista.entries()) {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(a.storage_path as string, 600);
    if (error || !data) return { ok: false, erro: "Falha ao gerar os links dos anexos." };
    arquivos.push({ nome: a.filename || `anexo-${i + 1}`, url: data.signedUrl });
  }
  return { ok: true, arquivos };
}

// ------------------------------------------------------- campo "Para"

// Sugestões: clientes da loja + endereços que já trocaram e-mail com as
// contas que o usuário vê. Máximo 8.
export async function sugestoesEndereco(termo: string): Promise<{ nome: string | null; email: string }[]> {
  const u = await usuarioEmail();
  if (!u) return [];
  const t = String(termo ?? "").trim().toLowerCase().slice(0, 60);
  if (t.length < 2) return [];
  const padrao = `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const admin = createAdminClient();
  const vistos = new Map<string, string | null>();
  const { data: clientes } = await admin
    .from("customers")
    .select("name, email")
    .eq("tenant_id", u.tenantId)
    .or(`email.ilike.${padrao},name.ilike.${padrao}`)
    .limit(8);
  for (const c of clientes ?? []) if (c.email) vistos.set(c.email.toLowerCase(), c.name);
  const contas = (await contasVisiveis(u)).map((c) => c.id);
  if (contas.length && vistos.size < 8) {
    const { data: msgs } = await admin
      .from("email_messages")
      .select("from_email, from_name")
      .in("account_id", contas)
      .eq("direction", "inbound")
      .ilike("from_email", padrao)
      .order("created_at", { ascending: false })
      .limit(30);
    for (const m of msgs ?? []) {
      const e = String(m.from_email ?? "").toLowerCase();
      if (e && !vistos.has(e)) vistos.set(e, m.from_name);
    }
  }
  return Array.from(vistos.entries())
    .slice(0, 8)
    .map(([email, nome]) => ({ email, nome }));
}
