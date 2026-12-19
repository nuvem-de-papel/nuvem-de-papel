"use client";

import { useEffect, useRef, useState } from "react";
import { sugestoesEndereco } from "@/app/email/actions";

// Campo Para/Cc/Cco: cada endereço vira uma etiqueta. Enter, vírgula,
// ponto e vírgula ou sair do campo confirmam. Sugestões: clientes da loja
// e quem já mandou e-mail (setas + Enter escolhem).

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export function CampoDestinos({
  rotulo,
  valores,
  aoMudar,
  autoFocus,
}: {
  rotulo: string;
  valores: string[];
  aoMudar: (v: string[]) => void;
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState("");
  const [sug, setSug] = useState<{ nome: string | null; email: string }[]>([]);
  const [sel, setSel] = useState(0);
  const [erro, setErro] = useState("");
  const pedido = useRef(0);
  const id = `npm-dest-${rotulo.toLowerCase()}`;

  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2) {
      setSug([]);
      return;
    }
    const n = ++pedido.current;
    const tm = setTimeout(async () => {
      const r = await sugestoesEndereco(t);
      if (n === pedido.current) {
        setSug(r.filter((s) => !valores.includes(s.email)));
        setSel(0);
      }
    }, 250);
    return () => clearTimeout(tm);
  }, [texto, valores]);

  function adicionar(bruto: string) {
    const novos = bruto
      .split(/[,;\s]+/)
      .map((e) => e.trim().replace(/^<|>$/g, "").toLowerCase())
      .filter(Boolean);
    if (!novos.length) return;
    const ruins = novos.filter((e) => !EMAIL_RE.test(e));
    if (ruins.length) {
      setErro(`Endereço inválido: ${ruins[0]}`);
      return;
    }
    setErro("");
    aoMudar(Array.from(new Set([...valores, ...novos])));
    setTexto("");
    setSug([]);
  }

  return (
    <div className="npm-compor-linha">
      <label htmlFor={id}>{rotulo}</label>
      <div className="npm-destinos">
        {valores.map((v) => (
          <span key={v} className="npm-destino">
            {v}
            <button type="button" aria-label={`Tirar ${v}`} onClick={() => aoMudar(valores.filter((x) => x !== v))}>
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          autoComplete="off"
          autoFocus={autoFocus}
          value={texto}
          aria-invalid={!!erro}
          aria-describedby={erro ? `${id}-erro` : undefined}
          role="combobox"
          aria-expanded={sug.length > 0}
          aria-controls={`${id}-lista`}
          onChange={(e) => {
            setErro("");
            const v = e.target.value;
            if (/[,;]$/.test(v)) adicionar(v.slice(0, -1));
            else setTexto(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && sug.length) {
              e.preventDefault();
              setSel((s) => (s + 1) % sug.length);
            } else if (e.key === "ArrowUp" && sug.length) {
              e.preventDefault();
              setSel((s) => (s - 1 + sug.length) % sug.length);
            } else if (e.key === "Enter" || e.key === "Tab") {
              if (sug.length) {
                e.preventDefault();
                adicionar(sug[sel].email);
              } else if (texto.trim()) {
                e.preventDefault();
                adicionar(texto);
              }
            } else if (e.key === "Escape") {
              setSug([]);
            } else if (e.key === "Backspace" && !texto && valores.length) {
              aoMudar(valores.slice(0, -1));
            }
          }}
          onBlur={() => setTimeout(() => texto.trim() && adicionar(texto), 150)}
          onPaste={(e) => {
            const t = e.clipboardData.getData("text");
            if (/[,;\s]/.test(t.trim())) {
              e.preventDefault();
              adicionar(t);
            }
          }}
        />
      </div>
      {sug.length > 0 && (
        <ul className="npm-sugestoes" id={`${id}-lista`} role="listbox" aria-label={`Sugestões para ${rotulo}`}>
          {sug.map((s, i) => (
            <li
              key={s.email}
              role="option"
              aria-selected={i === sel}
              onMouseDown={(e) => {
                e.preventDefault();
                adicionar(s.email);
              }}
            >
              {s.nome ? `${s.nome} <${s.email}>` : s.email}
            </li>
          ))}
        </ul>
      )}
      {erro && (
        <span id={`${id}-erro`} role="alert" style={{ color: "#b42318", fontSize: 12 }}>
          {erro}
        </span>
      )}
    </div>
  );
}
