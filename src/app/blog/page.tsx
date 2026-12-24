import type { Metadata } from "next";
import { OG_BASE, POSTS } from "@/lib/blog";
import { ListaPosts, MenuBlog } from "@/components/blog/BlogUi";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Blog (24/12/2026, v2): video de fundo, menu lateral (Todos por ultimo) e os 6 mais
// recentes; o "Ver mais" mostra o resto.
export const metadata: Metadata = {
  title: "Blog — Nuvem de Papel",
  description: "Organização, estudos, materiais e presentes: ideias de papelaria criativa para deixar a rotina mais leve.",
  alternates: { canonical: "/blog" },
  openGraph: {
    ...OG_BASE,
    type: "website",
    url: "/blog",
    title: "Blog da Nuvem de Papel",
    description: "Ideias de papelaria criativa para deixar a rotina mais leve e colorida.",
  },
};

export default function BlogPage() {
  return (
    <PaginaHero
      video="blog"
      className="blog"
      titulo="Blog da Nuvem de Papel"
      chamada="Ideias de organização e criatividade para deixar a rotina mais leve e colorida."
    >
      <div className="blog-layout">
        <MenuBlog />
        <section className="blog-painel" aria-label="Todos os artigos">
          <ListaPosts posts={POSTS} />
        </section>
      </div>
    </PaginaHero>
  );
}
