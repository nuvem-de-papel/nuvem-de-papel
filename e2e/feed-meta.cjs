/* E2E Feed do catalogo Meta/WhatsApp (21/12/2026). So leitura: nao grava nada.
 * (M1-M3) /api/produtos/feed-meta responde CSV com o cabecalho que o Meta pede
 * (M4-M7) cada linha: 10 colunas, preco "0.00 BRL", disponibilidade valida,
 *         link e foto absolutos, SKU sem repetir
 * (M8)    preco do feed = varejo vigente no banco (nunca atacado)
 * (M9)    vai todo item ativo com preco, foto e saldo; sem saldo nao vai (regra do Joaquim)
 * (M10)   link do produto abre a pagina com o mesmo preco
 */
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8").split(/\r?\n/)) {
    const i = linha.indexOf("=");
    if (i > 0 && !linha.startsWith("#")) env[linha.slice(0, i)] = linha.slice(i + 1);
  }
  return env;
}
const ENV = lerEnv();
if (!(ENV.NEXT_PUBLIC_SUPABASE_URL || "").includes("cwfvxthfwbvpfjhsxpmc")) {
  throw new Error("feed-meta.cjs so roda contra o Supabase de staging");
}
const db = createClient(ENV.NEXT_PUBLIC_SUPABASE_URL, ENV.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = process.argv[2] || "http://localhost:3000";

const COLUNAS = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand", "item_group_id"];

let total = 0;
let falhas = 0;
function check(nome, ok, extra = "") {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nome}${extra ? " - " + extra : ""}`);
}

// CSV simples com aspas (o feed sempre poe aspas e nao tem quebra de linha dentro da celula)
function lerCsv(texto) {
  const linhas = texto.split("\n").filter((l) => l.length > 0);
  return linhas.map((linha) => {
    const cel = [];
    let atual = "";
    let dentro = false;
    for (let i = 0; i < linha.length; i++) {
      const ch = linha[i];
      if (dentro) {
        if (ch === '"' && linha[i + 1] === '"') {
          atual += '"';
          i++;
        } else if (ch === '"') dentro = false;
        else atual += ch;
      } else if (ch === '"') dentro = true;
      else if (ch === ",") {
        cel.push(atual);
        atual = "";
      } else atual += ch;
    }
    cel.push(atual);
    return cel;
  });
}

async function main() {
  const r = await fetch(`${BASE}/api/produtos/feed-meta`);
  check("M1 feed responde 200", r.status === 200, String(r.status));
  check("M2 tipo text/csv", (r.headers.get("content-type") || "").startsWith("text/csv"), r.headers.get("content-type"));
  const tabela = lerCsv(await r.text());
  check("M3 cabecalho do Meta", JSON.stringify(tabela[0]) === JSON.stringify(COLUNAS), JSON.stringify(tabela[0]));
  const itens = tabela.slice(1).map((c) => Object.fromEntries(COLUNAS.map((k, i) => [k, c[i]])));
  const colunasOk = tabela.slice(1).every((c) => c.length === COLUNAS.length);
  check("M4 feed tem itens e 10 colunas em todos", itens.length > 0 && colunasOk, `${itens.length} itens`);
  const ruins = itens.filter(
    (p) =>
      !/^\d+\.\d{2} BRL$/.test(p.price) ||
      p.availability !== "in stock" ||
      p.condition !== "new" ||
      !p.title ||
      !p.description ||
      !p.brand
  );
  check("M5 preco, disponibilidade e campos obrigatorios", ruins.length === 0, ruins.slice(0, 2).map((p) => p.id).join(" "));
  const naoAbsolutos = itens.filter((p) => !/^https?:\/\//.test(p.link) || !/^https?:\/\//.test(p.image_link));
  check("M6 link e foto absolutos", naoAbsolutos.length === 0, naoAbsolutos.slice(0, 2).map((p) => p.id).join(" "));
  check("M7 SKU sem repetir", new Set(itens.map((p) => p.id)).size === itens.length);

  // M8: preco de varejo vigente (menor faixa) de cada SKU do feed, conferido no banco
  const agora = new Date().toISOString();
  const { data: precos, error } = await db
    .from("item_prices")
    .select("price, channel, min_quantity, valid_from, catalog_items!inner(id, sku, active, foto_url, item_images(url, position))")
    .eq("catalog_items.active", true)
    .lte("valid_from", agora)
    .or(`valid_until.is.null,valid_until.gt.${agora}`)
    .order("min_quantity", { ascending: true })
    .order("valid_from", { ascending: false });
  if (error) throw error;
  const varejo = new Map();
  const atacado = new Map();
  const temFoto = new Map();
  const idDoSku = new Map();
  for (const row of precos) {
    const sku = row.catalog_items.sku;
    idDoSku.set(sku, row.catalog_items.id);
    const alvo = row.channel === "varejo" ? varejo : row.channel === "atacado" ? atacado : null;
    if (alvo && !alvo.has(sku)) alvo.set(sku, Number(row.price));
    const imgs = row.catalog_items.item_images || [];
    temFoto.set(sku, !!(imgs.find((i) => i.position === 0)?.url || row.catalog_items.foto_url));
  }
  const divergentes = itens.filter((p) => Number(p.price.split(" ")[0]).toFixed(2) !== (varejo.get(p.id) ?? -1).toFixed(2));
  const comAtacadoDiferente = itens.filter((p) => atacado.has(p.id) && atacado.get(p.id) !== varejo.get(p.id)).length;
  check(
    "M8 preco do feed = varejo do banco",
    divergentes.length === 0,
    `${comAtacadoDiferente} itens com atacado diferente conferidos; divergentes: ${divergentes.slice(0, 3).map((p) => p.id).join(" ")}`
  );

  // M9: ativo com varejo > 0, foto e saldo esta no feed; sem saldo nao esta
  const { data: saldos, error: errSaldo } = await db.from("item_stock_cd_public").select("item_id, stock_on_hand");
  if (errSaldo) throw errSaldo;
  const saldo = new Map(saldos.map((s) => [s.item_id, Number(s.stock_on_hand)]));
  const noFeed = new Set(itens.map((p) => p.id));
  const comSaldo = (sku) => (saldo.get(idDoSku.get(sku)) ?? 0) > 0;
  const faltando = [...varejo.entries()].filter(([sku, preco]) => preco > 0 && temFoto.get(sku) && comSaldo(sku) && !noFeed.has(sku)).map(([sku]) => sku);
  const semSaldoNoFeed = itens.filter((p) => !comSaldo(p.id)).map((p) => p.id);
  const semSaldoFora = [...varejo.keys()].filter((sku) => !comSaldo(sku)).length;
  check("M9 vai todo ativo com preco, foto e saldo", faltando.length === 0, faltando.slice(0, 5).join(" "));
  check("M9b sem saldo fica fora do feed", semSaldoNoFeed.length === 0, `${semSaldoFora} sem saldo fora; no feed: ${semSaldoNoFeed.slice(0, 3).join(" ")}`);

  // M10: o link abre a pagina do produto com o mesmo preco (um simples e um modelo de grade, se houver)
  const amostra = [itens.find((p) => !p.item_group_id), itens.find((p) => p.link.includes("?v="))].filter(Boolean);
  for (const p of amostra) {
    const pg = await fetch(p.link.replace(/^https?:\/\/[^/]+/, BASE));
    const html = await pg.text();
    const reais = Number(p.price.split(" ")[0]).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    check(`M10 ${p.id} abre a pagina com o preco ${reais}`, pg.status === 200 && html.includes(reais), String(pg.status));
  }
  check("M11 amostra cobre item simples", amostra.length >= 1, `${amostra.length} na amostra`);

  console.log(`TOTAL ${total} | PASS ${total - falhas} | FAIL ${falhas}`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
