/* E2E Institucional (23/12/2026). So leitura: nao grava nada.
 * (R1-R4) rodape: "Papelaria" sob o nome, so o endereco da Travessa Adelino Berto,
 *         sem Travessa Colonial nem "Deposito e Expedicao", menu na ordem pedida
 * (R5-R6) redes: Instagram e Facebook da loja (rodape e flutuante); YouTube escondido
 * (R7)    Home: a foto de fundo encosta no rodape (sem tarja branca)
 * (S1)    /sobre com Quem somos, Nossa missao e o endereco novo
 * (B1-B2) /blog lista 12 artigos e cada artigo abre (detalhe no e2e/blog.cjs)
 * (A1-A2) /ajuda com os 4 grupos e a resposta abre no clique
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

  const margem = await rodape.evaluate((f) => getComputedStyle(f).marginTop);
  check("R7 Home sem tarja branca (rodape encosta na foto)", margem === "0px", `margin-top=${margem}`);

  await page.goto(`${BASE}/sobre`, { waitUntil: "domcontentloaded" });
  const sobre = await page.locator("main").innerText();
  check("S1 /sobre com Quem somos, Nossa missao e endereco novo",
    sobre.includes("Quem somos") && sobre.includes("Nossa missão") && sobre.includes("Travessa Adelino Berto, 26"));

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

  await page.goto(`${BASE}/ajuda`, { waitUntil: "domcontentloaded" });
  const grupos = (await page.locator(".guia-topico h2").allInnerTexts()).map((t) => t.trim());
  check("A1 /ajuda com os 4 grupos", ["Produtos", "Pedidos e pagamento", "Entrega e frete", "Trocas e devoluções"].every((g) => grupos.includes(g)), grupos.join(" | "));
  const item = page.locator("#trocas details").first();
  await item.locator("summary").click();
  check("A2 resposta abre no clique", (await item.getAttribute("open")) !== null);

  await browser.close();
  console.log(`TOTAL ${total - falhas}/${total}`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error("ERRO", e);
  process.exit(2);
});
