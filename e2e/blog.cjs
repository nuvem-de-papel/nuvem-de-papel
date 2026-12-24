/* E2E Blog por categorias (24/12/2026). So leitura: nao grava nada.
 * (L1-L4) /blog: 12 artigos no HTML, 6 visiveis, mais recente primeiro (kawaii), menu lateral
 *         com as 4 categorias e Todos por ultimo; "Ver mais" mostra os outros 6 (24/12/2026, v2)
 * (C1)    cada categoria abre e lista so os seus artigos (3 + 4 + 3 + 2 = 12)
 * (A1-A8) cada artigo: 200, um <h1>, meta description ate 155, canonical do dominio,
 *         Open Graph article, JSON-LD BlogPosting, "Itens citados" com links da loja,
 *         CTA com WhatsApp, sem cupom/newsletter/lista VIP (decisoes 1a e 2a)
 * (A9)    artigo 11 com Instagram
 * (R1-R2) 3 enderecos antigos com 301 (2 para o artigo novo, o do caderno para /blog); categoria ou artigo errado = 404
 * (S1-S2) sitemap.xml com as 16 paginas do blog; robots.txt com Sitemap e areas fechadas
 * (M1)    celular (390 px): artigo sem rolagem lateral
 */
const { chromium } = require("playwright-core");

const BASE = process.argv[2] || "http://localhost:3000";
const SITE = "https://nuvemdepapel.com.br";
const WHATS = "https://wa.me/5519993631145";
const IG = "https://www.instagram.com/nuvemdepapel_papelaria10/";
const POR_CATEGORIA = {
  "cultura-e-tendencias": 3,
  "organizacao-e-estudos": 4,
  "guia-de-materiais": 3,
  "presentes-e-inspiracao": 2,
};
const ANTIGOS = {
  "organizar-a-semana-com-planner": "/blog/organizacao-e-estudos/como-montar-planner-semanal",
  "volta-as-aulas-sem-estresse": "/blog/presentes-e-inspiracao/checklist-volta-as-aulas-e-escritorio",
  "caderno-com-a-sua-cara": "/blog",
};

let total = 0;
let falhas = 0;
function check(nome, ok, extra = "") {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nome}${extra ? " - " + extra : ""}`);
}

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });

  await page.goto(`${BASE}/blog`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const artigos = await page.locator(".blog-card h2 a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check("L1 /blog lista 12 artigos", artigos.length === 12, String(artigos.length));
  const visiveis = () => page.locator(".blog-card h2 a").evaluateAll((as) => as.filter((a) => a.offsetParent !== null).length);
  const v1 = await visiveis();
  check("L2 6 visiveis, o mais recente (kawaii) primeiro",
    v1 === 6 && artigos[0] === "/blog/cultura-e-tendencias/origem-papelaria-divertida-kawaii", `visiveis=${v1} primeiro=${artigos[0]}`);
  const menu = await page.locator(".blog-menu a").evaluateAll((as) =>
    as.map((a) => ({ href: a.getAttribute("href"), atual: a.getAttribute("aria-current") })));
  const ordem = ["/blog/cultura-e-tendencias", "/blog/organizacao-e-estudos", "/blog/guia-de-materiais", "/blog/presentes-e-inspiracao", "/blog"];
  check("L3 menu lateral: 4 categorias na ordem e Todos por ultimo (marcado)",
    menu.map((m) => m.href).join() === ordem.join() && menu[4].atual === "page", menu.map((m) => m.href).join(" | "));
  await page.locator(".blog-ver-mais").click();
  await page.waitForTimeout(300);
  const v2 = await visiveis();
  const foco = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("href"));
  const botaoSumiu = (await page.locator(".blog-ver-mais").count()) === 0;
  check("L4 Ver mais mostra os 12 e leva o foco ao 7o", v2 === 12 && foco === artigos[6] && botaoSumiu, `visiveis=${v2} foco=${foco}`);

  let catOk = 0;
  const detalheCat = [];
  for (const [slug, qtd] of Object.entries(POR_CATEGORIA)) {
    const r = await page.goto(`${BASE}/blog/${slug}`, { waitUntil: "domcontentloaded" });
    const hrefs = await page.locator(".blog-card h2 a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    const marcado = await page.locator(`.blog-menu a[href="/blog/${slug}"]`).getAttribute("aria-current");
    const ok = r && r.status() === 200 && hrefs.length === qtd && hrefs.every((h) => h.startsWith(`/blog/${slug}/`)) && marcado === "page";
    if (ok) catOk++;
    detalheCat.push(`${slug}=${hrefs.length}`);
  }
  check("C1 cada categoria lista so os seus artigos", catOk === 4, detalheCat.join(" "));

  const erros = { a1: [], a2: [], a3: [], a4: [], a5: [], a6: [], a7: [], a8: [] };
  for (const href of artigos) {
    const r = await page.goto(`${BASE}${href}`, { waitUntil: "domcontentloaded" });
    if (!r || r.status() !== 200 || (await page.locator("h1").count()) !== 1) erros.a1.push(href);
    const desc = (await page.locator('meta[name="description"]').getAttribute("content")) || "";
    if (desc.length < 50 || desc.length > 155) erros.a2.push(`${href}(${desc.length})`);
    const canon = await page.locator('link[rel="canonical"]').getAttribute("href");
    if (canon !== `${SITE}${href}`) erros.a3.push(`${href}->${canon}`);
    const ogType = await page.locator('meta[property="og:type"]').getAttribute("content");
    const ogSite = await page.locator('meta[property="og:site_name"]').getAttribute("content");
    const ogUrl = await page.locator('meta[property="og:url"]').getAttribute("content");
    if (ogType !== "article" || ogSite !== "Nuvem de Papel" || ogUrl !== `${SITE}${href}`) erros.a4.push(href);
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent().catch(() => "");
    let ldOk = false;
    try {
      const j = JSON.parse(ld || "{}");
      ldOk = j["@type"] === "BlogPosting" && !!j.headline && j.url === `${SITE}${href}`;
    } catch {}
    if (!ldOk) erros.a5.push(href);
    const itens = await page.locator(".blog-itens a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    if (itens.length < 2 || !itens.every((h) => /^\/produtos(#[a-z-]+)?$/.test(h))) erros.a6.push(href);
    const cta = await page.locator(".blog-cta-final a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    if (!cta.includes(WHATS) || !cta.some((h) => h.startsWith("/produtos"))) erros.a7.push(href);
    const texto = await page.locator("main").innerText();
    if (/10\s?%|cupom|newsletter|lista vip|baixe|condi[cç][oõ]es especiais/i.test(texto)) erros.a8.push(href);
  }
  check("A1 12 artigos abrem com um so <h1>", erros.a1.length === 0, erros.a1.join(" "));
  check("A2 meta description entre 50 e 155 caracteres", erros.a2.length === 0, erros.a2.join(" "));
  check("A3 canonical no dominio de producao", erros.a3.length === 0, erros.a3.join(" "));
  check("A4 Open Graph article com nome do site e url", erros.a4.length === 0, erros.a4.join(" "));
  check("A5 JSON-LD BlogPosting com titulo e url", erros.a5.length === 0, erros.a5.join(" "));
  check("A6 Itens citados com links /produtos#grupo", erros.a6.length === 0, erros.a6.join(" "));
  check("A7 CTA final com colecao e WhatsApp", erros.a7.length === 0, erros.a7.join(" "));
  check("A8 sem cupom, newsletter, lista VIP nem promessa", erros.a8.length === 0, erros.a8.join(" "));

  await page.goto(`${BASE}/blog/cultura-e-tendencias/tendencias-papelaria-criativa-temporada`, { waitUntil: "domcontentloaded" });
  const ctaIg = await page.locator(".blog-cta-final a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check("A9 artigo de tendencias com Instagram", ctaIg.includes(IG));

  let redirOk = 0;
  const detalheR = [];
  for (const [slug, destino] of Object.entries(ANTIGOS)) {
    const r = await fetch(`${BASE}/blog/${slug}`, { redirect: "manual" });
    const loc = (r.headers.get("location") || "").replace(BASE, "");
    if (r.status === 301 && loc === destino) redirOk++;
    detalheR.push(`${slug}=${r.status}`);
  }
  check("R1 3 enderecos antigos com 301 (2 artigos novos, caderno para /blog)", redirOk === 3, detalheR.join(" "));
  const cat404 = (await fetch(`${BASE}/blog/nao-existe`)).status;
  const errada404 = (await fetch(`${BASE}/blog/guia-de-materiais/como-montar-planner-semanal`)).status;
  check("R2 categoria inexistente e artigo na categoria errada = 404", cat404 === 404 && errada404 === 404, `${cat404} ${errada404}`);

  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  const urlsBlog = (sitemap.match(/<loc>https:\/\/nuvemdepapel\.com\.br\/blog[^<]*<\/loc>/g) || []).length;
  check("S1 sitemap com /blog, 4 categorias e 12 artigos", urlsBlog === 17, String(urlsBlog));
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  check("S2 robots com Sitemap e areas fechadas", robots.includes(`Sitemap: ${SITE}/sitemap.xml`) && /Disallow: \/api\//.test(robots) && /Disallow: \/checkout/.test(robots));

  const cel = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await cel.goto(`${BASE}/blog/presentes-e-inspiracao/ideias-presentes-papelaria-criativa`, { waitUntil: "domcontentloaded" });
  const larg = await cel.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  check("M1 celular sem rolagem lateral", larg[0] <= larg[1], `${larg[0]}/${larg[1]}`);

  await browser.close();
  console.log(`TOTAL ${total - falhas}/${total}`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error("ERRO", e);
  process.exit(2);
});
