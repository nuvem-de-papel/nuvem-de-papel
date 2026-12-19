import type { ReactNode } from "react";
import "./email.css";

// /email ocupa a janela inteira (19/12/2026, layout aprovado pelo Joaquim):
// cabeçalho e menu próprios, botão "Voltar ao painel". Sem o AdminShell.
export default function EmailLayout({ children }: { children: ReactNode }) {
  return children;
}
