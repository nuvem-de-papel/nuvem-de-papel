"use client";
// "Ver mais" do blog (24/12/2026). Os cartoes ja vem todos no HTML (o Google le os 12);
// o CSS esconde do 7o em diante ate a pessoa clicar. Depois do clique o foco vai para o
// 7o cartao, para quem usa teclado ou leitor de tela continuar de onde parou.
import { useRef, useState, type ReactNode } from "react";

const VISIVEIS = 6;

export function GradeVerMais({ total, children }: { total: number; children: ReactNode }) {
  const [aberta, setAberta] = useState(false);
  const lista = useRef<HTMLUListElement>(null);
  const restantes = total - VISIVEIS;

  function verMais() {
    setAberta(true);
    // espera o React mostrar os cartoes antes de mover o foco
    requestAnimationFrame(() => {
      lista.current?.querySelector<HTMLAnchorElement>(`li:nth-child(${VISIVEIS + 1}) h2 a`)?.focus();
    });
  }

  return (
    <>
      <ul ref={lista} className={aberta ? "blog-grade aberta" : "blog-grade"}>
        {children}
      </ul>
      {restantes > 0 && !aberta && (
        <button type="button" className="blog-ver-mais" onClick={verMais}>
          Ver mais ({restantes} {restantes === 1 ? "artigo" : "artigos"})
        </button>
      )}
    </>
  );
}
