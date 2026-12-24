import type { MetadataRoute } from "next";
import { CATEGORIAS, POSTS, SITE_URL, urlPost } from "@/lib/blog";

// Sitemap (24/12/2026): paginas publicas da loja e o blog inteiro.
// Endereco sempre o de PRODUCAO; no Preview a Vercel ja manda noindex.
export default function sitemap(): MetadataRoute.Sitemap {
  const maisNovo = POSTS[0]?.data;
  const fixas: MetadataRoute.Sitemap = ["/", "/produtos", "/sobre", "/ajuda", "/como-navegar", "/contato", "/trabalhe-conosco", "/clube", "/seja-revenda"].map(
    (path) => ({ url: `${SITE_URL}${path}`, changeFrequency: "weekly", priority: path === "/" ? 1 : 0.7 }),
  );
  const blog: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/blog`, lastModified: maisNovo, changeFrequency: "weekly", priority: 0.8 },
    ...CATEGORIAS.map((c) => ({
      url: `${SITE_URL}/blog/${c.slug}`,
      lastModified: POSTS.find((p) => p.categoria === c.slug)?.data,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
    ...POSTS.map((p) => ({ url: `${SITE_URL}${urlPost(p)}`, lastModified: p.data, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
  return [...fixas, ...blog];
}
