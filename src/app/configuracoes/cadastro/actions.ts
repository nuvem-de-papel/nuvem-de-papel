"use server";

import { revalidatePath } from "next/cache";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { gerarTexto } from "@/lib/ia";

// Cadastros (F8.1): a empresa emitente e o produto passaram a persistir de
// verdade (antes eram formularios de exemplo hardcoded). Escrita deny-all no
// banco - tudo via service_role; GTIN/CNPJ validados no servidor (e o banco
// tem o mesmo check de GTIN por cima).

export type ResultadoAcao = { ok: true; aviso?: string } | { ok: false; erro: string };

async function gestaoAtual(): Promise<{ id: string; role: string } | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || profile.status !== "ativo" || !PAPEIS_GESTAO.includes(profile.role)) {
    return null;
  }
  return profile;
}

async function auditar(
  admin: ReturnType<typeof createAdminClient>,
  actor: string,
  action: string,
  entity: string,
  entityId: string | null,
  depois: Record<string, unknown>
): Promise<void> {
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: actor,
    action,
    entity,
    entity_id: entityId,
    after: depois,
  });
}

const digitos = (v: string) => (v ?? "").replace(/\D/g, "");

// validacao GS1 (mesma regra da funcao ean_dv_valido do banco)
function eanValido(valor: string): boolean {
  const d = digitos(valor);
  if (!/^([0-9]{8}|[0-9]{13})$/.test(d)) return false;
  let soma = 0;
  let peso = 3;
  for (let i = d.length - 2; i >= 0; i--) {
    soma += Number(d[i]) * peso;
    peso = peso === 3 ? 1 : 3;
  }
  const dv = (10 - (soma % 10)) % 10;
  return dv === Number(d[d.length - 1]);
}

// DUN-14 (ITF-14) tem DV proprio calculado sobre 14 digitos - NAO e o mesmo
// do GTIN-13 embutido (tirar o 1 da esquerda nao bate). Ex.: master
// 17891027354944 e DUN-14 valido; a raiz 7891027354944 NAO e GTIN-13 valido.
// Mesma regra da funcao dun14_dv_valido do banco (0031).
function dun14Valido(valor: string): boolean {
  const d = digitos(valor);
  if (!/^[0-9]{14}$/.test(d)) return false;
  let soma = 0;
  let peso = 3;
  for (let i = d.length - 2; i >= 0; i--) {
    soma += Number(d[i]) * peso;
    peso = peso === 3 ? 1 : 3;
  }
  const dv = (10 - (soma % 10)) % 10;
  return dv === Number(d[d.length - 1]);
}

function cnpjValido(valor: string): boolean {
  const c = digitos(valor);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (base: string, pesos: number[]) => {
    const soma = base.split("").reduce((acc, dig, i) => acc + Number(dig) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const dv1 = calc(c.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = calc(c.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return dv1 === Number(c[12]) && dv2 === Number(c[13]);
}

const num = (v: unknown, min: number, max: number): number | null => {
  const n = Number(String(v ?? "").replace(/[^\d,.-]/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
};

export type EmpresaInput = {
  razaoSocial: string;
  fantasia: string;
  cnpj: string;
  ie: string;
  im: string;
  regime: string;
  email: string;
  telefone: string;
  cep: string;
  uf: string;
  cidade: string;
  logradouro: string;
  numero: string;
  bairro: string;
  complemento: string;
  // 0065: de onde sai o frete (vazio = usa o endereço fiscal acima)
  expCep: string;
  expUf: string;
  expCidade: string;
  expLogradouro: string;
  expNumero: string;
  expBairro: string;
  expComplemento: string;
  site: string;
  ambiente: string;
  serieNfe: string;
  serieNfce: string;
  cfopPadrao: string;
  pedirDocumento: boolean;
};

export async function salvarEmpresa(input: EmpresaInput): Promise<ResultadoAcao> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  const razaoSocial = (input.razaoSocial ?? "").trim();
  const cnpj = digitos(input.cnpj ?? "");
  const regime = (input.regime ?? "simples").toLowerCase();
  const ambiente = (input.ambiente ?? "homologacao").toLowerCase();
  const serieNfe = Math.floor(Number(input.serieNfe ?? 1));
  const serieNfce = Math.floor(Number(input.serieNfce ?? 1));
  const cfop = digitos(input.cfopPadrao ?? "");

  if (razaoSocial.length < 2) return { ok: false, erro: "Informe a razão social." };
  if (!cnpjValido(cnpj)) return { ok: false, erro: "CNPJ inválido (checar dígitos)." };
  if (!["simples", "normal", "mei"].includes(regime)) {
    return { ok: false, erro: "Regime tributário inválido." };
  }
  if (!["homologacao", "producao"].includes(ambiente)) {
    return { ok: false, erro: "Ambiente de emissão inválido." };
  }
  if (!Number.isFinite(serieNfe) || serieNfe < 1 || serieNfe > 999) {
    return { ok: false, erro: "Série NF-e inválida." };
  }
  if (!Number.isFinite(serieNfce) || serieNfce < 1 || serieNfce > 999) {
    return { ok: false, erro: "Série NFC-e inválida." };
  }
  if (!/^[0-9]{4}$/.test(cfop)) return { ok: false, erro: "CFOP padrão inválido (4 dígitos)." };
  // 0065: endereço de expedição (origem do frete). Vazio = frete usa o fiscal.
  const expCep = digitos(input.expCep ?? "");
  if (expCep && expCep.length !== 8) {
    return { ok: false, erro: "CEP de expedição inválido (8 dígitos) ou deixe vazio para usar o endereço fiscal." };
  }

  const admin = createAdminClient();
  const { error: errCompany } = await admin.from("tenant_company").upsert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    razao_social: razaoSocial,
    fantasia: (input.fantasia ?? "").trim(),
    cnpj,
    ie: (input.ie ?? "").trim(),
    im: (input.im ?? "").trim(),
    regime,
    email: (input.email ?? "").trim(),
    telefone: (input.telefone ?? "").trim(),
    endereco: {
      cep: digitos(input.cep ?? ""),
      uf: (input.uf ?? "").trim(),
      cidade: (input.cidade ?? "").trim(),
      logradouro: (input.logradouro ?? "").trim(),
      numero: (input.numero ?? "").trim(),
      bairro: (input.bairro ?? "").trim(),
      complemento: (input.complemento ?? "").trim(),
    },
    endereco_expedicao: expCep
      ? {
          cep: expCep,
          uf: (input.expUf ?? "").trim(),
          cidade: (input.expCidade ?? "").trim(),
          logradouro: (input.expLogradouro ?? "").trim(),
          numero: (input.expNumero ?? "").trim(),
          bairro: (input.expBairro ?? "").trim(),
          complemento: (input.expComplemento ?? "").trim(),
        }
      : {},
    site: (input.site ?? "").trim(),
    updated_at: new Date().toISOString(),
    updated_by: gestor.id,
  });
  if (errCompany) return { ok: false, erro: `Falha ao salvar a empresa: ${errCompany.message}` };

  const { error: errSefaz } = await admin.from("sefaz_config").upsert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    ambiente,
    serie_nfe: serieNfe,
    serie_nfce: serieNfce,
    cfop_padrao: cfop,
    pedir_documento: !!input.pedirDocumento,
    updated_at: new Date().toISOString(),
  });
  if (errSefaz) return { ok: false, erro: `Falha ao salvar a emissão: ${errSefaz.message}` };

  await auditar(admin, gestor.id, "empresa.atualizada", "tenant_company", NUVEM_DE_PAPEL_TENANT_ID, {
    cnpj,
    regime,
    ambiente,
  });

  revalidatePath("/configuracoes/cadastro");
  return { ok: true };
}

export type ProdutoInput = {
  id?: string;
  sku: string;
  nome: string;
  categoria: string;
  // 0043: classificacao interna (nao fiscal) - grupo > subgrupo do catalogo.
  grupo: string;
  subgrupo: string;
  // 0044: saldo por local de estoque (loja/deposito/cd) — chave = stock_locations.id,
  // valor = quantidade digitada (string, igual aos outros campos numericos do form).
  // 0062: mudar o saldo de um local gera um 'ajuste' no ledger (gatilho no banco).
  estoquePorLocal: Record<string, string>;
  ativo: boolean;
  gtin: string;
  ncm: string;
  csosn: string;
  cest: string;
  origem: string;
  unit: string;
  icmsPct: string;
  ipiPct: string;
  pesoLiquido: string;
  pesoBruto: string;
  precoCusto: string;
  precoVenda: string;
  minStock: string;
  margemPct: string;
  // Bloco 2 (0031): campos que antes eram "fantasma" no form - agora gravam.
  fabricante: string;
  observacoes: string;
  detalhesProduto: string;
  cstPis: string;
  cstCofins: string;
  icmsBasePct: string;
  cstIbsCbs: string;
  cclassTrib: string;
  gtinTributavel: string;
  // Bloco 2 (0031): ficha do fornecedor + embalagem (item_supplier_data).
  fornecedorNome: string;
  supplierSku: string;
  refFabricante: string;
  packQty: string;
  masterQty: string;
  gtinInner: string;
  gtinMaster: string;
  embComprimento: string;
  embAltura: string;
  embLargura: string;
  embPeso: string;
  masterComprimento: string;
  masterAltura: string;
  masterLargura: string;
  masterPeso: string;
  sourceUrl: string;
  hidePriceTable: boolean;
  emOferta: boolean;
  emDestaque: boolean;
  // 0055: ultimo dia como lancamento (AAAA-MM-DD); "" = produto normal.
  lancamentoAte: string;
  grupoPai: string;
  cor: string;
  lastAdjustedAt: string;
  // 0032: foto do produto (URL servida pelo fornecedor, ex. Reval /imagem/...)
  fotoUrl: string;
  // 0038 (entrega 5 — Catálogo com IA): descrição PÚBLICA exibida na vitrine.
  // Gerada pela IA (gerarDescricaoProduto) mas SALVA só após aprovação do dono.
  descricaoVitrine: string;
};

// Grade (0051): principal tem grupo_pai = proprio SKU; modelo aponta para o
// SKU do principal. Regras (17/12/2026):
// - vazio = produto unico;
// - igual ao proprio SKU = principal (grava o SKU como esta, sem mudar a caixa);
// - outro codigo: tem de existir e ser principal ou produto unico (nao modelo);
// - principal com modelos nao pode virar modelo de outro (os modelos sumiriam);
// - principal inativo esconde a grade inteira do site: salva, mas avisa.
async function conferirGrade(
  admin: ReturnType<typeof createAdminClient>,
  p: { itemId: string | null; sku: string; grupoPai: string | null; ativo: boolean }
): Promise<{ ok: true; grupoPai: string | null; aviso?: string } | { ok: false; erro: string }> {
  const proprio = p.grupoPai !== null && p.grupoPai === p.sku.toUpperCase();

  // Modelos que hoje apontam para este produto (so existe se ja era principal).
  let modelos: { sku: string; active: boolean }[] = [];
  if (p.itemId) {
    const { data: atual } = await admin.from("catalog_items").select("sku").eq("id", p.itemId).maybeSingle();
    if (atual?.sku) {
      const { data } = await admin
        .from("catalog_items")
        .select("sku, active")
        .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
        .eq("grupo_pai", atual.sku)
        .neq("sku", atual.sku);
      modelos = data ?? [];
    }
  }

  if (p.grupoPai === null || proprio) {
    if (modelos.length > 0 && p.grupoPai === null) {
      return {
        ok: false,
        erro: `Grade: este produto é o principal de ${modelos.length} modelo(s) (${modelos.map((m) => m.sku).join(", ")}). Mude a grade deles antes de apagar a daqui.`,
      };
    }
    const ativos = modelos.filter((m) => m.active).length;
    const aviso =
      proprio && !p.ativo && ativos > 0
        ? `Atenção: o principal está inativo, então os ${ativos} modelo(s) da grade não aparecem no site.`
        : undefined;
    return { ok: true, grupoPai: proprio ? p.sku : null, aviso };
  }

  if (modelos.length > 0) {
    return {
      ok: false,
      erro: `Grade: este produto é o principal de ${modelos.length} modelo(s). Ele não pode virar modelo de ${p.grupoPai}.`,
    };
  }

  // SKU no banco pode ter minusculas: procura exato e depois sem mudar a caixa.
  const { data: candidatos } = await admin
    .from("catalog_items")
    .select("sku, grupo_pai, active")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .in("sku", [...new Set([p.grupoPai, p.grupoPai.toLowerCase()])]);
  const principal = (candidatos ?? [])[0];
  if (!principal) {
    return {
      ok: false,
      erro: `Grade: o código ${p.grupoPai} não existe. Digite o código interno do produto principal ou deixe vazio.`,
    };
  }
  if (principal.grupo_pai && principal.grupo_pai !== principal.sku) {
    return {
      ok: false,
      erro: `Grade: ${principal.sku} já é modelo de ${principal.grupo_pai}. Use ${principal.grupo_pai} na grade.`,
    };
  }
  const aviso = !principal.active
    ? `Atenção: o principal ${principal.sku} está inativo, então este modelo não aparece no site.`
    : undefined;
  return { ok: true, grupoPai: principal.sku, aviso };
}

type AdminClient = ReturnType<typeof createAdminClient>;

// O custo medio so acompanha o preco digitado ENQUANTO o produto nao passou
// por nota de entrada (purchase_receipt_items). A partir da primeira nota
// quem reescreve `cost_price` e o recebimento da Compras (0017:471-494), e
// gravar por cima apagaria a media ponderada. Enquanto nao ha nota, "media"
// e o proprio preco digitado - e tem de acompanhar a edicao, senao a tela
// mostraria um valor velho e o CMV (0022) usaria custo errado.
// Usado pelo Salvar do cadastro e pelo salvar rapido da busca (17/12/2026).
async function acompanharCustoMedio(admin: AdminClient, itemId: string, custo: number): Promise<string | null> {
  const { data: notasItem } = await admin
    .from("purchase_receipt_items")
    .select("id, purchase_order_items!inner(item_id)")
    .eq("purchase_order_items.item_id", itemId)
    .limit(1);
  if (notasItem && notasItem.length > 0) return null; // a media ja e do Compras
  const { error } = await admin.from("item_commercial_data").update({ cost_price: custo }).eq("item_id", itemId);
  return error ? `Falha no custo médio: ${error.message}` : null;
}

// A faixa 1 do varejo e a base do produto. A PK de item_prices inclui
// valid_from, entao um upsert "cego" criaria uma SEGUNDA linha para a mesma
// faixa e o checkout passaria a escolher preco de forma indefinida - por isso
// a Tabela de precos (/configuracoes/precos) mantem UMA linha por faixa.
// Grava sempre na linha base existente e, em seguida, apaga as demais.
async function gravarPrecoVarejo(admin: AdminClient, itemId: string, venda: number): Promise<string | null> {
  const { data: baseExistente } = await admin
    .from("item_prices")
    .select("valid_from")
    .eq("item_id", itemId)
    .eq("channel", "varejo")
    .eq("min_quantity", 1)
    .order("valid_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  const vigenciaBase = baseExistente?.valid_from ? String(baseExistente.valid_from).slice(0, 10) : "1970-01-01";

  const { error: errPrice } = await admin.from("item_prices").upsert(
    { item_id: itemId, channel: "varejo", price: venda, min_quantity: 1, valid_from: vigenciaBase },
    { onConflict: "item_id,channel,min_quantity,valid_from" }
  );
  if (errPrice) return `Falha no preço de venda: ${errPrice.message}`;

  // consolida a faixa 1 do varejo: sobra apenas a linha que acabou de ser gravada.
  const { error: errLimpaPreco } = await admin
    .from("item_prices")
    .delete()
    .eq("item_id", itemId)
    .eq("channel", "varejo")
    .eq("min_quantity", 1)
    .neq("valid_from", vigenciaBase);
  return errLimpaPreco ? `Falha ao consolidar o preco: ${errLimpaPreco.message}` : null;
}

export async function salvarProduto(input: ProdutoInput): Promise<ResultadoAcao & { id?: string }> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  const sku = (input.sku ?? "").trim();
  const nome = (input.nome ?? "").trim();
  const categoria = (input.categoria ?? "").trim();
  // 0043: grupo/subgrupo - texto livre, so corte de tamanho (sem validacao fiscal).
  const grupo = (input.grupo ?? "").trim().slice(0, 80);
  const subgrupo = (input.subgrupo ?? "").trim().slice(0, 80);
  const gtin = digitos(input.gtin ?? "");
  const ncm = digitos(input.ncm ?? "");
  const csosn = digitos(input.csosn ?? "");
  const cest = digitos(input.cest ?? "");
  const origem = digitos(input.origem ?? "") || "0";
  const unit = (input.unit ?? "UN").trim().toUpperCase();
  const cf = (v: string, min: number, max: number) => num(v, min, max);

  // Bloco 2 (0031): campos novos - texto solto, dígitos e números opcionais.
  const fabricante = (input.fabricante ?? "").trim().slice(0, 80);
  const observacoes = (input.observacoes ?? "").trim().slice(0, 4000);
  const detalhesProduto = (input.detalhesProduto ?? "").trim().slice(0, 4000);
  const cstPis = digitos(input.cstPis ?? "");
  const cstCofins = digitos(input.cstCofins ?? "");
  const cstIbsCbs = digitos(input.cstIbsCbs ?? "");
  const cclassTrib = digitos(input.cclassTrib ?? "");
  const gtinTrib = digitos(input.gtinTributavel ?? "");
  const icmsBase = cf(input.icmsBasePct, 0, 100);
  const hidePriceTable = input.hidePriceTable === true;
  const emOferta = input.emOferta === true;
  const emDestaque = input.emDestaque === true;
  let grupoPai = (input.grupoPai ?? "").trim().toUpperCase() || null;
  const cor = (input.cor ?? "").trim() || null;
  const lastAdj = (input.lastAdjustedAt ?? "").trim();
  if (lastAdj && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(lastAdj)) {
    return { ok: false, erro: "Data do último reajuste inválida." };
  }
  // 0055: lancamento = data (vence sozinho). Confere formato e dia real
  // (31/02 nao existe) antes de mandar pro banco.
  const lancamentoAte = (input.lancamentoAte ?? "").trim();
  if (lancamentoAte) {
    const [la, lm, ld] = lancamentoAte.split("-").map(Number);
    const real = new Date(Date.UTC(la, lm - 1, ld)).toISOString().slice(0, 10);
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(lancamentoAte) || real !== lancamentoAte) {
      return { ok: false, erro: "Data do lançamento inválida." };
    }
  }

  // 0032: foto do produto (URL servida pelo fornecedor). O banco so aceita
  // https + extensão de imagem, então valida aqui pra não gravar lixo.
  const fotoUrl = (input.fotoUrl ?? "").trim().slice(0, 500);
  if (fotoUrl && !/^https:\/\/\S+\.(jpg|jpeg|png|webp)(\?\S*)?$/i.test(fotoUrl)) {
    return { ok: false, erro: "Foto inválida: use uma URL https terminada em .jpg, .png ou .webp." };
  }

  // 0038 (entrega 5): descrição pública da vitrine. Texto solto, até 2000.
  const descricao = (input.descricaoVitrine ?? "").trim().slice(0, 2000);

  const fornecedorNome = (input.fornecedorNome ?? "").trim().slice(0, 120);
  const supplierSku = (input.supplierSku ?? "").trim().slice(0, 40);
  const refFabricante = (input.refFabricante ?? "").trim().slice(0, 40);
  const gtinInner = digitos(input.gtinInner ?? "");
  const gtinMaster = digitos(input.gtinMaster ?? "");
  const sourceUrl = (input.sourceUrl ?? "").trim().slice(0, 500);
  const packQty = cf(input.packQty, 1, 99999);
  const masterQty = cf(input.masterQty, 1, 99999);
  const embComp = cf(input.embComprimento, 0, 9999);
  const embAlt = cf(input.embAltura, 0, 9999);
  const embLarg = cf(input.embLargura, 0, 9999);
  const embPeso = cf(input.embPeso, 0, 99999);
  const mstComp = cf(input.masterComprimento, 0, 9999);
  const mstAlt = cf(input.masterAltura, 0, 9999);
  const mstLarg = cf(input.masterLargura, 0, 9999);
  const mstPeso = cf(input.masterPeso, 0, 99999);

  if (cstPis && !/^[0-9]{2}$/.test(cstPis)) return { ok: false, erro: "CST PIS precisa de 2 dígitos (ex.: 01, 49)." };
  if (cstCofins && !/^[0-9]{2}$/.test(cstCofins)) return { ok: false, erro: "CST Cofins precisa de 2 dígitos (ex.: 01, 49)." };
  if (cstIbsCbs && !/^[0-9]{3}$/.test(cstIbsCbs)) return { ok: false, erro: "CST IBS/CBS precisa de 3 dígitos." };
  if (cclassTrib && !/^[0-9]{6}$/.test(cclassTrib)) return { ok: false, erro: "cClassTrib precisa de 6 dígitos." };
  if (gtinTrib && !eanValido(gtinTrib)) return { ok: false, erro: "GTIN tributável inválido: DV não confere (8 ou 13 dígitos)." };
  if (gtinInner && !eanValido(gtinInner)) return { ok: false, erro: "GTIN da embalagem (inner) inválido: DV não confere." };
  if (gtinMaster && !dun14Valido(gtinMaster) && !eanValido(gtinMaster)) {
    return { ok: false, erro: "GTIN master inválido: confira o DUN-14 (14 dígitos) ou GTIN-13 (13)." };
  }

  if (!/^[A-Za-z0-9._-]{2,40}$/.test(sku)) {
    return { ok: false, erro: "Código interno (SKU) inválido: use 2-40 letras/números, . _ -" };
  }
  if (nome.length < 2 || nome.length > 120) return { ok: false, erro: "Descrição do produto inválida." };
  if (gtin && !eanValido(gtin)) {
    return { ok: false, erro: "Código de barras (GTIN) inválido: DV não confere (8 ou 13 dígitos)." };
  }
  if (ncm && !/^[0-9]{8}$/.test(ncm)) return { ok: false, erro: "NCM precisa de 8 dígitos." };
  if (csosn && !/^[0-9]{3}$/.test(csosn)) return { ok: false, erro: "CSOSN precisa de 3 dígitos." };
  if (cest && !/^[0-9]{7}$/.test(cest)) return { ok: false, erro: "CEST precisa de 7 dígitos." };
  if (!/^[0-7]$/.test(origem)) return { ok: false, erro: "Origem da mercadoria inválida (0-7)." };
  if (unit.length < 1 || unit.length > 6) return { ok: false, erro: "Unidade comercial inválida (até 6)." };

  const icms = cf(input.icmsPct, 0, 100);
  const ipi = cf(input.ipiPct, 0, 100);
  const pesoLiq = cf(input.pesoLiquido, 0, 99999);
  const pesoBru = cf(input.pesoBruto, 0, 99999);
  const custo = cf(input.precoCusto, 0, 9999999);
  const venda = cf(input.precoVenda, 0.01, 9999999);
  const minStock = cf(input.minStock, 0, 9999999);
  const margem = cf(input.margemPct, 0, 9999);
  if (
    icms === null || ipi === null || pesoLiq === null || pesoBru === null ||
    custo === null || venda === null || minStock === null || margem === null ||
    icmsBase === null
  ) {
    return { ok: false, erro: "Confira preço, estoque, tributos e pesos (valores fora do intervalo)." };
  }

  const admin = createAdminClient();

  let itemId = input.id && /^[0-9a-f-]{36}$/i.test(input.id) ? input.id : null;
  const eraNovo = itemId === null;

  // Grade (0051): confere o codigo do principal antes de gravar. Codigo errado
  // fazia o modelo sumir do site sem aviso (17/12/2026).
  const grade = await conferirGrade(admin, { itemId, sku, grupoPai, ativo: input.ativo });
  if (!grade.ok) return grade;
  grupoPai = grade.grupoPai;

  // 18/12/2026: tudo que pode ser recusado por regra e conferido ANTES da
  // primeira gravacao. Antes, GTIN repetido ou estoque invalido so apareciam
  // depois de catalog_items ja gravado, e o produto ficava pela metade.
  // 0044: saldo por local - so os locais com valor preenchido (campo vazio =
  // nao mexe no saldo que ja estava la).
  const linhasEstoque: { location_id: string; stock_on_hand: number }[] = [];
  for (const [locationId, valor] of Object.entries(input.estoquePorLocal ?? {})) {
    if (String(valor ?? "").trim() === "") continue;
    if (!/^[0-9a-f-]{36}$/i.test(locationId)) continue;
    const qtd = cf(valor, 0, 9999999);
    if (qtd === null) return { ok: false, erro: "Estoque por local invalido (use um numero de 0 a 9.999.999)." };
    linhasEstoque.push({ location_id: locationId, stock_on_hand: Math.floor(qtd) });
  }

  // 0013: item_fiscal_data_gtin_key - o mesmo GTIN nao pode estar em 2 produtos.
  if (gtin) {
    let qGtin = admin.from("item_fiscal_data").select("item_id").eq("gtin", gtin).limit(1);
    if (itemId) qGtin = qGtin.neq("item_id", itemId);
    const { data: gtinEmUso, error: errGtin } = await qGtin;
    if (errGtin) return { ok: false, erro: `Não consegui conferir o GTIN: ${errGtin.message}` };
    if (gtinEmUso && gtinEmUso.length > 0) {
      return { ok: false, erro: "Este GTIN já está cadastrado em outro produto." };
    }
  }

  if (itemId) {
    const { error } = await admin
      .from("catalog_items")
      .update({
        sku, name: nome, category: categoria || null, active: input.ativo,
        group_name: grupo || null, subgroup_name: subgrupo || null,
        fabricante: fabricante || null, notes: observacoes || null,
        detalhes_produto: detalhesProduto || null,
        hide_price_table: hidePriceTable,
        em_oferta: emOferta,
        em_destaque: emDestaque,
        lancamento_ate: lancamentoAte || null,
        grupo_pai: grupoPai,
        cor: cor,
        last_adjusted_at: lastAdj || null,
        foto_url: fotoUrl || null,
        description: descricao || null,
      })
      .eq("id", itemId);
    if (error) {
      if (/duplicate/i.test(error.message)) return { ok: false, erro: "Já existe produto com este código interno." };
      return { ok: false, erro: `Falha ao atualizar o produto: ${error.message}` };
    }
  } else {
    const { data, error } = await admin
      .from("catalog_items")
      .insert({
        tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
        sku,
        name: nome,
        category: categoria || null,
        group_name: grupo || null,
        subgroup_name: subgrupo || null,
        active: input.ativo,
        fabricante: fabricante || null,
        notes: observacoes || null,
        detalhes_produto: detalhesProduto || null,
        hide_price_table: hidePriceTable,
        em_oferta: emOferta,
        em_destaque: emDestaque,
        lancamento_ate: lancamentoAte || null,
        grupo_pai: grupoPai,
        cor: cor,
        last_adjusted_at: lastAdj || null,
        foto_url: fotoUrl || null,
        description: descricao || null,
      })
      .select("id")
      .single();
    if (error) {
      if (/duplicate/i.test(error.message)) return { ok: false, erro: "Já existe produto com este código interno." };
      return { ok: false, erro: `Falha ao criar o produto: ${error.message}` };
    }
    itemId = data.id;
  }

  // 18/12/2026: produto NOVO que falha numa etapa seguinte e apagado (as
  // tabelas filhas caem por on delete cascade), em vez de ficar pela metade
  // no catalogo. O saldo por local e gravado por ultimo de proposito: ele gera
  // movimento no ledger (0062), que e imutavel e impediria o desfazer.
  // Produto que ja existia nao e apagado: a falha so devolve o erro.
  // Transacao de verdade (tudo ou nada) exigiria uma funcao no banco (RPC).
  const falhar = async (erro: string): Promise<ResultadoAcao & { id?: string }> => {
    if (eraNovo && itemId) {
      const { error: errDesfazer } = await admin.from("catalog_items").delete().eq("id", itemId);
      if (errDesfazer) {
        return { ok: false, erro: `${erro} (o produto ficou criado pela metade: ${errDesfazer.message})` };
      }
    }
    return { ok: false, erro };
  };

  const { error: errFiscal } = await admin.from("item_fiscal_data").upsert({
    item_id: itemId,
    gtin: gtin || null,
    ncm: ncm || null,
    cst_csosn: csosn || null,
    cest: cest || null,
    origem,
    unit,
    icms_rate: icms,
    ipi_rate: ipi,
    weight_kg: pesoLiq,
    weight_gross_kg: pesoBru,
    // Bloco 2 (0031)
    cst_pis: cstPis || null,
    cst_cofins: cstCofins || null,
    icms_base_pct: icmsBase,
    cst_ibscbs: cstIbsCbs || null,
    cclass_trib: cclassTrib || null,
    gtin_tributavel: gtinTrib || null,
  });
  if (errFiscal) {
    // corrida: outro cadastro gravou o mesmo GTIN entre a conferencia e aqui
    if (/duplicate/i.test(errFiscal.message)) {
      return falhar("Este GTIN já está cadastrado em outro produto.");
    }
    return falhar(`Falha nos dados fiscais: ${errFiscal.message}`);
  }

  // Bloco 2 (0031): ficha do fornecedor + embalagem. So grava se veio alguma
  // coisa (fornecedor nome, sku do fornecedor ou embalagem) - senao nao cria
  // linha vazia. supplier_id fica null por enquanto (o fornecedor ainda e
  // cadastrado em /compras); o nome do site fica em supplier_name p/ rastrear.
  const temFichaForn =
    !!fornecedorNome || !!supplierSku || !!refFabricante ||
    packQty !== null || masterQty !== null || !!gtinInner || !!gtinMaster ||
    embComp !== null || embAlt !== null || embLarg !== null || embPeso !== null ||
    mstComp !== null || mstAlt !== null || mstLarg !== null || mstPeso !== null;

  if (temFichaForn) {
    // upsert por (item_id): a ficha do fornecedor e 1 por produto por ora.
    const { data: fornExistente } = await admin
      .from("item_supplier_data")
      .select("id")
      .eq("item_id", itemId)
      .maybeSingle();

    const fichaForn = {
      tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
      item_id: itemId,
      supplier_name: fornecedorNome || null,
      supplier_sku: supplierSku || null,
      manufacturer_ref: refFabricante || null,
      manufacturer: fabricante || null,
      source_type: sourceUrl ? "reval" : "manual",
      source_url: sourceUrl || null,
      pack_qty: packQty !== null ? Math.floor(packQty) : null,
      master_qty: masterQty !== null ? Math.floor(masterQty) : null,
      gtin_inner: gtinInner || null,
      gtin_master: gtinMaster || null,
      emb_comprimento_cm: embComp,
      emb_altura_cm: embAlt,
      emb_largura_cm: embLarg,
      emb_peso_kg: embPeso,
      master_comprimento_cm: mstComp,
      master_altura_cm: mstAlt,
      master_largura_cm: mstLarg,
      master_peso_kg: mstPeso,
    };

    const errFich = fornExistente
      ? (await admin.from("item_supplier_data").update(fichaForn).eq("id", fornExistente.id)).error
      : (await admin.from("item_supplier_data").insert(fichaForn)).error;
    if (errFich) return falhar(`Falha na ficha do fornecedor: ${errFich.message}`);
  }

  // 0033: `preco_custo` e o que o operador digita; `cost_price` virou o CUSTO
  // MEDIO PONDERADO do modulo de Compras (0017) - por isso nao e gravado aqui.
  const { error: errCom } = await admin.from("item_commercial_data").upsert({
    item_id: itemId,
    preco_custo: custo,
    margin_percent: margem,
    min_stock: Math.floor(minStock),
  });
  if (errCom) return falhar(`Falha nos dados comerciais: ${errCom.message}`);

  const errCustoMedio = await acompanharCustoMedio(admin, itemId as string, custo);
  if (errCustoMedio) return falhar(errCustoMedio);

  const errPreco = await gravarPrecoVarejo(admin, itemId as string, venda);
  if (errPreco) return falhar(errPreco);

  // 0044: saldo por local (loja/deposito/cd), upsert por (item_id, location_id).
  // Por ultimo (ver `falhar`). Se o upsert falha, o trigger do ledger volta
  // junto, entao o desfazer do produto novo ainda funciona.
  if (linhasEstoque.length > 0) {
    const { error: errEstoqueLocal } = await admin
      .from("item_stock_by_location")
      .upsert(
        linhasEstoque.map((l) => ({ ...l, item_id: itemId as string })),
        { onConflict: "item_id,location_id" }
      );
    if (errEstoqueLocal) {
      // 0062: o saldo por local vira 'ajuste' no estoque geral; o banco recusa
      // baixar abaixo do que esta reservado em pedido do site ainda nao pago.
      if (errEstoqueLocal.message.includes("ESTOQUE_INSUFICIENTE")) {
        return falhar(
          "Nao da para baixar tanto o estoque: ha unidades reservadas em pedido do site ainda nao pago. Espere o pagamento ou cancele o pedido."
        );
      }
      return falhar(`Falha no estoque por local: ${errEstoqueLocal.message}`);
    }
  }

  await auditar(admin, gestor.id, eraNovo ? "produto.criado" : "produto.atualizado", "catalog_items", itemId, {
    sku,
    nome,
    gtin: gtin || null,
  });

  revalidatePath("/configuracoes/cadastro");
  revalidatePath("/produtos");
  return { ok: true, id: itemId ?? undefined, aviso: grade.aviso };
}

// ---- Excluir produto (17/12/2026) ----------------------------------------
// So apaga cadastro errado que nunca foi usado. Qualquer historico bloqueia:
// movimento de estoque (inclusive o estoque digitado no cadastro, porque o
// ledger e imutavel - 0007 recusa DELETE ate no cascade), venda/pedido,
// compra, orcamento, avaliacao, anuncio no marketplace, ou ser o principal de
// uma grade com modelos. Com historico, o caminho e marcar Inativo.
const HISTORICO_PRODUTO: { tabela: string; rotulo: string }[] = [
  { tabela: "stock_movements", rotulo: "movimento(s) de estoque" },
  { tabela: "order_items", rotulo: "item(ns) em venda ou pedido" },
  { tabela: "purchase_order_items", rotulo: "item(ns) em compra" },
  // 0050 recriou quote_requests sem item_id: os itens do orcamento ficam aqui.
  { tabela: "quote_request_items", rotulo: "item(ns) em orçamento" },
  { tabela: "product_reviews", rotulo: "avaliação(ões)" },
  { tabela: "marketplace_listings", rotulo: "anúncio(s) no marketplace" },
];

export async function excluirProduto(input: { id: string }): Promise<ResultadoAcao> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para excluir produtos." };

  const id = String(input?.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, erro: "Produto inválido." };

  const admin = createAdminClient();
  const { data: item } = await admin
    .from("catalog_items")
    .select("id, sku, name, grupo_pai, cor")
    .eq("id", id)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!item) return { ok: false, erro: "Produto não encontrado." };

  const motivos: string[] = [];
  for (const h of HISTORICO_PRODUTO) {
    const { count, error } = await admin
      .from(h.tabela)
      .select("item_id", { count: "exact", head: true })
      .eq("item_id", id);
    if (error) {
      return { ok: false, erro: `Não consegui conferir o histórico (${h.tabela}). Nada foi apagado.` };
    }
    if ((count ?? 0) > 0) motivos.push(`${count} ${h.rotulo}`);
  }

  const { data: modelos, error: errModelos } = await admin
    .from("catalog_items")
    .select("sku")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("grupo_pai", item.sku)
    .neq("id", id);
  if (errModelos) return { ok: false, erro: "Não consegui conferir a grade. Nada foi apagado." };
  if ((modelos ?? []).length > 0) {
    motivos.push(`é o principal da grade de ${modelos!.map((m) => m.sku).join(", ")}`);
  }

  if (motivos.length > 0) {
    return {
      ok: false,
      erro: `Não dá para excluir ${item.sku}: ${motivos.join("; ")}. Para tirar do site, marque Inativo e salve.`,
    };
  }

  const { error } = await admin
    .from("catalog_items")
    .delete()
    .eq("id", id)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID);
  if (error) {
    if (/STOCK_MOVEMENTS_IMUTAVEL/.test(error.message)) {
      return { ok: false, erro: `Não dá para excluir ${item.sku}: tem movimento de estoque. Marque Inativo e salve.` };
    }
    if (error.code === "23503") {
      return { ok: false, erro: `Não dá para excluir ${item.sku}: tem histórico vinculado. Marque Inativo e salve.` };
    }
    return { ok: false, erro: `Falha ao excluir: ${error.message}` };
  }

  // audit_log guarda so "depois": numa exclusao, o que interessa e o apagado.
  await auditar(admin, gestor.id, "produto.removido", "catalog_items", id, {
    removido: { sku: item.sku, nome: item.name, grupo_pai: item.grupo_pai, cor: item.cor },
  });

  revalidatePath("/configuracoes/cadastro");
  revalidatePath("/produtos");
  revalidatePath("/");
  return { ok: true };
}

// Salvar rapido na lista da busca (17/12/2026, pedido do Joaquim depois do
// zeramento): custo, venda e quantidade da LOJA direto na linha do produto,
// sem abrir o cadastro. Campo vazio = nao mexe. Decisoes: a quantidade vai
// para o local "loja" (LJ) e SUBSTITUI o saldo de la (o trigger 0062 vira
// ajuste no ledger); "ativar" liga o produto. Saldo 0 continua ativo (sob
// consulta) - nada inativa sozinho.
export type SalvarRapidoInput = {
  id: string;
  precoCusto: string;
  precoVenda: string;
  qtdLoja: string;
  ativar: boolean;
};

export async function salvarRapidoProduto(
  input: SalvarRapidoInput
): Promise<ResultadoAcao & { margemPct?: number | null; ativo?: boolean }> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para alterar produtos." };

  const id = String(input?.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, erro: "Produto inválido." };

  const vazio = (v: unknown) => String(v ?? "").trim() === "";
  let custo = vazio(input.precoCusto) ? null : num(input.precoCusto, 0, 9999999);
  let venda = vazio(input.precoVenda) ? null : num(input.precoVenda, 0.01, 9999999);
  const qtd = vazio(input.qtdLoja) ? null : num(input.qtdLoja, 0, 9999999);
  if (!vazio(input.precoCusto) && custo === null) return { ok: false, erro: "Custo inválido." };
  if (!vazio(input.precoVenda) && venda === null) return { ok: false, erro: "Preço de venda inválido (maior que zero)." };
  if (!vazio(input.qtdLoja) && (qtd === null || !Number.isInteger(qtd))) {
    return { ok: false, erro: "Quantidade inválida (número inteiro, 0 ou mais)." };
  }

  const admin = createAdminClient();
  const { data: item } = await admin
    .from("catalog_items")
    .select("id, sku, active")
    .eq("id", id)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!item) return { ok: false, erro: "Produto não encontrado." };

  const { data: com } = await admin
    .from("item_commercial_data")
    .select("preco_custo, margin_percent")
    .eq("item_id", id)
    .maybeSingle();
  const { data: precoAtual } = await admin
    .from("item_prices")
    .select("price")
    .eq("item_id", id)
    .eq("channel", "varejo")
    .eq("min_quantity", 1)
    .order("valid_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const custoAntes = com?.preco_custo != null ? Number(com.preco_custo) : null;
  const vendaAntes = precoAtual?.price != null ? Number(precoAtual.price) : null;
  // valor igual ao gravado = nao mexe (Enter de novo na mesma linha nao regrava)
  if (custo !== null && custoAntes !== null && Math.abs(custo - custoAntes) < 0.005) custo = null;
  if (venda !== null && vendaAntes !== null && Math.abs(venda - vendaAntes) < 0.005) venda = null;
  const custoFinal = custo ?? custoAntes;
  const vendaFinal = venda ?? vendaAntes;

  if (input.ativar && !(vendaFinal && vendaFinal > 0)) {
    return { ok: false, erro: `${item.sku}: para ativar, informe o preço de venda.` };
  }

  // margem sobre o CUSTO (mesma conta da tela: (venda - custo) / custo x 100)
  let margem: number | null = com?.margin_percent != null ? Number(com.margin_percent) : null;
  if ((custo !== null || venda !== null) && custoFinal && custoFinal > 0 && vendaFinal) {
    margem = Math.round(((vendaFinal - custoFinal) / custoFinal) * 10000) / 100;
    if (margem < 0) return { ok: false, erro: `${item.sku}: o preço de venda está menor que o custo.` };
    if (margem > 9999) return { ok: false, erro: `${item.sku}: margem acima de 9.999% - confira custo e venda.` };
  }

  const mudou: Record<string, unknown> = {};

  if (custo !== null || (venda !== null && margem !== null)) {
    const linha: Record<string, unknown> = { item_id: id, margin_percent: margem };
    if (custo !== null) linha.preco_custo = custo;
    const { error } = await admin.from("item_commercial_data").upsert(linha);
    if (error) return { ok: false, erro: `Falha nos dados comerciais: ${error.message}` };
    if (custo !== null) {
      const errCm = await acompanharCustoMedio(admin, id, custo);
      if (errCm) return { ok: false, erro: errCm };
      mudou.custo = custo;
    }
  }

  if (venda !== null) {
    const errPreco = await gravarPrecoVarejo(admin, id, venda);
    if (errPreco) return { ok: false, erro: errPreco };
    mudou.venda = venda;
  }

  if (qtd !== null) {
    const { data: loja } = await admin
      .from("stock_locations")
      .select("id")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("code", "loja")
      .maybeSingle();
    if (!loja) return { ok: false, erro: "Local LJ (loja) não encontrado no cadastro de locais." };
    const { data: saldo } = await admin
      .from("item_stock_by_location")
      .select("stock_on_hand")
      .eq("item_id", id)
      .eq("location_id", loja.id)
      .maybeSingle();
    if (Number(saldo?.stock_on_hand ?? -1) !== qtd) {
      const { error } = await admin
        .from("item_stock_by_location")
        .upsert({ item_id: id, location_id: loja.id, stock_on_hand: qtd }, { onConflict: "item_id,location_id" });
      if (error) {
        if (error.message.includes("ESTOQUE_INSUFICIENTE")) {
          return {
            ok: false,
            erro: `${item.sku}: não dá para baixar tanto o estoque, há unidades reservadas em pedido do site ainda não pago.`,
          };
        }
        return { ok: false, erro: `Falha no estoque da LJ: ${error.message}` };
      }
      mudou.qtdLoja = { antes: saldo?.stock_on_hand ?? null, depois: qtd };
    }
  }

  let ativo = !!item.active;
  if (input.ativar && !item.active) {
    const { error } = await admin.from("catalog_items").update({ active: true }).eq("id", id);
    if (error) return { ok: false, erro: `Falha ao ativar: ${error.message}` };
    ativo = true;
    mudou.ativado = true;
  }

  if (Object.keys(mudou).length === 0) return { ok: true, aviso: `${item.sku}: nada mudou.`, margemPct: margem, ativo };

  await auditar(admin, gestor.id, "produto.salvo_rapido", "catalog_items", id, { sku: item.sku, ...mudou });

  revalidatePath("/configuracoes/cadastro");
  revalidatePath("/produtos");
  revalidatePath("/");
  return { ok: true, margemPct: margem, ativo };
}

// ---------------------------------------------------------------------------
// Busca de GTIN externa (preparado, sem fonte ligada — decisão do dono,
// 2026-11-09): o GTIN_DB local do form (CadastrosTelaUnica.tsx) so tem 2
// produtos de exemplo; quando um GTIN nao esta la, o dono quer um lookup
// externo de NCM/descricao (igual outro sistema que ele usa). Ficou decidido
// so deixar o ENCAIXE pronto por agora - quando escolher o provedor (Cosmos/
// Bluesoft ou outro), troca so o corpo desta funcao pela chamada real; a
// assinatura (GtinExternoResultado) e quem consome (onGtin, no form) ja
// estao prontos e nao precisam mudar.
//
// IMPORTANTE (mesma conversa): NCM/descricao sao dados do PRODUTO e podem vir
// de uma base externa. ICMS/CSOSN/CST PIS-Cofins sao do REGIME TRIBUTARIO do
// proprio vendedor - nenhuma base de GTIN externa acerta isso pra esta loja,
// entao esses 4 campos NAO fazem parte deste lookup (o form ja preenche com
// o padrao fixo da loja quando o GTIN nao e encontrado - ver onGtin).
export type GtinExternoResultado =
  | { ok: true; descricao?: string; ncm?: string; fonte: string }
  | { ok: false; erro: string };

export async function buscarGtinExterno(gtin: string): Promise<GtinExternoResultado> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  if (!/^(?:[0-9]{8}|[0-9]{13}|[0-9]{14})$/.test(digitos(gtin))) {
    return { ok: false, erro: "GTIN inválido." };
  }
  return { ok: false, erro: "busca externa ainda não configurada — defina um provedor (ex.: Cosmos/Bluesoft)." };
}

// ---------------------------------------------------------------------------
// Bloco 09/11/2026: busca reversa de imagem - encaixe preparado, SEM provedor
// ligado ainda (decisao do dono, 2026-11-09): pra produtos onde so se tem a
// FOTO (sem GTIN, sem descricao), a ideia e jogar a imagem na web e achar o
// mesmo produto em Mercado Livre/Shopee/Amazon pra puxar os dados de la.
//
// Tecnologia real por tras disso: Cloud Vision API do Google, recurso "Web
// Detection" - e o motor por tras do Google Lens, oferecido como API paga
// (1.000 buscas gratis/mes, depois US$ 3,50 a cada 1.000 - confirmado em
// cloud.google.com/vision/pricing, 09/11/2026). Bing Visual Search (a
// alternativa da Microsoft) esta sendo DESCONTINUADA - fora de cogitacao.
//
// Fluxo pretendido quando houver chave (NAO implementado ainda):
//   1) recebe a imagem (upload do form - ainda nao existe campo de upload,
//      so o "Foto (URL)" de texto; precisa de UI nova quando isso avancar);
//   2) chama Cloud Vision Web Detection com GOOGLE_VISION_API_KEY;
//   3) do resultado (pagesWithMatchingImages), filtra so paginas em
//      mercadolivre.com.br / shopee.com.br / amazon.com.br;
//   4) reaproveita importarProdutoPorLink() (fornecedor-import.ts, criado
//      09/11/2026 pro "Busca web" generico) nessas URLs pra trazer os dados
//      estruturados - MESMO pipeline do link colado a mao, so que a URL vem
//      da busca por imagem em vez de o usuario colar.
//
// Por que devolve erro sempre por enquanto: falta decisao e configuracao do
// dono (criar projeto Google Cloud, ativar a Vision API, gerar a chave) -
// isso nao pode ser feito por aqui. Quando GOOGLE_VISION_API_KEY existir no
// ambiente, trocar o "return" abaixo pela chamada real.
export type BuscaPorImagemResultado =
  | { ok: true; candidatos: { url: string; fonte: string }[] }
  | { ok: false; erro: string };

export async function buscarProdutoPorImagem(
  imagemBase64: string
): Promise<BuscaPorImagemResultado> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  void imagemBase64; // sem provedor ligado ainda - ver comentario acima
  return {
    ok: false,
    erro:
      "busca por imagem ainda não configurada — crie um projeto no Google Cloud, ative a Cloud Vision API " +
      "(recurso Web Detection) e defina GOOGLE_VISION_API_KEY no ambiente para ligar.",
  };
}

// ---------------------------------------------------------------------------
// Entrega 5 (0038) — Catálogo com IA: gerar descrição pública com Gemini.
//
// REGRA DE OURO (prompt de origem): a IA NUNCA inventa produto/preço — ela só
// redige a partir do que já está cadastrado. Aqui ela recebe nome, categoria,
// fabricante e o SKU já gravados e devolve um TEXTO SUGERIDO; NÃO grava nada.
// O dono revisa/edita no textarea e salva pelo salvarProduto normal (audit).
// Sem GEMINI_API_KEY (ou falha da API) devolve erro claro — nunca inventa.
// ---------------------------------------------------------------------------
export async function gerarDescricaoProduto(
  itemId: string
): Promise<{ ok: true; texto: string } | { ok: false; erro: string }> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return { ok: false, erro: "Produto inválido." };

  const admin = createAdminClient();
  const { data: item } = await admin
    .from("catalog_items")
    .select("sku, name, category, fabricante, detalhes_produto, active")
    .eq("id", itemId)
    .maybeSingle();
  if (!item) return { ok: false, erro: "Produto não encontrado." };

  const nome = (item.name ?? "").trim();
  if (!nome) return { ok: false, erro: "Produto sem nome — cadastre o nome antes de gerar a descrição." };

  const detalhes = (item.detalhes_produto ?? "").trim();
  const linhas = [
    `Produto: ${nome}`,
    item.category ? `Categoria: ${item.category}` : null,
    item.fabricante ? `Fabricante: ${item.fabricante}` : null,
    `Código interno (SKU): ${item.sku}`,
    detalhes ? `Detalhes do produto (texto do fabricante/fornecedor): ${detalhes}` : null,
  ].filter(Boolean);

  const prompt = [
    "Você escreve descrições de produtos para a vitrine online de uma papelaria chamada Nuvem de Papel.",
    "Escreva em português do Brasil, tom acolhedor e profissional, 2 a 3 frases.",
    "NÃO invente características, medidas, preços, promoções, marcas ou materiais que não estejam nos dados abaixo — se não souber um detalhe, não mencione.",
    "Se houver uma linha \"Detalhes do produto\", use esse texto como fonte confiável para características reais — reescreva com suas palavras, não copie literalmente.",
    "NÃO inclua título, cabeçalho, emoji, bullets ou o nome do produto no início; devolva SÓ o texto da descrição.",
    "Dados do produto (fonte da verdade):",
    ...linhas,
  ].join("\n");

  const r = await gerarTexto(prompt);
  if (!r.ok) {
    return {
      ok: false,
      erro:
        r.motivo === "gemini_sem_chave"
          ? "IA não configurada: defina GEMINI_API_KEY no ambiente (Secrets)."
          : `Falha na IA (${r.motivo}). Tente de novo ou escreva a descrição manualmente.`,
    };
  }
  return { ok: true, texto: r.texto.slice(0, 2000) };
}

// ---------------------------------------------------------------------------
// Bloco 2 (0031): importar cadastro de produto por link do fornecedor (Reval).
// Roda no SERVIDOR (Node faz fetch livre de CORS; o browser bloquearia). O
// form cola o link -> esta action busca a pagina -> parseia (lib defensiva,
// sem cheerio) -> devolve JSON ja preenchido pro form. NAO grava nada: o
// usuario revisa e clica Salvar (salvarProduto persiste).
//
// O unico campo que o Reval nao da e o PRECO (restrito a login de CNPJ).
// Peso e dimensoes vem por EMBALAGEM e por MASTER; o peso unitario e calculado
// aqui (peso emb / qtd emb).
// ---------------------------------------------------------------------------
export type ProdutoImportado = {
  sku: string;
  nome: string;
  categoria: string;
  ncm: string;
  cest: string;
  origem: string;
  gtin: string;
  pesoBruto: string;
  fornecedorNome: string;
  fabricante: string;
  detalhesProduto: string;
  fotoUrl: string;
  supplierSku: string;
  refFabricante: string;
  packQty: string;
  masterQty: string;
  gtinInner: string;
  gtinMaster: string;
  embComprimento: string;
  embAltura: string;
  embLargura: string;
  embPeso: string;
  masterComprimento: string;
  masterAltura: string;
  masterLargura: string;
  masterPeso: string;
  sourceUrl: string;
};

export async function importarProdutoFornecedor(
  url: string
): Promise<ResultadoAcao & { produto?: ProdutoImportado }> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para esta ação." };

  // Bloco 09/11/2026: "Busca web" nao e mais so Reval - importarProdutoPorLink
  // resolve seguranca (SSRF), busca e decide o parser certo (Reval especifico
  // x generico Open Graph/JSON-LD pra qualquer outro site).
  const { importarProdutoPorLink } = await import("@/lib/fornecedor-import");
  const r = await importarProdutoPorLink(url);
  if (!r.ok) return { ok: false, erro: r.erro };

  const p = r.produto;
  const ehReval = r.fonte === "Reval";
  const s = (v: string | null) => (v ?? "").trim();
  const n = (v: number | null) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

  // SKU interno: sugere "<prefixo>-<codigo>" pra nao colidir com o codigo do
  // fornecedor; usuario pode editar antes de salvar. REV- pro Reval (mantem
  // o padrao ja usado), WEB- pra qualquer outro site.
  const sku = p.codigo ? `${ehReval ? "REV" : "WEB"}-${p.codigo}` : "";

  // aviso: deixa claro quando veio de fora do Reval (menos campos - sem
  // fiscal/embalagem) e, quando achou GTIN, que ele vem da propria pagina do
  // produto (fonte original, nao e chute nosso).
  const gtinNota = p.gtinUnitario ? ` GTIN veio da própria página (${r.fonte}).` : "";
  const aviso = ehReval
    ? p.pesoUnitarioKg
      ? `Importado. Peso unitário calculado: ${n(p.pesoUnitarioKg)} kg (${n(p.pesoEmbalagemKg)} ÷ ${p.qtdEmbalagem}). Preço não vem do site (restrito a CNPJ) — preencha à mão.`
      : "Importado. Preço não vem do site (restrito a CNPJ) — preencha à mão."
    : `Importado de ${r.fonte}. Esse site traz menos campos que o Reval (sem fiscal/embalagem) — confira NCM, CEST e pesos à mão.${gtinNota}`;

  return {
    ok: true,
    aviso,
    produto: {
      sku,
      nome: s(p.nome),
      categoria: s(p.categoria),
      ncm: s(p.ncm),
      cest: s(p.cest),
      origem: p.origem ?? "0",
      gtin: s(p.gtinUnitario),
      pesoBruto: n(p.pesoUnitarioKg ?? p.pesoEmbalagemKg),
      fornecedorNome: s(p.fornecedor),
      fabricante: s(p.fabricante),
      detalhesProduto: s(p.observacoes),
      fotoUrl: s(p.fotoUrl),
      supplierSku: s(p.codigo),
      refFabricante: s(p.refFabricante),
      packQty: p.qtdEmbalagem ? String(p.qtdEmbalagem) : "",
      masterQty: p.qtdMaster ? String(p.qtdMaster) : "",
      gtinInner: s(p.gtinEmbalagem),
      gtinMaster: s(p.gtinMaster),
      embComprimento: n(p.embComprimentoCm),
      embAltura: n(p.embAlturaCm),
      embLargura: n(p.embLarguraCm),
      embPeso: n(p.pesoEmbalagemKg),
      masterComprimento: n(p.masterComprimentoCm),
      masterAltura: n(p.masterAlturaCm),
      masterLargura: n(p.masterLarguraCm),
      masterPeso: n(p.pesoMasterKg),
      sourceUrl: url.trim(),
    },
  };
}

// ---------------------------------------------------------------------------
// Bloco 5 - passo 3: cadastro de cliente FUNCIONAL (antes era formulario de
// exemplo hardcoded, com campos que nao gravavam nada).
//
// Regras do proprio banco (migration 0003):
//   * customers.email e NOT NULL + unique(tenant_id,email) -> e-mail obrigatorio
//     e conflito 23505 vira mensagem amigavel;
//   * customers.tier nasce em bronze e so aceita bronze/prata/ouro/diamante;
//   * orders.customer_id e FK on delete restrict -> cliente com pedido nao sai.
//
// Endereco, telefone e nascimento passaram a existir na tabela na 0029:
// a ficha do cliente virou cadastro completo (contato + endereco + situacao).
// Continuam valendo as regras acima: documento so digitos com DV conferido,
// e-mail unico, tier fixo e FK de pedido bloqueando exclusao.
// ---------------------------------------------------------------------------

export type ClienteInput = {
  id?: string | null;
  nome: string;
  email: string;
  documento?: string;
  ie?: string;
  uf?: string;
  tier?: string;
  pontos?: number | string;
  telefone?: string;
  whatsapp?: string;
  nascimento?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  observacoes?: string;
  limiteCredito?: number | string;
  ativo?: boolean;
  fotoUrl?: string;
};

const TIERS_VALIDOS = ["bronze", "prata", "ouro", "diamante"];
const UFS_VALIDAS = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI",
  "RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_CLIENTE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cpfValido(valor: string): boolean {
  const c = digitos(valor);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (base: string, pesos: number[]) => {
    const soma = base.split("").reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv(c.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(c[9]) && d2 === Number(c[10]);
}

function erroDeGravacao(error: { code?: string; message?: string } | null): string {
  if (!error) return "Falha ao gravar o cliente.";
  if (error.code === "23505") return "Já existe um cliente com este e-mail.";
  if (error.code === "23514") return "Valor fora do que o banco permite.";
  if (error.code === "23502") return "Campo obrigatório em falta (provável e-mail).";
  return `Falha ao gravar o cliente: ${error.message ?? "desconhecida"}`;
}

export async function salvarCliente(input: ClienteInput): Promise<ResultadoAcao & { id?: string }> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para cadastrar clientes." };

  const nome = String(input?.nome ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (nome.length < 3 || nome.length > 160) {
    return { ok: false, erro: "Nome do cliente precisa de 3 a 160 caracteres." };
  }

  const email = String(input?.email ?? "").trim().toLowerCase();
  if (!email) return { ok: false, erro: "Informe o e-mail do cliente." };
  if (email.length > 254 || !RE_EMAIL.test(email)) return { ok: false, erro: "E-mail inválido." };

  const tier = String(input?.tier ?? "bronze");
  if (!TIERS_VALIDOS.includes(tier)) return { ok: false, erro: "Nível do cliente inválido." };

  const documento = digitos(input?.documento ?? "");
  if (documento) {
    const okDoc =
      documento.length === 11 ? cpfValido(documento) : documento.length === 14 && cnpjValido(documento);
    if (!okDoc) return { ok: false, erro: "CPF/CNPJ inválido: confira os dígitos." };
  }

  const ie = String(input?.ie ?? "")
    .replace(/[^0-9A-Za-z./-]/g, "")
    .slice(0, 20);
  const uf = String(input?.uf ?? "").trim().toUpperCase();
  if (uf && !UFS_VALIDAS.includes(uf)) return { ok: false, erro: "Estado (UF) inválido." };

  const pontos = Number(input?.pontos ?? 0);
  if (!Number.isInteger(pontos) || pontos < 0 || pontos > 1000000000) {
    return { ok: false, erro: "Pontos precisa ser inteiro, de 0 a 1.000.000.000." };
  }

  // 0029: contato + endereco + situacao - gravam SO digitos sem mascara
  // (mesma convencao de 'documento' na 0016); a tela e que formata.
  const soDigitos = (v?: string) => String(v ?? "").replace(/\D/g, "");
  const telefone = soDigitos(input?.telefone);
  if (telefone && (telefone.length < 10 || telefone.length > 11)) {
    return { ok: false, erro: "Telefone precisa ter 10 ou 11 dígitos." };
  }
  const whatsapp = soDigitos(input?.whatsapp);
  if (whatsapp && whatsapp.length !== 11) {
    return { ok: false, erro: "WhatsApp precisa ter 11 dígitos (DDD + número com 9)." };
  }
  const cep = soDigitos(input?.cep);
  if (cep && cep.length !== 8) return { ok: false, erro: "CEP precisa ter 8 dígitos." };

  const nascimento = String(input?.nascimento ?? "").trim();
  if (nascimento) {
    const d = new Date(`${nascimento}T00:00:00`);
    if (Number.isNaN(d.getTime())) return { ok: false, erro: "Data de nascimento inválida." };
    if (d.getTime() > Date.now()) return { ok: false, erro: "Nascimento não pode ser no futuro." };
  }

  const linha = (v: string | undefined, max: number) => {
    const t = String(v ?? "").trim().replace(/\s+/g, " ");
    return t.slice(0, max);
  };
  const logradouro = linha(input?.logradouro, 120);
  const numero = linha(input?.numero, 20);
  const complemento = linha(input?.complemento, 80);
  const bairro = linha(input?.bairro, 80);
  const cidade = linha(input?.cidade, 80);
  const fotoUrl = linha(input?.fotoUrl, 500);

  const observacoes = String(input?.observacoes ?? "").trim().slice(0, 2000);

  const limiteCredito = Number(input?.limiteCredito ?? 0);
  if (!Number.isFinite(limiteCredito) || limiteCredito < 0 || limiteCredito > 10000000) {
    return { ok: false, erro: "Limite de crédito precisa ser de R$ 0 a R$ 10.000.000." };
  }

  const ativo = typeof input?.ativo === "boolean" ? input.ativo : true;

  const id = typeof input?.id === "string" && input.id ? input.id : null;
  if (id && !UUID_CLIENTE.test(id)) return { ok: false, erro: "Cliente inválido." };

  const registro = {
    name: nome,
    email,
    documento: documento || null,
    ie: ie || null,
    uf: uf || null,
    tier,
    points: pontos,
    telefone: telefone || null,
    whatsapp: whatsapp || null,
    nascimento: nascimento || null,
    cep: cep || null,
    logradouro: logradouro || null,
    numero: numero || null,
    complemento: complemento || null,
    bairro: bairro || null,
    cidade: cidade || null,
    observacoes: observacoes || null,
    limite_credito: limiteCredito,
    ativo,
    foto_url: fotoUrl || null,
  };

  const admin = createAdminClient();
  let salvoId: string | null = id;

  if (id) {
    const { data, error } = await admin
      .from("customers")
      .update(registro)
      .eq("id", id)
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, erro: erroDeGravacao(error) };
    if (!data) return { ok: false, erro: "Cliente não encontrado." };
    salvoId = data.id;
  } else {
    const { data, error } = await admin
      .from("customers")
      .insert({ tenant_id: NUVEM_DE_PAPEL_TENANT_ID, ...registro })
      .select("id")
      .single();
    if (error || !data) return { ok: false, erro: erroDeGravacao(error) };
    salvoId = data.id;
  }

  await auditar(
    admin,
    gestor.id,
    id ? "cliente.atualizado" : "cliente.criado",
    "customers",
    salvoId,
    registro
  );

  revalidatePath("/configuracoes/cadastro");
  revalidatePath("/crm");
  revalidatePath("/vendas");
  return { ok: true, id: salvoId ?? undefined };
}

export async function removerCliente(input: { id: string }): Promise<ResultadoAcao> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão para excluir clientes." };

  const id = String(input?.id ?? "");
  if (!UUID_CLIENTE.test(id)) return { ok: false, erro: "Cliente inválido." };

  const admin = createAdminClient();
  const { data: antes } = await admin
    .from("customers")
    .select("name, email")
    .eq("id", id)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .maybeSingle();
  if (!antes) return { ok: false, erro: "Cliente não encontrado." };

  const { error } = await admin
    .from("customers")
    .delete()
    .eq("id", id)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID);
  if (error) {
    if (error.code === "23503") {
      return { ok: false, erro: "Este cliente tem pedidos vinculados e não pode ser excluído." };
    }
    return { ok: false, erro: `Falha ao excluir: ${error.message}` };
  }

  // audit_log guarda apenas "depois"; numa exclusao o conteudo apagado e o que
  // interessa a trilha.
  await auditar(admin, gestor.id, "cliente.removido", "customers", id, {
    removido: antes,
  });

  revalidatePath("/configuracoes/cadastro");
  revalidatePath("/crm");
  revalidatePath("/vendas");
  return { ok: true };
}

// ---- Conta corporativa (0059 - 20/11/2026) ------------------------------
// Gestao decide o pedido PJ: aprovar (com limite e prazo), recusar, bloquear
// ou reativar. Limite nasce 0 (fail-closed) e so muda aqui. Audit
// corporativo.<decisao> com antes/depois.

export type DecisaoCorporativa = "aprovar" | "recusar" | "bloquear" | "reativar";

const STATUS_DECISAO: Record<DecisaoCorporativa, string> = {
  aprovar: "ativa",
  recusar: "recusada",
  bloquear: "bloqueada",
  reativar: "ativa",
};

const DE_DECISAO: Record<DecisaoCorporativa, string[]> = {
  aprovar: ["pendente"],
  recusar: ["pendente"],
  bloquear: ["ativa"],
  reativar: ["bloqueada", "recusada"],
};

export async function decidirContaCorporativa(input: {
  id: string;
  decisao: DecisaoCorporativa;
  limite?: number;
  prazoDias?: number;
  motivo?: string;
}): Promise<ResultadoAcao> {
  const gestor = await gestaoAtual();
  if (!gestor) return { ok: false, erro: "Sem permissão." };
  const decisao = input.decisao;
  if (!(decisao in STATUS_DECISAO)) return { ok: false, erro: "Decisão inválida." };

  const motivo = (input.motivo ?? "").trim();
  const ativando = decisao === "aprovar" || decisao === "reativar";
  if (!ativando && motivo.length < 5) return { ok: false, erro: "Informe o motivo (mínimo 5 letras)." };
  if (motivo.length > 500) return { ok: false, erro: "Motivo com no máximo 500 caracteres." };

  const limite = Number(input.limite ?? 0);
  const prazo = Number(input.prazoDias ?? 0);
  if (ativando) {
    if (!Number.isFinite(limite) || limite < 0 || limite > 10_000_000) {
      return { ok: false, erro: "Limite de crédito entre 0 e 10.000.000." };
    }
    if (!Number.isInteger(prazo) || prazo < 0 || prazo > 120) {
      return { ok: false, erro: "Prazo entre 0 e 120 dias (0 = à vista)." };
    }
  }

  const admin = createAdminClient();
  const { data: antes } = await admin
    .from("corporate_accounts")
    .select("id, razao_social, cnpj, status, limite_credito, prazo_dias, motivo, aprovado_em")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("id", input.id)
    .maybeSingle();
  if (!antes) return { ok: false, erro: "Conta corporativa não encontrada." };
  if (!DE_DECISAO[decisao].includes(antes.status)) {
    return { ok: false, erro: `Conta está "${antes.status}" — essa ação não se aplica.` };
  }

  const agora = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: STATUS_DECISAO[decisao],
    motivo: motivo || null,
    updated_at: agora,
  };
  if (ativando) {
    patch.limite_credito = Math.round(limite * 100) / 100;
    patch.prazo_dias = prazo;
    patch.aprovado_em = antes.aprovado_em ?? agora;
    patch.aprovado_por = gestor.id;
  }

  // Guarda de concorrencia: so troca se o status ainda e o lido.
  const { data: depois, error } = await admin
    .from("corporate_accounts")
    .update(patch)
    .eq("id", antes.id)
    .eq("status", antes.status)
    .select("id, status, limite_credito, prazo_dias, motivo")
    .maybeSingle();
  if (error) return { ok: false, erro: "Não foi possível gravar a decisão." };
  if (!depois) return { ok: false, erro: "A conta mudou enquanto você decidia. Recarregue a tela." };

  const acao = decisao === "aprovar" ? "aprovado" : decisao === "recusar" ? "recusado" : decisao === "bloquear" ? "bloqueado" : "reativado";
  await admin.from("audit_log").insert({
    tenant_id: NUVEM_DE_PAPEL_TENANT_ID,
    actor_user_id: gestor.id,
    action: `corporativo.${acao}`,
    entity: "corporate_accounts",
    entity_id: antes.id,
    before: antes,
    after: depois,
  });
  revalidatePath("/configuracoes/cadastro");
  return {
    ok: true,
    aviso:
      decisao === "aprovar"
        ? `${antes.razao_social} aprovada.`
        : decisao === "reativar"
          ? `${antes.razao_social} reativada.`
          : decisao === "bloquear"
            ? `${antes.razao_social} bloqueada.`
            : `${antes.razao_social} recusada.`,
  };
}
