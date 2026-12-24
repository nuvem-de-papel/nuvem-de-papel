/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // foto do cliente (ate 2 MB) sobe por server action; a Vercel corta o
  // pedido em 4,5 MB. Anexos do /email (ate 25 MB) sobem direto para o
  // Storage por link assinado, sem passar por aqui (19/12/2026).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Blog por categorias (24/12/2026): os 3 artigos de 23/12 sairam; cada
  // endereco antigo /blog/<slug> vai, com 301, para o artigo mais proximo.
  async redirects() {
    const antigos = [
      ["organizar-a-semana-com-planner", "/blog/organizacao-e-estudos/como-montar-planner-semanal"],
      ["volta-as-aulas-sem-estresse", "/blog/presentes-e-inspiracao/checklist-volta-as-aulas-e-escritorio"],
      // sem artigo novo equivalente (personalizar caderno): vai para a lista, decisao do Joaquim 24/12
      ["caderno-com-a-sua-cara", "/blog"],
    ];
    return antigos.map(([slug, destino]) => ({ source: `/blog/${slug}`, destination: destino, statusCode: 301 }));
  },
};

export default nextConfig;
