/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // foto do cliente (ate 2 MB) e anexos do /email (ate 3 MB somados) sobem
  // por server action; a Vercel corta o pedido em 4,5 MB
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
