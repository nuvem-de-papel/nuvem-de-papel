"use client";

// "Navegue por Categoria" - fileira circular da home (titulo script rosa +
// descricao). 18/11/2026 (0057): passou dos 7 setores fixos para os GRUPOS
// do banco que tem produto na vitrine; o circulo mostra o icone de linha
// fina do grupo, na cor do grupo (as fotos Pexels eram placeholders
// emprestados de outros setores). Clicar leva para /produtos#<slug>.
// 11/12/2026 (pedido do Joaquim): uma linha só, dentro das margens da
// seção. Coube tudo: fica centralizada, sem setas. Passou da largura: vira
// carrossel na mesma linha, com setas (nunca quebra para a linha de baixo).
import { useEffect, useRef, useState } from "react";
import { IconeGrupo } from "@/components/catalogo/IconeGrupo";
import type { GrupoSetor } from "@/lib/categoriasProdutos";

// só o que o círculo usa: os produtos do grupo não vão para o navegador
type GrupoCirculo = Pick<GrupoSetor, "slug" | "title" | "icone" | "cor">;

export function CategoryShowcase({ grupos }: { grupos: GrupoCirculo[] }) {
  const trilhoRef = useRef<HTMLDivElement | null>(null);
  const [podeVoltar, setPodeVoltar] = useState(false);
  const [podeAvancar, setPodeAvancar] = useState(false);

  useEffect(() => {
    const el = trilhoRef.current;
    if (!el) return;
    const medir = () => {
      setPodeVoltar(el.scrollLeft > 8);
      setPodeAvancar(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
    };
    medir();
    el.addEventListener("scroll", medir, { passive: true });
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => {
      el.removeEventListener("scroll", medir);
      obs.disconnect();
    };
  }, [grupos.length]);

  function rolar(direcao: 1 | -1) {
    const el = trilhoRef.current;
    if (!el) return;
    el.scrollBy({ left: direcao * Math.max(el.clientWidth * 0.8, 160), behavior: "smooth" });
  }

  if (grupos.length === 0) return null;
  const total = String(grupos.length).padStart(2, "0");
  return (
    <section className="tech-band" style={{ maxWidth: 1240, margin: "0 auto", padding: "32px 32px 72px" }}>
      <div style={{ textAlign: "center", marginBottom: 40 }}>
        <div className="tech-label" style={{ justifyContent: "center" }}>
          Navegue por categoria · {total} {grupos.length === 1 ? "grupo" : "grupos"}
        </div>
        <div
          aria-hidden="true"
          style={{ width: 64, height: 3, background: "var(--cta)", opacity: 0.6, margin: "0 auto", borderRadius: 2 }}
        />
      </div>

      <div className="category-showcase-carrossel">
        {podeVoltar && (
          <button
            type="button"
            aria-label="Categorias anteriores"
            className="carousel-arrow carousel-arrow-left"
            onClick={() => rolar(-1)}
          >
            ‹
          </button>
        )}
        <div ref={trilhoRef} className="category-showcase-grid">
          {grupos.map((g) => (
            <a key={g.slug} href={`/produtos#${g.slug}`} className="category-showcase-item">
              <div className="category-showcase-photo category-showcase-icone" style={{ background: `${g.cor}33` }}>
                <IconeGrupo icone={g.icone} tamanho={56} />
              </div>
              <h3>{g.title}</h3>
            </a>
          ))}
        </div>
        {podeAvancar && (
          <button
            type="button"
            aria-label="Próximas categorias"
            className="carousel-arrow carousel-arrow-right"
            onClick={() => rolar(1)}
          >
            ›
          </button>
        )}
      </div>
    </section>
  );
}
