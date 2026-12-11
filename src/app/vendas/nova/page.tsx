import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { ConsoleVendaManual } from "@/components/vendas/ConsoleVendaManual";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Nova venda — Nuvem de Papel",
  description: "Venda de telefone/balcão: PF/PJ, todas as formas de pagamento, entrega ou retirada.",
};

// 24/11/2026: a tela nao carrega mais o catalogo nem a lista de clientes.
// Produto e cliente vem sob demanda (src/app/vendas/nova/actions.ts).
export default async function NovaVendaPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/vendas/nova");

  const admin = createAdminClient();
  const { data: meu } = await admin
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!meu || meu.status !== "ativo" || !PAPEIS_GESTAO.includes(meu.role)) {
    redirect("/crm");
  }

  return <ConsoleVendaManual />;
}
