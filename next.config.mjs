/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // foto do cliente (ate 2 MB) sobe por server action; a Vercel corta o
  // pedido em 4,5 MB. Anexos do /email (ate 25 MB) sobem direto para o
  // Storage por link assinado, sem passar por aqui (19/12/2026).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
