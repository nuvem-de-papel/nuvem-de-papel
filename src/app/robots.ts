import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/blog";

// robots.txt (24/12/2026): a loja e o blog abertos; areas de login, painel,
// pedido e API fora da busca.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/", "/auth/", "/login", "/conta", "/carrinho", "/checkout", "/orcamento", "/sair/", "/avaliar/",
        "/crm", "/configuracoes", "/logistica", "/pdv", "/financeiro", "/compras", "/vendas", "/email", "/portal",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
