import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIAS, OG_BASE, categoriaPorSlug, postsDaCategoria } from "@/lib/blog";
import { ListaPosts, MenuBlog } from "@/components/blog/BlogUi";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Categoria do blog (24/12/2026). So as 4 categorias de src/lib/blog.ts;
// qualquer outro endereco /blog/<algo> da 404 (os antigos tem redirect 301).
export const dynamicParams = false;

export function generateStaticParams() {
  return CATEGORIAS.map((c) => ({ categoria: c.slug }));
}

export function generateMetadata({ params }: { params: { categoria: string } }): Metadata {
  const c = categoriaPorSlug(params.categoria);
  if (!c) return { title: "Categoria não encontrada — Nuvem de Papel" };
  const url = `/blog/${c.slug}`;
  return {
    title: `${c.nome} — Blog da Nuvem de Papel`,
    description: c.descricao,
    alternates: { canonical: url },
    openGraph: { ...OG_BASE, type: "website", url, title: `${c.nome} — Blog da Nuvem de Papel`, description: c.descricao },
  };
}

export default function CategoriaPage({ params }: { params: { categoria: string } }) {
  const c = categoriaPorSlug(params.categoria);
  if (!c) notFound();
  return (
    <PaginaHero video="blog" className="blog" titulo={c.nome} chamada={c.descricao}>
      <div className="blog-layout">
        <MenuBlog atual={c.slug} />
        <section className="blog-painel" aria-label={`Artigos de ${c.nome}`}>
          <ListaPosts posts={postsDaCategoria(c.slug)} />
        </section>
      </div>
    </PaginaHero>
  );
}
