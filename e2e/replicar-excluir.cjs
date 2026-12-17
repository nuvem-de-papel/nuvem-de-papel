/* E2E Replicar e Excluir produto (17/12/2026).
 * Requisitos: npm run build && npm run start + .env.local do STAGING.
 * Uso: node e2e/replicar-excluir.cjs [BASE]   (padrao http://localhost:3000)
 * Semeia o produto P (preco 20, sem estoque). Confere:
 * - Replicar: so com produto aberto; a copia limpa codigo de barras, cor e
 *   estoque, sugere <P>-2 e entra na grade de P; ao salvar vira produto novo
 *   com nome e preco de P; P nao muda; a 2a copia sugere <P>-3;
 * - Excluir: produto sem historico some do banco; principal com modelo e
 *   produto com movimento de estoque sao recusados e continuam no banco.
 * Limpeza no fim (so staging; nenhum item semeado ganha movimento). */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");

const BASE = process.argv[2] || "http://localhost:3000";
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");
const TENANT = "00000000-0000-0000-0000-000000000001";
const P = "SKU-E2E-REPL-P";
const M = "SKU-E2E-REPL-M";
const NOME = "Caneta Replicar E2E";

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
  throw new Error("replicar-excluir.cjs so roda contra o Supabase de staging");
}
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const resultados = [];
function check(nome, cond, detalhe = "") {
  resultados.push({ ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}

// EAN-13 valido e aleatorio (prefixo 200: uso interno, nao colide com produto real)
function eanAleatorio() {
  let base = "200";
  while (base.length < 12) base += Math.floor(Math.random() * 10);
  let soma = 0;
  let peso = 3;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += Number(base[i]) * peso;
    peso = peso === 3 ? 1 : 3;
  }
  return base + ((10 - (soma % 10)) % 10);
}

async function limpar() {
  await admin.from("catalog_items").delete().eq("tenant_id", TENANT).like("sku", "SKU-E2E-REPL-%");
}

async function semear(sku, grupoPai, gtin) {
  const { data, error } = await admin
    .from("catalog_items")
    .insert({ tenant_id: TENANT, sku, name: NOME, category: "E2E", active: true, grupo_pai: grupoPai })
    .select("id")
    .single();
  if (error) throw new Error(`seed ${sku}: ${error.message}`);
  const { error: eP } = await admin
    .from("item_prices")
    .insert({ item_id: data.id, channel: "varejo", price: 20, min_quantity: 1, valid_from: "1970-01-01" });
  if (eP) throw new Error(`preco ${sku}: ${eP.message}`);
  if (gtin) {
    const { error: eF } = await admin.from("item_fiscal_data").insert({ item_id: data.id, gtin, unit: "UN", origem: "0" });
    if (eF) throw new Error(`fiscal ${sku}: ${eF.message}`);
  }
  return data.id;
}

async function item(sku) {
  const { data } = await admin
    .from("catalog_items")
    .select("id, sku, name, grupo_pai, cor, item_fiscal_data(gtin), item_prices(price, channel)")
    .eq("tenant_id", TENANT)
    .eq("sku", sku)
    .maybeSingle();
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
  await page.waitForFunction(
    (s) => [...document.querySelectorAll("input")].some((i) => i.value === s),
    sku,
    { timeout: 15000 }
  );
}

async function feedDepois(page, acao) {
  // espera a mensagem MUDAR (o React reaproveita o mesmo .ct-feed)
  const antes = await page.evaluate(() => document.querySelector(".ct-feed")?.textContent || "");
  await acao();
  await page.waitForFunction(
    (a) => {
      const t = document.querySelector(".ct-feed")?.textContent || "";
      return t !== "" && t !== a;
    },
    antes,
    { timeout: 20000 }
  );
  await page.waitForTimeout(300);
  return (await page.locator(".ct-feed").first().textContent()) || "";
}

async function main() {
  await limpar();
  const gtinP = eanAleatorio();
  await semear(P, null, gtinP);

  // produto qualquer do staging que ja tem movimento de estoque (so leitura)
  const { data: mov } = await admin.from("stock_movements").select("item_id").limit(1).maybeSingle();
  const { data: comMov } = mov
    ? await admin.from("catalog_items").select("id, sku").eq("id", mov.item_id).maybeSingle()
    : { data: null };

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await login(page);

    // ---------- Replicar ----------
    await abrirCadastro(page, P);
    await page.getByRole("button", { name: "Incluir" }).click();
    check("R1 sem produto aberto, Replicar fica desligado", await page.locator("#ct-btn-replicar").isDisabled());

    await abrirCadastro(page, P);
    let feed = await feedDepois(page, () => page.locator("#ct-btn-replicar").click());
    check("R2 Replicar avisa que a copia esta pronta", feed.includes(`Cópia de ${P}`), feed.slice(0, 120));
    check("R3 codigo de barras limpo", (await page.inputValue("#ct-prod-gtin")) === "");
    check("R4 codigo interno sugerido P-2", await page.locator(`input[value="${P}-2"]`).count() >= 1 ||
      (await page.evaluate((s) => [...document.querySelectorAll("input")].some((i) => i.value === s), `${P}-2`)));
    check("R5 copia entra na grade de P", (await page.inputValue("#ct-prod-grupo-pai")) === P);
    check("R6 descricao copiada", (await page.inputValue("#ct-prod-descricao")) === NOME);
    check("R7 cursor no codigo de barras", await page.evaluate(() => document.activeElement?.id === "ct-prod-gtin"));

    const gtinCopia = eanAleatorio();
    await page.fill("#ct-prod-gtin", gtinCopia);
    await page.fill("#ct-prod-cor", "Verde");
    feed = await feedDepois(page, () => page.getByRole("button", { name: "Salvar" }).click());
    check("R8 copia salva", feed.includes("Produto salvo"), feed.slice(0, 120));

    const copia = await item(`${P}-2`);
    const fiscal = (x) => (Array.isArray(x?.item_fiscal_data) ? x.item_fiscal_data[0] : x?.item_fiscal_data);
    const varejo = (x) => (x?.item_prices ?? []).find((p) => p.channel === "varejo");
    check("R9 copia gravada como produto novo", !!copia);
    check("R10 copia com nome, grade e cor certos", copia?.name === NOME && copia?.grupo_pai === P && copia?.cor === "Verde",
      JSON.stringify({ n: copia?.name, g: copia?.grupo_pai, c: copia?.cor }));
    check("R11 copia com o proprio codigo de barras", fiscal(copia)?.gtin === gtinCopia, String(fiscal(copia)?.gtin));
    check("R12 copia com o mesmo preco (20)", Number(varejo(copia)?.price) === 20, String(varejo(copia)?.price));
    const { count: movCopia } = await admin
      .from("stock_movements").select("item_id", { count: "exact", head: true }).eq("item_id", copia?.id ?? "");
    check("R13 copia nasce sem movimento de estoque", (movCopia ?? 0) === 0, String(movCopia));
    const original = await item(P);
    check("R14 original nao mudou", fiscal(original)?.gtin === gtinP && original?.grupo_pai === null);

    await abrirCadastro(page, P);
    await page.locator("#ct-btn-replicar").click();
    check("R15 2a copia sugere P-3", await page.evaluate((s) => [...document.querySelectorAll("input")].some((i) => i.value === s), `${P}-3`));

    // ---------- Excluir ----------
    await abrirCadastro(page, P);
    feed = await feedDepois(page, () => page.locator("#ct-btn-excluir-produto").click());
    check("E1 principal com modelo e recusado", feed.includes("principal da grade"), feed.slice(0, 140));
    check("E2 principal continua no banco", !!(await item(P)));

    await abrirCadastro(page, `${P}-2`);
    feed = await feedDepois(page, () => page.locator("#ct-btn-excluir-produto").click());
    check("E3 copia sem historico e excluida", feed.includes("excluído"), feed.slice(0, 120));
    check("E4 copia saiu do banco", !(await item(`${P}-2`)));

    await semear(M, P, null);
    await abrirCadastro(page, M);
    feed = await feedDepois(page, () => page.locator("#ct-btn-excluir-produto").click());
    check("E5 modelo sem historico e excluido", feed.includes("excluído") && !(await item(M)), feed.slice(0, 120));

    await abrirCadastro(page, P);
    feed = await feedDepois(page, () => page.locator("#ct-btn-excluir-produto").click());
    check("E6 principal sem modelos e sem historico e excluido", feed.includes("excluído") && !(await item(P)), feed.slice(0, 120));

    if (comMov) {
      await abrirCadastro(page, comMov.sku);
      feed = await feedDepois(page, () => page.locator("#ct-btn-excluir-produto").click());
      check("E7 produto com movimento de estoque e recusado", feed.includes("movimento(s) de estoque"), feed.slice(0, 140));
      const { data: ainda } = await admin.from("catalog_items").select("id").eq("id", comMov.id).maybeSingle();
      check("E8 produto com movimento continua no banco", !!ainda);
    } else {
      check("E7 staging tem produto com movimento para testar", false, "nenhum stock_movements no staging");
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
