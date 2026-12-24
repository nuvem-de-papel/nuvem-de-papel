import type { Metadata } from "next";
import { OG_BASE, POSTS } from "@/lib/blog";
import { CartaoPost, FiltroCategorias } from "@/components/blog/BlogUi";

// Blog (24/12/2026): lista geral, filtro por categoria e destaque do mais recente.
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
  const [destaque, ...resto] = POSTS;
  return (
    <main className="guia-navegar blog">
      <h1>Blog da Nuvem de Papel</h1>
      <p>Ideias de organização e criatividade para deixar a rotina mais leve e colorida.</p>
      <FiltroCategorias />
      <ul className="blog-lista">
        {destaque && <CartaoPost p={destaque} destaque />}
        {resto.map((p) => (
          <CartaoPost key={p.slug} p={p} />
        ))}
      </ul>
    </main>
  );
}
