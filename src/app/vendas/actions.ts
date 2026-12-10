"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { cnpjValido, cpfValido, documentoValido } from "@/lib/documento";
import {
  montarChave44,
  montarXmlNfe,
  transmitirNfe as sefazTransmitir,
  consultarNfe as sefazConsultar,
  cancelarEvento,
} from "@/lib/sefaz";
import type { EmitenteXml } from "@/lib/sefaz";
import { enviarEmail } from "@/lib/email";

// Server Actions do módulo Vendas → emissão de nota fiscal. A nota nasce
// "pendente" e so vira "autorizada" apos o ciclo SEFAZ (transmitir ->
// consultar - F8.2, src/lib/sefaz.ts): em producao sem A1+CSC o transporte
// falha fechado; em dev/E2E roda com SEFAZ_MOCK=1. Tudo auditado
// (audit_log / 0005) e restrito a gestão (master|gerente).

export type ItemNfe = {
  sku: string;
  nome: string;
  ncm: string;
  cfop: string;
  origem: string;
  cst: string;
  qtd: number;
  unit: number;
  total: number;
  icmsPct: number;
  pisPct: number;
  cofinsPct: number;
};

export type EntradaNfe = {
  tipo: "saida" | "entrada";
  pedidoId: string;
  naturezaOperacao: string;
  cfop: string;
  serie: number;
  destinatario: { nome: string; doc: string; endereco: string; ie?: string };
  frete: { modalidade: string; valor: number };
  itens: ItemNfe[];
  dadosAdicionais: string;
};

export type ResultadoNfe = { ok: true; msg: string; numero: number } | { ok: false; erro: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function r2(v: number): number {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}

// emitente (tenant_company) no formato que o montador do XML espera
function paraEmitente(emp: {
  cnpj: string;
  razao_social: string;
  fantasia?: string;
  ie?: string;
  regime?: string;
  telefone?: string;
  endereco?: Record<string, unknown>;
}): EmitenteXml {
  const end = (emp.endereco ?? {}) as EmitenteXml["endereco"];
  return {
    cnpj: emp.cnpj ?? "",
    razao_social: emp.razao_social ?? "",
    fantasia: emp.fantasia ?? "",
    ie: emp.ie ?? "",
    regime: emp.regime ?? "simples",
    telefone: emp.telefone ?? "",
    endereco: {
      logradouro: end.logradouro ?? "",
      numero: end.numero ?? "",
      complemento: end.complemento ?? "",
      bairro: (end as { bairro?: string }).bairro ?? "",
      cidade: end.cidade ?? "",
      uf: end.uf ?? "",
      cep: end.cep ?? "",
    },
  };
}

async function exigirGestao(): Promise<
  { erro: string } | { userId: string; admin: ReturnType<typeof createAdminClient> }
> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { erro: "Sessão expirada. Entre novamente." };

  const admin = createAdminClient();
  const { data: perfil } = await admin
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!perfil || perfil.status !== "ativo" || !PAPEIS_GESTAO.includes(perfil.role)) {
    return { erro: "Sem permissão para emitir notas fiscais." };
  }
  return { userId: user.id, admin };
}

export async function emitirNfe(entrada: EntradaNfe): Promise<ResultadoNfe> {
  if (entrada?.tipo !== "saida" && entrada?.tipo !== "entrada") {
    return { ok: false, erro: "Tipo de operação inválido." };
  }
  if (!UUID.test(entrada.pedidoId ?? "")) return { ok: false, erro: "Pedido inválido." };
  if (!Array.isArray(entrada.itens) || entrada.itens.length === 0) {
    return { ok: false, erro: "A nota precisa de ao menos um item." };
  }

  const cfop = String(entrada.cfop ?? "").trim();
  if (!/^\d{4}$/.test(cfop)) return { ok: false, erro: "CFOP deve ter 4 dígitos (ex.: 5102)." };

  const serie = Math.trunc(Number(entrada.serie));
  if (!Number.isFinite(serie) || serie < 1 || serie > 999) {
    return { ok: false, erro: "Série inválida (1 a 999)." };
  }

  const nome = String(entrada.destinatario?.nome ?? "").trim();
  if (!nome) return { ok: false, erro: "Informe o destinatário." };

  const freteValor = Number(entrada.frete?.valor ?? 0);
  if (!Number.isFinite(freteValor) || freteValor < 0) {
    return { ok: false, erro: "Valor do frete inválido." };
  }

  const itens: ItemNfe[] = [];
  for (const i of entrada.itens) {
    const qtd = Number(i.qtd);
    const unit = Number(i.unit);
    if (!Number.isFinite(qtd) || qtd <= 0 || !Number.isFinite(unit) || unit < 0) {
      return { ok: false, erro: `Item "${i.nome ?? i.sku}" com quantidade ou preço inválido.` };
    }
    itens.push({
      sku: String(i.sku ?? ""),
      nome: String(i.nome ?? ""),
      ncm: String(i.ncm ?? "0000").trim() || "0000",
      cfop: /^\d{4}$/.test(String(i.cfop ?? "")) ? String(i.cfop) : cfop,
      origem: String(i.origem ?? "0"),
      cst: String(i.cst ?? "000").trim() || "000",
      qtd,
      unit: r2(unit),
      total: r2(qtd * unit),
      icmsPct: Math.min(100, Math.max(0, Number(i.icmsPct) || 0)),
      pisPct: Math.min(100, Math.max(0, Number(i.pisPct) || 0)),
      cofinsPct: Math.min(100, Math.max(0, Number(i.cofinsPct) || 0)),
    });
  }

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const tabela = entrada.tipo === "saida" ? "orders" : "purchase_orders";
  const { data: pedido } = await admin
    .from(tabela)
    .select("id")
    .eq("id", entrada.pedidoId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };

  const base = itens.reduce((s, i) => s + i.total, 0);
  const icms = itens.reduce((s, i) => s + (i.total * i.icmsPct) / 100, 0);
  const pis = itens.reduce((s, i) => s + (i.total * i.pisPct) / 100, 0);
  const cofins = itens.reduce((s, i) => s + (i.total * i.cofinsPct) / 100, 0);
  const totais = { base: r2(base), icms: r2(icms), pis: r2(pis), cofins: r2(cofins), total: r2(base) };

  // numeração max(numero)+1 na série; 23505 (corrida) => refaz até 3x.
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { data: ultima } = await admin
      .from("nfe_emissoes")
      .select("numero")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("serie", serie)
      .order("numero", { ascending: false })
      .limit(1)
      .maybeSingle();
    const numero = Number(ultima?.numero ?? 0) + 1;

    const { data: criada, error } = await admin
      .from("nfe_emissoes")
      .insert({
        tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
        tipo: entrada.tipo,
        order_id: entrada.tipo === "saida" ? entrada.pedidoId : null,
        purchase_order_id: entrada.tipo === "entrada" ? entrada.pedidoId : null,
        numero,
        serie,
        natureza_operacao: String(entrada.naturezaOperacao ?? "").trim() || "Venda de mercadoria",
        cfop,
        destinatario: {
          nome,
          doc: String(entrada.destinatario?.doc ?? "").trim(),
          endereco: String(entrada.destinatario?.endereco ?? "").trim(),
          ie: String(entrada.destinatario?.ie ?? "").trim(),
        },
        frete: { modalidade: String(entrada.frete?.modalidade ?? "9"), valor: r2(freteValor) },
        itens,
        totais,
        dados_adicionais: String(entrada.dadosAdicionais ?? "").trim() || null,
        status: "pendente",
        created_by: userId,
      })
      .select("id, numero")
      .maybeSingle();

    if (error) {
      if (error.code === "23505") continue; // corrida na numeração — refaz
      return { ok: false, erro: `Falha ao emitir: ${error.message}` };
    }

    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "nfe.emitir",
      entity: "nfe_emissoes",
      entity_id: criada?.id ?? null,
      after: { numero, serie, tipo: entrada.tipo, pedido: entrada.pedidoId },
    });
    revalidatePath("/vendas");
    return {
      ok: true,
      msg: `NF-e ${numero} série ${serie} criada — pendente de transmissão.`,
      numero,
    };
  }

  return { ok: false, erro: "Numeração em disputa — tente emitir novamente." };
}

// transmite a nota pendente (ciclo M13: pendente -> transmitida | autorizada | rejeitada)
export async function transmitirNfe(notaId: string): Promise<ResultadoNfe> {
  if (!UUID.test(notaId ?? "")) return { ok: false, erro: "Nota inválida." };

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: nota } = await admin
    .from("nfe_emissoes")
    .select("id, numero, serie, status, cfop, natureza_operacao, destinatario, itens, totais")
    .eq("id", notaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!nota) return { ok: false, erro: "Nota não encontrada." };
  if (nota.status !== "pendente") {
    return { ok: false, erro: `Só notas pendentes podem ser transmitidas (estado atual: ${nota.status}).` };
  }

  const { data: emp } = await admin
    .from("tenant_company")
    .select("cnpj, ie, regime, razao_social, fantasia, telefone, endereco")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  const cnpjEmitente = (emp?.cnpj ?? "").replace(/\D/g, "");
  if (cnpjEmitente.length !== 14) {
    return { ok: false, erro: "Cadastre a emitente (Configurações → Empresa) antes de transmitir." };
  }
  const ufEmitente = ((emp?.endereco as { uf?: string } | null)?.uf ?? "").trim();

  const { data: cfg } = await admin
    .from("sefaz_config")
    .select("ambiente")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  const ambiente = cfg?.ambiente === "producao" ? "producao" : "homologacao";

  const montada = montarChave44({
    uf: ufEmitente,
    cnpjEmitente,
    serie: Number(nota.serie),
    numero: Number(nota.numero),
    ambiente,
  });
  if (!montada.ok) return { ok: false, erro: montada.erro };
  const chave = montada.chave;

  const montado = montarXmlNfe(nota as unknown as Parameters<typeof montarXmlNfe>[0], paraEmitente(emp!), chave, ambiente);
  if (!montado.ok) return { ok: false, erro: montado.erro };
  const xml = montado.xml;

  const tx = await sefazTransmitir({ chave, xml, ambiente, uf: ufEmitente });
  if ("erro" in tx) return { ok: false, erro: tx.erro };

  // autorizada direto (modo sincrono da SEFAZ): pula a consulta
  if ("autorizada" in tx) {
    const { data: upd, error } = await admin
      .from("nfe_emissoes")
      .update({
        status: "autorizada",
        chave,
        protocolo: tx.autorizada.protocolo,
        transmitida_em: new Date().toISOString(),
        autorizada_em: new Date().toISOString(),
        ambiente,
        xml,
      })
      .eq("id", notaId)
      .eq("status", "pendente")
      .select("numero, serie");
    if (error) return { ok: false, erro: `Falha ao gravar a autorização: ${error.message}` };
    if (!upd || upd.length === 0) return { ok: false, erro: "Nota mudou de estado — recarregue." };

    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "nfe.autorizar",
      entity: "nfe_emissoes",
      entity_id: notaId,
      after: { numero: upd[0].numero, chave, protocolo: tx.autorizada.protocolo, ambiente, via: "transmissao" },
    });
    // EN-01: autoriza a NF-e de saida => abre a entrega da venda (1 por pedido)
    await criarEntregaAposAutorizacao(admin, notaId, userId);
    revalidatePath("/vendas");
    return {
      ok: true,
      msg: `NF-e ${upd[0].numero} autorizada — protocolo ${tx.autorizada.protocolo}.`,
      numero: Number(upd[0].numero),
    };
  }

  // rejeitada na própria transmissao
  if ("rejeitada" in tx) {
    const { data: upd, error } = await admin
      .from("nfe_emissoes")
      .update({
        status: "rejeitada",
        chave,
        motivo: tx.rejeitada.motivo,
        transmitida_em: new Date().toISOString(),
        ambiente,
        xml,
      })
      .eq("id", notaId)
      .eq("status", "pendente")
      .select("numero, serie");
    if (error) return { ok: false, erro: `Falha ao gravar a rejeição: ${error.message}` };
    if (!upd || upd.length === 0) return { ok: false, erro: "Nota mudou de estado — recarregue." };

    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "nfe.rejeitar",
      entity: "nfe_emissoes",
      entity_id: notaId,
      after: { numero: upd[0].numero, chave, motivo: tx.rejeitada.motivo },
    });
    revalidatePath("/vendas");
    return { ok: false, erro: `NF-e ${upd[0].numero} rejeitada: ${tx.rejeitada.motivo}` };
  }

  const { data: upd, error } = await admin
    .from("nfe_emissoes")
    .update({
      status: "transmitida",
      chave,
      recibo: tx.recibo,
      transmitida_em: new Date().toISOString(),
      ambiente,
      xml,
    })
    .eq("id", notaId)
    .eq("status", "pendente")
    .select("numero, serie");
  if (error) return { ok: false, erro: `Falha ao gravar a transmissão: ${error.message}` };
  if (!upd || upd.length === 0) return { ok: false, erro: "Nota mudou de estado — recarregue." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "nfe.transmitir",
    entity: "nfe_emissoes",
    entity_id: notaId,
    after: { numero: upd[0].numero, serie: upd[0].serie, chave, recibo: tx.recibo, ambiente },
  });
  revalidatePath("/vendas");
  return {
    ok: true,
    msg: `NF-e ${upd[0].numero} transmitida — recibo ${tx.recibo}. Consulte para autorizar.`,
    numero: Number(upd[0].numero),
  };
}

// consulta o recibo (transmitida -> autorizada | rejeitada) -----------------
export async function consultarNfe(notaId: string): Promise<ResultadoNfe> {
  if (!UUID.test(notaId ?? "")) return { ok: false, erro: "Nota inválida." };

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: nota } = await admin
    .from("nfe_emissoes")
    .select("id, numero, serie, status, chave, recibo, ambiente")
    .eq("id", notaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!nota) return { ok: false, erro: "Nota não encontrada." };
  if (nota.status === "autorizada") return { ok: false, erro: "Nota já autorizada." };
  if (nota.status !== "transmitida" || !nota.recibo || !nota.chave) {
    return { ok: false, erro: "Transmita a nota antes de consultar." };
  }

  const { data: emp } = await admin
    .from("tenant_company")
    .select("endereco")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  const ufEmitente = ((emp?.endereco as { uf?: string } | null)?.uf ?? "").trim();

  const c = await sefazConsultar(
    nota.recibo,
    nota.chave,
    nota.ambiente ?? "homologacao",
    ufEmitente
  );
  if (!c.ok) return { ok: false, erro: c.erro };

  if (c.estado === "em_processamento") {
    return { ok: true, msg: `NF-e ${nota.numero} ainda em processamento — consulte novamente.`, numero: Number(nota.numero) };
  }

  if (c.estado === "autorizada") {
    const { data: upd, error } = await admin
      .from("nfe_emissoes")
      .update({
        status: "autorizada",
        protocolo: c.protocolo,
        autorizada_em: new Date().toISOString(),
      })
      .eq("id", notaId)
      .eq("status", "transmitida")
      .select("numero, serie");
    if (error) return { ok: false, erro: `Falha ao gravar: ${error.message}` };
    if (!upd || upd.length === 0) return { ok: false, erro: "Nota mudou de estado — recarregue." };

    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "nfe.autorizar",
      entity: "nfe_emissoes",
      entity_id: notaId,
      after: { numero: upd[0].numero, protocolo: c.protocolo, chave: c.chave },
    });
    // EN-01: autoriza a NF-e de saida => abre a entrega da venda (1 por pedido)
    await criarEntregaAposAutorizacao(admin, notaId, userId);
    revalidatePath("/vendas");
    return {
      ok: true,
      msg: `NF-e ${upd[0].numero} autorizada — protocolo ${c.protocolo}.`,
      numero: Number(upd[0].numero),
    };
  }

  await admin
    .from("nfe_emissoes")
    .update({ status: "rejeitada", motivo: c.motivo })
    .eq("id", notaId)
    .eq("status", "transmitida");
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "nfe.rejeitar",
    entity: "nfe_emissoes",
    entity_id: notaId,
    after: { numero: nota.numero, motivo: c.motivo },
  });
  revalidatePath("/vendas");
  return { ok: false, erro: `NF-e ${nota.numero} rejeitada: ${c.motivo}` };
}

export async function cancelarNfe(notaId: string): Promise<ResultadoNfe> {
  if (!UUID.test(notaId ?? "")) return { ok: false, erro: "Nota inválida." };

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: nota } = await admin
    .from("nfe_emissoes")
    .select("id, numero, serie, status, chave, protocolo, ambiente")
    .eq("id", notaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!nota) return { ok: false, erro: "Nota não encontrada." };

  // pendente/rejeitada: cancelamento interno (nunca teve efeito fiscal)
  if (nota.status === "pendente" || nota.status === "rejeitada") {
    const { data, error } = await admin
      .from("nfe_emissoes")
      .update({ status: "cancelada", cancelada_em: new Date().toISOString() })
      .eq("id", notaId)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("status", nota.status)
      .select("id, numero, serie");
    if (error) return { ok: false, erro: `Falha ao cancelar: ${error.message}` };
    if (!data || data.length === 0) return { ok: false, erro: "Nota já cancelada ou não encontrada." };

    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "nfe.cancelar",
      entity: "nfe_emissoes",
      entity_id: notaId,
      after: { numero: data[0].numero, serie: data[0].serie, via: "interno" },
    });
    revalidatePath("/vendas");
    return { ok: true, msg: `NF-e ${data[0].numero} cancelada.`, numero: Number(data[0].numero) };
  }

  // transmitida sem autorizacao: consulte antes (evento exige estado final)
  if (nota.status === "transmitida") {
    return { ok: false, erro: "Nota transmitida ainda sem autorização — consulte antes de cancelar." };
  }
  if (nota.status === "cancelada") {
    return { ok: false, erro: "Nota já cancelada." };
  }

  // autorizada: exige evento de cancelamento na SEFAZ (fail-closed sem A1)
  const { data: emp } = await admin
    .from("tenant_company")
    .select("cnpj, endereco")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  const ev = await cancelarEvento({
    chave: nota.chave ?? "",
    ambiente: nota.ambiente ?? "homologacao",
    motivo: "Cancelamento pelo painel Nuvem de Papel",
    protocolo: nota.protocolo ?? "",
    uf: ((emp?.endereco as { uf?: string } | null)?.uf ?? "").trim(),
    cnpjEmitente: (emp?.cnpj ?? "").replace(/\D/g, ""),
  });
  if (!ev.ok) return { ok: false, erro: ev.erro };

  const { data, error } = await admin
    .from("nfe_emissoes")
    .update({
      status: "cancelada",
      cancelada_em: new Date().toISOString(),
      motivo: `Cancelamento autorizado (protocolo ${ev.protocolo}).`,
    })
    .eq("id", notaId)
    .eq("status", "autorizada")
    .select("id, numero, serie");
  if (error) return { ok: false, erro: `Falha ao cancelar: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, erro: "Nota já cancelada ou não encontrada." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "nfe.cancelar",
    entity: "nfe_emissoes",
    entity_id: notaId,
    after: { numero: data[0].numero, serie: data[0].serie, via: "sefaz", protocolo: ev.protocolo },
  });
  revalidatePath("/vendas");
  return { ok: true, msg: `NF-e ${data[0].numero} cancelada.`, numero: Number(data[0].numero) };
}

// ============================================================ Vendas v5 ===
// Funil/conversao (VD-02/VD-03 + VL-01..VL-03 via RPC 0018), cancelamento
// (VD-06), Expedicao (EN-01..EN-06 + AV-02: status manual com historico e
// aviso ao cliente) e importacao de pedidos da loja (secao 4). Os perfis
// "vendas"/"expedicao" da spec ainda nao existem no RBAC: tudo passa por
// exigirGestao (master|gerente) - pendencia documentada no AGENTS.md.

export type Resultado = { ok: true; msg: string } | { ok: false; erro: string };

const ERROS_CONVERSAO: Record<string, string> = {
  PEDIDO_NAO_ENCONTRADO: "Pedido não encontrado.",
  DOCUMENTO_CANCELADO: "Documento cancelado não pode virar venda.",
  JA_E_VENDA: "Este documento já é uma venda.",
  ETAPA_NAO_E_PEDIDO: "Só a etapa pedido pode ser convertida.",
  SEM_ITENS: "Adicione pelo menos um produto.",
  ATACADO_SEM_CNPJ: "Venda no atacado exige CNPJ do cliente.",
  SEM_NOME_CLIENTE: "Informe o nome do cliente.",
  QUANTIDADE_INVALIDA: "Item com quantidade inválida.",
};

function erroConversao(mensagem: string): string {
  if (mensagem.startsWith("ESTOQUE_INSUFICIENTE")) {
    return "Estoque insuficiente — nada foi baixado, o pedido continua pedido.";
  }
  return ERROS_CONVERSAO[mensagem] ?? `Falha na conversão: ${mensagem}`;
}

// EN-01: ao autorizar a NF-e de saida, abre a entrega da venda (1 por pedido,
// unique (tenant, order)). Retirada na loja (varejo sem frete) nasce
// 'entregue'; demais nascem 'aguardando' com transportadora padrao. Melhor
// esforco: a autorizacao da nota nunca falha por causa da expedicao.
async function criarEntregaAposAutorizacao(
  admin: ReturnType<typeof createAdminClient>,
  notaId: string,
  userId: string
): Promise<void> {
  try {
    const { data: nota } = await admin
      .from("nfe_emissoes")
      .select("order_id, tipo")
      .eq("id", notaId)
      .maybeSingle();
    if (!nota || nota.tipo !== "saida" || !nota.order_id) return;

    const { data: existente } = await admin
      .from("entregas")
      .select("id")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("order_id", nota.order_id)
      .maybeSingle();
    if (existente) return;

    const { data: pedido } = await admin
      .from("orders")
      .select("channel, frete, origem")
      .eq("id", nota.order_id)
      .maybeSingle();
    if (!pedido) return;

    const retirada = pedido.channel === "varejo" && Number(pedido.frete ?? 0) === 0;
    const transportadora = retirada
      ? "Retirada na loja"
      : pedido.origem === "loja"
        ? "Correios PAC"
        : "Jadlog";
    const status = retirada ? "entregue" : "aguardando";

    const { data: criada, error } = await admin
      .from("entregas")
      .insert({
        tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
        order_id: nota.order_id,
        status,
        transportadora,
        ...(retirada ? { entregue_em: new Date().toISOString() } : {}),
      })
      .select("id")
      .maybeSingle();
    if (error || !criada) return;

    await admin.from("entrega_eventos").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      entrega_id: criada.id,
      de_status: null,
      para_status: status,
      nota: retirada
        ? "Retirado na loja no ato da compra"
        : "Entrega criada na autorização da nota",
      created_by: userId,
    });
  } catch (e) {
    console.error("[vendas] EN-01 falhou ao criar a entrega:", e);
  }
}

// VD-03: pedido -> venda (numero V- + validacoes + baixa de estoque atomicas
// dentro da RPC 0018; saldo insuficiente derruba tudo).
export async function converterVenda(orderId: string): Promise<Resultado> {
  if (!UUID.test(orderId ?? "")) return { ok: false, erro: "Pedido inválido." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data, error } = await admin.rpc("vendas_convert_to_sale", {
    p_order_id: orderId,
  });
  if (error) return { ok: false, erro: erroConversao(error.message) };

  const numero = (data as { venda_numero?: string } | null)?.venda_numero ?? "";
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "venda.converter",
    entity: "orders",
    entity_id: orderId,
    after: { venda_numero: numero },
  });
  revalidatePath("/vendas");
  return { ok: true, msg: `Documento ${numero} convertido em venda (estoque baixado).` };
}

// VD-06: cancela pedido (so etapa 'pedido'; venda ja baixou estoque e passa a
// ser desfeita pelo cancelamento da nota, nao por aqui).
export async function cancelarPedido(orderId: string): Promise<Resultado> {
  if (!UUID.test(orderId ?? "")) return { ok: false, erro: "Pedido inválido." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: pedido } = await admin
    .from("orders")
    .select("id, etapa, cancelado_em")
    .eq("id", orderId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!pedido) return { ok: false, erro: "Pedido não encontrado." };
  if (pedido.cancelado_em) return { ok: false, erro: "Pedido já cancelado." };
  if (pedido.etapa !== "pedido") {
    return { ok: false, erro: "Só pedidos podem ser cancelados aqui." };
  }

  const { data: upd, error } = await admin
    .from("orders")
    .update({ cancelado_em: new Date().toISOString() })
    .eq("id", orderId)
    .is("cancelado_em", null)
    .select("id");
  if (error) return { ok: false, erro: `Falha ao cancelar: ${error.message}` };
  if (!upd || upd.length === 0) return { ok: false, erro: "Pedido já cancelado." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "pedido.cancelar",
    entity: "orders",
    entity_id: orderId,
    after: { cancelado_em: "agora" },
  });
  revalidatePath("/vendas");
  return { ok: true, msg: "Pedido cancelado — aparece como Cancelado na lista." };
}

// Cancelar venda manual (0054 - 17/11/2026). A RPC sale_cancel desfaz tudo
// numa transacao: estorno do que foi pago (sai do caixa), titulo e parcelas
// cancelados, estoque devolvido, entrega que nao saiu vira 'devolvido' e o
// gatilho da 0023 estorna receita e CMV. Ela mesma grava o audit_log
// 'venda.cancelar'. Editar venda nao existe (diario imutavel): cancela e
// registra outra. PDV e loja ficam de fora por enquanto (gaveta/MP).
const ERROS_CANCELAR_VENDA: Record<string, string> = {
  MOTIVO_INVALIDO: "Informe o motivo do cancelamento (5 a 500 caracteres).",
  VENDA_NAO_ENCONTRADA: "Venda não encontrada.",
  NAO_E_VENDA: "Só vendas podem ser canceladas aqui — pedido usa o botão Cancelar.",
  VENDA_ENTREGUE: "Venda já entregue não pode ser cancelada.",
  ENTREGA_EM_TRANSITO:
    "A entrega está em trânsito. Registre uma ocorrência na Expedição antes de cancelar.",
};

function erroCancelarVenda(mensagem: string): string {
  if (mensagem.startsWith("NOTA_FISCAL_ATIVA")) {
    const numero = mensagem.split(":")[1]?.trim();
    return `Esta venda tem a nota fiscal${numero ? ` nº ${numero}` : ""} ativa. Cancele a nota antes.`;
  }
  if (mensagem.startsWith("ORIGEM_NAO_SUPORTADA")) {
    return "Por enquanto só a venda manual pode ser cancelada aqui (PDV e loja ainda não).";
  }
  return ERROS_CANCELAR_VENDA[mensagem] ?? `Falha ao cancelar: ${mensagem}`;
}

export async function cancelarVendaManual(orderId: string, motivo: string): Promise<Resultado> {
  if (!UUID.test(orderId ?? "")) return { ok: false, erro: "Venda inválida." };
  const texto = String(motivo ?? "").trim();
  if (texto.length < 5 || texto.length > 500) {
    return { ok: false, erro: ERROS_CANCELAR_VENDA.MOTIVO_INVALIDO };
  }
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: venda } = await admin
    .from("orders")
    .select("id, etapa, origem, status")
    .eq("id", orderId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!venda) return { ok: false, erro: ERROS_CANCELAR_VENDA.VENDA_NAO_ENCONTRADA };
  if (venda.status === "cancelado") return { ok: false, erro: "Venda já cancelada." };

  const { data, error } = await admin.rpc("sale_cancel", {
    p_order_id: orderId,
    p_motivo: texto,
    p_actor: userId,
  });
  if (error) return { ok: false, erro: erroCancelarVenda(error.message) };

  const r = (data ?? {}) as {
    venda_numero?: string | null;
    valor_estornado?: number;
    parcelas_canceladas?: number;
  };
  const estornado = Number(r.valor_estornado ?? 0);
  const partes = [
    estornado > 0
      ? `${estornado.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} estornado do caixa`
      : null,
    "estoque devolvido",
    r.parcelas_canceladas ? `${r.parcelas_canceladas} parcela(s) cancelada(s)` : null,
  ].filter(Boolean);

  revalidatePath("/vendas");
  revalidatePath("/financeiro");
  const numero = r.venda_numero ? ` ${r.venda_numero}` : "";
  return { ok: true, msg: `Venda${numero} cancelada: ${partes.join(", ")}.` };
}

// EN-02..EN-04 + AV-02: proximo passo da linha da entrega. Postar exige
// codigo de rastreio (EN-03) e, no postado/entregue, avisa o cliente por
// e-mail (best-effort: sem RESEND_API_KEY nao envia - ver pendencia).
const PROXIMO_STATUS: Record<string, string> = {
  aguardando: "separado",
  separado: "em_transito",
  em_transito: "entregue",
  falhou: "em_transito",
};

export async function avancarEntrega(entregaId: string): Promise<Resultado> {
  if (!UUID.test(entregaId ?? "")) return { ok: false, erro: "Entrega inválida." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: entrega } = await admin
    .from("entregas")
    .select(
      "id, order_id, status, rastreio, transportadora, orders(id, venda_numero, pedido_numero, customers(name, email))"
    )
    .eq("id", entregaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!entrega) return { ok: false, erro: "Entrega não encontrada." };

  const destino = PROXIMO_STATUS[entrega.status];
  if (!destino) {
    return {
      ok: false,
      erro:
        entrega.status === "entregue"
          ? "Entrega já concluída."
          : "Entrega devolvida é estado final.",
    };
  }
  if (destino === "em_transito" && !String(entrega.rastreio ?? "").trim()) {
    return { ok: false, erro: "Informe o código de rastreio para postar." };
  }

  const agora = new Date().toISOString();
  const patch: Record<string, string | null> = { status: destino, updated_at: agora };
  if (destino === "em_transito") patch.enviado_em = agora;
  if (destino === "entregue") patch.entregue_em = agora;

  const { data: upd, error } = await admin
    .from("entregas")
    .update(patch)
    .eq("id", entregaId)
    .eq("status", entrega.status)
    .select("id");
  if (error) return { ok: false, erro: `Falha ao atualizar a entrega: ${error.message}` };
  if (!upd || upd.length === 0) return { ok: false, erro: "Entrega mudou de estado — recarregue." };

  const pedido = entrega.orders as unknown as {
    venda_numero?: string | null;
    pedido_numero?: string | null;
    customers?: { name?: string; email?: string } | null;
  } | null;
  const codigo = pedido?.venda_numero ?? pedido?.pedido_numero ?? "o pedido";
  const rotulo =
    destino === "separado"
      ? "separado"
      : destino === "em_transito"
        ? "postado (em trânsito)"
        : "entregue";

  await admin.from("entrega_eventos").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    entrega_id: entregaId,
    de_status: entrega.status,
    para_status: destino,
    nota:
      destino === "em_transito"
        ? `postado com rastreio ${String(entrega.rastreio ?? "").trim()}`
        : destino === "separado"
          ? "separação concluída"
          : "entrega concluída",
    created_by: userId,
  });
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "entrega.avancar",
    entity: "entregas",
    entity_id: entregaId,
    after: { de: entrega.status, para: destino },
  });

  if (destino === "em_transito" || destino === "entregue") {
    await avisarCliente(entregaId, entrega, destino, codigo, userId);
  }

  revalidatePath("/vendas");
  const de = codigo === "o pedido" ? "" : ` ${codigo}`;
  return { ok: true, msg: `Entrega${de}: ${rotulo}.` };
}

// EN-06: transportadora/codigo/prazo editaveis ate a entrega concluir.
export async function atualizarEntrega(
  entregaId: string,
  dados: { transportadora?: string; rastreio?: string; prazo?: string }
): Promise<Resultado> {
  if (!UUID.test(entregaId ?? "")) return { ok: false, erro: "Entrega inválida." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data: entrega } = await admin
    .from("entregas")
    .select("id, status")
    .eq("id", entregaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!entrega) return { ok: false, erro: "Entrega não encontrada." };
  if (entrega.status === "entregue" || entrega.status === "devolvido") {
    return { ok: false, erro: "Entrega concluída não pode ser editada." };
  }

  const transportadora = String(dados?.transportadora ?? "").trim().slice(0, 60);
  const rastreio = String(dados?.rastreio ?? "").trim().slice(0, 40) || null;
  const bruto = String(dados?.prazo ?? "").trim();
  let prazo: string | null = null;
  if (bruto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bruto)) {
      return { ok: false, erro: "Prazo inválido — use AAAA-MM-DD." };
    }
    prazo = bruto;
  }

  const { error } = await admin
    .from("entregas")
    .update({
      transportadora: transportadora || null,
      rastreio,
      prazo,
      updated_at: new Date().toISOString(),
    })
    .eq("id", entregaId);
  if (error) return { ok: false, erro: `Falha ao salvar a entrega: ${error.message}` };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "entrega.atualizar",
    entity: "entregas",
    entity_id: entregaId,
    after: { transportadora, rastreio, prazo },
  });
  revalidatePath("/vendas");
  return { ok: true, msg: rastreio ? `Entrega atualizada — rastreio ${rastreio}.` : "Entrega atualizada." };
}

// AV-02: ocorrência em entrega em andamento vira status 'falhou' com motivo
// no historico (a linha passa a oferecer "Resolver entrega").
export async function registrarOcorrencia(entregaId: string, texto: string): Promise<Resultado> {
  if (!UUID.test(entregaId ?? "")) return { ok: false, erro: "Entrega inválida." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const motivo = String(texto ?? "").trim();
  if (!motivo) return { ok: false, erro: "Descreva a ocorrência." };
  if (motivo.length > 300) return { ok: false, erro: "Ocorrência muito longa (máx. 300 caracteres)." };

  const { data: entrega } = await admin
    .from("entregas")
    .select("id, status, orders(id, venda_numero, pedido_numero, customers(name, email))")
    .eq("id", entregaId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!entrega) return { ok: false, erro: "Entrega não encontrada." };
  if (!["aguardando", "separado", "em_transito"].includes(entrega.status)) {
    return { ok: false, erro: "Só entregas em andamento recebem ocorrência." };
  }

  const { data: upd, error } = await admin
    .from("entregas")
    .update({
      status: "falhou",
      observacao: motivo,
      updated_at: new Date().toISOString(),
    })
    .eq("id", entregaId)
    .eq("status", entrega.status)
    .select("id");
  if (error) return { ok: false, erro: `Falha ao registrar: ${error.message}` };
  if (!upd || upd.length === 0) return { ok: false, erro: "Entrega mudou de estado — recarregue." };

  await admin.from("entrega_eventos").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    entrega_id: entregaId,
    de_status: entrega.status,
    para_status: "falhou",
    nota: motivo,
    created_by: userId,
  });
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "entrega.ocorrencia",
    entity: "entregas",
    entity_id: entregaId,
    after: { de: entrega.status, motivo },
  });

  const pedido = entrega.orders as unknown as {
    venda_numero?: string | null;
    pedido_numero?: string | null;
    customers?: { name?: string; email?: string } | null;
  } | null;
  const codigo = pedido?.venda_numero ?? pedido?.pedido_numero ?? "";
  await avisarCliente(entregaId, entrega, "falhou", codigo, userId);

  revalidatePath("/vendas");
  return { ok: true, msg: "Ocorrência registrada — entrega marcada com problema." };
}

// secao 4: pedidos pagos da loja (origem='loja' sem pedido_numero) viram
// documentos P- via RPC 0018 (idempotente; ids repetidos/nao-loja ignorados).
export async function importarPedidosLoja(ids: string[]): Promise<Resultado> {
  if (!Array.isArray(ids) || ids.length === 0) {
    return { ok: false, erro: "Marque ao menos um pedido." };
  }
  if (ids.length > 200) return { ok: false, erro: "Máximo de 200 pedidos por importação." };
  if (!ids.every((id) => UUID.test(String(id)))) {
    return { ok: false, erro: "Lista de pedidos inválida." };
  }
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data, error } = await admin.rpc("vendas_import_loja", { p_ids: ids });
  if (error) return { ok: false, erro: `Falha ao importar: ${error.message}` };

  const n = Number((data as { importados?: number } | null)?.importados ?? 0);
  if (n > 0) {
    await admin.from("audit_log").insert({
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      actor_user_id: userId,
      action: "pedidos.importar",
      entity: "orders",
      entity_id: null,
      after: { quantidade: n, ids },
    });
  }
  revalidatePath("/vendas");
  if (n === 0) return { ok: true, msg: "Nenhum pedido novo para importar." };
  return {
    ok: true,
    msg: `${n} pedido${n > 1 ? "s" : ""} importado${n > 1 ? "s" : ""} com numeração P-.`,
  };
}

// aviso de rastreio/ocorrencia ao cliente (AV-02/AV-04): best-effort - sem
// RESEND_API_KEY o enviarEmail devolve resend_ausente sem gravar nada.
async function avisarCliente(
  entregaId: string,
  entrega: { rastreio?: unknown; transportadora?: unknown; orders?: unknown },
  destino: "em_transito" | "entregue" | "falhou",
  codigo: string,
  userId: string
): Promise<void> {
  try {
    // a relacao to-one volta como objeto ou array conforme os tipos gerados:
    // normaliza os dois lados (pedido e cliente) antes de ler.
    const rel = Array.isArray(entrega.orders) ? entrega.orders[0] : entrega.orders;
    const clientes = (rel as { customers?: unknown } | null | undefined)?.customers;
    const cli = (Array.isArray(clientes) ? clientes[0] : clientes) as
      | { name?: string | null; email?: string | null }
      | null
      | undefined;
    const email = String(cli?.email ?? "").trim();
    if (!email) return;
    const nome = String(cli?.name ?? "").trim();
    const primeiro = nome.split(/\s+/)[0] || "cliente";
    const rastreio = String(entrega.rastreio ?? "").trim();
    const transportadora = String(entrega.transportadora ?? "").trim();
    const assunto =
      destino === "em_transito"
        ? `Pedido ${codigo} postado — rastreio ${rastreio}`
        : destino === "entregue"
          ? `Pedido ${codigo} entregue`
          : `Ocorrência na entrega do pedido ${codigo}`;
    const corpo =
      destino === "em_transito"
        ? `<p style="font-family:sans-serif">Olá, ${primeiro}! Seu pedido ${codigo} foi postado pela ${transportadora || "transportadora"}.</p><p style="font-family:sans-serif">Código de rastreio: <strong>${rastreio}</strong>.</p>`
        : destino === "entregue"
          ? `<p style="font-family:sans-serif">Olá, ${primeiro}! Seu pedido ${codigo} foi entregue. Obrigado pela preferência!</p>`
          : `<p style="font-family:sans-serif">Olá, ${primeiro}! Houve uma ocorrência na entrega do pedido ${codigo}. Fale conosco para combinarmos o envio.</p>`;
    await enviarEmail(email, assunto, corpo, {
      fonte: "system",
      actorUserId: userId,
      relatedEntity: "entregas",
      relatedId: entregaId,
    });
  } catch (e) {
    console.error("[vendas] aviso de entrega falhou:", e);
  }
}

// Bloco 4 - download do XML autorizado. O XML mora em nfe_emissoes.xml e
// pode pesar varios KB, entao ele NAO entra na listagem: busca sob demanda,
// com a mesma trinca de permissao (exigirGestao) das demais acoes do modulo.
export type ResultadoXml =
  | { ok: true; xml: string; nome: string }
  | { ok: false; erro: string };

const UUID_XML = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function buscarXmlNota(notaId: string): Promise<ResultadoXml> {
  if (!UUID_XML.test(notaId ?? "")) return { ok: false, erro: "Nota invalida." };
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };

  const { data: nota } = await acesso.admin
    .from("nfe_emissoes")
    .select("id, numero, serie, chave, xml, tipo")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("id", notaId)
    .maybeSingle();

  if (!nota) return { ok: false, erro: "Nota nao encontrada." };
  if (!nota.xml)
    return { ok: false, erro: "Esta nota ainda nao tem XML (nada transmitido ate agora)." };

  const chave = nota.chave && nota.chave.length === 44 ? nota.chave : null;
  const nome = chave ? `${chave}.xml` : `nfe-${nota.tipo}-${nota.numero}-s${nota.serie}.xml`;
  return { ok: true, xml: nota.xml, nome };
}

// ---------------------------------------------------------------------------
// Bloco 5 (Comercial), passo 1 - vendedores e comissao.
// Dados: sellers + orders.seller_id + view v_comissao (migration 0024).
// Politica de comissao e PARAMETRIZAVEL (sellers.commission_pct); a view
// calcula base faturada * pct / 100 por mes. Nada de pagamento automatico:
// quem baixa a comissao e o financeiro.
// ---------------------------------------------------------------------------

const UUID_5 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digitos = (v: string) => (v ?? "").replace(/\D/g, "");

export type Vendedor = {
  id: string;
  nome: string;
  email: string;
  documento: string;
  telefone: string;
  commissionPct: number;
  meta: number;
  ativo: boolean;
};

export type EntradaVendedor = {
  id?: string | null;
  nome: string;
  email?: string;
  documento?: string;
  telefone?: string;
  commissionPct: number;
  meta?: number;
  ativo?: boolean;
};

export type LinhaComissao = {
  vendedor: string;
  sellerId: string;
  periodo: string;
  pedidos: number;
  base: number;
  pct: number;
  comissao: number;
};

export async function salvarVendedor(entrada: EntradaVendedor): Promise<Resultado> {
  const nome = String(entrada?.nome ?? "").trim();
  if (nome.length < 2) return { ok: false, erro: "Informe o nome do vendedor." };

  const pct = Number(entrada.commissionPct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return { ok: false, erro: "Comissao deve estar entre 0 e 100%." };
  }

  const meta = Number(entrada.meta ?? 0);
  if (!Number.isFinite(meta) || meta < 0) return { ok: false, erro: "Meta invalida." };

  const doc = digitos(entrada.documento ?? "");
  if (doc && !/^(\d{11}|\d{14})$/.test(doc)) {
    return { ok: false, erro: "CPF/CNPJ deve ter 11 ou 14 digitos." };
  }

  const email = String(entrada.email ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, erro: "E-mail invalido." };
  }

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const id = entrada.id && UUID_5.test(entrada.id) ? entrada.id : null;
  const payload = {
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    name: nome,
    email: email || null,
    documento: doc || null,
    telefone: String(entrada.telefone ?? "").trim() || null,
    commission_pct: pct,
    meta,
    ativo: entrada.ativo !== false,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = id
    ? await admin
        .from("sellers")
        .update(payload)
        .eq("id", id)
        .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
        .select("id")
        .maybeSingle()
    : await admin.from("sellers").insert(payload).select("id").single();

  if (error) {
    if (/duplicate|unique/i.test(error.message)) {
      return { ok: false, erro: "Ja existe um vendedor com esse nome." };
    }
    return { ok: false, erro: `Falha ao salvar o vendedor: ${error.message}` };
  }
  if (id && !data) return { ok: false, erro: "Vendedor nao encontrado." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: id ? "vendedor.atualizado" : "vendedor.criado",
    entity: "sellers",
    entity_id: data?.id ?? id,
    after: { nome, pct, meta, ativo: payload.ativo },
  });

  revalidatePath("/vendas");
  return { ok: true, msg: id ? `Vendedor ${nome} atualizado.` : `Vendedor ${nome} criado.` };
}

export async function removerVendedor(vendedorId: string): Promise<Resultado> {
  if (!UUID_5.test(vendedorId ?? "")) return { ok: false, erro: "Vendedor invalido." };

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  const { data, error } = await admin
    .from("sellers")
    .delete()
    .eq("id", vendedorId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .select("id, name");
  if (error) return { ok: false, erro: `Falha ao remover o vendedor: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, erro: "Vendedor nao encontrado." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "vendedor.removido",
    entity: "sellers",
    entity_id: vendedorId,
    after: { nome: data[0].name },
  });

  revalidatePath("/vendas");
  // orders.seller_id e on delete set null (0024): o historico de vendas fica.
  return { ok: true, msg: `Vendedor ${data[0].name} removido. Os pedidos ficaram com ele sem vendedor.` };
}

export async function definirVendedorPedido(
  pedidoId: string,
  vendedorId: string | null
): Promise<Resultado> {
  if (!UUID_5.test(pedidoId ?? "")) return { ok: false, erro: "Pedido invalido." };
  if (vendedorId && !UUID_5.test(vendedorId)) return { ok: false, erro: "Vendedor invalido." };

  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  if (vendedorId) {
    const { data: vend } = await admin
      .from("sellers")
      .select("id, name, ativo")
      .eq("id", vendedorId)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .maybeSingle();
    if (!vend) return { ok: false, erro: "Vendedor nao encontrado." };
    if (!vend.ativo) return { ok: false, erro: "Vendedor inativo nao pode receber pedido." };
  }

  const { data, error } = await admin
    .from("orders")
    .update({ seller_id: vendedorId })
    .eq("id", pedidoId)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .select("id, pedido_numero, venda_numero");
  if (error) return { ok: false, erro: `Falha ao gravar o vendedor do pedido: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, erro: "Pedido nao encontrado." };

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "pedido.vendedor",
    entity: "orders",
    entity_id: pedidoId,
    after: { seller_id: vendedorId },
  });

  revalidatePath("/vendas");
  return { ok: true, msg: vendedorId ? "Vendedor do pedido gravado." : "Pedido ficou sem vendedor." };
}

// ------------------------------------------------------ venda manual -------
// Venda de telefone/balcao (0040): registra venda COMPLETA sem caixa aberto,
// com PF/PJ (criacao rapida), todas as formas de pagamento (dinheiro/pix/
// debito liquidam na hora; cartao/boleto/fiado geram titulo + parcelas que
// entram na regua de cobranca) e entrega OU retirada. So gestao (master|
// gerente - /vendas ja e modulo de gestao), mesmo criterio das NF-e.

export type ClienteNovoManual = {
  tipo: "fisica" | "juridica";
  nome: string;
  documento: string;
  telefone: string;
  whatsapp?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
};

export type EntregaManual = {
  cep?: string;
  logradouro: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  transportadora?: string;
  prazo?: string; // YYYY-MM-DD
  observacao?: string;
};

export type EntradaVendaManual = {
  canal: "varejo" | "atacado";
  metodo: string;
  parcelas: number;
  desconto: number;
  itens: { item_id: string; quantity: number }[];
  clienteExistenteId: string | null;
  clienteNovo: ClienteNovoManual | null;
  entrega: EntregaManual | null; // null = retira no balcao
  // CPF/CNPJ impresso no comprovante NAO fiscal (0061). Vazio = recibo simples.
  // Fica so no pedido (orders.documento_cupom), nunca no cadastro do cliente.
  documentoCupom?: string | null;
};

export type ResultadoVendaManual =
  | { ok: true; msg: string; orderId: string; total: number; entrega: boolean }
  | { ok: false; erro: string };

const METODOS_MANUAL = ["dinheiro", "pix", "debito", "cartao", "boleto", "fiado"];
// Boleto e fiado: regra da venda sem cadastro ainda a confirmar com o Joaquim
// (24/11/2026) - continuam exigindo cliente identificado (a RPC 0061 tambem recusa).
const METODOS_EXIGEM_CLIENTE = ["boleto", "fiado"];
const CANAIS_MANUAL = ["varejo", "atacado"];

// Codigos de erro da RPC manual_register_sale traduzidos para o operador.
function traduzirErroVendaManual(msg: string): string {
  if (msg.includes("BALCAO_AUSENTE")) {
    return "Cliente balcão não encontrado no cadastro. Avise o suporte.";
  }
  if (msg.includes("CLIENTE_OBRIGATORIO_PRAZO")) {
    return "Boleto e fiado exigem cliente identificado.";
  }
  if (msg.includes("DOCUMENTO_CUPOM_INVALIDO")) {
    return "CPF/CNPJ do comprovante inválido.";
  }
  return `Falha ao registrar a venda: ${msg}`;
}

function somenteDigitos(v: string): string {
  return (v ?? "").replace(/\D/g, "");
}

export async function registrarVendaManual(
  entrada: EntradaVendaManual
): Promise<ResultadoVendaManual> {
  const acesso = await exigirGestao();
  if ("erro" in acesso) return { ok: false, erro: acesso.erro };
  const { userId, admin } = acesso;

  if (!CANAIS_MANUAL.includes(entrada?.canal)) {
    return { ok: false, erro: "Canal inválido." };
  }
  if (!METODOS_MANUAL.includes(entrada?.metodo)) {
    return { ok: false, erro: "Forma de pagamento inválida." };
  }
  const n = Number(entrada?.parcelas);
  if (!Number.isInteger(n) || n < 1 || n > 12) {
    return { ok: false, erro: "Parcelas inválidas (1 a 12)." };
  }
  if (["dinheiro", "pix", "debito"].includes(entrada.metodo) && n !== 1) {
    return { ok: false, erro: "Dinheiro, pix e débito são à vista (1x)." };
  }
  const desc = Number(entrada?.desconto);
  if (!Number.isFinite(desc) || desc < 0) return { ok: false, erro: "Desconto inválido." };

  const itens = Array.isArray(entrada?.itens) ? entrada.itens : [];
  if (itens.length === 0 || itens.length > 100) {
    return { ok: false, erro: "Carrinho inválido (1 a 100 itens)." };
  }
  for (const it of itens) {
    if (!it || !UUID.test(it.item_id)) return { ok: false, erro: "Item inválido no carrinho." };
    const q = Number(it.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 99999) {
      return { ok: false, erro: "Quantidade inválida (1 a 99.999)." };
    }
  }

  // cliente: existente, criacao rapida ou NENHUM (= consumidor final balcao,
  // igual ao PDV: a RPC 0061 usa o cliente balcao@ do tenant, sem criar nada).
  const temExistente = UUID.test(entrada?.clienteExistenteId ?? "");
  const novo = entrada?.clienteNovo ?? null;
  if (temExistente && novo) {
    return { ok: false, erro: "Escolha um cliente OU cadastre um novo, não os dois." };
  }
  const consumidorFinal = !temExistente && !novo;
  if (consumidorFinal && METODOS_EXIGEM_CLIENTE.includes(entrada.metodo)) {
    return { ok: false, erro: "Boleto e fiado exigem cliente identificado." };
  }

  // CPF/CNPJ no comprovante: opcional, so digitos, DV conferido aqui (o banco
  // confere so o formato 11/14).
  const docCupom = somenteDigitos(String(entrada?.documentoCupom ?? ""));
  if (docCupom) {
    const ok =
      (docCupom.length === 11 && cpfValido(docCupom)) ||
      (docCupom.length === 14 && cnpjValido(docCupom));
    if (!ok) {
      return { ok: false, erro: "CPF/CNPJ do comprovante inválido: confira os dígitos." };
    }
  }
  let clienteNovo: ClienteNovoManual | null = null;
  if (novo) {
    const nome = String(novo.nome ?? "").trim();
    const doc = somenteDigitos(novo.documento);
    const fone = somenteDigitos(novo.telefone);
    if (!nome) return { ok: false, erro: "Nome do cliente é obrigatório." };
    if (novo.tipo === "fisica" && !/^\d{11}$/.test(doc)) {
      return { ok: false, erro: "CPF deve ter 11 dígitos." };
    }
    if (novo.tipo === "juridica" && !/^\d{14}$/.test(doc)) {
      return { ok: false, erro: "CNPJ deve ter 14 dígitos." };
    }
    // digito verificador: o console ja avisa antes, aqui nao passa documente errado.
    if (!documentoValido(novo.tipo, doc)) {
      return { ok: false, erro: `CPF/CNPJ inválido: confira os dígitos (${doc}).` };
    }
    if (!/^\d{10,11}$/.test(fone)) {
      return { ok: false, erro: "Telefone deve ter 10 ou 11 dígitos." };
    }
    const uf = String(novo.uf ?? "").trim().toUpperCase();
    if (uf && !/^[A-Z]{2}$/.test(uf)) return { ok: false, erro: "UF inválida." };
    clienteNovo = { ...novo, nome, documento: doc, telefone: fone, uf: uf || undefined };
  }

  // entrega: retira (null) ou endereco completo
  let entrega: EntregaManual | null = null;
  if (entrada?.entrega) {
    const e = entrada.entrega;
    const logradouro = String(e.logradouro ?? "").trim();
    if (!logradouro) return { ok: false, erro: "Endereço de entrega é obrigatório." };
    const uf = String(e.uf ?? "").trim().toUpperCase();
    if (uf && !/^[A-Z]{2}$/.test(uf)) return { ok: false, erro: "UF da entrega inválida." };
    const prazo = String(e.prazo ?? "").trim();
    if (prazo && !/^\d{4}-\d{2}-\d{2}$/.test(prazo)) {
      return { ok: false, erro: "Prazo da entrega inválido." };
    }
    entrega = { ...e, logradouro, uf: uf || undefined, prazo: prazo || undefined };
  }

  const { data, error } = await admin.rpc("manual_register_sale", {
    p_items: itens.map((i) => ({ item_id: i.item_id, quantity: Number(i.quantity) })),
    p_payment_method: entrada.metodo,
    p_channel: entrada.canal,
    p_installments: n,
    p_discount: desc,
    p_customer_id: temExistente ? entrada.clienteExistenteId : null,
    p_customer: clienteNovo
      ? {
          tipo: clienteNovo.tipo,
          nome: clienteNovo.nome,
          documento: clienteNovo.documento,
          telefone: clienteNovo.telefone,
          whatsapp: somenteDigitos(clienteNovo.whatsapp ?? ""),
          cep: somenteDigitos(clienteNovo.cep ?? ""),
          logradouro: clienteNovo.logradouro ?? "",
          numero: clienteNovo.numero ?? "",
          complemento: clienteNovo.complemento ?? "",
          bairro: clienteNovo.bairro ?? "",
          cidade: clienteNovo.cidade ?? "",
          uf: clienteNovo.uf ?? "",
        }
      : null,
    p_entrega: entrega
      ? {
          cep: somenteDigitos(entrega.cep ?? ""),
          logradouro: entrega.logradouro,
          numero: entrega.numero ?? "",
          complemento: entrega.complemento ?? "",
          bairro: entrega.bairro ?? "",
          cidade: entrega.cidade ?? "",
          uf: entrega.uf ?? "",
          transportadora: entrega.transportadora ?? "",
          prazo: entrega.prazo ?? "",
          observacao: entrega.observacao ?? "",
        }
      : null,
    p_idempotency_key: crypto.randomUUID(),
    p_documento_cupom: docCupom || null,
  });
  if (error) return { ok: false, erro: traduzirErroVendaManual(error.message) };

  const res = data as {
    order_id?: string;
    total?: number;
    entrega_id?: string | null;
    duplicate?: boolean;
    consumidor_final?: boolean;
  };
  const orderId = String(res?.order_id ?? "");
  const total = Number(res?.total ?? 0);

  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: userId,
    action: "venda.manual",
    entity: "orders",
    entity_id: orderId,
    after: {
      canal: entrada.canal,
      metodo: entrada.metodo,
      parcelas: n,
      desconto: desc,
      itens: itens.length,
      entrega: !!res?.entrega_id,
      duplicate: !!res?.duplicate,
      consumidor_final: res?.consumidor_final ?? consumidorFinal,
      documento_cupom: docCupom || null,
    },
  });

  revalidatePath("/vendas");
  const rotulo = res?.entrega_id ? "com entrega agendada" : "para retirada no balcão";
  return {
    ok: true,
    msg: `Venda registrada ${rotulo} — total ${r2(total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`,
    orderId,
    total,
    entrega: !!res?.entrega_id,
  };
}
