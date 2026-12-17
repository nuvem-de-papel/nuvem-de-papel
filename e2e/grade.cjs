/* E2E Grade de produtos (17/12/2026).
 * Requisitos: npm run build && npm run start + .env.local do STAGING.
 * Uso: node e2e/grade.cjs [BASE]   (padrao http://localhost:3000)
 * Semeia uma grade: principal P (preco 30, saldo 0) + modelos A ("Azul",
 * 25, saldo 3) e B ("Modelo 2", 28, saldo 2). Confere:
 * - vitrine: so o card do principal, menor preco dos modelos, "3 modelos" e
 *   "Escolher modelo" no lugar do carrinho;
 * - pagina: seletor "Modelo" (rotulos nao sao todos cores), modelo com saldo
 *   compra;
 * - cadastro: lista dos modelos, grade inexistente recusada, modelo de
 *   modelo recusado, principal com modelos nao perde a grade, aviso de
 *   principal inativo, grade em minusculas grava o SKU do principal.
 * Limpeza no fim (so staging). */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const { definirSaldoCd } = require("./_vitrine.cjs");

const BASE = process.argv[2] || "http://localhost:3000";
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");
const TENANT = "00000000-0000-0000-0000-000000000001";
const P = "SKU-E2E-GRADE-P";
const A = "SKU-E2E-GRADE-A";
const B = "SKU-E2E-GRADE-B";
const NOME = "Caderno Grade E2E";

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8").split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const env = lerEnv();
if (!(env.NEXT_PUBLIC_SUPABASE_URL || "").includes("cwfvxthfwbvpfjhsxpmc")) {
  throw new Error("grade.cjs so roda contra o Supabase de staging");
}
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const resultados = [];
function check(nome, cond, detalhe = "") {
  resultados.push({ ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}

// O ledger de estoque e imutavel (0007): item que ganhou saldo nao sai mais do
// banco. Limpeza apaga um por um o que der e deixa o resto inativo e com
// saldo 0; a proxima rodada reaproveita a linha (17/12/2026).
async function limpar() {
  const { data } = await admin.from("catalog_items").select("id, sku").eq("tenant_id", TENANT).like("sku", "SKU-E2E-GRADE-%");
  for (const it of data ?? []) {
    const { error } = await admin.from("catalog_items").delete().eq("id", it.id);
    if (error) {
      await definirSaldoCd(admin, it.id, 0).catch(() => {});
      await admin.from("catalog_items").update({ active: false, grupo_pai: null, cor: null }).eq("id", it.id);
    }
  }
}

async function semear(sku, grupoPai, cor, preco, saldo) {
  const linha = { tenant_id: TENANT, sku, name: NOME, category: "E2E", active: true, grupo_pai: grupoPai, cor };
  const { data: existente } = await admin.from("catalog_items").select("id").eq("tenant_id", TENANT).eq("sku", sku).maybeSingle();
  const { data, error } = existente
    ? await admin.from("catalog_items").update(linha).eq("id", existente.id).select("id").single()
    : await admin.from("catalog_items").insert(linha).select("id").single();
  if (error) throw new Error(`seed ${sku}: ${error.message}`);
  await admin.from("item_prices").delete().eq("item_id", data.id);
  const { error: eP } = await admin
    .from("item_prices")
    .insert({ item_id: data.id, channel: "varejo", price: preco, min_quantity: 1, valid_from: "1970-01-01" });
  if (eP) throw new Error(`preco ${sku}: ${eP.message}`);
  await definirSaldoCd(admin, data.id, saldo);
  return data.id;
}

async function grupoDe(sku) {
  const { data } = await admin.from("catalog_items").select("grupo_pai, active").eq("sku", sku).maybeSingle();
  return data;
}

async function login(page) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", EMAIL_MASTER);
  await page.fill("#senha", SENHA_MASTER);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

async function abrirCadastro(page, sku) {
  await page.goto(`${BASE}/configuracoes/cadastro?tela=produto&sku=${encodeURIComponent(sku)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("heading", { name: "Cadastro de produto" }).waitFor({ timeout: 20000 });
  // espera o form carregar o produto pedido (SKU no campo de codigo interno)
  await page.waitForFunction(
    (s) => [...document.querySelectorAll("input")].some((i) => i.value === s),
    sku,
    { timeout: 15000 }
  );
}

async function salvarComGrade(page, valor) {
  await page.fill("#ct-prod-grupo-pai", valor);
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForFunction(() => !!document.querySelector(".ct-feed"), null, { timeout: 20000 });
  await page.waitForTimeout(300);
  return (await page.locator(".ct-feed").first().textContent()) || "";
}

async function main() {
  await limpar();
  await semear(P, P, null, 30, 0);
  await semear(A, P, "Azul", 25, 3);
  await semear(B, P, "Modelo 2", 28, 2);

  // ---------- busca do topo (API) ----------
  const r = await fetch(`${BASE}/api/produtos/busca?q=${encodeURIComponent("grade e2e")}`);
  const { itens } = await r.json();
  const skus = itens.map((i) => i.sku);
  check("G1 busca mostra so o principal", skus.includes(P) && !skus.includes(A) && !skus.includes(B), skus.join(","));
  const doP = itens.find((i) => i.sku === P);
  check("G2 card do principal com o menor preco dos modelos (25)", doP && Number(doP.price) === 25, String(doP?.price));

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    // ---------- visitante: vitrine e pagina ----------
    const ctxVis = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const vis = await ctxVis.newPage();
    await vis.goto(BASE + "/produtos", { waitUntil: "domcontentloaded" });
    const linkModelo = vis.locator(`[data-testid="escolher-modelo"][aria-label="Escolher modelo de ${NOME}"]`);
    await linkModelo.first().waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
    check("G3 card troca o carrinho por Escolher modelo", (await linkModelo.count()) >= 1);
    check(
      "G4 card sem botao de carrinho do principal",
      (await vis.getByRole("button", { name: `Adicionar ${NOME} ao carrinho` }).count()) === 0
    );
    const href = await linkModelo.first().getAttribute("href").catch(() => null);
    check("G5 Escolher modelo leva a pagina do principal", href === `/produtos/${P}`, String(href));

    await vis.goto(`${BASE}/produtos/${P}`, { waitUntil: "domcontentloaded" });
    const titulo = vis.locator("main div", { hasText: /^Modelo$/ });
    check("G6 seletor da pagina se chama Modelo", (await titulo.count()) >= 1);
    check("G7 seletor mostra os 3 itens da grade", (await vis.locator(`a[href^="/produtos/${P}"]`).count()) >= 3);
    await vis.goto(`${BASE}/produtos/${P}?v=${A}`, { waitUntil: "domcontentloaded" });
    check(
      "G8 modelo com saldo tem Adicionar ao carrinho",
      (await vis.getByRole("button", { name: "Adicionar ao carrinho", exact: true }).count()) === 1
    );
    await ctxVis.close();

    // ---------- cadastro (equipe) ----------
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await login(page);

    await abrirCadastro(page, A);
    const lista = page.locator('[data-testid="ct-grade-lista"] button.ct-grade-item');
    await lista.first().waitFor({ timeout: 15000 }).catch(() => {});
    check("G9 cadastro lista os 3 modelos da grade", (await lista.count()) === 3, String(await lista.count()));
    check(
      "G10 modelo aberto marcado na lista",
      ((await page.locator('button.ct-grade-item[aria-current="true"]').textContent()) || "").includes("Azul")
    );

    let feed = await salvarComGrade(page, "SKU-E2E-GRADE-NAOEXISTE");
    check("G11 grade com codigo inexistente e recusada", feed.includes("não existe"), feed.slice(0, 90));
    check("G12 banco nao mudou", (await grupoDe(A))?.grupo_pai === P);

    await abrirCadastro(page, B);
    feed = await salvarComGrade(page, A);
    check("G13 modelo de modelo e recusado", feed.includes("já é modelo"), feed.slice(0, 90));

    await abrirCadastro(page, P);
    feed = await salvarComGrade(page, "");
    check("G14 principal com modelos nao perde a grade", feed.includes("principal de 2 modelo"), feed.slice(0, 90));

    await abrirCadastro(page, P);
    await page.check("#ct-prod-inativo");
    feed = await salvarComGrade(page, P);
    check("G15 principal inativo salva com aviso", feed.includes("principal está inativo"), feed.slice(0, 110));
    check("G16 principal ficou inativo no banco", (await grupoDe(P))?.active === false);
    await admin.from("catalog_items").update({ active: true }).eq("sku", P);

    await abrirCadastro(page, A);
    feed = await salvarComGrade(page, P.toLowerCase());
    check("G17 grade em minusculas salva", feed.includes("Produto salvo"), feed.slice(0, 90));
    check("G18 banco guarda o SKU do principal", (await grupoDe(A))?.grupo_pai === P);

    await abrirCadastro(page, A);
    await lista.first().waitFor({ timeout: 15000 }).catch(() => {});
    await page.locator("button.ct-grade-item", { hasText: "Principal" }).click();
    await page.waitForFunction(
      () => (document.querySelector('button.ct-grade-item[aria-current="true"]')?.textContent || "").includes("Principal"),
      null,
      { timeout: 10000 }
    ).catch(() => {});
    check(
      "G19 clicar na lista abre o principal",
      ((await page.locator('button.ct-grade-item[aria-current="true"]').textContent()) || "").includes("Principal")
    );
    if (process.env.E2E_PRINT) {
      await page.locator('[data-testid="ct-grade-lista"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.E2E_PRINT });
    }
    await ctx.close();
  } finally {
    await browser.close();
    await limpar();
  }

  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nTOTAL ${resultados.length} | PASS ${resultados.length - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
}

main().catch(async (e) => {
  console.error("ERRO:", e.message);
  await limpar().catch(() => {});
  process.exit(1);
});
