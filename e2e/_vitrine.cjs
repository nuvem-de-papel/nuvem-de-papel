/* Helpers E2E da vitrine nova (17/11/2026).
 * Desde o redesenho (PRs #29-#31) a lista /produtos NAO tem botao de
 * carrinho: o item entra pela pagina do produto (/produtos/<SKU>), botao
 * "Adicionar ao carrinho" (ProductActions grande).
 * 0062 (17/12/2026): a vitrine le o saldo LIVRE do produto
 * (item_stock_cd_public = item_stock_public.stock_available = CD+DP+LJ menos
 * o reservado). O saldo por local e o ledger andam juntos (gatilhos da 0062),
 * entao as suites acertam o saldo pelo ledger. Saldo 0 = "sob consulta". */

// Deixa o saldo livre do item igual a qtd (ajuste da diferenca no ledger; o
// gatilho da 0062 espelha nos locais). Devolve o saldo anterior.
async function definirSaldoCd(admin, itemId, qtd) {
  const { data: antes } = await admin
    .from("item_stock")
    .select("stock_available")
    .eq("item_id", itemId)
    .maybeSingle();
  const atual = antes ? Number(antes.stock_available) : 0;
  const diff = qtd - atual;
  if (diff !== 0) {
    const { error } = await admin.rpc("register_stock_movement", {
      p_item_id: itemId, p_type: "ajuste", p_quantity: diff,
      p_reference_type: "manual", p_reference_id: null, p_notes: "saldo E2E vitrine", p_created_by: null,
    });
    if (error) throw new Error("saldo da vitrine falhou: " + error.message);
  }
  return antes ? atual : null;
}

// 0062: nada a desfazer. Cada suite ja zera ou devolve o ledger na limpeza, e
// o saldo por local acompanha o ledger sozinho.
async function restaurarSaldoCd() {}

// Abre /produtos/<sku>, ajusta a quantidade e clica "Adicionar ao carrinho".
// Nome exato: os cards do "Combina com" usam "Adicionar <nome> ao carrinho".
async function adicionarPelaPagina(page, base, sku, qtd = 1) {
  await page.goto(`${base}/produtos/${encodeURIComponent(sku)}`, { waitUntil: "domcontentloaded" });
  const btn = page.getByRole("button", { name: "Adicionar ao carrinho", exact: true });
  await btn.waitFor({ timeout: 15000 });
  for (let i = 1; i < qtd; i++) {
    await page.getByRole("button", { name: "Aumentar quantidade" }).click();
  }
  await btn.click();
  await page.getByRole("button", { name: "Adicionado", exact: true }).waitFor({ timeout: 5000 }).catch(() => {});
}

// 19/11/2026: depois de "Confirmar pedido" o checkout vai para
// /conta/pedidos?novo=<id> (sem token do MP) OU para o Mercado Pago (com
// MERCADOPAGO_ACCESS_TOKEN no .env.local). No MP o pedido e achado pelo
// pref_id da URL (= orders.mp_preference_id). Devolve { pedidoId, foiMp } e
// deixa a pagina em /conta/pedidos?novo=<id> nos dois casos.
async function aguardarPedido(page, admin, base, timeout = 25000) {
  await page.waitForURL(
    (u) => /\/conta\/pedidos/.test(u.pathname) || /mercadopago\./.test(u.hostname),
    { timeout }
  );
  const url = new URL(page.url());
  if (!/mercadopago\./.test(url.hostname)) {
    return { pedidoId: url.searchParams.get("novo"), foiMp: false };
  }
  const pref = url.searchParams.get("pref_id");
  const { data } = await admin.from("orders").select("id").eq("mp_preference_id", pref).maybeSingle();
  const pedidoId = data?.id ?? null;
  if (pedidoId) await page.goto(`${base}/conta/pedidos?novo=${pedidoId}`, { waitUntil: "domcontentloaded" });
  return { pedidoId, foiMp: true };
}

module.exports = { definirSaldoCd, restaurarSaldoCd, adicionarPelaPagina, aguardarPedido };
