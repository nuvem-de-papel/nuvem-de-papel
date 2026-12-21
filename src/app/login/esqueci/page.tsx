import type { Metadata } from "next";
import { CamadasFundo } from "@/components/FundoRotativo";
import { EsqueciSenhaForm } from "@/components/login/SenhaForms";

export const metadata: Metadata = {
  title: "Esqueci minha senha — Nuvem de Papel",
  description: "Receber um link para criar uma nova senha.",
};

export default function EsqueciSenhaPage() {
  return (
    <div className="fundo-rotativo fundo-ate-rodape" style={{ minHeight: "calc(100vh - 110px)" }}>
      <CamadasFundo />
      <EsqueciSenhaForm />
    </div>
  );
}
