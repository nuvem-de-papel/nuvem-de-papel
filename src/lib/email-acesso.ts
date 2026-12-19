// Quem pode ver qual caixa de e-mail (19/12/2026, decisão D do Joaquim):
//  - master vê todas as contas do tenant;
//  - gerente vê as contas dele (owner_user_id) e as que o master liberou
//    na "chave" (email_account_access);
//  - ninguém mais abre o /email.
// As server actions usam service_role (passa por cima da RLS), então TODA
// ação confere aqui a conta da mensagem/pasta/regra antes de mexer.
// Mesma regra da função email_pode_ver_conta (0064), usada pela RLS.

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAPEIS_GESTAO } from "@/lib/rbac";

export type UsuarioEmail = {
  id: string;
  role: string;
  tenantId: string;
  email: string | null;
  nome: string | null;
  master: boolean;
};

export type ContaEmail = {
  id: string;
  kind: "empresa" | "gmail" | "outlook";
  address: string;
  display_name: string | null;
  owner_user_id: string | null;
  active: boolean;
  last_sync_at: string | null;
  last_error: string | null;
  conectada: boolean;
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function usuarioEmail(): Promise<UsuarioEmail | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("role, status, tenant_id, email, full_name")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || data.status !== "ativo" || !PAPEIS_GESTAO.includes(data.role)) return null;
  return {
    id: user.id,
    role: data.role,
    tenantId: data.tenant_id,
    email: data.email ?? null,
    nome: data.full_name ?? null,
    master: data.role === "master",
  };
}

// Contas que o usuário pode abrir, na ordem: empresa, as dele, as liberadas.
export async function contasVisiveis(u: UsuarioEmail): Promise<ContaEmail[]> {
  const admin = createAdminClient();
  const { data: todas } = await admin
    .from("email_accounts")
    .select("id, kind, address, display_name, owner_user_id, active, last_sync_at, last_error, credentials_enc")
    .eq("tenant_id", u.tenantId)
    .order("created_at", { ascending: true });
  let lista = todas ?? [];
  if (!u.master) {
    const { data: chaves } = await admin
      .from("email_account_access")
      .select("account_id")
      .eq("user_id", u.id);
    const liberadas = new Set((chaves ?? []).map((c) => c.account_id));
    lista = lista.filter((c) => c.owner_user_id === u.id || liberadas.has(c.id));
  }
  const peso = (c: { kind: string; owner_user_id: string | null }) =>
    c.kind === "empresa" ? 0 : c.owner_user_id === u.id ? 1 : 2;
  return lista
    .map((c) => ({
      id: c.id,
      kind: c.kind,
      address: c.address,
      display_name: c.display_name,
      owner_user_id: c.owner_user_id,
      active: c.active,
      last_sync_at: c.last_sync_at,
      last_error: c.last_error,
      conectada: c.kind === "empresa" || !!c.credentials_enc,
    }))
    .sort((a, b) => peso(a) - peso(b));
}

export async function podeVerConta(u: UsuarioEmail, contaId: string): Promise<boolean> {
  if (!UUID_RE.test(contaId ?? "")) return false;
  const contas = await contasVisiveis(u);
  return contas.some((c) => c.id === contaId);
}

// Confere a mensagem e devolve a linha (com as colunas pedidas) só se o
// usuário pode ver a conta dela.
export async function mensagemPermitida<T extends Record<string, unknown>>(
  u: UsuarioEmail,
  id: string,
  colunas: string
): Promise<(T & { account_id: string }) | null> {
  if (!UUID_RE.test(id ?? "")) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("email_messages")
    .select(`account_id, tenant_id, ${colunas}`)
    .eq("id", id)
    .maybeSingle();
  const linha = data as unknown as (T & { account_id: string; tenant_id: string }) | null;
  if (!linha || linha.tenant_id !== u.tenantId) return null;
  if (!(await podeVerConta(u, linha.account_id))) return null;
  return linha;
}
