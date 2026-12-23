/* E2E BOLETO SÓ PARA PJ (23/12/2026) — regra do Joaquim: boleto só para
 * pessoa jurídica cadastrada (login ligado a empresa ATIVA do /corporativo).
 *
 * Cobre:
 *  P) pessoa física: checkout mostra Pix e Cartão, sem Boleto; o pedido
 *     enviado ao Mercado Pago exclui boleto (ticket) e lotérica (atm);
 *     selo da loja diz "ou Pix à vista".
 *  J) pessoa jurídica ativa: Boleto aparece, pedido com boleto grava
 *     payment_method = boleto e o Mercado Pago não exclui nada; empresa
 *     bloqueada entre a tela e a confirmação: o servidor recusa o boleto.
 *
 * Servidor local (sem chamar a Frenet de verdade: a conexão é recusada e o
 * frete cai na tabela de reserva):
 *   $env:FRENET_API_URL="http://127.0.0.1:3999"; $env:FRENET_TOKEN="token-falso-e2e-frenet"; npm run start
 * Só roda contra o Supabase de staging. */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const { definirSaldoCd, restaurarSaldoCd, adicionarPelaPagina, aguardarPedido } = require("./_vitrine.cjs");

const BASE = process.argv[2] || "http://localhost:3000";
const TENANT = "00000000-0000-0000-0000-000000000001";
const SENHA = "E2e#2026Test";
const EMAIL_PF = "e2e-boleto-pf@nuvem-de-papel.com.br";
const EMAIL_PJ = "e2e-boleto-pj@nuvem-de-papel.com.br";
// CNPJ aleatório com dígitos válidos (a limpeza acha a empresa pelo e-mail
// do cliente, nunca pelo CNPJ: não apaga empresa de outro teste)
function gerarCnpj() {
  const base = Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)).concat([0, 0, 0, 1]);
  const dv = (nums, pesos) => {
    const s = nums.reduce((a, n, i) => a + n * pesos[i], 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  const d1 = dv(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv(base.concat(d1), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return base.concat(d1, d2).join("");
}
const CNPJ = gerarCnpj();
const SKU = "SKU-E2E-BOLETO";
const NOME = "Bloco E2E Boleto";
const PRECO = 19.9;
let itemId = null;
let saldoCdAntes = null;

const resultados = [];
function check(nome, ok, detalhe = "") {
  resultados.push({ nome, ok });
  console.log(`${ok ? "PASS" : "FAIL"} - ${nome}${detalhe ? ` | ${detalhe}` : ""}`);
}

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
  throw new Error("boleto-pj.cjs só roda contra o Supabase de staging");
}
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const tokenMp = env.MERCADOPAGO_ACCESS_TOKEN || "";
const mpAtivo = tokenMp.length > 20 && tokenMp.includes("-");

// ------------------------------------------------------------- dados ----
async function acharUser(email) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  return (data?.users ?? []).find((u) => u.email === email) ?? null;
}

async function limparUsuario(email) {
  const u = await acharUser(email);
  const { data: clis } = await admin.from("customers").select("id").eq("tenant_id", TENANT).eq("email", email);
  const cliIds = (clis ?? []).map((c) => c.id);
  const { data: contas } = cliIds.length
    ? await admin.from("corporate_accounts").select("id").in("customer_id", cliIds)
    : { data: [] };
  for (const c of contas ?? []) {
    await admin.from("corporate_buyers").delete().eq("account_id", c.id);
    await admin.from("corporate_accounts").delete().eq("id", c.id);
  }
  if (!u) {
    await admin.from("customers").delete().eq("email", email);
    return;
  }
  const { data: pedidos } = await admin.from("orders").select("id, status").eq("user_id", u.id);
  for (const p of pedidos ?? []) {
    if (p.status === "aguardando_pagamento") await admin.rpc("release_order_stock", { p_order_id: p.id });
    await admin.from("order_items").delete().eq("order_id", p.id);
    await admin.from("orders").delete().eq("id", p.id);
  }
  await admin.from("addresses").delete().eq("user_id", u.id);
  await admin.from("customers").delete().eq("email", email);
  await admin.from("profiles").delete().eq("id", u.id);
  await admin.auth.admin.deleteUser(u.id);
}

async function limpar() {
  await limparUsuario(EMAIL_PJ);
  await limparUsuario(EMAIL_PF);
}

async function prepararItem() {
  let { data: item } = await admin.from("catalog_items").select("id, active").eq("sku", SKU).maybeSingle();
  if (!item) {
    const { data: novo, error } = await admin
      .from("catalog_items")
      .insert({ tenant_id: TENANT, sku: SKU, name: NOME, category: "E2E", active: true })
      .select("id")
      .single();
    if (error) throw new Error("falha ao criar item E2E boleto: " + error.message);
    item = { id: novo.id, active: true };
  } else if (!item.active) {
    await admin.from("catalog_items").update({ active: true }).eq("id", item.id);
  }
  await admin.from("item_prices").delete().eq("item_id", item.id);
  const { error: errPreco } = await admin
    .from("item_prices")
    .insert({ item_id: item.id, channel: "varejo", price: PRECO, min_quantity: 1 });
  if (errPreco) throw new Error("preço E2E boleto falhou: " + errPreco.message);
  const { data: est } = await admin.from("item_stock").select("stock_available").eq("item_id", item.id).maybeSingle();
  const disp = Number(est?.stock_available ?? 0);
  if (disp < 5) {
    await admin.rpc("register_stock_movement", {
      p_item_id: item.id, p_type: "entrada", p_quantity: 5 - disp,
      p_reference_type: "manual", p_reference_id: null, p_notes: "seed E2E boleto", p_created_by: null,
    });
  }
  return item.id;
}

async function devolverItem() {
  if (!itemId) return;
  const { data: est } = await admin.from("item_stock").select("stock_available").eq("item_id", itemId).maybeSingle();
  const disp = Number(est?.stock_available ?? 0);
  if (disp > 0) {
    await admin.rpc("register_stock_movement", {
      p_item_id: itemId, p_type: "ajuste", p_quantity: -disp,
      p_reference_type: "manual", p_reference_id: null, p_notes: "cleanup E2E boleto", p_created_by: null,
    });
  }
  await restaurarSaldoCd(admin, itemId, saldoCdAntes);
  await admin.from("catalog_items").update({ active: false }).eq("id", itemId);
}

async function criarComprador(email, nome) {
  const criado = await admin.auth.admin.createUser({ email, password: SENHA, email_confirm: true });
  const id = criado.data.user?.id;
  if (!id) throw new Error("falha ao criar " + email);
  const { error } = await admin.from("profiles").insert({
    id, tenant_id: TENANT, email, full_name: nome, role: "vendedor", status: "ativo",
  });
  if (error) throw new Error("profiles " + email + ": " + error.message);
  return id;
}

async function criarEmpresa(userId) {
  const { data: cli, error: errCli } = await admin
    .from("customers")
    .insert({ tenant_id: TENANT, name: "Empresa Boleto E2E", email: EMAIL_PJ, auth_user_id: userId })
    .select("id")
    .single();
  if (errCli) throw new Error("customers PJ: " + errCli.message);
  const { data: conta, error: errConta } = await admin
    .from("corporate_accounts")
    .insert({
      tenant_id: TENANT, customer_id: cli.id, razao_social: "EMPRESA BOLETO E2E LTDA", cnpj: CNPJ,
      status: "ativa", aprovado_em: new Date().toISOString(), limite_credito: 1000, prazo_dias: 30,
    })
    .select("id")
    .single();
  if (errConta) throw new Error("corporate_accounts: " + errConta.message);
  const { error: errBuyer } = await admin
    .from("corporate_buyers")
    .insert({ tenant_id: TENANT, account_id: conta.id, auth_user_id: userId, papel: "admin" });
  if (errBuyer) throw new Error("corporate_buyers: " + errBuyer.message);
  return conta.id;
}

// preferência do MP: lê só payment_methods (o token nunca aparece no log)
async function excluidosNoMp(pedidoId) {
  const { data } = await admin.from("orders").select("mp_preference_id").eq("id", pedidoId).maybeSingle();
  if (!data?.mp_preference_id) return null;
  const r = await fetch(`https://api.mercadopago.com/checkout/preferences/${data.mp_preference_id}`, {
    headers: { Authorization: `Bearer ${tokenMp}` },
  });
  if (!r.ok) return null;
  const pref = await r.json();
  return (pref?.payment_methods?.excluded_payment_types ?? []).map((x) => x.id).sort();
}

// --------------------------------------------------------------- tela ---
async function login(page, email) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", email);
  await page.fill("#senha", SENHA);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

async function abrirCheckout(page, nome) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => window.localStorage.removeItem("ndp_carrinho_v1"));
  await adicionarPelaPagina(page, BASE, SKU, 1);
  await page.goto(BASE + "/checkout", { waitUntil: "domcontentloaded" });
  const salvo = page.locator('label:has-text("Usar endereço salvo")');
  const novo = page.locator('input[placeholder="Nome completo"]');
  await salvo.or(novo).first().waitFor({ timeout: 30000 });
  if ((await salvo.count()) === 0) {
    await novo.fill(nome);
    await page.fill('input[placeholder="00000-000"]', "01310-100");
    await page.fill('input[placeholder="123"]', "1000");
    await page.locator('label:has-text("Rua") input').first().fill("Avenida Paulista");
    await page.locator('label:has-text("Bairro") input').first().fill("Bela Vista");
    await page.locator('label:has-text("Cidade") input').first().fill("São Paulo");
    await page.locator('label:has-text("UF") input').first().fill("SP");
  }
  const retirada = page.locator('[data-testid="entrega-frete"] label:has-text("Retirar na loja")');
  await retirada.waitFor({ timeout: 30000 });
  await retirada.click();
}

function opcoesPagamento(page) {
  return page.locator('label:has(input[name="pagamento"])');
}

(async () => {
  await limpar();
  itemId = await prepararItem();
  saldoCdAntes = await definirSaldoCd(admin, itemId, 10);

  const pfId = await criarComprador(EMAIL_PF, "Pessoa Fisica Boleto E2E");
  const pjId = await criarComprador(EMAIL_PJ, "Empresa Boleto E2E");
  const contaId = await criarEmpresa(pjId);

  const browser = await chromium.launch({ channel: "msedge", headless: true });

  // P) pessoa física
  const pagePf = await (await browser.newContext()).newPage();
  await login(pagePf, EMAIL_PF);
  await abrirCheckout(pagePf, "Pessoa Fisica Boleto E2E");
  const telaPf = (await pagePf.textContent("body")) || "";
  check("P0 selo do checkout: 'ou Pix à vista', sem boleto", telaPf.includes("ou Pix à vista") && !telaPf.includes("boleto à vista"));
  const ops = opcoesPagamento(pagePf);
  await ops.first().waitFor({ timeout: 30000 });
  const textosPf = (await ops.allTextContents()).map((t) => t.trim());
  check("P1 pessoa física vê Pix e Cartão", textosPf.some((t) => t.startsWith("Pix")) && textosPf.some((t) => t.startsWith("Cartão")), textosPf.join(" / "));
  check("P2 pessoa física não vê Boleto", !textosPf.some((t) => t.startsWith("Boleto")), `opções=${textosPf.length}`);
  await pagePf.click('button:has-text("Confirmar pedido")');
  const { pedidoId: pedidoPf } = await aguardarPedido(pagePf, admin, BASE);
  const { data: oPf } = await admin.from("orders").select("payment_method").eq("id", pedidoPf).maybeSingle();
  check("P3 pedido da pessoa física com Pix", oPf?.payment_method === "pix", `db=${oPf?.payment_method}`);
  if (mpAtivo) {
    const exc = await excluidosNoMp(pedidoPf);
    check("P4 Mercado Pago sem boleto e lotérica para pessoa física", JSON.stringify(exc) === JSON.stringify(["atm", "ticket"]), JSON.stringify(exc));
  } else {
    console.log("SKIP - P4 (Mercado Pago não configurado no .env.local)");
  }

  // J) pessoa jurídica ativa
  const pagePj = await (await browser.newContext()).newPage();
  await login(pagePj, EMAIL_PJ);
  await abrirCheckout(pagePj, "Empresa Boleto E2E");
  const opsPj = opcoesPagamento(pagePj);
  await opsPj.first().waitFor({ timeout: 30000 });
  const textosPj = (await opsPj.allTextContents()).map((t) => t.trim());
  check("J1 pessoa jurídica ativa vê Boleto", textosPj.some((t) => t.startsWith("Boleto")), textosPj.join(" / "));
  await opsPj.filter({ hasText: "Boleto" }).click();
  await pagePj.click('button:has-text("Confirmar pedido")');
  const { pedidoId: pedidoPj } = await aguardarPedido(pagePj, admin, BASE);
  const { data: oPj } = await admin.from("orders").select("payment_method").eq("id", pedidoPj).maybeSingle();
  check("J2 pedido da PJ grava boleto", oPj?.payment_method === "boleto", `db=${oPj?.payment_method}`);
  if (mpAtivo) {
    const exc = await excluidosNoMp(pedidoPj);
    // sem exclusão o MP devolve [{id:""}]: vale só "ticket/atm fora da lista"
    check("J3 Mercado Pago da PJ não exclui boleto", Array.isArray(exc) && !exc.includes("ticket") && !exc.includes("atm"), JSON.stringify(exc));
  } else {
    console.log("SKIP - J3 (Mercado Pago não configurado no .env.local)");
  }

  // J4) empresa bloqueada entre a tela e a confirmação: servidor recusa
  await abrirCheckout(pagePj, "Empresa Boleto E2E");
  await opsPj.filter({ hasText: "Boleto" }).click();
  await admin.from("corporate_accounts").update({ status: "bloqueada", motivo: "teste E2E boleto" }).eq("id", contaId);
  const { count: antes } = await admin.from("orders").select("id", { count: "exact", head: true }).eq("user_id", pjId);
  await pagePj.click('button:has-text("Confirmar pedido")');
  await pagePj.locator('p:has-text("Boleto disponível só para empresas cadastradas")').first().waitFor({ timeout: 30000 }).catch(() => {});
  const corpoJ4 = (await pagePj.textContent("body")) || "";
  const { count: depois } = await admin.from("orders").select("id", { count: "exact", head: true }).eq("user_id", pjId);
  check(
    "J4 empresa bloqueada: servidor recusa boleto e não cria pedido",
    corpoJ4.includes("Boleto disponível só para empresas cadastradas") && depois === antes,
    `pedidos antes=${antes} depois=${depois}`
  );
  await pagePj.reload({ waitUntil: "domcontentloaded" });
  await opcoesPagamento(pagePj).first().waitFor({ timeout: 30000 });
  const textosJ5 = (await opcoesPagamento(pagePj).allTextContents()).map((t) => t.trim());
  check("J5 empresa bloqueada não vê mais Boleto", !textosJ5.some((t) => t.startsWith("Boleto")), textosJ5.join(" / "));

  // L) limpeza
  await browser.close();
  await limpar();
  await devolverItem();
  const sobraPf = await acharUser(EMAIL_PF);
  const sobraPj = await acharUser(EMAIL_PJ);
  const { data: sobraConta } = await admin.from("corporate_accounts").select("id").eq("id", contaId);
  check("L1 dados de teste removidos", !sobraPf && !sobraPj && (sobraConta ?? []).length === 0);

  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nTOTAL ${resultados.length} | PASS ${resultados.length - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
})().catch(async (e) => {
  console.error("ERRO FATAL:", e);
  try { await limpar(); await devolverItem(); } catch {}
  process.exit(2);
});
