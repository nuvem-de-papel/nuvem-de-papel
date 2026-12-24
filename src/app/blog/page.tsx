import type { Metadata } from "next";
import Link from "next/link";
import { POSTS, dataBr } from "@/lib/blog";

// Blog (23/12/2026): lista dos artigos de papelaria divertida.
export const metadata: Metadata = {
  title: "Blog — Nuvem de Papel",
  description: "Ideias de organização e criatividade com papelaria: planners, cadernos, adesivos e volta às aulas.",
};

export default function BlogPage() {
  return (
    <main className="guia-navegar blog">
      <h1>Blog da Nuvem de Papel</h1>
      <p>Ideias de organização e criatividade para deixar a rotina mais leve e colorida.</p>
      <ul className="blog-lista">
        {POSTS.map((p) => (
          <li key={p.slug} className="blog-card">
            <div className="blog-capa" aria-hidden="true">{p.icone}</div>
            <h2>
              <Link href={`/blog/${p.slug}`}>{p.titulo}</Link>
            </h2>
            <p className="blog-data">{dataBr(p.data)}</p>
            <p>{p.resumo}</p>
            <p>
              <Link href={`/blog/${p.slug}`}>Ler artigo</Link>
            </p>
          </li>
        ))}
      </ul>
    </main>
  );
}
