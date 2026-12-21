import type { Metadata } from "next";
import { CamadasFundo } from "@/components/FundoRotativo";
import { NovaSenhaForm } from "@/components/login/SenhaForms";

export const metadata: Metadata = {
  title: "Nova senha — Nuvem de Papel",
  description: "Criar uma nova senha para a sua conta.",
};

export default function NovaSenhaPage() {
  return (
    <div className="fundo-rotativo fundo-ate-rodape" style={{ minHeight: "calc(100vh - 110px)" }}>
      <CamadasFundo />
      <NovaSenhaForm />
    </div>
  );
}
