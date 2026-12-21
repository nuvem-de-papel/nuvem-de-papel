import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CadastroBasicoForm } from "@/components/checkout/CadastroBasicoForm";
import { CamadasFundo } from "@/components/FundoRotativo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Criar minha conta — Nuvem de Papel" };

// Criar conta sem compra (19/12/2026). Aberta pelo botao "Criar minha conta"
// do Esqueci a senha. Usa o mesmo cadastro do checkout (Auth + customers) e
// volta para /conta. Quem ja esta logado vai direto para a conta.
// 20/12/2026: fundo rotativo e cartao de vidro, iguais ao /login.
export default async function CriarContaPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/conta");
  return (
    <div className="fundo-rotativo fundo-ate-rodape" style={{ minHeight: "calc(100vh - 110px)" }}>
      <CamadasFundo />
      <CadastroBasicoForm origem="conta" />
    </div>
  );
}
