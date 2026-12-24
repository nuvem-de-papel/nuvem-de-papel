/* E2E Institucional (23/12/2026). So leitura: nao grava nada.
 * (R1-R4) rodape: "Papelaria" sob o nome, so o endereco da Travessa Adelino Berto,
 *         sem Travessa Colonial nem "Deposito e Expedicao", menu na ordem pedida
 * (R5-R6) redes: Instagram e Facebook da loja (rodape e flutuante); YouTube escondido
 * (R7)    Home: a foto de fundo encosta no rodape (sem tarja branca)
 * (S1)    /sobre com Quem somos, Nossa missao e o endereco novo
 * (B1-B2) /blog lista 12 artigos e cada artigo abre (detalhe no e2e/blog.cjs)
 * (A1-A2) /ajuda com os 4 grupos no menu lateral e a resposta abre no clique
 * (H1)    hero com video (mp4 + poster) no Sobre, Como navegar, Central de ajuda e Blog (24/12/2026)
 * (N1-N2) Como navegar: 11 perguntas no menu; clicar abre a resposta ao lado e grava o #id
 * (A3)    /ajuda#trocas abre direto a aba Trocas (link do rodape)
 * (M1)    celular (390 px): Sobre, Como navegar, Ajuda e Blog sem rolagem lateral
 */
const { chromium } = require("playwright-core");

const BASE = process.argv[2] || "http://localhost:3000";
const IG = "https://www.instagram.com/nuvemdepapel_papelaria10/";
const FB = "https://www.facebook.com/profile.php?id=61596818886747";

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

  await page.goto(`${BASE}/`, { waitUntil: "networkidle", timeout: 90000 });
  const rodape = page.locator("footer");
  const texto = (await rodape.innerText()).replace(/\s+/g, " ");
  check("R1 Papelaria sob o nome no rodape", (await rodape.locator(".marca-rodape .marca-sub").innerText()).trim().toLowerCase() === "papelaria");
  check("R2 endereco novo no rodape", texto.includes("Travessa Adelino Berto, 26") && texto.includes("13405-363"));
  check("R3 sem endereco antigo e sem Deposito", !/Colonial|13405-404|Dep[oó]sito/i.test(texto));
  const menu = (await rodape.locator("ul").first().locator("li").allInnerTexts()).map((t) => t.trim());
  const esperado = ["Sobre nós", "Blog", "Central de ajuda", "Como navegar no site", "Trocas e devoluções", "Rastrear pedido", "Trabalhe conosco"];
  check("R4 menu Institucional na ordem pedida", JSON.stringify(menu) === JSON.stringify(esperado), menu.join(" | "));

  const linksRodape = await rodape.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  const linksFlut = await page.locator(".floating-social a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check("R5 Instagram e Facebook da loja no rodape e no flutuante",
    [linksRodape, linksFlut].every((l) => l.includes(IG) && l.includes(FB)));
  check("R6 YouTube escondido ate ter link", ![...linksRodape, ...linksFlut].some((h) => /youtube/i.test(h)));

  // 24/12/2026: Contato e Trabalhe conosco viraram paginas com formulario
  check("R8 rodape leva a /contato e /trabalhe-conosco", linksRodape.includes("/contato") && linksRodape.includes("/trabalhe-conosco"));

  const margem = await rodape.evaluate((f) => getComputedStyle(f).marginTop);
  check("R7 Home sem tarja branca (rodape encosta na foto)", margem === "0px", `margin-top=${margem}`);

  await page.goto(`${BASE}/sobre`, { waitUntil: "domcontentloaded" });
  const sobre = await page.locator("main").innerText();
  check("S1 /sobre com Quem somos, Nossa missao e endereco novo",
    sobre.includes("Quem somos") && sobre.includes("Nossa missão") && sobre.includes("Travessa Adelino Berto, 26"));
  // 24/12/2026: sem o card "Siga"; os 3 botoes dentro de "Onde estamos", mesma largura
  const botoes = await page.locator(".sobre-onde .sobre-redes a").evaluateAll((as) => as.map((a) => [a.textContent.trim(), Math.round(a.getBoundingClientRect().width)]));
  check("S2 sem o card Siga a Nuvem de Papel", !sobre.includes("Siga a Nuvem de Papel"));
  check("S3 Onde estamos: Instagram, Facebook e Conhecer os produtos, mesma largura",
    JSON.stringify(botoes.map((b) => b[0])) === JSON.stringify(["Instagram", "Facebook", "Conhecer os produtos"]) && new Set(botoes.map((b) => b[1])).size === 1,
    JSON.stringify(botoes));

  await page.goto(`${BASE}/blog`, { waitUntil: "domcontentloaded" });
  const artigos = await page.locator(".blog-card h2 a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  // 24/12/2026: o blog passou a 12 artigos por categoria; o detalhe fica no e2e/blog.cjs.
  check("B1 /blog lista 12 artigos", artigos.length === 12, String(artigos.length));
  let abriram = 0;
  for (const href of artigos) {
    const r = await page.goto(`${BASE}${href}`, { waitUntil: "domcontentloaded" });
    if (r && r.status() === 200 && (await page.locator("article h1").count()) === 1) abriram++;
  }
  check("B2 cada artigo abre com titulo", abriram === artigos.length, `${abriram}/${artigos.length}`);

  await page.goto(`${BASE}/ajuda`, { waitUntil: "networkidle" });
  const grupos = (await page.locator(".abas-menu [role=tab]").allInnerTexts()).map((t) => t.trim());
  check("A1 /ajuda com os 4 grupos no menu lateral", ["Produtos", "Pedidos e pagamento", "Entrega e frete", "Trocas e devoluções"].every((g) => grupos.includes(g)), grupos.join(" | "));
  await page.locator("#aba-trocas").click();
  const item = page.locator("#trocas details").nth(1);
  await item.locator("summary").click();
  check("A2 aba Trocas abre ao lado e a resposta abre no clique",
    (await page.locator("#trocas").isVisible()) && (await item.getAttribute("open")) !== null && page.url().endsWith("#trocas"));

  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.goto(`${BASE}/ajuda#trocas`, { waitUntil: "networkidle" });
  check("A3 /ajuda#trocas abre direto a aba Trocas",
    (await page.locator("#trocas").isVisible()) && (await page.locator("#aba-trocas").getAttribute("aria-selected")) === "true");

  const heroOk = [];
  for (const [rota, nome] of [["/sobre", "sobre"], ["/como-navegar", "como-navegar"], ["/ajuda", "ajuda"], ["/blog", "blog"]]) {
    await page.goto(`${BASE}${rota}`, { waitUntil: "networkidle" });
    const v = await page.locator(".pagina-hero video").evaluate((el) => ({ src: el.getAttribute("src"), poster: el.getAttribute("poster"), muted: el.muted }))
      .catch(() => null);
    const arquivo = await page.request.get(`${BASE}/hero/${nome}.mp4`).then((r) => r.status() === 200 && /video\/mp4/.test(r.headers()["content-type"] || "")).catch(() => false);
    if (v && v.src === `/hero/${nome}.mp4` && v.poster === `/hero/${nome}.jpg` && v.muted && arquivo) heroOk.push(nome);
  }
  check("H1 hero com video nas 4 paginas", heroOk.length === 4, heroOk.join(" "));

  await page.goto(`${BASE}/como-navegar`, { waitUntil: "networkidle" });
  const perguntas = await page.locator(".abas-menu [role=tab]").count();
  check("N1 Como navegar com 11 perguntas no menu", perguntas === 11, String(perguntas));
  await page.locator("#aba-carrinho").click();
  const abertos = await page.locator("[role=tabpanel]:visible").count();
  check("N2 clicar na pergunta abre so a resposta dela, com #id",
    abertos === 1 && (await page.locator("#carrinho").isVisible()) && page.url().endsWith("#carrinho"));

  const cel = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const largas = [];
  for (const rota of ["/sobre", "/como-navegar", "/ajuda", "/blog"]) {
    await cel.goto(`${BASE}${rota}`, { waitUntil: "networkidle" });
    const w = await cel.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) largas.push(`${rota}=${w}`);
  }
  check("M1 celular sem rolagem lateral nas 4 paginas", largas.length === 0, largas.join(" "));

  await browser.close();
  console.log(`TOTAL ${total - falhas}/${total}`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error("ERRO", e);
  process.exit(2);
});
