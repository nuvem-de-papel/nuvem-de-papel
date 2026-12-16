import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import {
  buscarPagamento,
  buscarPagamentosDoPedido,
  buscarPreapproval,
  impressaoDigitalSegredo,
  conferirAssinaturaWebhook,
} from "@/lib/mercadopago";
import { notificarStatusPedido } from "@/lib/pedido-notificar";
import { confirmarPagamentoAprovado } from "@/lib/pagamento-confirmar";
import { enviarEmail, emailAvisos, codigoPedido } from "@/lib/email";

// Webhook Mercado Pago (F3) + estoque (F4). Fail-closed: sem MP_WEBHOOK_SECRET
// → 503. O status vem sempre da API do MP (MP_MOCK=1, só fora da Vercel, lê
// o status do payload para o E2E local).
//
// Idempotência (10/12/2026): a chave em webhook_events é
// (provider, external_id, event_type) com event_type = "<tópico>:<status>"
// (ex.: payment:pending, payment:approved). Antes era só "payment": o MP
// manda vários avisos do MESMO pagamento (Pix pending → approved) e o 2º era
// descartado como duplicado — o pedido pago ficava em aguardando_pagamento.
// Agora cada mudança de status é processada 1x; o mesmo status repetido
// continua "duplicado".
//
// Mapa de status do pagamento (10/12/2026):
// - approved → pago (+ settle de estoque). Se o pedido já estava cancelado,
//   NÃO reabre: avisa a gestão por e-mail e grava audit (estornar ou reabrir
//   à mão).
// - rejected → não mexe no pedido. No Checkout Pro o cliente tenta de novo
//   com outro cartão ou Pix na mesma preferência; cancelar aqui fazia o
//   pagamento seguinte cair num pedido cancelado.
// - cancelled → cancela só pedido em aguardando_pagamento e só se o MP não
//   tiver outro pagamento aprovado ou em andamento para o pedido. Pedido
//   pago nunca é cancelado pelo webhook.
// Baixa/liberação de estoque são idempotentes (marcadores no ledger).
// Falha NÃO apaga a linha de webhook_events (17/11/2026): grava
// payload._falha e o retry do MP reprocessa.

export const dynamic = "force-dynamic";

type Falha = { motivo: string; em: string; tentativas: number };

type CorpoWebhook = {
  type?: string;
  topic?: string;
  data?: { id?: string | number };
  status?: string;
  external_reference?: string;
};

type Admin = ReturnType<typeof createAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// pagamentos que ainda podem virar dinheiro: impedem o cancelamento do pedido
const STATUS_PAGAMENTO_VIVO = ["approved", "authorized", "pending", "in_process", "in_mediation"];

export async function POST(req: NextRequest) {
  // trim: espaço ou quebra de linha colados junto no painel da Vercel mudam o HMAC
  const secretBruto = process.env.MP_WEBHOOK_SECRET ?? "";
  const secret = secretBruto.trim();
  if (!secret) {
    return NextResponse.json({ erro: "webhook nao configurado" }, { status: 503 });
  }
  // Opcional: chave da aba "Modo de teste" do painel do MP. O "Simular
  // notificação" assina com ela mesmo na aba "Modo de produção" (conferido em
  // 15/12/2026: v1 do simulador = HMAC com a chave de teste). Sem a variável,
  // só a chave de produção vale. Para voltar: apagar a variável e redeploy.
  const secretTeste = (process.env.MP_WEBHOOK_SECRET_TESTE ?? "").trim();

  const raw = await req.text();
  const dadosAssinatura = {
    rawBody: raw,
    xSignature: req.headers.get("x-signature"),
    xRequestId: req.headers.get("x-request-id"),
    dataIdUrl: req.nextUrl.searchParams.get("data.id"),
  };
  const conferencia = conferirAssinaturaWebhook({ ...dadosAssinatura, secret });
  const conferenciaTeste =
    !conferencia.ok && secretTeste && secretTeste !== secret
      ? conferirAssinaturaWebhook({ ...dadosAssinatura, secret: secretTeste })
      : null;
  if (!conferencia.ok && !conferenciaTeste?.ok) {
    // rastro sem segredo: o manifesto (id, request-id e ts não são segredo),
    // 8 hex da assinatura recebida e da calculada, e a impressão digital do
    // segredo (8 hex do SHA-256 + tamanho) para comparar com o painel do MP
    console.error(
      `[webhook-mp] 401 assinatura motivo=${conferencia.motivo} ` +
        `manifesto=${conferencia.manifesto.slice(0, 200)} ` +
        `v1_recebido=${conferencia.recebido8} v1_calculado=${conferencia.esperado8} ` +
        `query=${req.nextUrl.searchParams.toString().slice(0, 120)} ` +
        `segredo=fp:${impressaoDigitalSegredo(secret)} tam:${secret.length} ` +
        `espacos_removidos=${secretBruto.length - secret.length} ` +
        `chave_teste=${secretTeste ? `fp:${impressaoDigitalSegredo(secretTeste)} v1_calculado=${conferenciaTeste?.esperado8 ?? "-"}` : "nao_configurada"}`
    );
    return NextResponse.json({ erro: "assinatura invalida" }, { status: 401 });
  }
  // qual chave assinou: o 1º pagamento real deve mostrar chave=producao
  console.log(
    `[webhook-mp] assinatura ok chave=${conferencia.ok ? "producao" : "teste"} ` +
      `manifesto=${conferencia.manifesto.slice(0, 200)}`
  );

  let body: CorpoWebhook;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ erro: "corpo invalido" }, { status: 400 });
  }

  const tipo = String(body.type ?? body.topic ?? "desconhecido");
  const externalId = body.data?.id !== undefined ? String(body.data.id) : null;
  if (!externalId) {
    return NextResponse.json({ status: "sem_evento" });
  }

  const admin = createAdminClient();
  const mock = process.env.MP_MOCK === "1" && process.env.VERCEL !== "1";

  // 1) status atual na fonte (API do MP) — define a chave de idempotência
  let status: string | null = null;
  let motivoSemStatus: string | null = null;
  let externalReference: string | null = null;
  let nextPaymentDate: string | null = null;
  if (tipo === "preapproval") {
    const pre = mock
      ? { status: body.status ?? null, nextPaymentDate: null, motivo: "mock_sem_status" }
      : await buscarPreapproval(externalId);
    status = pre.status;
    nextPaymentDate = pre.nextPaymentDate ?? null;
    if (!status) motivoSemStatus = `assinatura: ${pre.motivo ?? "sem_status"}`;
  } else if (tipo === "payment") {
    const pagamento = mock
      ? {
          status: body.status ?? null,
          externalReference: body.external_reference ?? null,
          motivo: body.status ? null : "mock_sem_status",
        }
      : await buscarPagamento(externalId);
    status = pagamento.status;
    externalReference = pagamento.externalReference;
    if (!status || !externalReference) {
      motivoSemStatus = `pagamento: ${pagamento.motivo ?? "sem_status_ou_referencia"}`;
    }
  }

  const chave =
    tipo !== "payment" && tipo !== "preapproval"
      ? tipo
      : motivoSemStatus
        ? `${tipo}:sem_status`
        : `${tipo}:${status}`;

  // 2) idempotência por (id, tópico:status)
  const registro = await registrarEvento(admin, externalId, chave, body);
  if (registro === "duplicado") {
    return NextResponse.json({ status: "duplicado" });
  }
  const { eventoId, falhaAnterior } = registro;

  const falhar = async (motivo: string, http = 500) => {
    const tentativas = (falhaAnterior?.tentativas ?? 0) + 1;
    console.error(
      `[webhook-mp] falha tipo=${chave} id=${externalId} tentativa=${tentativas}: ${motivo}`
    );
    await admin
      .from("webhook_events")
      .update({
        payload: { ...body, _falha: { motivo, em: new Date().toISOString(), tentativas } },
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventoId);
    return NextResponse.json({ erro: motivo }, { status: http });
  };

  // sucesso depois de falha: limpa o _falha (o próximo repetido vira duplicado)
  const concluir = async (resposta: Record<string, unknown>) => {
    if (falhaAnterior) {
      await admin
        .from("webhook_events")
        .update({
          payload: { ...body, _resolvido: { apos_tentativas: falhaAnterior.tentativas } },
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventoId);
    }
    return NextResponse.json(resposta);
  };

  if (tipo !== "payment" && tipo !== "preapproval") {
    return concluir({ status: "ignorado", tipo });
  }
  if (motivoSemStatus || !status) {
    // não conseguiu ler o status → grava o motivo; o retry do MP reprocessa
    return falhar(motivoSemStatus ?? "sem_status");
  }

  // Clube (F7): topico preapproval = ativa/pausa/cancela a assinatura
  if (tipo === "preapproval") {
    const mapaStatus: Record<string, string> = {
      approved: "ativa",
      authorized: "ativa",
      pending: "pendente",
      paused: "pausada",
      cancelled: "cancelada",
    };
    const novo = mapaStatus[status];
    if (!novo) {
      return concluir({ status: "ignorado", tipo: status });
    }
    const agora = new Date();
    const patch: Record<string, unknown> = {
      status: novo,
      updated_at: agora.toISOString(),
    };
    if (novo === "ativa") {
      patch.current_period_start = agora.toISOString();
      patch.current_period_end =
        nextPaymentDate ?? new Date(agora.getTime() + 30 * 24 * 3600 * 1000).toISOString();
    }
    // cancelada nunca volta: um evento tardio nao ressuscita a assinatura
    const { data: alterada, error: erroSub } = await admin
      .from("club_subscriptions")
      .update(patch)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("mp_preapproval_id", externalId)
      .in("status", ["pendente", "ativa", "pausada"])
      .select("id");
    if (erroSub) {
      return falhar(`assinatura_update: ${erroSub.message}`);
    }
    // referencia desconhecida vira 200 para o MP nao entrar em loop de retry
    return concluir({
      status: alterada && alterada.length > 0 ? "processado" : "sem_assinatura",
    });
  }

  // tópico payment
  const ref = externalReference as string;
  if (!UUID_RE.test(ref)) {
    // referência que não é pedido nosso: 200 para o MP não entrar em loop
    return concluir({ status: "ignorado", motivo: "referencia_invalida" });
  }

  if (status === "approved") {
    // mesma regra da volta do cliente e do botão da logística
    // (src/lib/pagamento-confirmar.ts): troca de status 1x, e-mail 1x,
    // settle idempotente; referência desconhecida vira 200 (sem loop de retry)
    const r = await confirmarPagamentoAprovado(admin, ref, externalId);
    if (!r.ok) {
      return falhar(r.motivo);
    }
    if (!r.transicionou) {
      const { data: pedido } = await admin
        .from("orders")
        .select("id, status")
        .eq("id", ref)
        .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
        .maybeSingle();
      if (pedido?.status === "cancelado") {
        await alertarPagoEmCancelado(admin, ref, externalId);
        return concluir({ status: "alerta_pago_em_cancelado" });
      }
    }
    return concluir({ status: "processado" });
  }

  if (status === "rejected") {
    // recusa não encerra o pedido: o cliente pode pagar de outro jeito
    return concluir({ status: "processado", pedido: "mantido" });
  }

  if (status === "cancelled") {
    // outro pagamento do mesmo pedido aprovado ou em andamento → não cancela
    if (!mock) {
      const busca = await buscarPagamentosDoPedido(ref);
      if (busca.motivo) {
        return falhar(`busca_pagamentos: ${busca.motivo}`);
      }
      const vivo = busca.pagamentos.some(
        (p) => p.id !== externalId && STATUS_PAGAMENTO_VIVO.includes(p.status ?? "")
      );
      if (vivo) {
        return concluir({ status: "processado", pedido: "mantido" });
      }
    }
    const { data: cancelado, error } = await admin
      .from("orders")
      .update({ status: "cancelado", mp_payment_id: externalId })
      .eq("id", ref)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .in("status", ["aguardando_pagamento"])
      .select("id");
    if (error) {
      return falhar(`pedido_cancelado: ${error.message}`);
    }
    // aviso de cancelamento (entrega 2): só na transição real, 1x
    // (best-effort: nunca derruba o webhook)
    if (cancelado && cancelado.length === 1) {
      await notificarStatusPedido(admin, ref, "cancelado");
    }
    const { data: pedido } = await admin
      .from("orders")
      .select("id, status")
      .eq("id", ref)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .maybeSingle();
    if (pedido && pedido.status === "cancelado") {
      const { error: erroLibera } = await admin.rpc("release_order_stock", { p_order_id: ref });
      if (erroLibera) {
        return falhar(`libera_estoque: ${erroLibera.message}`);
      }
    }
    return concluir({ status: "processado" });
  }

  // pending, in_process, refunded, charged_back etc.: só registra
  return concluir({ status: "processado", pedido: "sem_mudanca" });
}

// Rastro de falha (17/11/2026): a falha fica em payload._falha; um evento
// repetido com _falha é reprocessado (retry do MP), sem _falha é duplicado.
async function registrarEvento(
  admin: Admin,
  externalId: string,
  chave: string,
  body: CorpoWebhook
): Promise<"duplicado" | { eventoId: string; falhaAnterior: Falha | null }> {
  const { data: registrado } = await admin
    .from("webhook_events")
    .upsert(
      {
        tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
        provider: "mercadopago",
        external_id: externalId,
        event_type: chave,
        payload: body as unknown as Record<string, unknown>,
      },
      { onConflict: "provider,external_id,event_type", ignoreDuplicates: true }
    )
    .select("id");
  if (registrado && registrado.length > 0) {
    return { eventoId: registrado[0].id as string, falhaAnterior: null };
  }
  const { data: existente } = await admin
    .from("webhook_events")
    .select("id, payload")
    .eq("provider", "mercadopago")
    .eq("external_id", externalId)
    .eq("event_type", chave)
    .maybeSingle();
  const falha = (existente?.payload as { _falha?: Falha } | null)?._falha;
  if (!existente || !falha) return "duplicado";
  return { eventoId: existente.id as string, falhaAnterior: falha };
}

// Pagamento aprovado em pedido já cancelado: o dinheiro entrou e o estoque
// pode já ter sido liberado. Não reabre sozinho — avisa a gestão (e-mail de
// avisos + audit_log) para estornar no MP ou reabrir o pedido à mão.
async function alertarPagoEmCancelado(admin: Admin, pedidoId: string, paymentId: string) {
  try {
    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: null,
      action: "pagamento.aprovado_em_pedido_cancelado",
      entity: "orders",
      entity_id: pedidoId,
      after: { mp_payment_id: paymentId },
    });
    const codigo = codigoPedido(pedidoId);
    await enviarEmail(
      emailAvisos(),
      `Pagamento aprovado em pedido cancelado ${codigo}`,
      `<p>O Mercado Pago aprovou o pagamento <strong>${paymentId}</strong> do pedido <strong>${codigo}</strong>, que já estava cancelado.</p>` +
        `<p>Ação: estornar o pagamento no painel do Mercado Pago ou reabrir o pedido e conferir o estoque.</p>`,
      { relatedEntity: "orders", relatedId: pedidoId }
    );
  } catch (e) {
    console.error(`[webhook-mp] alerta pago-em-cancelado falhou pedido=${pedidoId}:`, e);
  }
}
