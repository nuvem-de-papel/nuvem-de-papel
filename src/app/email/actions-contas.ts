"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { UUID_RE, podeVerConta, usuarioEmail, type UsuarioEmail } from "@/lib/email-acesso";
import { cifrar, criptoConfigurada } from "@/lib/email-cripto";
import { testarGmail } from "@/lib/email-gmail";
import type { ResultadoAcao } from "./actions";

// Pastas, regras, contas e chaveamento de acesso do /email (19/12/2026).
// Mesma regra das outras ações: usuário gestor ativo + conta que ele vê.

const SEM_PERMISSAO: ResultadoAcao = { ok: false, erro: "Sem permissão para esta ação." };
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

async function auditar(u: UsuarioEmail, acao: string, entidade: string, id: string | null, depois: Record<string, unknown>) {
  await createAdminClient().from("audit_log").insert({
    tenant_id: u.tenantId,
    actor_user_id: u.id,
    action: acao,
    entity: entidade,
    entity_id: id,
    after: depois,
  });
}

function nomeLimpo(nome: string): string | null {
  const n = String(nome ?? "").replace(/\s+/g, " ").trim();
  return n.length >= 1 && n.length <= 60 ? n : null;
}

function erroBanco(e: { code?: string; message?: string } | null, duplicado: string): string {
  if (e?.code === "23505") return duplicado;
  if (e?.code === "23514") return e.message ?? "Operação não permitida.";
  return "Falha ao salvar. Tente de novo.";
}

async function pastaPermitida(u: UsuarioEmail, id: string) {
  if (!UUID_RE.test(id ?? "")) return null;
  const { data } = await createAdminClient()
    .from("email_folders")
    .select("id, tenant_id, account_id, parent_id, name")
    .eq("id", id)
    .maybeSingle();
  if (!data || data.tenant_id !== u.tenantId) return null;
  return (await podeVerConta(u, data.account_id)) ? data : null;
}

// ---------------------------------------------------------------- pastas

export async function criarPasta(contaId: string, nome: string, paiId?: string | null): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!UUID_RE.test(contaId ?? "") || !(await podeVerConta(u, contaId))) return SEM_PERMISSAO;
  const n = nomeLimpo(nome);
  if (!n) return { ok: false, erro: "O nome da pasta precisa ter de 1 a 60 letras." };
  if (paiId) {
    const pai = await pastaPermitida(u, paiId);
    if (!pai || pai.account_id !== contaId) return { ok: false, erro: "Pasta-mãe não encontrada nesta conta." };
  }
  const { data, error } = await createAdminClient()
    .from("email_folders")
    .insert({ tenant_id: u.tenantId, account_id: contaId, parent_id: paiId || null, name: n, created_by: u.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, erro: erroBanco(error, "Já existe uma pasta com esse nome aqui.") };
  revalidatePath("/email");
  return { ok: true, id: data.id };
}

export async function renomearPasta(id: string, nome: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!(await pastaPermitida(u, id))) return { ok: false, erro: "Pasta não encontrada." };
  const n = nomeLimpo(nome);
  if (!n) return { ok: false, erro: "O nome da pasta precisa ter de 1 a 60 letras." };
  const { error } = await createAdminClient()
    .from("email_folders")
    .update({ name: n, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, erro: erroBanco(error, "Já existe uma pasta com esse nome aqui.") };
  revalidatePath("/email");
  return { ok: true };
}

// novoPai = null leva a pasta para o primeiro nível da conta.
export async function moverPasta(id: string, novoPai: string | null): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const pasta = await pastaPermitida(u, id);
  if (!pasta) return { ok: false, erro: "Pasta não encontrada." };
  if (novoPai) {
    const pai = await pastaPermitida(u, novoPai);
    if (!pai || pai.account_id !== pasta.account_id) return { ok: false, erro: "Destino não encontrado nesta conta." };
  }
  const { error } = await createAdminClient()
    .from("email_folders")
    .update({ parent_id: novoPai || null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, erro: erroBanco(error, "Já existe uma pasta com esse nome no destino.") };
  revalidatePath("/email");
  return { ok: true };
}

// Apagar pasta: as mensagens voltam para a Entrada (gatilho da 0064); as
// subpastas e as regras dela saem junto.
export async function apagarPasta(id: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  const pasta = await pastaPermitida(u, id);
  if (!pasta) return { ok: false, erro: "Pasta não encontrada." };
  const { error } = await createAdminClient().from("email_folders").delete().eq("id", id);
  if (error) return { ok: false, erro: "Falha ao apagar a pasta." };
  await auditar(u, "email.pasta_apagada", "email_folders", id, { nome: pasta.name });
  revalidatePath("/email");
  return { ok: true };
}

// ---------------------------------------------------------------- regras

export type NovaRegra = {
  contaId: string;
  tipo: "remetente" | "dominio" | "assunto";
  padrao: string;
  acao: "pasta" | "spam";
  pastaId?: string | null;
  aplicarAgora?: boolean;
};

// Ex.: "todo e-mail de cliente@empresa.com vai para a pasta Cliente X".
// aplicarAgora também move o que já está na Entrada e combina com a regra.
export async function criarRegra(r: NovaRegra): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!UUID_RE.test(r?.contaId ?? "") || !(await podeVerConta(u, r.contaId))) return SEM_PERMISSAO;
  if (!["remetente", "dominio", "assunto"].includes(r.tipo)) return { ok: false, erro: "Tipo de regra inválido." };
  if (!["pasta", "spam"].includes(r.acao)) return { ok: false, erro: "Ação inválida." };
  let padrao = String(r.padrao ?? "").trim();
  if (r.tipo !== "assunto") padrao = padrao.toLowerCase().replace(/^@/, "");
  if (padrao.length < 1 || padrao.length > 200) return { ok: false, erro: "Informe o e-mail, o domínio ou o texto." };
  if (r.tipo === "remetente" && !EMAIL_RE.test(padrao)) return { ok: false, erro: "E-mail do remetente inválido." };
  if (r.tipo === "dominio" && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(padrao)) return { ok: false, erro: "Domínio inválido (ex.: empresa.com.br)." };
  let pastaId: string | null = null;
  if (r.acao === "pasta") {
    const pasta = r.pastaId ? await pastaPermitida(u, r.pastaId) : null;
    if (!pasta || pasta.account_id !== r.contaId) return { ok: false, erro: "Escolha uma pasta desta conta." };
    pastaId = pasta.id;
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("email_rules")
    .insert({
      tenant_id: u.tenantId,
      account_id: r.contaId,
      match_type: r.tipo,
      pattern: padrao,
      action: r.acao,
      folder_id: pastaId,
      created_by: u.id,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, erro: erroBanco(error, "Já existe uma regra igual nesta conta.") };

  let movidas = 0;
  if (r.aplicarAgora) {
    const { data: entrada } = await admin
      .from("email_messages")
      .select("id, from_email, subject")
      .eq("account_id", r.contaId)
      .eq("direction", "inbound")
      .eq("folder", "inbox")
      .limit(1000);
    const casa = (m: { from_email: string | null; subject: string | null }) => {
      const de = String(m.from_email ?? "").trim().toLowerCase();
      const dom = de.split("@")[1] ?? "";
      if (r.tipo === "remetente") return de === padrao;
      if (r.tipo === "dominio") return dom === padrao || dom.endsWith(`.${padrao}`);
      return String(m.subject ?? "").toLowerCase().includes(padrao.toLowerCase());
    };
    const ids = (entrada ?? []).filter(casa).map((m) => m.id);
    if (ids.length) {
      const patch = r.acao === "spam" ? { folder: "spam", folder_id: null } : { folder: "custom", folder_id: pastaId };
      const { error: e2 } = await admin.from("email_messages").update(patch).in("id", ids);
      if (!e2) movidas = ids.length;
    }
  }
  await auditar(u, "email.regra_criada", "email_rules", data.id, { tipo: r.tipo, acao: r.acao });
  revalidatePath("/email");
  return { ok: true, id: data.id, aviso: movidas ? `${movidas} mensagem(ns) já movida(s).` : undefined };
}

export async function apagarRegra(id: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!UUID_RE.test(id ?? "")) return { ok: false, erro: "Regra não encontrada." };
  const admin = createAdminClient();
  const { data } = await admin.from("email_rules").select("id, tenant_id, account_id").eq("id", id).maybeSingle();
  if (!data || data.tenant_id !== u.tenantId || !(await podeVerConta(u, data.account_id))) {
    return { ok: false, erro: "Regra não encontrada." };
  }
  await admin.from("email_rules").delete().eq("id", id);
  revalidatePath("/email");
  return { ok: true };
}

// ---------------------------------------------------------------- contas

// Gmail: endereço + senha de app (16 letras, com verificação em 2 etapas).
// A senha é testada no Google antes de gravar, e fica cifrada (AES-256-GCM).
export async function conectarGmail(endereco: string, senhaApp: string, nome?: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!criptoConfigurada()) return { ok: false, erro: "Falta configurar a chave EMAIL_CRED_KEY no servidor." };
  const email = String(endereco ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, erro: "E-mail inválido." };
  const senha = String(senhaApp ?? "").replace(/\s+/g, "");
  if (senha.length < 8 || senha.length > 64) return { ok: false, erro: "Cole a senha de app de 16 letras do Google." };
  const teste = await testarGmail({ usuario: email, senha });
  if (!teste.ok) return { ok: false, erro: teste.erro };

  const admin = createAdminClient();
  const { data: contas } = await admin
    .from("email_accounts")
    .select("id, owner_user_id, kind, address")
    .eq("tenant_id", u.tenantId);
  const existente = (contas ?? []).find((c) => c.address.toLowerCase() === email);
  const credenciais = cifrar({ usuario: email, senha });
  let id: string;
  if (existente) {
    if (existente.kind !== "gmail" || (existente.owner_user_id !== u.id && !u.master)) {
      return { ok: false, erro: "Este endereço já está cadastrado por outra pessoa." };
    }
    await admin
      .from("email_accounts")
      .update({ credentials_enc: credenciais, active: true, last_error: null, updated_at: new Date().toISOString() })
      .eq("id", existente.id);
    id = existente.id;
  } else {
    const { data, error } = await admin
      .from("email_accounts")
      .insert({
        tenant_id: u.tenantId,
        kind: "gmail",
        address: email,
        display_name: String(nome ?? "").trim().slice(0, 80) || null,
        owner_user_id: u.id,
        credentials_enc: credenciais,
      })
      .select("id")
      .single();
    if (error || !data) return { ok: false, erro: "Falha ao gravar a conta." };
    id = data.id;
  }
  await auditar(u, "email.conta_conectada", "email_accounts", id, { kind: "gmail", address: email });
  revalidatePath("/email");
  return { ok: true, id, aviso: "Conta Gmail conectada. As mensagens chegam em até 5 minutos." };
}

// Desconectar: apaga a credencial e esconde a conta. As mensagens ficam.
export async function desconectarConta(id: string): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u) return SEM_PERMISSAO;
  if (!UUID_RE.test(id ?? "")) return { ok: false, erro: "Conta não encontrada." };
  const admin = createAdminClient();
  const { data } = await admin.from("email_accounts").select("id, tenant_id, kind, owner_user_id, address").eq("id", id).maybeSingle();
  if (!data || data.tenant_id !== u.tenantId) return { ok: false, erro: "Conta não encontrada." };
  if (data.kind === "empresa") return { ok: false, erro: "A conta da loja não pode ser desconectada." };
  if (data.owner_user_id !== u.id && !u.master) return SEM_PERMISSAO;
  await admin
    .from("email_accounts")
    .update({ credentials_enc: null, active: false, sync_state: {}, updated_at: new Date().toISOString() })
    .eq("id", id);
  await auditar(u, "email.conta_desconectada", "email_accounts", id, { address: data.address });
  revalidatePath("/email");
  return { ok: true };
}

// ------------------------------------------------- chaveamento (master)

export async function liberarAcesso(contaId: string, usuarioId: string, liberar: boolean): Promise<ResultadoAcao> {
  const u = await usuarioEmail();
  if (!u?.master) return { ok: false, erro: "Só o master libera acesso a contas." };
  if (!UUID_RE.test(contaId ?? "") || !UUID_RE.test(usuarioId ?? "")) return { ok: false, erro: "Dados inválidos." };
  const admin = createAdminClient();
  const { data: conta } = await admin.from("email_accounts").select("id, tenant_id, owner_user_id, address").eq("id", contaId).maybeSingle();
  if (!conta || conta.tenant_id !== u.tenantId) return { ok: false, erro: "Conta não encontrada." };
  const { data: alvo } = await admin.from("profiles").select("id, tenant_id, role, status").eq("id", usuarioId).maybeSingle();
  if (!alvo || alvo.tenant_id !== u.tenantId || alvo.status !== "ativo" || !PAPEIS_GESTAO.includes(alvo.role)) {
    return { ok: false, erro: "Usuário não encontrado ou sem acesso ao painel." };
  }
  if (conta.owner_user_id === usuarioId) return { ok: false, erro: "Esta pessoa já é a dona da conta." };
  if (liberar) {
    const { error } = await admin
      .from("email_account_access")
      .upsert({ account_id: contaId, user_id: usuarioId, granted_by: u.id }, { onConflict: "account_id,user_id" });
    if (error) return { ok: false, erro: "Falha ao liberar." };
  } else {
    await admin.from("email_account_access").delete().eq("account_id", contaId).eq("user_id", usuarioId);
  }
  await auditar(u, liberar ? "email.acesso_liberado" : "email.acesso_retirado", "email_accounts", contaId, {
    usuario: usuarioId,
    conta: conta.address,
  });
  revalidatePath("/email");
  return { ok: true };
}
