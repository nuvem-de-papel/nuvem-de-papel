/* E2E FRETE FRENET (23/12/2026) — cotação em tempo real com tabela de reserva.
 * A Frenet NÃO é chamada de verdade: esta suíte sobe um mock em
 * 127.0.0.1:3999 e o servidor da loja precisa apontar para ele, com token
 * falso (o token real do .env.local nunca chega ao mock):
 *
 *   PowerShell:
 *   $env:FRENET_API_URL="http://127.0.0.1:3999"; $env:FRENET_TOKEN="token-falso-e2e-frenet"; npm run start
 *
 * Com o mock desligado (as outras suítes), a conexão é recusada na hora e o
 * checkout cai na tabela freight_tabelas: frete.cjs segue valendo.
 *
 * Cobre: serviços sem erro viram opções (o com Error some), corpo enviado
 * (token, CEPs, caixa padrão 20x11x5 0,3 kg, valor declarado), embalagem do
 * cadastro quando é de 1 unidade, pedido com Jadlog grava frete/total/audit,
 * valor recalculado no servidor, Frenet fora (HTTP 500) e lenta (> 5 s)
 * caem na tabela, e opção que sumiu na confirmação é recusada. */
const http = require("http");
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const { definirSaldoCd, restaurarSaldoCd, adicionarPelaPagina, aguardarPedido } = require("./_vitrine.cjs");

const BASE = "http://localhost:3000";
const PORTA_MOCK = 3999;
const TOKEN_FALSO = "token-falso-e2e-frenet";
const EMAIL = "e2e-frenet@nuvem-de-papel.com.br";
const SENHA = "E2e#2026Test";
const TENANT = "00000000-0000-0000-0000-000000000001";
const CEP = "01310-100";
const SKU = "SKU-E2E-FRENET";
const NOME = "Caneta E2E Frenet";
const PRECO = 22.9;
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

function brl(v) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

const env = lerEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ---------------------------------------------------------------- mock --
// modo: "ok" | "caro" (Jadlog mais cara) | "erro500" | "lento" (6 s)
let modo = "ok";
const recebidos = [];
const SERVICOS_OK = [
  { Carrier: "Correios", ServiceCode: "03298", ServiceDescription: "PAC", ShippingPrice: "10.77", DeliveryTime: "5", Error: false },
  { Carrier: "Correios", ServiceCode: "03220", ServiceDescription: "SEDEX", ShippingPrice: "8.95", DeliveryTime: "1", Error: false },
  { Carrier: "Jadlog", ServiceCode: "F_3", ServiceDescription: "Package", ShippingPrice: "14.53", DeliveryTime: "5", Error: false },
  { Carrier: "Correios", ServiceCode: "04227", ServiceDescription: "Mini Envios", ShippingPrice: "0", Error: true, Msg: "Dimensões máximas excedidas para o PAC MINI" },
];

const mock = http.createServer((req, res) => {
  let corpo = "";
  req.on("data", (c) => (corpo += c));
  req.on("end", () => {
    let json = null;
    try { json = JSON.parse(corpo); } catch {}
    // guarda só se o token bateu (nunca o valor), o caminho e o corpo
    recebidos.push({ caminho: req.url, tokenOk: req.headers.token === TOKEN_FALSO, corpo: json });
    const responder = () => {
      if (modo === "erro500") {
        res.writeHead(500, { "Content-Type": "application/json" });
        return res.end('{"Message":"erro simulado"}');
      }
      const servicos = SERVICOS_OK.map((s) =>
        modo === "caro" && s.ServiceCode === "F_3" ? { ...s, ShippingPrice: "19.99" } : s
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ShippingSevicesArray: servicos, Timeout: 5000 }));
    };
    if (modo === "lento") setTimeout(responder, 6000);
    else responder();
  });
});

// ------------------------------------------------------------- dados ----
async function acharUser(email) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  return (data?.users ?? []).find((u) => u.email === email) ?? null;
}

async function limpar() {
  const u = await acharUser(EMAIL);
  if (!u) return;
  const { data: pedidos } = await admin.from("orders").select("id, status").eq("user_id", u.id);
  for (const p of pedidos ?? []) {
    if (p.status === "aguardando_pagamento") await admin.rpc("release_order_stock", { p_order_id: p.id });
    await admin.from("order_items").delete().eq("order_id", p.id);
    await admin.from("orders").delete().eq("id", p.id);
  }
  await admin.from("addresses").delete().eq("user_id", u.id);
  await admin.from("customers").delete().eq("email", EMAIL);
  await admin.from("profiles").delete().eq("id", u.id);
  await admin.auth.admin.deleteUser(u.id);
}

async function prepararItem() {
  let { data: item } = await admin.from("catalog_items").select("id, active").eq("sku", SKU).maybeSingle();
  if (!item) {
    const { data: novo, error } = await admin
      .from("catalog_items")
      .insert({ tenant_id: TENANT, sku: SKU, name: NOME, category: "E2E", active: true })
      .select("id")
      .single();
    if (error) throw new Error("falha ao criar item E2E frenet: " + error.message);
    item = { id: novo.id, active: true };
  } else if (!item.active) {
    await admin.from("catalog_items").update({ active: true }).eq("id", item.id);
  }
  await admin.from("item_prices").delete().eq("item_id", item.id);
  const { error: errPreco } = await admin
    .from("item_prices")
    .insert({ item_id: item.id, channel: "varejo", price: PRECO, min_quantity: 1 });
  if (errPreco) throw new Error("preco E2E frenet falhou: " + errPreco.message);
  // sem peso fiscal e sem embalagem: começa na caixa padrão
  await admin.from("item_fiscal_data").delete().eq("item_id", item.id);
  await admin.from("item_supplier_data").delete().eq("item_id", item.id);
  const { data: est } = await admin.from("item_stock").select("stock_available").eq("item_id", item.id).maybeSingle();
  const disp = Number(est?.stock_available ?? 0);
  if (disp < 5) {
    await admin.rpc("register_stock_movement", {
      p_item_id: item.id, p_type: "entrada", p_quantity: 5 - disp,
      p_reference_type: "manual", p_reference_id: null, p_notes: "seed E2E frenet", p_created_by: null,
    });
  }
  return item.id;
}

async function devolverItem() {
  if (!itemId) return;
  await admin.from("item_supplier_data").delete().eq("item_id", itemId);
  const { data: est } = await admin.from("item_stock").select("stock_available").eq("item_id", itemId).maybeSingle();
  const disp = Number(est?.stock_available ?? 0);
  if (disp > 0) {
    await admin.rpc("register_stock_movement", {
      p_item_id: itemId, p_type: "ajuste", p_quantity: -disp,
      p_reference_type: "manual", p_reference_id: null, p_notes: "cleanup E2E frenet", p_created_by: null,
    });
  }
  await restaurarSaldoCd(admin, itemId, saldoCdAntes);
  await admin.from("catalog_items").update({ active: false }).eq("id", itemId);
}

async function login(page) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", EMAIL);
  await page.fill("#senha", SENHA);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
}

// carrinho sempre com 1 unidade: zera o storage e adiciona pela página
async function abrirCheckout(page) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => window.localStorage.removeItem("ndp_carrinho_v1"));
  await adicionarPelaPagina(page, BASE, SKU, 1);
  await page.goto(BASE + "/checkout", { waitUntil: "domcontentloaded" });
  // a partir do 2º pedido o endereço fica salvo e o formulário já vem com ele
  const salvo = page.locator('label:has-text("Usar endereço salvo")');
  const novo = page.locator('input[placeholder="Nome completo"]');
  await salvo.or(novo).first().waitFor({ timeout: 30000 });
  if ((await salvo.count()) === 0) {
    await novo.fill("Comprador Frenet E2E");
    await page.fill('input[placeholder="00000-000"]', CEP);
    await page.fill('input[placeholder="123"]', "1000");
    await page.locator('label:has-text("Rua") input').first().fill("Avenida Paulista");
    await page.locator('label:has-text("Bairro") input').first().fill("Bela Vista");
    await page.locator('label:has-text("Cidade") input').first().fill("São Paulo");
    await page.locator('label:has-text("UF") input').first().fill("SP");
  }
  const entrega = page.locator('[data-testid="entrega-frete"]');
  await entrega.locator('label:has-text("Retirar na loja")').waitFor({ timeout: 30000 });
  return entrega;
}

async function tabelaEsperada(origem) {
  const { data: linhas } = await admin
    .from("freight_tabelas")
    .select("servico, valor, prazo_dias, peso_ate")
    .eq("tenant_id", TENANT)
    .eq("origem_cep", origem)
    .eq("destino_regiao", CEP.replace(/\D/g, "")[0])
    .gte("peso_ate", 0.3)
    .order("peso_ate", { ascending: true });
  const r = {};
  for (const svc of ["pac", "sedex"]) {
    const l = (linhas ?? []).find((x) => x.servico === svc);
    if (l) r[svc] = Number(l.valor);
  }
  return r;
}

(async () => {
  await new Promise((ok, falha) => {
    mock.once("error", falha);
    mock.listen(PORTA_MOCK, "127.0.0.1", ok);
  });

  await limpar();
  itemId = await prepararItem();
  saldoCdAntes = await definirSaldoCd(admin, itemId, 10);

  const { data: empresa } = await admin.from("tenant_company").select("*").eq("tenant_id", TENANT).maybeSingle();
  // 0065: expedicao primeiro, senao o fiscal (src/lib/frete-origem.ts)
  const cepExp = String(empresa?.endereco_expedicao?.cep ?? "").replace(/\D/g, "");
  const origem = cepExp.length === 8 ? cepExp : String(empresa?.endereco?.cep ?? "").replace(/\D/g, "");

  const criado = await admin.auth.admin.createUser({ email: EMAIL, password: SENHA, email_confirm: true });
  const userId = criado.data.user?.id;
  if (!userId) throw new Error("falha ao criar comprador E2E frenet");
  await admin.from("profiles").insert({
    id: userId, tenant_id: TENANT, email: EMAIL, full_name: "Comprador Frenet E2E", role: "vendedor", status: "ativo",
  });

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await (await browser.newContext()).newPage();
  await login(page);

  // A) Frenet ok: 3 serviços sem erro viram opções, o com erro some
  modo = "ok";
  recebidos.length = 0;
  let entrega = await abrirCheckout(page);
  await entrega.locator('label:has-text("Jadlog Package")').waitFor({ timeout: 30000 });
  const txtPac = (await entrega.locator('label:has-text("Correios PAC")').textContent()) || "";
  const txtSedex = (await entrega.locator('label:has-text("Correios SEDEX")').textContent()) || "";
  const txtJad = (await entrega.locator('label:has-text("Jadlog Package")').textContent()) || "";
  check("A1 mock da Frenet foi chamado pelo servidor", recebidos.length >= 1, `chamadas=${recebidos.length}`);
  check("A2 Correios PAC com valor e prazo da Frenet", txtPac.includes(brl(10.77)) && txtPac.includes("5 dias"), txtPac.trim());
  check("A3 Correios SEDEX com valor e prazo da Frenet", txtSedex.includes(brl(8.95)) && txtSedex.includes("1 dia útil"), txtSedex.trim());
  check("A4 Jadlog Package aparece", txtJad.includes(brl(14.53)), txtJad.trim());
  check("A5 serviço com erro (Mini Envios) não aparece", (await entrega.locator('label:has-text("Mini Envios")').count()) === 0);
  check("A6 retirada continua disponível", (await entrega.locator('label:has-text("Retirar na loja")').count()) === 1);

  // B) corpo enviado à Frenet
  if (recebidos.length === 0) {
    throw new Error('o servidor não chamou o mock: suba com $env:FRENET_API_URL="http://127.0.0.1:3999"; $env:FRENET_TOKEN="token-falso-e2e-frenet"; npm run start');
  }
  const ult = recebidos[recebidos.length - 1] || {};
  const c = ult.corpo || {};
  const vol = (c.ShippingItemArray || [])[0] || {};
  check("B1 caminho /shipping/quote e token no header", ult.caminho === "/shipping/quote" && ult.tokenOk === true, ult.caminho);
  check("B2 CEPs de origem (loja) e destino", c.SellerCEP === origem && c.RecipientCEP === CEP.replace(/\D/g, ""), `${c.SellerCEP} -> ${c.RecipientCEP}`);
  check(
    "B3 sem cadastro de embalagem usa a caixa padrão 20x11x5 e 0,3 kg",
    vol.Length === 20 && vol.Width === 11 && vol.Height === 5 && vol.Weight === 0.3 && vol.Quantity === 1,
    JSON.stringify(vol)
  );
  check("B4 valor declarado = preço do item", Number(c.ShipmentInvoiceValue) === PRECO, String(c.ShipmentInvoiceValue));

  // C) pedido com Jadlog: frete e total do servidor, audit com transportadora
  await entrega.locator('label:has-text("Jadlog Package")').click();
  await page.click('button:has-text("Confirmar pedido")');
  const { pedidoId } = await aguardarPedido(page, admin, BASE);
  const { data: pedido } = await admin.from("orders").select("frete, total_amount").eq("id", pedidoId).maybeSingle();
  check("C1 orders.frete = 14,53 (Jadlog)", Number(pedido?.frete) === 14.53, `db=${pedido?.frete}`);
  check("C2 total = item + frete", Number(pedido?.total_amount) === Math.round((PRECO + 14.53) * 100) / 100, `db=${pedido?.total_amount}`);
  const { data: audit } = await admin
    .from("audit_log").select("after").eq("entity_id", pedidoId).eq("action", "pedido.criar").limit(1).maybeSingle();
  const fa = audit?.after?.frete || {};
  check(
    "C3 audit grava id, transportadora, serviço e fonte",
    fa.modalidade === "frenet-F_3" && fa.transportadora === "Jadlog" && fa.servico === "Package" && fa.fonte === "frenet",
    JSON.stringify(fa)
  );

  // D) embalagem de 1 unidade no cadastro vai para a Frenet
  await admin.from("item_supplier_data").insert({
    tenant_id: TENANT, item_id: itemId, supplier_sku: "E2E-FRENET-EMB", source_type: "manual",
    pack_qty: 1, emb_comprimento_cm: 16, emb_altura_cm: 4, emb_largura_cm: 9, emb_peso_kg: 0.12,
  });
  recebidos.length = 0;
  entrega = await abrirCheckout(page);
  await entrega.locator('label:has-text("Jadlog Package")').waitFor({ timeout: 30000 });
  const volD = ((recebidos[recebidos.length - 1] || {}).corpo?.ShippingItemArray || [])[0] || {};
  check(
    "D1 medidas e peso da embalagem do cadastro",
    volD.Length === 16 && volD.Height === 4 && volD.Width === 9 && volD.Weight === 0.12,
    JSON.stringify(volD)
  );

  // E) preço mudou entre a tela e a confirmação: vale o do servidor
  modo = "caro";
  await entrega.locator('label:has-text("Jadlog Package")').click();
  await page.click('button:has-text("Confirmar pedido")');
  const { pedidoId: pedidoE } = await aguardarPedido(page, admin, BASE);
  const { data: pE } = await admin.from("orders").select("frete").eq("id", pedidoE).maybeSingle();
  check("E1 frete recalculado no servidor (19,99, não 14,53 da tela)", Number(pE?.frete) === 19.99, `db=${pE?.frete}`);
  await admin.from("item_supplier_data").delete().eq("item_id", itemId);

  // F) opção da Frenet some na confirmação (Frenet caiu): pedido recusado
  modo = "ok";
  entrega = await abrirCheckout(page);
  await entrega.locator('label:has-text("Jadlog Package")').waitFor({ timeout: 30000 });
  await entrega.locator('label:has-text("Jadlog Package")').click();
  modo = "erro500";
  await page.click('button:has-text("Confirmar pedido")');
  await page.locator('p:has-text("As opções de frete mudaram")').first().waitFor({ timeout: 30000 }).catch(() => {});
  const corpoF = (await page.textContent("body")) || "";
  check(
    "F1 opção que sumiu é recusada com aviso",
    corpoF.includes("As opções de frete mudaram") && page.url().includes("/checkout"),
    page.url()
  );

  // G) Frenet fora (HTTP 500): tabela de reserva
  const tab = await tabelaEsperada(origem);
  entrega = await abrirCheckout(page);
  await entrega.locator('label:has-text("Correios PAC")').waitFor({ timeout: 30000 });
  const txtG = (await entrega.locator('label:has-text("Correios PAC")').textContent()) || "";
  check(
    "G1 Frenet com erro 500: PAC da tabela de reserva",
    tab.pac != null && txtG.includes(brl(tab.pac)) && (await entrega.locator('label:has-text("Jadlog")').count()) === 0,
    `ui="${txtG.trim()}" tabela=${tab.pac}`
  );

  // H) Frenet lenta (6 s > 5 s): tabela de reserva em pouco mais de 5 s
  modo = "lento";
  const t0 = Date.now();
  entrega = await abrirCheckout(page);
  await entrega.locator('label:has-text("Correios PAC")').waitFor({ timeout: 30000 });
  const ms = Date.now() - t0;
  const txtH = (await entrega.locator('label:has-text("Correios PAC")').textContent()) || "";
  check(
    "H1 Frenet lenta: cai na tabela (timeout de 5 s)",
    tab.pac != null && txtH.includes(brl(tab.pac)) && (await entrega.locator('label:has-text("Jadlog")').count()) === 0,
    `ui="${txtH.trim()}" em ${ms} ms`
  );

  // I) limpeza
  modo = "ok";
  await browser.close();
  await limpar();
  await devolverItem();
  const depois = await acharUser(EMAIL);
  const { data: sobra } = await admin.from("orders").select("id").eq("user_id", userId);
  check("I1 dados de teste removidos", !depois && (sobra ?? []).length === 0);

  mock.close();
  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nTOTAL ${resultados.length} | PASS ${resultados.length - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
})().catch(async (e) => {
  console.error("ERRO FATAL:", e);
  try { await limpar(); await devolverItem(); } catch {}
  mock.close();
  process.exit(2);
});
