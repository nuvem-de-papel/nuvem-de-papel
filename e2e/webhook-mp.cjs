// E2E do webhook Mercado Pago (10/12/2026) — sem navegador.
// Cobre as 2 correções do go-live:
//  1) idempotência por status: o MESMO pagamento mandando pending e depois
//     approved é processado 2x (antes o 2º virava "duplicado" e o pedido pago
//     ficava em aguardando_pagamento);
//  2) recusa/cancelamento nunca derrubam pedido pago; recusa não cancela
//     pedido aguardando (o cliente tenta de novo); approved em pedido
//     cancelado não reabre, gera alerta (audit + e-mail de avisos).
// Requer: servidor em http://localhost:3000 com .env.local do staging
// (MP_MOCK=1 e MP_WEBHOOK_SECRET definidos). Pedidos sem itens: settle e
// release de estoque viram no-op.

const { createClient } = require("@supabase/supabase-js");
const { createHmac } = require("crypto");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const TENANT = "00000000-0000-0000-0000-000000000001";
const EMAIL_CLI = "e2e-webhook-mp@nuvem-de-papel.com.br";
const PAG = {
  A1: "e2e-wmp-a1",
  A2: "e2e-wmp-a2",
  B1: "e2e-wmp-b1",
  B2: "e2e-wmp-b2",
  C1: "e2e-wmp-c1",
  C2: "e2e-wmp-c2",
  D1: "e2e-wmp-d1",
  F2: "e2e-wmp-f2",
  F3: "e2e-wmp-f3",
};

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

async function enviarWebhook(pagId, pedidoId, status) {
  const ts = String(Math.floor(Date.now() / 1000));
  const requestId = "e2e-wmp-req-" + pagId + "-" + status;
  const manifesto = `id:${pagId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac("sha256", env.MP_WEBHOOK_SECRET).update(manifesto).digest("hex");
  const corpo = JSON.stringify({ type: "payment", data: { id: pagId }, status, external_reference: pedidoId });
  const resp = await fetch(BASE + "/api/webhooks/mercadopago", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-signature": `ts=${ts},v1=${v1}`,
      "x-request-id": requestId,
    },
    body: corpo,
  });
  return { status: resp.status, json: await resp.json().catch(() => ({})) };
}

async function statusPedido(id) {
  const { data } = await admin.from("orders").select("status").eq("id", id).maybeSingle();
  return data?.status ?? null;
}

let clienteId = null;
async function criarPedido() {
  const { data, error } = await admin
    .from("orders")
    .insert({
      tenant_id: TENANT,
      customer_id: clienteId,
      channel: "varejo",
      status: "aguardando_pagamento",
      total_amount: 10,
    })
    .select("id")
    .single();
  if (error) throw new Error("falha ao criar pedido: " + error.message);
  return data.id;
}

async function limpar() {
  await admin.from("webhook_events").delete().eq("provider", "mercadopago").in("external_id", Object.values(PAG));
  const { data: clientes } = await admin.from("customers").select("id").eq("email", EMAIL_CLI);
  const cids = (clientes ?? []).map((c) => c.id);
  if (cids.length === 0) return;
  const { data: pedidos } = await admin.from("orders").select("id").in("customer_id", cids);
  const pids = (pedidos ?? []).map((p) => p.id);
  if (pids.length) {
    await admin.from("audit_log").delete().eq("entity", "orders").in("entity_id", pids);
    await admin.from("order_items").delete().in("order_id", pids);
    await admin.from("orders").delete().in("id", pids);
  }
  await admin.from("customers").delete().in("id", cids);
}

(async () => {
  if (!env.MP_WEBHOOK_SECRET) throw new Error("MP_WEBHOOK_SECRET ausente no .env.local");
  await limpar();

  const { data: cli, error: erroCli } = await admin
    .from("customers")
    .insert({ tenant_id: TENANT, email: EMAIL_CLI, name: "Cliente Webhook E2E" })
    .select("id")
    .single();
  if (erroCli) throw new Error("falha ao criar cliente: " + erroCli.message);
  clienteId = cli.id;

  // A) mesmo pagamento: pending → approved (correção 1)
  const pedidoA = await criarPedido();
  const a1 = await enviarWebhook(PAG.A1, pedidoA, "pending");
  check("A1 pending processado", a1.status === 200 && a1.json.status === "processado", JSON.stringify(a1.json));
  check("A2 pending mantem aguardando_pagamento", (await statusPedido(pedidoA)) === "aguardando_pagamento");
  const a2 = await enviarWebhook(PAG.A1, pedidoA, "approved");
  check("A3 approved do MESMO pagamento processado (nao duplicado)", a2.status === 200 && a2.json.status === "processado", JSON.stringify(a2.json));
  check("A4 pedido pago", (await statusPedido(pedidoA)) === "pago");
  const a3 = await enviarWebhook(PAG.A1, pedidoA, "approved");
  check("A5 approved repetido e duplicado", a3.status === 200 && a3.json.status === "duplicado", JSON.stringify(a3.json));
  const { data: eventosA } = await admin
    .from("webhook_events")
    .select("event_type")
    .eq("provider", "mercadopago")
    .eq("external_id", PAG.A1);
  const tiposA = (eventosA ?? []).map((e) => e.event_type).sort();
  check("A6 1 registro por status (payment:approved, payment:pending)", JSON.stringify(tiposA) === JSON.stringify(["payment:approved", "payment:pending"]), JSON.stringify(tiposA));

  // A) recusa/cancelamento de outro pagamento não derruba pedido pago (correção 2)
  const a4 = await enviarWebhook(PAG.A2, pedidoA, "rejected");
  check("A7 rejected em pedido pago -> 200", a4.status === 200, JSON.stringify(a4.json));
  check("A8 pedido pago continua pago apos rejected", (await statusPedido(pedidoA)) === "pago");
  const a5 = await enviarWebhook(PAG.A2, pedidoA, "cancelled");
  check("A9 cancelled em pedido pago -> 200", a5.status === 200, JSON.stringify(a5.json));
  check("A10 pedido pago continua pago apos cancelled", (await statusPedido(pedidoA)) === "pago");

  // B) cartão recusado e depois pago com outro meio
  const pedidoB = await criarPedido();
  const b1 = await enviarWebhook(PAG.B1, pedidoB, "rejected");
  check("B1 rejected processado", b1.status === 200 && b1.json.status === "processado", JSON.stringify(b1.json));
  check("B2 recusa NAO cancela pedido aguardando", (await statusPedido(pedidoB)) === "aguardando_pagamento");
  const b2 = await enviarWebhook(PAG.B2, pedidoB, "approved");
  check("B3 novo pagamento aprovado processado", b2.status === 200 && b2.json.status === "processado", JSON.stringify(b2.json));
  check("B4 pedido pago depois da recusa", (await statusPedido(pedidoB)) === "pago");

  // C) Pix expirado cancela; approved tardio não reabre e gera alerta
  const pedidoC = await criarPedido();
  const c1 = await enviarWebhook(PAG.C1, pedidoC, "cancelled");
  check("C1 cancelled processado", c1.status === 200 && c1.json.status === "processado", JSON.stringify(c1.json));
  check("C2 pedido aguardando vira cancelado", (await statusPedido(pedidoC)) === "cancelado");
  const c2 = await enviarWebhook(PAG.C2, pedidoC, "approved");
  check("C3 approved em pedido cancelado -> alerta", c2.status === 200 && c2.json.status === "alerta_pago_em_cancelado", JSON.stringify(c2.json));
  check("C4 pedido cancelado nao reabre sozinho", (await statusPedido(pedidoC)) === "cancelado");
  const { count: alertas } = await admin
    .from("audit_log")
    .select("*", { count: "exact", head: true })
    .eq("action", "pagamento.aprovado_em_pedido_cancelado")
    .eq("entity_id", pedidoC);
  check("C5 alerta gravado no audit_log (1)", alertas === 1, `n=${alertas}`);

  // D) referência que não é pedido nosso: 200, sem loop de retry
  const d1 = await enviarWebhook(PAG.D1, "nao-e-uuid", "approved");
  check("D1 referencia invalida -> 200 ignorado", d1.status === 200 && d1.json.status === "ignorado", JSON.stringify(d1.json));

  // F) assinatura errada continua recusada (o trim do segredo não afrouxa nada)
  const f1 = await fetch(BASE + "/api/webhooks/mercadopago", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-signature": `ts=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`,
      "x-request-id": "e2e-wmp-req-assinatura-errada",
    },
    body: JSON.stringify({ type: "payment", data: { id: PAG.D1 } }),
  });
  check("F1 assinatura errada -> 401", f1.status === 401, `status=${f1.status}`);

  // F2) igual ao "Simular notificação" do MP: data.id na URL e v1 em maiúsculas
  // (validação copiada da Loja ConnectionCyber, que dá 200 no simulador)
  const tsF2 = String(Math.floor(Date.now() / 1000));
  const reqF2 = "e2e-wmp-req-f2";
  const v1F2 = createHmac("sha256", env.MP_WEBHOOK_SECRET)
    .update(`id:${PAG.F2};request-id:${reqF2};ts:${tsF2};`)
    .digest("hex")
    .toUpperCase();
  const f2 = await fetch(BASE + "/api/webhooks/mercadopago?data.id=" + PAG.F2 + "&type=payment", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-signature": `ts=${tsF2},v1=${v1F2}`,
      "x-request-id": reqF2,
    },
    body: JSON.stringify({ type: "payment", data: { id: PAG.F2 }, status: "approved", external_reference: "nao-e-uuid" }),
  });
  check("F2 id da URL + v1 maiusculo -> aceito (nao 401)", f2.status === 200, `status=${f2.status}`);

  // F3) chave do "Modo de teste" (MP_WEBHOOK_SECRET_TESTE), que o simulador
  // do MP usa. Só roda se o servidor e este script tiverem a variável.
  const chaveTeste = (process.env.MP_WEBHOOK_SECRET_TESTE ?? "").trim();
  if (chaveTeste) {
    const tsF3 = String(Math.floor(Date.now() / 1000));
    const reqF3 = "e2e-wmp-req-f3";
    const v1F3 = createHmac("sha256", chaveTeste)
      .update(`id:${PAG.F3};request-id:${reqF3};ts:${tsF3};`)
      .digest("hex");
    const f3 = await fetch(BASE + "/api/webhooks/mercadopago?data.id=" + PAG.F3 + "&type=payment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-signature": `ts=${tsF3},v1=${v1F3}`,
        "x-request-id": reqF3,
      },
      body: JSON.stringify({ type: "payment", data: { id: PAG.F3 }, status: "approved", external_reference: "nao-e-uuid" }),
    });
    check("F3 assinada com a chave de teste -> aceito (nao 401)", f3.status === 200, `status=${f3.status}`);
  } else {
    console.log("SKIP - F3 chave de teste (MP_WEBHOOK_SECRET_TESTE nao definida)");
  }

  // E) limpeza
  await limpar();
  const { data: sobra } = await admin.from("customers").select("id").eq("email", EMAIL_CLI);
  const { count: evSobra } = await admin
    .from("webhook_events")
    .select("*", { count: "exact", head: true })
    .eq("provider", "mercadopago")
    .in("external_id", Object.values(PAG));
  check("E1 limpeza: cliente, pedidos e eventos removidos", (sobra ?? []).length === 0 && evSobra === 0, JSON.stringify({ clientes: (sobra ?? []).length, eventos: evSobra }));

  const ok = resultados.filter((r) => r.ok).length;
  const falhas = resultados.length - ok;
  console.log(`\nTOTAL ${resultados.length} | PASS ${ok} | FAIL ${falhas}`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch(async (e) => {
  console.error("ERRO:", e);
  try {
    await limpar();
  } catch {}
  process.exit(1);
});
