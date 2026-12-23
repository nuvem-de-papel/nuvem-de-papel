import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Camada Mercado Pago (F3) — REST direto (sem SDK), server-side apenas.
// Token nunca sai do servidor. Assinatura de webhook valida HMAC-SHA256 do
// manifesto "id:...;request-id:...;ts:..." (docs MP: x-signature).

type ResultadoPref =
  | { ok: true; initPoint: string; preferenceId: string }
  | { ok: false; motivo: string };

export function mpConfigurado(): boolean {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN ?? "";
  return token.length > 20 && token.includes("-");
}

function siteBase(): string {
  const custom = process.env.NEXT_PUBLIC_SITE_URL;
  if (custom) return custom.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? "3000"}`;
}

export async function criarPreferencia(input: {
  pedidoId: string;
  itens: { title: string; unit_price: number; quantity: number; id: string }[];
  pagador: { email: string; name: string };
  total: number;
  // true = a pagina do Mercado Pago nao oferece boleto (ticket) nem
  // pagamento em lotérica/caixa (atm). Regra de 23/12/2026: boleto so PJ.
  semBoleto?: boolean;
}): Promise<ResultadoPref> {
  if (!mpConfigurado()) return { ok: false, motivo: "mp_ausente" };

  const base = siteBase();
  try {
    const resp = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        items: input.itens.map((i) => ({ ...i, currency_id: "BRL" })),
        payer: input.pagador,
        external_reference: input.pedidoId,
        statement_descriptor: "NUVEM DE PAPEL",
        ...(input.semBoleto
          ? { payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }] } }
          : {}),
        back_urls: {
          success: `${base}/conta/pedidos`,
          failure: `${base}/carrinho`,
          pending: `${base}/conta/pedidos`,
        },
        // Sem notification_url (10/12/2026): com ela o MP manda o aviso para a
        // URL da preferência e ignora a do painel (Webhooks, modo produtivo).
        // O teste real (pedido EAE741B4) pagou e o painel mostrou 0 avisos.
        // A URL do painel é a única fonte, com assinatura e histórico.
      }),
      cache: "no-store",
    });
    if (!resp.ok) {
      return { ok: false, motivo: `mp_http_${resp.status}` };
    }
    const data = (await resp.json()) as { id?: string; init_point?: string };
    if (!data.id || !data.init_point) return { ok: false, motivo: "mp_resposta_invalida" };
    return { ok: true, initPoint: data.init_point, preferenceId: data.id };
  } catch {
    return { ok: false, motivo: "mp_rede" };
  }
}

// motivo (17/11/2026): quando status vem null, diz POR QUE (mp_ausente,
// mp_http_<codigo>, mp_rede, mp_sem_status) — o webhook grava o motivo em
// webhook_events.payload._falha em vez de sumir com o rastro.
export async function buscarPagamento(paymentId: string): Promise<{
  status: string | null;
  externalReference: string | null;
  motivo: string | null;
}> {
  if (!mpConfigurado()) return { status: null, externalReference: null, motivo: "mp_ausente" };
  try {
    const resp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}` },
      cache: "no-store",
    });
    if (!resp.ok) return { status: null, externalReference: null, motivo: `mp_http_${resp.status}` };
    const data = (await resp.json()) as { status?: string; external_reference?: string };
    return {
      status: data.status ?? null,
      externalReference: data.external_reference ?? null,
      motivo: data.status ? (data.external_reference ? null : "mp_sem_external_reference") : "mp_sem_status",
    };
  } catch (e) {
    return { status: null, externalReference: null, motivo: `mp_rede: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// Reconciliação (17/11/2026): lista os pagamentos de um pedido direto no MP
// pelo external_reference (= orders.id). Usado quando o webhook não chegou:
// volta do cliente ao site e botão "Conferir pagamento" da logística.
export async function buscarPagamentosDoPedido(pedidoId: string): Promise<{
  pagamentos: { id: string; status: string | null }[];
  motivo: string | null;
}> {
  if (!mpConfigurado()) return { pagamentos: [], motivo: "mp_ausente" };
  try {
    const url =
      "https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&external_reference=" +
      encodeURIComponent(pedidoId);
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}` },
      cache: "no-store",
    });
    if (!resp.ok) return { pagamentos: [], motivo: `mp_http_${resp.status}` };
    const data = (await resp.json()) as {
      results?: { id?: string | number; status?: string; external_reference?: string }[];
    };
    const pagamentos = (data.results ?? [])
      // defesa: o MP filtra por external_reference, mas confere de novo
      .filter((r) => r.id !== undefined && r.external_reference === pedidoId)
      .map((r) => ({ id: String(r.id), status: r.status ?? null }));
    return { pagamentos, motivo: null };
  } catch (e) {
    return { pagamentos: [], motivo: `mp_rede: ${e instanceof Error ? e.message : String(e)}` };
  }
}

type ResultadoPreapproval =
  | { ok: true; preapprovalId: string }
  | { ok: false; motivo: string };

// Assinatura recorrente (F7 - Clube): preapproval do MP com cobranca mensal
// automatica. O status final chega pelo webhook (topico preapproval).
export async function criarPreapproval(input: {
  subscriptionId: string;
  payerEmail: string;
  reason: string;
  transactionAmount: number;
}): Promise<ResultadoPreapproval> {
  if (!mpConfigurado()) return { ok: false, motivo: "mp_ausente" };
  try {
    const resp = await fetch("https://api.mercadopago.com/v1/preapproval", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reason: input.reason,
        external_reference: input.subscriptionId,
        payer_email: input.payerEmail,
        back_url: `${siteBase()}/conta/assinatura`,
        status: "pending",
        auto_recurring: {
          frequency: 1,
          frequency_type: "months",
          transaction_amount: input.transactionAmount,
          currency_id: "BRL",
        },
      }),
      cache: "no-store",
    });
    if (!resp.ok) return { ok: false, motivo: `mp_http_${resp.status}` };
    const data = (await resp.json()) as { id?: string };
    if (!data.id) return { ok: false, motivo: "mp_resposta_invalida" };
    return { ok: true, preapprovalId: data.id };
  } catch {
    return { ok: false, motivo: "mp_rede" };
  }
}

export async function buscarPreapproval(preapprovalId: string): Promise<{
  status: string | null;
  dateCreated: string | null;
  nextPaymentDate: string | null;
  motivo?: string;
}> {
  if (!mpConfigurado()) return { status: null, dateCreated: null, nextPaymentDate: null, motivo: "mp_ausente" };
  try {
    const resp = await fetch(
      `https://api.mercadopago.com/v1/preapproval/${encodeURIComponent(preapprovalId)}`,
      {
        headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}` },
        cache: "no-store",
      }
    );
    if (!resp.ok) return { status: null, dateCreated: null, nextPaymentDate: null, motivo: `mp_http_${resp.status}` };
    const data = (await resp.json()) as {
      status?: string;
      date_created?: string;
      next_payment_date?: string;
    };
    return {
      status: data.status ?? null,
      dateCreated: data.date_created ?? null,
      nextPaymentDate: data.next_payment_date ?? null,
    };
  } catch (e) {
    return {
      status: null,
      dateCreated: null,
      nextPaymentDate: null,
      motivo: `mp_rede: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

// cancelamento best-effort: o estado final da assinatura e confirmado
// localmente pela server action (o webhook apenas reforca).
export async function cancelarPreapproval(preapprovalId: string): Promise<boolean> {
  if (!mpConfigurado()) return false;
  try {
    const resp = await fetch(
      `https://api.mercadopago.com/v1/preapproval/${encodeURIComponent(preapprovalId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "cancelled" }),
        cache: "no-store",
      }
    );
    return resp.ok;
  } catch {
    return false;
  }
}

function extrairIdDoCorpo(raw: string): string | null {
  try {
    const body = JSON.parse(raw) as { data?: { id?: string | number } };
    const id = body?.data?.id;
    if (id === undefined || id === null) return null;
    return String(id);
  } catch {
    return null;
  }
}

// Impressão digital do segredo para diagnóstico: 8 primeiros hex do SHA-256.
// Não permite recuperar o segredo; serve só para comparar o valor da Vercel
// com o do painel do MP (o mesmo cálculo roda no PowerShell do Joaquim).
export function impressaoDigitalSegredo(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex").slice(0, 8);
}

// Validação do x-signature igual à da Loja ConnectionCyber (apps/loja), que dá
// 200 no "Simular notificação" do MP (15/12/2026):
// - id vem 1º da URL (?data.id=), depois do corpo (a doc do MP usa data.id_url);
// - id alfanumérico entra em minúsculas;
// - v1 é comparado em binário (hex), aceita maiúscula ou minúscula.
// Manifesto: "id:<id>;request-id:<x-request-id>;ts:<ts>;", sem as partes ausentes.
export type ConferenciaAssinatura = {
  ok: boolean;
  motivo: string;
  manifesto: string;
  recebido8: string;
  esperado8: string;
};

export function conferirAssinaturaWebhook(params: {
  rawBody: string;
  xSignature: string | null;
  xRequestId: string | null;
  dataIdUrl: string | null;
  secret: string;
}): ConferenciaAssinatura {
  const { rawBody, xSignature, xRequestId, dataIdUrl, secret } = params;
  const falha = (motivo: string, manifesto = "", recebido8 = ""): ConferenciaAssinatura => ({
    ok: false,
    motivo,
    manifesto,
    recebido8,
    esperado8: "",
  });
  if (!xSignature) return falha("sem_x_signature");
  if (!secret) return falha("sem_segredo");

  let ts: string | undefined;
  let v1: string | undefined;
  for (const parte of xSignature.split(",")) {
    const idx = parte.indexOf("=");
    if (idx <= 0) continue;
    const chave = parte.slice(0, idx).trim();
    const valor = parte.slice(idx + 1).trim();
    if (chave === "ts") ts = valor;
    if (chave === "v1") v1 = valor;
  }
  if (!ts || !v1) return falha("sem_ts_ou_v1");
  if (!/^[0-9a-f]{64}$/i.test(v1)) return falha("v1_fora_do_formato", "", v1.slice(0, 8));

  const idBruto = dataIdUrl ?? extrairIdDoCorpo(rawBody);
  const id = idBruto && /^[a-z0-9]+$/i.test(idBruto) ? idBruto.toLowerCase() : idBruto;
  let manifesto = "";
  if (id) manifesto += `id:${id};`;
  if (xRequestId) manifesto += `request-id:${xRequestId};`;
  manifesto += `ts:${ts};`;

  const esperado = createHmac("sha256", secret).update(manifesto).digest();
  const recebido = Buffer.from(v1, "hex");
  const ok = recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
  return {
    ok,
    motivo: ok ? "ok" : "hmac_diferente",
    manifesto,
    recebido8: v1.slice(0, 8).toLowerCase(),
    esperado8: esperado.toString("hex").slice(0, 8),
  };
}

export function validarAssinaturaWebhook(
  rawBody: string,
  xSignature: string | null,
  xRequestId: string | null,
  secret: string,
  dataIdUrl: string | null = null
): boolean {
  return conferirAssinaturaWebhook({ rawBody, xSignature, xRequestId, dataIdUrl, secret }).ok;
}
