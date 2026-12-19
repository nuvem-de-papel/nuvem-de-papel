"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { enviarEmail, type AnexoEnvio } from "@/lib/email";
import { validarAnexos } from "@/lib/email-anexos";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";

// Server actions da caixa de e-mail (F6.5). Toda escrita revalida o perfil
// (fail-closed, mesma fórmula do console de usuários) e usa service_role.

export type ResultadoAcao = { ok: true; aviso?: string } | { ok: false; erro: string };

async function gestorAtual(): Promise<{ id: string; role: string } | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || data.status !== "ativo" || !PAPEIS_GESTAO.includes(data.role)) return null;
  return { id: user.id, role: data.role };
}

function erroEnvio(motivo?: string): string {
  if (motivo === "resend_ausente") return "E-mail não configurado (RESEND_API_KEY ausente).";
  if (motivo === "destinatario_invalido") return "Destinatário inválido.";
  if (motivo === "fila_falhou") return "Falha ao registrar na caixa.";
  return `Falha ao enviar${motivo ? `: ${motivo}` : ""}.`;
}

function texto(fd: FormData, campo: string): string {
  const v = fd.get(campo);
  return typeof v === "string" ? v.trim() : "";
}

// Anexos chegam como File no FormData (18/12/2026). Mesmas regras da tela
// (src/lib/email-anexos.ts), conferidas de novo aqui no servidor.
async function lerAnexos(
  fd: FormData
): Promise<{ ok: true; anexos: AnexoEnvio[] } | { ok: false; erro: string }> {
  const arquivos = fd.getAll("anexos").filter((v): v is File => typeof v !== "string");
  // O nome vem também como texto (anexoNome, mesma ordem): o multipart do
  // Next lê o nome do File como latin1 e estraga acentos ("ção" → "Ã§Ã£o").
  const nomesTexto = fd.getAll("anexoNome").filter((v): v is string => typeof v === "string");
  const nomes = arquivos.map((f, i) =>
    ((nomesTexto.length === arquivos.length ? nomesTexto[i] : f.name).split(/[\\/]/).pop() || "anexo").slice(0, 150)
  );
  const erro = validarAnexos(arquivos.map((f, i) => ({ nome: nomes[i], tamanho: f.size })));
  if (erro) return { ok: false, erro };
  const anexos: AnexoEnvio[] = [];
  for (const [i, f] of arquivos.entries()) {
    anexos.push({
      filename: nomes[i],
      contentType: f.type || null,
      dados: Buffer.from(await f.arrayBuffer()),
    });
  }
  return { ok: true, anexos };
}

// Campos: destinatario, assunto, html e anexos (0 a 5 arquivos).
export async function enviarManual(fd: FormData): Promise<ResultadoAcao> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  const destinatario = texto(fd, "destinatario");
  const assunto = texto(fd, "assunto");
  const html = texto(fd, "html");
  if (!destinatario || !assunto) return { ok: false, erro: "Informe destinatário e assunto." };
  if (html.length > 500000) return { ok: false, erro: "Mensagem muito grande." };
  const lidos = await lerAnexos(fd);
  if (!lidos.ok) return { ok: false, erro: lidos.erro };

  const r = await enviarEmail(destinatario, assunto, html, {
    fonte: "manual",
    actorUserId: gestor.id,
    anexos: lidos.anexos,
  });
  if (!r.ok) return { ok: false, erro: erroEnvio(r.motivo) };

  revalidatePath("/email");
  return { ok: true };
}

// Campos: originalId, html e anexos (0 a 5 arquivos).
export async function responder(fd: FormData): Promise<ResultadoAcao> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  const originalId = texto(fd, "originalId");
  const html = texto(fd, "html");
  if (!html) return { ok: false, erro: "Escreva a resposta." };
  if (html.length > 500000) return { ok: false, erro: "Mensagem muito grande." };
  const lidos = await lerAnexos(fd);
  if (!lidos.ok) return { ok: false, erro: lidos.erro };

  const admin = createAdminClient();
  const { data: original } = await admin
    .from("email_messages")
    .select("id, from_email, subject, external_message_id, thread_id")
    .eq("id", originalId)
    .eq("direction", "inbound")
    .maybeSingle();
  if (!original) return { ok: false, erro: "Mensagem não encontrada." };

  const assunto = /^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`;
  const r = await enviarEmail(original.from_email, assunto, html, {
    fonte: "manual",
    actorUserId: gestor.id,
    threadId: original.thread_id || original.external_message_id || original.id,
    inReplyTo: original.external_message_id,
    relatedEntity: "email_messages",
    relatedId: original.id,
    anexos: lidos.anexos,
  });
  if (!r.ok) return { ok: false, erro: erroEnvio(r.motivo) };

  revalidatePath("/email");
  return { ok: true };
}

export async function marcarLido(id: string): Promise<ResultadoAcao> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return { ok: false, erro: "Mensagem inválida." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("email_messages")
    .update({ read_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("direction", "inbound")
    .is("read_at", null);
  if (error) return { ok: false, erro: `Falha ao marcar: ${error.message}` };
  revalidatePath("/email");
  return { ok: true };
}

export async function baixarAnexo(
  id: string,
  storagePath: string
): Promise<{ ok: boolean; url?: string; erro?: string }> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  const admin = createAdminClient();
  const { data: msg } = await admin
    .from("email_messages")
    .select("attachments")
    .eq("id", id)
    .maybeSingle();
  const lista = (msg?.attachments ?? []) as { storage_path?: string }[];
  if (!lista.some((a) => a.storage_path === storagePath)) {
    return { ok: false, erro: "Anexo não encontrado." };
  }

  const { data: signed, error } = await admin.storage
    .from("email-attachments")
    .createSignedUrl(storagePath, 3600);
  if (error || !signed) return { ok: false, erro: "Falha ao gerar o link." };
  return { ok: true, url: signed.signedUrl };
}

// "Baixar todos" (18/12/2026): links assinados de todos os anexos guardados
// da mensagem. O .zip é montado no navegador (src/lib/zip.ts): assim o
// arquivo não passa pela função da Vercel, que corta respostas em 4,5 MB.
export async function linksDosAnexos(
  id: string
): Promise<{ ok: true; arquivos: { nome: string; url: string }[] } | { ok: false; erro: string }> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return { ok: false, erro: "Mensagem inválida." };

  const admin = createAdminClient();
  const { data: msg } = await admin
    .from("email_messages")
    .select("attachments")
    .eq("id", id)
    .maybeSingle();
  const lista = ((msg?.attachments ?? []) as { filename?: string; storage_path?: string }[]).filter(
    (a) => !!a.storage_path
  );
  if (lista.length === 0) return { ok: false, erro: "Mensagem sem anexos guardados." };

  const arquivos: { nome: string; url: string }[] = [];
  for (const [i, a] of lista.entries()) {
    const { data: signed, error } = await admin.storage
      .from("email-attachments")
      .createSignedUrl(a.storage_path as string, 600);
    if (error || !signed) return { ok: false, erro: "Falha ao gerar os links dos anexos." };
    arquivos.push({ nome: a.filename || `anexo-${i + 1}`, url: signed.signedUrl });
  }
  return { ok: true, arquivos };
}

// "Apagar" (18/12/2026): só mensagem recebida (aba Entrada). Apaga a linha e
// os anexos guardados no bucket. A cópia na caixa da Hostinger continua: o
// encaminhamento manda cópia e nada aqui mexe nela. As respostas enviadas
// ficam na aba Enviados. Fica registro em audit_log (email.apagado).
export async function apagarMensagem(id: string): Promise<ResultadoAcao> {
  const gestor = await gestorAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return { ok: false, erro: "Mensagem inválida." };

  const admin = createAdminClient();
  const { data: msg } = await admin
    .from("email_messages")
    .select("id, direction, from_email, subject, created_at, attachments")
    .eq("id", id)
    .maybeSingle();
  if (!msg) return { ok: false, erro: "Mensagem não encontrada." };
  if (msg.direction !== "inbound") {
    return { ok: false, erro: "Só mensagens recebidas podem ser apagadas." };
  }

  // anexos primeiro: se o Storage falhar, nada é apagado (sem arquivo órfão)
  const caminhos = ((msg.attachments ?? []) as { storage_path?: string }[])
    .map((a) => a.storage_path)
    .filter((c): c is string => !!c);
  if (caminhos.length > 0) {
    const { error: erroArq } = await admin.storage.from("email-attachments").remove(caminhos);
    if (erroArq) return { ok: false, erro: `Falha ao apagar os anexos: ${erroArq.message}` };
  }

  const { error } = await admin
    .from("email_messages")
    .delete()
    .eq("id", id)
    .eq("direction", "inbound");
  if (error) return { ok: false, erro: `Falha ao apagar: ${error.message}` };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: gestor.id,
    action: "email.apagado",
    entity: "email_messages",
    entity_id: msg.id,
    before: {
      from_email: msg.from_email,
      subject: msg.subject,
      created_at: msg.created_at,
      anexos: caminhos.length,
    },
  });

  revalidatePath("/email");
  return { ok: true };
}
