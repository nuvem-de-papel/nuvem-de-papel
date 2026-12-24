"use client";
// Menu lateral com abas (24/12/2026): Como navegar e Central de ajuda.
// Assunto novo entra como item novo no array da pagina. O endereco #id abre a aba
// certa, entao os links antigos (ex.: /ajuda#trocas) continuam funcionando.
// No celular o menu vira uma faixa no topo, que rola para o lado.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type Aba = { id: string; rotulo: string; conteudo: ReactNode };

export function AbasLaterais({
  titulo,
  abas,
  centro = false,
}: {
  titulo: string;
  abas: Aba[];
  centro?: boolean;
}) {
  const [atual, setAtual] = useState(abas[0]?.id ?? "");
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const ids = abas.map((a) => a.id).join("|");

  useEffect(() => {
    const validos = ids.split("|");
    const lerHash = () => {
      const h = decodeURIComponent(window.location.hash.slice(1));
      if (validos.includes(h)) setAtual(h);
    };
    lerHash();
    window.addEventListener("hashchange", lerHash);
    return () => window.removeEventListener("hashchange", lerHash);
  }, [ids]);

  // No celular o menu vira uma faixa com rolagem lateral: traz a aba aberta para a vista
  // (so rola a faixa, nunca a pagina).
  useEffect(() => {
    const b = botoes.current[ids.split("|").indexOf(atual)];
    const faixa = b?.parentElement;
    if (!b || !faixa || faixa.scrollWidth <= faixa.clientWidth) return;
    faixa.scrollLeft += b.getBoundingClientRect().left - faixa.getBoundingClientRect().left - 8;
  }, [atual, ids]);

  function abrir(id: string, focar = false) {
    setAtual(id);
    window.history.replaceState(null, "", `#${id}`);
    if (focar) botoes.current[abas.findIndex((a) => a.id === id)]?.focus();
  }

  function teclas(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const ultimo = abas.length - 1;
    const destino =
      e.key === "ArrowDown" || e.key === "ArrowRight" ? (i === ultimo ? 0 : i + 1)
      : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (i === 0 ? ultimo : i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? ultimo
      : -1;
    if (destino < 0) return;
    e.preventDefault();
    abrir(abas[destino].id, true);
  }

  return (
    <div className="abas-laterais">
      <nav className="abas-menu" aria-label={titulo}>
        <p className="abas-menu-titulo" aria-hidden="true">{titulo}</p>
        <div role="tablist" aria-orientation="vertical" aria-label={titulo}>
          {abas.map((a, i) => (
            <button
              key={a.id}
              ref={(el) => {
                botoes.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`aba-${a.id}`}
              aria-controls={a.id}
              aria-selected={a.id === atual}
              tabIndex={a.id === atual ? 0 : -1}
              onClick={() => abrir(a.id)}
              onKeyDown={(e) => teclas(e, i)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      </nav>
      <div className="abas-paineis">
        {abas.map((a) => (
          <section
            key={a.id}
            id={a.id}
            role="tabpanel"
            aria-labelledby={`aba-${a.id}`}
            hidden={a.id !== atual}
            className={centro ? "abas-painel abas-painel-centro" : "abas-painel"}
          >
            {a.conteudo}
          </section>
        ))}
      </div>
    </div>
  );
}
