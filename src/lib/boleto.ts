import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";

// Regra do Joaquim (23/12/2026): boleto so para pessoa juridica cadastrada,
// isto e, login vinculado (corporate_buyers.ativo) a uma empresa ATIVA do
// /corporativo. Pessoa fisica paga com Pix ou cartao; a pessoa juridica tem as
// modalidades de cobranca informadas no orcamento/pedido.
// Fail-closed: qualquer erro de leitura = sem boleto.
export async function podeBoleto(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("corporate_buyers")
      .select("ativo, account:corporate_accounts!inner(status)")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("auth_user_id", userId)
      .eq("ativo", true)
      .eq("account.status", "ativa")
      .limit(1);
    if (error) {
      console.warn("podeBoleto: leitura falhou", error.code);
      return false;
    }
    return (data ?? []).length > 0;
  } catch {
    return false;
  }
}
