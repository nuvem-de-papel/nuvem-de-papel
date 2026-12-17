/* E2E Salvar rapido na busca do cadastro de produto (17/12/2026).
 * Requisitos: npm run build && npm run start + .env.local do STAGING.
 * Uso: node e2e/salvar-rapido.cjs [BASE]   (padrao http://localhost:3000)
 * Semeia A (inativo, sem preco), B (ativo, preco 20) e C (inativo, sem preco).
 * Confere: linhas da busca com Custo/Venda/Qtd. LJ/Ativar; Enter salva e leva o
 * cursor para a proxima linha; banco com custo, margem, preco unico, saldo da
 * LJ SUBSTITUIDO, ativo e audit; venda menor que custo e ativar sem preco sao
 * recusados sem gravar nada. Os itens ganham movimento de estoque (ledger
 * imutavel): a limpeza zera a LJ, inativa e a proxima rodada reaproveita. */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");

const BASE = process.argv[2] || "http://localhost:3000";
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");
const TENANT = "00000000-0000-0000-0000-000000000001";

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
  throw new Error("salvar-rapido.cjs so roda contra o Supabase de staging");
}
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const resultados = [];
function check(nome, cond, detalhe = "") {
  resultados.push({ ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}

const SKU = { A: "SKU-E2E-RAPIDO-A", B: "SKU-E2E-RAPIDO-B", C: "SKU-E2E-RAPIDO-C" };

async function localLoja() {
  const { data } = await admin.from("stock_locations").select("id").eq("tenant_id", TENANT).eq("code", "loja").single();
  return data.id;
}

async function saldoLoja(itemId, loja) {
  const { data } = await admin
    .from("item_stock_by_location")
    .select("stock_on_hand")
    .eq("item_id", itemId)
    .eq("location_id", loja)
    .maybeSingle();
  return data ? Number(data.stock_on_hand) : null;
}

// semeia ou reaproveita a linha (o ledger imutavel nao deixa apagar item com saldo)
async function semear(sku, nome, ativo, preco, loja) {
  const linha = { tenant_id: TENANT, sku, name: nome, category: "E2E", active: ativo, grupo_pai: null, cor: null };
  const { data: existente } = await admin.from("catalog_items").select("id").eq("tenant_id", TENANT).eq("sku", sku).maybeSingle();
  const { data, error } = existente
    ? await admin.from("catalog_items").update(linha).eq("id", existente.id).select("id").single()
    : await admin.from("catalog_items").insert(linha).select("id").single();
  if (error) throw new Error(`seed ${sku}: ${error.message}`);
  if ((await saldoLoja(data.id, loja)) !== null) {
    await admin.from("item_stock_by_location").update({ stock_on_hand: 0 }).eq("item_id", data.id).eq("location_id", loja);
  }
  await admin.from("item_prices").delete().eq("item_id", data.id);
  await admin.from("item_commercial_data").delete().eq("item_id", data.id);
  if (preco) {
    const { error: eP } = await admin
      .from("item_prices")
      .insert({ item_id: data.id, channel: "varejo", price: preco, min_quantity: 1, valid_from: "1970-01-01" });
    if (eP) throw new Error(`preco ${sku}: ${eP.message}`);
  }
  return data.id;
}

async function limpar(loja) {
  const { data } = await admin.from("catalog_items").select("id").eq("tenant_id", TENANT).like("sku", "SKU-E2E-RAPIDO-%");
  for (const it of data ?? []) {
    const { error } = await admin.from("catalog_items").delete().eq("id", it.id);
    if (error) {
      if (loja) await admin.from("item_stock_by_location").update({ stock_on_hand: 0 }).eq("item_id", it.id).eq("location_id", loja);
      await admin.from("catalog_items").update({ active: false }).eq("id", it.id);
    }
  }
}

async function login(page) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", EMAIL_MASTER);
  await page.fill("#senha", SENHA_MASTER);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

function linha(page, sku) {
  return page.locator(".ct-drop-linha").filter({ hasText: `SKU ${sku}` });
}

async function esperarEstado(page, sku) {
  await page.waitForFunction(
    (s) => {
      const l = [...document.querySelectorAll(".ct-drop-linha")].find((x) => x.textContent.includes(`SKU ${s}`));
      return !!l && (l.classList.contains("ct-rapido-ok") || l.classList.contains("ct-rapido-err"));
    },
    sku,
    { timeout: 20000 }
  );
  const l = linha(page, sku);
  const ok = await l.evaluate((x) => x.classList.contains("ct-rapido-ok"));
  const msg = ((await l.locator(".ct-rapido-msg").textContent()) || "").trim();
  return { ok, msg };
}

async function main() {
  const loja = await localLoja();
  const id = {
    A: await semear(SKU.A, "Agenda Rapido E2E A", false, null, loja),
    B: await semear(SKU.B, "Agenda Rapido E2E B", true, 20, loja),
    C: await semear(SKU.C, "Agenda Rapido E2E C", false, null, loja),
  };
  const desde = new Date().toISOString();

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`${BASE}/configuracoes/cadastro?tela=produto`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Cadastro de produto" }).waitFor({ timeout: 20000 });

    await page.fill("#ct-prod-busca", "SKU-E2E-RAPIDO");
    await page.waitForTimeout(400);
    const nLinhas = await page.locator(".ct-drop-linha").count();
    check("S1 busca mostra as 3 linhas", nLinhas === 3, `${nLinhas}`);
    const campos = await linha(page, SKU.A).locator(".ct-rapido input").count();
    check("S2 linha tem Custo, Venda, Qtd. LJ e Ativar", campos === 4, `${campos} campos`);
    check("S3 Ativar ja vem marcado no inativo", await linha(page, SKU.A).locator(".ct-rapido-ativar input").isChecked());
    const [larguraCaixa, larguraRotulo] = await linha(page, SKU.A)
      .locator(".ct-rapido-ativar")
      .evaluate((l) => [l.querySelector("input").getBoundingClientRect().width, l.getBoundingClientRect().width].map(Math.round));
    check("S3b caixinha Ativar colada no texto", larguraCaixa <= 20 && larguraRotulo <= 80, `caixa ${larguraCaixa}px, rotulo ${larguraRotulo}px`);
    check("S4 produto ativo mostra Ativo", (await linha(page, SKU.B).locator(".ct-rapido-ativo").count()) === 1);
    const larg = await page.locator(".ct-drop-prod").evaluate((e) => e.getBoundingClientRect().width);
    check("S5 lista mais larga (>= 1000px)", larg >= 1000, `${Math.round(larg)}px`);

    // A: custo, venda e quantidade; Enter salva e pula para a proxima linha
    const la = linha(page, SKU.A);
    await la.getByLabel("Custo").fill("10,00");
    await la.getByLabel("Venda").fill("25,90");
    await la.getByLabel("Qtd. LJ").fill("7");
    const idxA = await la.getByLabel("Custo").getAttribute("data-rapido-custo");
    await la.getByLabel("Qtd. LJ").press("Enter");
    const focoIdx = await page.evaluate(() => document.activeElement?.getAttribute("data-rapido-custo"));
    check("S6 Enter leva o cursor para o custo da proxima linha", focoIdx === String(Number(idxA) + 1), `foco ${focoIdx}`);
    let st = await esperarEstado(page, SKU.A);
    check("S7 linha A salva com check verde", st.ok, st.msg);
    check("S8 lista continua aberta", (await page.locator(".ct-drop-prod").count()) === 1);

    const { data: ca } = await admin.from("item_commercial_data").select("preco_custo, cost_price, margin_percent").eq("item_id", id.A).single();
    check("S9 custo gravado (e custo medio)", Number(ca.preco_custo) === 10 && Number(ca.cost_price) === 10, JSON.stringify(ca));
    check("S10 margem calculada sobre o custo (159%)", Number(ca.margin_percent) === 159, String(ca.margin_percent));
    const { data: pa } = await admin.from("item_prices").select("price").eq("item_id", id.A).eq("channel", "varejo").eq("min_quantity", 1);
    check("S11 preco de venda unico 25,90", pa.length === 1 && Number(pa[0].price) === 25.9, JSON.stringify(pa));
    check("S12 saldo da LJ = 7", (await saldoLoja(id.A, loja)) === 7);
    const { data: ia } = await admin.from("catalog_items").select("active").eq("id", id.A).single();
    check("S13 produto A ativado", ia.active === true);
    const { count: movA } = await admin.from("stock_movements").select("item_id", { count: "exact", head: true }).eq("item_id", id.A).gte("created_at", desde);
    check("S14 quantidade virou ajuste no ledger", (movA ?? 0) > 0, `${movA}`);
    const { count: aud } = await admin.from("audit_log").select("id", { count: "exact", head: true }).eq("action", "produto.salvo_rapido").eq("entity_id", id.A).gte("created_at", desde);
    check("S15 audit produto.salvo_rapido", (aud ?? 0) > 0, `${aud}`);

    // A de novo: quantidade SUBSTITUI (7 -> 3), nao soma
    await la.getByLabel("Qtd. LJ").fill("3");
    await la.locator(".ct-rapido-salvar").click();
    st = await esperarEstado(page, SKU.A);
    check("S16 quantidade substitui o saldo (3, nao 10)", st.ok && (await saldoLoja(id.A, loja)) === 3, `${st.msg} saldo ${await saldoLoja(id.A, loja)}`);

    // A sem mudanca
    await la.getByLabel("Venda").fill("");
    await la.getByLabel("Venda").fill("25,90");
    await la.locator(".ct-rapido-salvar").click();
    st = await esperarEstado(page, SKU.A);
    check("S17 sem mudanca avisa nada mudou", st.ok && st.msg.includes("nada mudou"), st.msg);

    // B: venda (20) menor que custo (30) -> recusado, nada gravado
    const lb = linha(page, SKU.B);
    check("S18 venda atual de B aparece na linha", (await lb.getByLabel("Venda").inputValue()) === "20,00");
    await lb.getByLabel("Custo").fill("30");
    await lb.locator(".ct-rapido-salvar").click();
    st = await esperarEstado(page, SKU.B);
    check("S19 venda menor que custo e recusada", !st.ok && st.msg.includes("menor que o custo"), st.msg);
    const { data: cb } = await admin.from("item_commercial_data").select("preco_custo").eq("item_id", id.B).maybeSingle();
    check("S20 B sem custo gravado", !cb || cb.preco_custo == null, JSON.stringify(cb));

    // C: ativar sem preco -> recusado, nem a quantidade grava
    const lc = linha(page, SKU.C);
    await lc.getByLabel("Qtd. LJ").fill("2");
    await lc.locator(".ct-rapido-salvar").click();
    st = await esperarEstado(page, SKU.C);
    check("S21 ativar sem preco de venda e recusado", !st.ok && st.msg.includes("informe o preço"), st.msg);
    const { data: ic } = await admin.from("catalog_items").select("active").eq("id", id.C).single();
    check("S22 C continua inativo e sem saldo novo", ic.active === false && !(await saldoLoja(id.C, loja)), `saldo ${await saldoLoja(id.C, loja)}`);

    // abrir A pelo nome: o formulario mostra o que foi salvo
    await la.locator("button.ct-drop-item").dispatchEvent("mousedown");
    await page.waitForFunction((s) => [...document.querySelectorAll("input")].some((i) => i.value === s), SKU.A, { timeout: 15000 });
    await page.waitForTimeout(500);
    const venda = await page.locator("#ct-prod-venda").inputValue();
    const inativo = await page.locator("#ct-prod-inativo").isChecked();
    check("S23 cadastro de A abre com venda 25,90 e ativo", venda.includes("25,90") && !inativo, `${venda} inativo=${inativo}`);
    await ctx.close();
  } finally {
    await browser.close();
    await limpar(loja);
  }

  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nTOTAL ${resultados.length} | PASS ${resultados.length - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
}

main().catch(async (e) => {
  console.error("ERRO:", e.message);
  await localLoja().then(limpar).catch(() => {});
  process.exit(1);
});
