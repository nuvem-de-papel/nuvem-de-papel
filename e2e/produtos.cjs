/* E2E Produtos - Bloco 2 (0031): cadastro completo + importador por link.
 * Requisitos: npm run build && npm run start (:3000) + .env.local preenchido.
 * Rode: node e2e/produtos.cjs
 * Cobre: o form de produto grava os campos que ANTES eram "fantasma"
 * (fabricante, CST PIS/Cofins, base de calculo, CST IBS/CBS, cClassTrib,
 * GTIN tributavel, observacoes, nao-imprimir-preco, data reajuste) e a
 * ficha do fornecedor/embalagem (item_supplier_data: codigo fornecedor, ref
 * fabricante, qtd emb/master, GTIN inner/master, dimensoes e pesos emb e
 * master). GTIN master DUN-14 com DV errado e bloqueado no servidor. O
 * importador por link fica FECHADO e abre pelo botao "Busca web" do header
 * (o botao Importar sem link avisa) e o aviso sai no TOPO (ct-feed-topo).
 * Cleanup/restaura o catalogo anterior. */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");
const TENANT = "00000000-0000-0000-0000-000000000001";
const SKU_PROD = "SKU-E2E-PROD-0031";
// O P2g busca "pastel" no header: a zeragem 0034 apagou o produto ficticio que
// a suíte usava (mesma classe de dependencia da nota orfa do documentos.cjs),
// entao a propria suíte semeia o dela.
const SKU_PASTEL = `SKU-E2E-PASTEL-${Date.now()}`;

// dados do produto 114148 do Reval (mesmo do teste offline do parser)
const DUN14_OK = "17891027354944"; // DV do DUN-14 confere
const DUN14_RUIM = "17891027354945"; // DV final errado
const GTIN_INNER_OK = "7891027019150"; // EAN-13 da embalagem (DV confere)
const GTIN_REPETIDO = "7891027354947"; // EAN-13 valido, semeado no pastel (P3b)

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8").split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const env = lerEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const resultados = [];
function check(nome, cond, detalhe = "") {
  resultados.push({ ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}

async function login(page, email, senha) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", email);
  await page.fill("#senha", senha);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

async function esperarFeed(page, trecho, timeout = 20000) {
  await page.waitForFunction(
    (t) => (document.querySelector(".ct-feed")?.textContent || "").includes(t),
    trecho,
    { timeout }
  );
  return (await page.locator(".ct-feed").textContent()) || "";
}

async function main() {
  // guarda o catalogo anterior (restaura no final - nao pode deixar lixo)
  const { data: antes } = await admin
    .from("catalog_items")
    .select("id")
    .eq("sku", SKU_PROD)
    .maybeSingle();

  // se uma rodada anterior morreu no meio (crash), o lixo dela faz o P3/P4
  // falharem por SKU duplicado e o P9a por fornecedor ja existente - limpa
  // aqui para a suíte comecar sempre do zero, igual a limpeza final.
  if (antes) {
    const { data: recsLixo } = await admin.from("purchase_receipts").select("id").like("code", "REC-E2E-0033-%");
    const idsRec = (recsLixo ?? []).map((r) => r.id);
    if (idsRec.length) {
      await admin.from("purchase_receipt_items").delete().in("receipt_id", idsRec);
      await admin.from("purchase_receipts").delete().in("id", idsRec);
    }
    const { data: poisLixo } = await admin.from("purchase_order_items").select("id").eq("sku_snapshot", SKU_PROD);
    if (poisLixo?.length) await admin.from("purchase_order_items").delete().in("id", poisLixo.map((p) => p.id));
    await admin.from("purchase_orders").delete().like("code", "E2E-0033-%");
    await admin.from("suppliers").delete().like("name", "FORN E2E 0033 %");
    await admin.from("catalog_items").delete().eq("id", antes.id);
  }

  // seed do "pastel": apaga sobras de crash e semeia sempre (varredura por SKU
  // prefixo, a mesma logica do `antes` la em cima)
  await admin.from("catalog_items").delete().like("sku", "SKU-E2E-PASTEL-%");
  const { data: pastel, error: ePastel } = await admin
    .from("catalog_items")
    .insert({
      tenant_id: TENANT,
      sku: SKU_PASTEL,
      name: "Pastel de feira E2E (busca por nome)",
      active: true,
    })
    .select("id")
    .single();
  if (ePastel) throw new Error("seed pastel: " + ePastel.message);
  // P3b: o pastel fica dono do GTIN_REPETIDO (sai junto no cascade da limpeza)
  const { error: eGtinPastel } = await admin
    .from("item_fiscal_data")
    .upsert({ item_id: pastel.id, gtin: GTIN_REPETIDO });
  if (eGtinPastel) throw new Error("seed GTIN do pastel: " + eGtinPastel.message);

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());

    await login(page, EMAIL_MASTER, SENHA_MASTER);
    await page.goto(BASE + "/configuracoes/cadastro?tela=produto", { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Cadastro de produto" }).waitFor({ timeout: 15000 });
    check("P1 abre a tela de produto", true);

    // importador fechado por padrao; abre pelo botao "Busca web" do header
    // (o atalho Ctrl+Shift+[ saiu em 68c905b - 09/11/2026)
    await page.getByRole("button", { name: "Incluir" }).click();
    check("P2a Importar oculto por padrao", (await page.getByRole("button", { name: "Importar" }).count()) === 0);
    await page.getByRole("button", { name: "Busca web" }).click();
    // Importar sem link -> avisa (nao chama rede) e o aviso sai no TOPO
    await page.getByRole("button", { name: "Importar" }).click({ timeout: 10000 });
    const feedSemLink = await esperarFeed(page, "Cole o link");
    check("P2 Importar sem link avisa", feedSemLink.includes("Cole o link"), feedSemLink.trim());
    // desde ddaa2b2 o aviso do produto fica NO cabecalho, ao lado de Relatorio
    // (ct-feed-inline); as outras telas seguem com o banner ct-feed-topo
    check(
      "P2b aviso no cabecalho do produto (fora da barra de status)",
      (await page.locator(".ct-header .ct-feed-inline").count()) === 1 && (await page.locator(".ct-status .ct-feed").count()) === 0
    );

    // navegacao da lista no header (◀◀ ◀ ▶ ▶▶): 4 botoes e o proximo anda
    check("P2c 4 botoes de navegacao no header", (await page.locator(".ct-nav-prod button").count()) === 4);
    const descAntes = await page.inputValue("#ct-prod-descricao");
    await page.getByRole("button", { name: "Próximo produto" }).click();
    await page.waitForTimeout(300);
    const descDepois = await page.inputValue("#ct-prod-descricao");
    check("P2d proximo produto muda a ficha", descAntes !== descDepois, `${descAntes} -> ${descDepois}`);
    // volta pra ficha nova (prodId = null) pros asserts seguintes criarem um item
    await page.getByRole("button", { name: "Incluir" }).click();
    await page.waitForTimeout(200);

    // header novo: menu morto fora, busca presente, relatorio com 5 itens
    check(
      "P2e menu morto (Atualizacao/Relatorios/Listagem/Configuracao) removido",
      (await page.getByRole("button", { name: "Atualização" }).count()) === 0 &&
        (await page.getByRole("button", { name: "Listagem" }).count()) === 0
    );
    check("P2f campo de busca no header", (await page.locator("#ct-prod-busca").count()) === 1);
    await page.fill("#ct-prod-busca", "pastel");
    await page.waitForTimeout(300);
    const achados = await page.locator(".ct-drop button").count();
    check("P2g busca por nome (qualquer parte) acha produto", achados > 0, `${achados} achados`);
    // 17/12/2026: cada resultado mostra a foto (96px), o SKU e a linha igual a busca da home
    const primeiro = page.locator(".ct-drop-prod button.ct-drop-item").first();
    const fotoBox = await primeiro.locator("> :first-child").boundingBox().catch(() => null);
    check("P2g2 resultado da busca tem foto de 96px", !!fotoBox && Math.round(fotoBox.width) === 96 && Math.round(fotoBox.height) === 96, fotoBox ? `${Math.round(fotoBox.width)}x${Math.round(fotoBox.height)}` : "sem foto");
    check("P2g3 resultado mostra nome e SKU", (await primeiro.locator(".ct-drop-item-nome").count()) === 1 && (await primeiro.locator(".ct-drop-sub").innerText()).startsWith("SKU "));
    if (process.env.E2E_PRINT) {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: process.env.E2E_PRINT });
    }
    await page.fill("#ct-prod-busca", "");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    check(
      "P2h busca vazia nao deixa dropdown aberto",
      (await page.locator(".ct-drop").count()) === 0
    );
    await page.locator("#ct-btn-relatorio").click();
    await page.waitForTimeout(300);
    const relItens = await page.locator(".ct-drop[role='menu'] button").allInnerTexts();
    check(
      "P2i Relatorio abre menu com 5 relatorios",
      relItens.length === 5 && ["Entradas", "Saídas", "Estoque", "Patrimônio", "Inventário"].every((n) => relItens.some((t) => t.startsWith(n))),
      relItens.join(" | ")
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // 0033: linha financeira com 4 campos e as duas contas (custo x margem)
    const camposFin = await page.evaluate(() => {
      const m = document.getElementById("ct-prod-custo-medio");
      return {
        qtd: document.querySelectorAll("#ct-prod-custo, #ct-prod-margem, #ct-prod-custo-medio, #ct-prod-venda").length,
        medioDisabled: m ? m.disabled === true : false,
        medioReadOnly: m ? m.readOnly === true : false,
      };
    });
    check(
      "P2j linha financeira com 4 campos e Custo Medio so leitura",
      camposFin.qtd === 4 && camposFin.medioDisabled && camposFin.medioReadOnly,
      JSON.stringify(camposFin)
    );

    // conta 1: custo + margem -> calcula o preco de venda
    await page.fill("#ct-prod-custo", "R$ 10,00");
    await page.fill("#ct-prod-margem", "50,00%");
    await page.waitForTimeout(200);
    const vendaCalculada = await page.inputValue("#ct-prod-venda");
    check(
      "P2k custo + margem calcula o preco de venda (10 x 1,50 = 15)",
      vendaCalculada === "R$ 15,00",
      vendaCalculada
    );

    // conta 2: custo + preco de venda -> calcula a margem aplicada
    await page.fill("#ct-prod-custo", "R$ 20,00");
    await page.fill("#ct-prod-venda", "R$ 30,00");
    await page.waitForTimeout(200);
    const margemCalculada = await page.inputValue("#ct-prod-margem");
    check(
      "P2l custo + venda calcula a margem ((30-20)/20 = 50%)",
      margemCalculada === "50,00%",
      margemCalculada
    );

    // limpa os financeiros pros testes seguintes nao herdarem margem
    await page.fill("#ct-prod-custo", "");
    await page.fill("#ct-prod-margem", "");
    await page.fill("#ct-prod-venda", "");

    // GTIN master DUN-14 com DV errado -> bloqueado no servidor
    await page.fill("#ct-prod-descricao", "Produto E2E Bloco 2");
    await page.fill("#ct-prod-sku", SKU_PROD);
    await page.fill("#ct-prod-venda", "R$ 15,00");
    await page.fill("#ct-prod-gtin-master", DUN14_RUIM);
    await page.getByRole("button", { name: "Salvar" }).click();
    const feedDun = await esperarFeed(page, "GTIN master");
    const { data: itemRuim } = await admin.from("catalog_items").select("id").eq("sku", SKU_PROD).maybeSingle();
    check(
      "P3 GTIN master DUN-14 com DV errado bloqueado",
      feedDun.includes("GTIN master inválido") && !itemRuim,
      feedDun.trim()
    );

    // P3b (18/12/2026): produto NOVO com GTIN que ja e de outro produto e
    // recusado ANTES de gravar - antes o catalog_items ficava criado pela metade
    // (sem fiscal, preco nem estoque). fill() nao dispara o blur do GTIN.
    const gtinOriginal = await page.inputValue("#ct-prod-gtin");
    await page.fill("#ct-prod-gtin-master", DUN14_OK);
    await page.fill("#ct-prod-gtin", GTIN_REPETIDO);
    await page.getByRole("button", { name: "Salvar" }).click();
    const feedGtin = await esperarFeed(page, "GTIN já está cadastrado");
    const { data: itemMeio } = await admin.from("catalog_items").select("id").eq("sku", SKU_PROD).maybeSingle();
    check(
      "P3b GTIN repetido recusado sem deixar produto pela metade",
      feedGtin.includes("GTIN já está cadastrado") && !itemMeio,
      `${feedGtin.trim()} | item gravado=${!!itemMeio}`
    );
    await page.fill("#ct-prod-gtin", gtinOriginal);

    // preenche tudo (campos novos que agora gravam) e salva
    await page.fill("#ct-prod-custo", "R$ 12,50");
    await page.fill("#ct-prod-gtin-master", DUN14_OK);
    await page.fill("#ct-prod-gtin-inner", GTIN_INNER_OK);
    await page.fill("#ct-prod-fabricante", "Tilibra");
    await page.fill("#ct-prod-cstpis", "49");
    await page.fill("#ct-prod-cstcofins", "49");
    await page.fill("#ct-prod-icmsbase", "100,00%");
    await page.fill("#ct-prod-cstibscbs", "000");
    await page.fill("#ct-prod-cclasstrib", "000000");
    // GTIN tributavel nao tem mais campo proprio (saiu em ddaa2b2): grava
    // sempre igual ao codigo de barras da ficha (#ct-prod-gtin)
    const gtinFicha = (await page.inputValue("#ct-prod-gtin")).replace(/\D/g, "");
    // observacoes mora na aba "Observacoes"
    await page.getByRole("button", { name: /Observações/ }).click();
    await page.fill("#ct-prod-observacoes", "Capa dura, 160 fls, A5");
    await page.getByRole("button", { name: /Outros/ }).click();
    await page.fill("#ct-prod-forn-nome", "TILIBRA");
    await page.fill("#ct-prod-forn-sku", "114148");
    await page.fill("#ct-prod-forn-ref", "354945");
    await page.fill("#ct-prod-pack-qty", "4");
    await page.fill("#ct-prod-master-qty", "5");
    await page.fill("#ct-prod-emb-comp", "21,5");
    await page.fill("#ct-prod-emb-alt", "6,5");
    await page.fill("#ct-prod-emb-larg", "15,5");
    await page.fill("#ct-prod-emb-peso", "1,390");
    await page.fill("#ct-prod-mst-comp", "36");
    await page.fill("#ct-prod-mst-alt", "22,5");
    await page.fill("#ct-prod-mst-larg", "16,5");
    await page.fill("#ct-prod-mst-peso", "7,220");
    await page.check("#ct-prod-oculta-preco");
    await page.fill("#ct-prod-reajuste", "2026-10-14");
    await page.getByRole("button", { name: "Salvar" }).click();
    await esperarFeed(page, "Produto salvo");
    check("P4 produto completo salvo", true);

    // confere no banco: catalog_items + item_fiscal_data + item_supplier_data
    const { data: item } = await admin
      .from("catalog_items")
      .select(
        "id, fabricante, notes, hide_price_table, last_adjusted_at, item_fiscal_data(cst_pis, cst_cofins, icms_base_pct, cst_ibscbs, cclass_trib, gtin_tributavel), item_supplier_data(supplier_sku, manufacturer_ref, supplier_name, pack_qty, master_qty, gtin_inner, gtin_master, emb_comprimento_cm, emb_altura_cm, emb_largura_cm, emb_peso_kg, master_comprimento_cm, master_altura_cm, master_largura_cm, master_peso_kg, source_type)"
      )
      .eq("sku", SKU_PROD)
      .maybeSingle();

    const fisc = Array.isArray(item?.item_fiscal_data) ? item.item_fiscal_data[0] : item?.item_fiscal_data;
    const forn = Array.isArray(item?.item_supplier_data) ? item.item_supplier_data[0] : item?.item_supplier_data;

    check(
      "P5 campos 'fantasma' gravaram em catalog_items",
      item?.fabricante === "Tilibra" &&
        (item?.notes || "").includes("Capa dura") &&
        item?.hide_price_table === true &&
        String(item?.last_adjusted_at || "").startsWith("2026-10-14"),
      JSON.stringify({ fab: item?.fabricante, notes: item?.notes, oculto: item?.hide_price_table, reaj: item?.last_adjusted_at })
    );

    check(
      "P6 campos fiscais novos gravaram em item_fiscal_data",
      fisc?.cst_pis === "49" &&
        fisc?.cst_cofins === "49" &&
        Number(fisc?.icms_base_pct) === 100 &&
        fisc?.cst_ibscbs === "000" &&
        fisc?.cclass_trib === "000000" &&
        (fisc?.gtin_tributavel ?? "") === gtinFicha,
      JSON.stringify(fisc)
    );

    check(
      "P7 ficha do fornecedor/embalagem gravou em item_supplier_data",
      forn?.supplier_sku === "114148" &&
        forn?.manufacturer_ref === "354945" &&
        forn?.supplier_name === "TILIBRA" &&
        forn?.pack_qty === 4 &&
        forn?.master_qty === 5 &&
        forn?.gtin_inner === GTIN_INNER_OK &&
        forn?.gtin_master === DUN14_OK &&
        Number(forn?.emb_peso_kg) === 1.39 &&
        Number(forn?.master_peso_kg) === 7.22 &&
        forn?.source_type === "manual",
      JSON.stringify(forn)
    );

    // 0033: preco digitado vai para preco_custo; cost_price so e semeado
    // quando nao existe (custo medio mantido pelo Compras).
    const { data: fin } = await admin
      .from("item_commercial_data")
      .select("preco_custo, cost_price, margin_percent")
      .eq("item_id", item?.id)
      .maybeSingle();
    check(
      "P7b preco digitado gravou em preco_custo e cost_price semeado",
      Number(fin?.preco_custo) === 12.5 && Number(fin?.cost_price) === 12.5,
      JSON.stringify(fin)
    );

    // reload: tudo volta preenchido (persistiu de verdade)
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Cadastro de produto" }).waitFor({ timeout: 15000 });
    // abre o produto pela busca de SKU
    await page.fill("#ct-prod-sku", SKU_PROD);
    await page.locator(".ct-ac-list li", { hasText: SKU_PROD }).first().click({ timeout: 10000 });
    const embPesoReload = await page.inputValue("#ct-prod-emb-peso");
    const dunReload = await page.inputValue("#ct-prod-gtin-master");
    const cstpisReload = await page.inputValue("#ct-prod-cstpis");
    const fornSkuReload = await page.inputValue("#ct-prod-forn-sku");
    check(
      "P8 reload mostra a ficha completa persistida",
      dunReload === DUN14_OK &&
        fornSkuReload === "114148" &&
        cstpisReload === "49" &&
        embPesoReload.replace(",", ".").replace(/0+$/, "").startsWith("1.39"),
      `dun=${dunReload} fornSku=${fornSkuReload} cstpis=${cstpisReload} embPeso=${embPesoReload}`
    );

    // 0033 - produto que JA passou por nota de entrada: `cost_price` e a media
    // ponderada do Compras (0017), entao o preco digitado NAO pode sobrescrever.
    // Monta o fixture minimo fornecedor > PO > item > nota > item da nota.
    const ts = Date.now();
    const { data: fornFix, error: eForn } = await admin
      .from("suppliers")
      .insert({ tenant_id: TENANT, name: `FORN E2E 0033 ${ts}` })
      .select("id")
      .single();
    let fixtureOk = !!fornFix && !eForn;
    let ids = { po: null, poi: null, rec: null };
    if (fixtureOk) {
      const { data: po, error: ePo } = await admin
        .from("purchase_orders")
        .insert({
          tenant_id: TENANT,
          supplier_id: fornFix.id,
          code: `E2E-0033-${ts}`,
          idempotency_key: `e2e-0033-${ts}`,
          status: "recebido",
          total: 999.9,
        })
        .select("id")
        .single();
      const { data: poi, error: ePoi } = await admin
        .from("purchase_order_items")
        .insert({
          tenant_id: TENANT,
          purchase_order_id: po?.id,
          item_id: item?.id,
          sku_snapshot: SKU_PROD,
          name_snapshot: "Produto E2E Bloco 2",
          quantity: 10,
          unit_cost: 99.99,
          line_total: 999.9,
        })
        .select("id")
        .single();
      const { data: rec, error: eRec } = await admin
        .from("purchase_receipts")
        .insert({
          tenant_id: TENANT,
          purchase_order_id: po?.id,
          code: `REC-E2E-0033-${ts}`,
          idempotency_key: `rec-e2e-0033-${ts}`,
          status: "postado",
          total: 999.9,
        })
        .select("id")
        .single();
      const { error: eRi } = await admin.from("purchase_receipt_items").insert({
        tenant_id: TENANT,
        receipt_id: rec?.id,
        purchase_order_item_id: poi?.id,
        quantity: 10,
      });
      ids = { po: po?.id, poi: poi?.id, rec: rec?.id };
      fixtureOk = !ePo && !ePoi && !eRec && !eRi && !!poi && !!rec;
    }
    check("P9a fixture de nota de entrada montado", fixtureOk);

    if (fixtureOk) {
      // sentinela: o custo medio que o modulo de Compras manteria
      await admin.from("item_commercial_data").update({ cost_price: 99.99 }).eq("item_id", item.id);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Cadastro de produto" }).waitFor({ timeout: 15000 });
      await page.fill("#ct-prod-sku", SKU_PROD);
      await page.locator(".ct-ac-list li", { hasText: SKU_PROD }).first().click({ timeout: 10000 });
      const medioNoForm = await page.inputValue("#ct-prod-custo-medio");
      check("P9b Custo Medio mostra a media vinda do banco (99,99)", medioNoForm === "R$ 99,99", medioNoForm);

      await page.fill("#ct-prod-custo", "R$ 50,00");
      await page.getByRole("button", { name: "Salvar" }).click();
      await esperarFeed(page, "Produto salvo");

      const { data: fin9 } = await admin
        .from("item_commercial_data")
        .select("preco_custo, cost_price")
        .eq("item_id", item.id)
        .maybeSingle();
      check(
        "P9c preco digitado gravou e o custo medio NAO foi sobrescrito",
        Number(fin9?.preco_custo) === 50 && Number(fin9?.cost_price) === 99.99,
        JSON.stringify(fin9)
      );
    }

    // 0032: a foto cadastrada chega na VITRINE. ProductImage usa a URL real
    // quando existe e volta pra ilustrativa da categoria quando nao existe.
    // A rota intercepta o host do fornecedor e devolve um PNG: o teste nao
    // depende da rede nem do Reval estar no ar (e sem o intercept o onError
    // trocaria o src na hora, tornando a assercao uma corrida).
    const FOTO_REVAL = "https://www.reval.net/imagem/produtos/g/114148.jpg";
    const PNG_1PX = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    await page.getByRole("button", { name: /Outros/ }).click();
    await page.fill("#ct-prod-foto", FOTO_REVAL);
    const fotoPreenchida = await page.inputValue("#ct-prod-foto");
    await page.getByRole("button", { name: "Salvar" }).click();
    // o feed do salvamento anterior ainda esta na tela (texto identico), entao
    // espera a acao de servidor terminar de vez em vez de so o texto aparecer
    await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    const feedDepois = ((await page.locator(".ct-feed").textContent()) || "").trim();

    const { data: fotoBd } = await admin
      .from("catalog_items")
      .select("foto_url")
      .eq("id", item?.id)
      .maybeSingle();
    check(
      "P10a campo Foto (URL) gravou em catalog_items.foto_url",
      fotoBd?.foto_url === FOTO_REVAL,
      `campo="${fotoPreenchida}" bd=${JSON.stringify(fotoBd?.foto_url)} feed="${feedDepois}"`
    );

    await page.route("https://www.reval.net/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: PNG_1PX })
    );
    // roda DESLOGADO de proposito: o visitante da vitrine nao tem sessao, e o
    // caminho do dado (storefront -> RLS do anon) e diferente do do admin.
    await page.context().clearCookies();
    await page.goto(BASE + "/produtos", { waitUntil: "domcontentloaded" });
    let srcRemoto = null;
    try {
      srcRemoto = await page
        .locator(`img[src="${FOTO_REVAL}"]`)
        .first()
        .getAttribute("src", { timeout: 15000 });
    } catch {
      srcRemoto = null; // nao apareceu - o check abaixo reporta em vez de abortar
    }
    check("P10b vitrine renderiza a foto REAL do produto", srcRemoto === FOTO_REVAL, String(srcRemoto));

    // sem foto cadastrada -> ilustrativa da categoria ("bloco" casa caderno.jpg)
    await admin.from("catalog_items").update({ foto_url: null }).eq("id", item?.id);
    await page.reload({ waitUntil: "domcontentloaded" });
    // o card (ProductCard) envolve a imagem num link para /produtos/<sku>; o
    // nome fica em h3 > a, entao o card e achado pelo link, nao pelo texto
    const imgCard = page.locator(`a[href="/produtos/${SKU_PROD}"] img`).first();
    const srcIlustrativa = await imgCard
      .getAttribute("src", { timeout: 15000 })
      .then((s) => s || "")
      .catch(() => "card nao encontrado");
    check(
      "P10c sem foto cadastrada a vitrine volta pra ilustrativa",
      /^\/produtos\/.+\.(jpe?g|png|svg)$/i.test(srcIlustrativa),
      srcIlustrativa
    );

    // limpeza do fixture (na ordem das FKs) - antes de apagar o catalog_items,
    // porque purchase_order_items referencia o item sem cascade
    if (ids.rec) await admin.from("purchase_receipt_items").delete().eq("receipt_id", ids.rec);
    if (ids.rec) await admin.from("purchase_receipts").delete().eq("id", ids.rec);
    if (ids.poi) await admin.from("purchase_order_items").delete().eq("id", ids.poi);
    if (ids.po) await admin.from("purchase_orders").delete().eq("id", ids.po);
    if (fornFix?.id) await admin.from("suppliers").delete().eq("id", fornFix.id);
  } finally {
    await browser.close();
  }

  // limpeza: remove o produto do teste (cascade apaga as filhas) + o pastel
  await admin.from("catalog_items").delete().like("sku", "SKU-E2E-PASTEL-%");
  if (antes) {
    await admin.from("catalog_items").delete().eq("id", antes.id);
  } else {
    await admin.from("catalog_items").delete().eq("sku", SKU_PROD);
  }

  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nTOTAL ${resultados.length} | PASS ${resultados.length - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(1);
});
