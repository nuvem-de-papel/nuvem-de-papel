import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OG_BASE, POSTS, SITE_URL, categoriaPorSlug, postPorSlug, urlPost } from "@/lib/blog";
import { CorpoArtigo } from "@/components/blog/BlogUi";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Artigo do blog (24/12/2026): /blog/<categoria>/<slug>, com Open Graph,
// canonical e JSON-LD BlogPosting. Artigo fora da sua categoria da 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return POSTS.map((p) => ({ categoria: p.categoria, slug: p.slug }));
}

type Params = { params: { categoria: string; slug: string } };

export function generateMetadata({ params }: Params): Metadata {
  const p = postPorSlug(params.categoria, params.slug);
  if (!p) return { title: "Artigo não encontrado — Nuvem de Papel" };
  const url = urlPost(p);
  return {
    title: `${p.tituloSeo} — Nuvem de Papel`,
    description: p.descricao,
    alternates: { canonical: url },
    openGraph: {
      ...OG_BASE,
      type: "article",
      url,
      title: p.tituloSeo,
      description: p.descricao,
      publishedTime: p.data,
      section: categoriaPorSlug(p.categoria)?.nome,
    },
  };
}

export default function ArtigoPage({ params }: Params) {
  const p = postPorSlug(params.categoria, params.slug);
  if (!p) notFound();
  const cat = categoriaPorSlug(p.categoria);
  const url = `${SITE_URL}${urlPost(p)}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.tituloSeo,
    description: p.descricao,
    datePublished: p.data,
    dateModified: p.data,
    articleSection: cat?.nome,
    inLanguage: "pt-BR",
    url,
    mainEntityOfPage: url,
    author: { "@type": "Organization", name: "Nuvem de Papel", url: SITE_URL },
    publisher: {
      "@type": "Organization",
      name: "Nuvem de Papel",
      url: SITE_URL,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo/nuvem-de-papel.png` },
    },
  };
  return (
    <PaginaHero video="blog" className="blog blog-pagina-artigo">
      <script
        type="application/ld+json"
        // JSON.stringify com "<" escapado, para o texto nao fechar a tag script
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <nav className="blog-trilha" aria-label="Você está em">
        <Link href="/blog">Blog</Link> › <Link href={`/blog/${p.categoria}`}>{cat?.nome}</Link>
      </nav>
      <CorpoArtigo p={p} />
    </PaginaHero>
  );
}
