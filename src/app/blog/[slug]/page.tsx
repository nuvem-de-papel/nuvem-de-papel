import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { POSTS, dataBr, postPorSlug } from "@/lib/blog";

// Artigo do blog (23/12/2026). Paginas geradas no build, uma por artigo.
export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const p = postPorSlug(params.slug);
  if (!p) return { title: "Artigo não encontrado — Nuvem de Papel" };
  return { title: `${p.titulo} — Nuvem de Papel`, description: p.resumo };
}

export default function ArtigoPage({ params }: { params: { slug: string } }) {
  const p = postPorSlug(params.slug);
  if (!p) notFound();
  return (
    <main className="guia-navegar blog">
      <p>
        <Link href="/blog">← Voltar ao blog</Link>
      </p>
      <article>
        <div className="blog-capa" aria-hidden="true">{p.icone}</div>
        <h1>{p.titulo}</h1>
        <p className="blog-data">{dataBr(p.data)}</p>
        {p.blocos.map((b, i) => (
          <section key={i}>
            {b.titulo && <h2>{b.titulo}</h2>}
            {b.paragrafos.map((t) => (
              <p key={t}>{t}</p>
            ))}
          </section>
        ))}
        <p className="blog-cta">
          <Link href={p.link.href}>{p.link.texto}</Link>
        </p>
      </article>
    </main>
  );
}
