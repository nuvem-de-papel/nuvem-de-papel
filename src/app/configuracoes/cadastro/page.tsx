import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { lerTudo } from "@/lib/supabase/ler-tudo";
import { createClient } from "@/lib/supabase/server";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { carregarGrupos, tituloGrupo } from "@/lib/gruposSetores";
import {
  CadastrosTelaUnica,
  type ClienteCad,
  type EmpresaCad,
  type FornecedorCad,
  type LocalEstoqueCad,
  type ProdutoCad,
  type RevendaCad,
  type CorporativaCad,
} from "@/components/conta/CadastrosTelaUnica";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Configurações - Cadastro - Nuvem de Papel",
  description: "Cadastro de cliente, produto, fornecedor, revenda e dados da empresa.",
};

function mascaraCnpj(d: string): string {
  const x = (d ?? "").replace(/\D/g, "");
  if (x.length !== 14) return d ?? "";
  return x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function mascaraCep(d: string): string {
  const x = (d ?? "").replace(/\D/g, "");
  if (x.length !== 8) return d ?? "";
  return x.replace(/^(\d{5})(\d{3})$/, "$1-$2");
}

function mascaraTelefone(d: string): string {
  const x = (d ?? "").replace(/\D/g, "");
  if (x.length === 11) return x.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  if (x.length === 10) return x.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  return d ?? "";
}

// A tela dentro de /configuracoes/cadastro é escolhida por ?tela=
// (sub-itens do menu lateral: cliente, produto, empresa, fornecedor, revenda).
export default async function CadastroPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/configuracoes/cadastro");

  const admin = createAdminClient();
  const [fornRes, revRes, meuRes, empRes, sefazRes, prodRes, cliRes, locaisRes] = await Promise.all([
    admin
      .from("suppliers")
      .select("id, name, contact_email, cnpj, active")
      .order("name", { ascending: true }),
    admin
      .from("profiles")
      .select("id, email, full_name, status, created_at")
      .eq("role", "revenda")
      .order("created_at", { ascending: false }),
    admin.from("profiles").select("role, status").eq("id", user.id).maybeSingle(),
    admin
      .from("tenant_company")
      .select("*")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .maybeSingle(),
    admin
      .from("sefaz_config")
      .select("*")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .maybeSingle(),
    // 28/12/2026: lerTudo em blocos de 1.000 (o Supabase corta em 1.000 linhas)
    lerTudo((de, ate) => admin
      .from("catalog_items")
      .select(
        "id, sku, name, category, group_name, subgroup_name, active, fabricante, notes, detalhes_produto, hide_price_table, em_oferta, em_destaque, lancamento_ate, grupo_pai, cor, last_adjusted_at, foto_url, description, item_fiscal_data(gtin, ncm, cst_csosn, cest, origem, unit, icms_rate, ipi_rate, weight_kg, weight_gross_kg, cst_pis, cst_cofins, icms_base_pct, cst_ibscbs, cclass_trib, gtin_tributavel), item_commercial_data(preco_custo, cost_price, margin_percent, min_stock), item_prices(price, min_quantity, channel), item_supplier_data(supplier_sku, manufacturer_ref, supplier_name, manufacturer, source_type, source_url, pack_qty, master_qty, gtin_inner, gtin_master, emb_comprimento_cm, emb_altura_cm, emb_largura_cm, emb_peso_kg, master_comprimento_cm, master_altura_cm, master_largura_cm, master_peso_kg), item_stock_by_location(location_id, stock_on_hand), item_images(url, position)"
      )
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(de, ate)),
    // Bloco 5 passo 3: clientes reais (antes os contadores e a ficha eram fixos)
    // 01/01/2027: lerTudo (antes .limit(500) escondia os clientes seguintes)
    lerTudo((de, ate) => admin
      .from("customers")
      .select(
        "id, name, email, documento, ie, uf, tier, points, created_at, orders(count), telefone, whatsapp, nascimento, cep, logradouro, numero, complemento, bairro, cidade, observacoes, limite_credito, ativo, foto_url"
      )
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(de, ate)),
    // 0044: locais de estoque (loja/deposito/cd). 0062: a venda baixa sozinha
    // (Loja, depois Deposito, depois CD) e editar aqui gera 'ajuste' no ledger.
    admin
      .from("stock_locations")
      .select("id, code, name, tipo, priority")
      .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
      .eq("active", true)
      .order("priority", { ascending: true }),
  ]);

  // 0062: a prioridade virou Loja=1, Deposito=2, CD=3 (ordem da baixa), mas a
  // tela mantem os campos na ordem CD, DP, LJ (pedido do Joaquim, 17/12/2026).
  const ordemTela: Record<string, number> = { cd: 1, deposito: 2, loja: 3 };
  const locaisEstoque: LocalEstoqueCad[] = [...(locaisRes.data ?? [])]
    .sort((a, b) => (ordemTela[a.code] ?? 99) - (ordemTela[b.code] ?? 99))
    .map((l) => ({
    id: l.id,
    code: l.code,
    nome: l.name,
    tipo: l.tipo,
  }));

  const meu = meuRes.data;
  if (!meu || meu.status !== "ativo" || !PAPEIS_GESTAO.includes(meu.role)) {
    redirect("/crm");
  }

  const fornecedoresReais: FornecedorCad[] = (fornRes.data ?? []).map((f) => ({
    id: f.id,
    nome: f.name,
    contato: f.contact_email,
    cnpj: f.cnpj,
    ativo: f.active,
  }));

  const revendas: RevendaCad[] = (revRes.data ?? []).map((r) => ({
    id: r.id,
    email: r.email,
    full_name: r.full_name,
    status: r.status,
    created_at: r.created_at,
  }));

  // 0059: contas corporativas (pedidos PJ) para a gestao decidir.
  const { data: corpRows } = await admin
    .from("corporate_accounts")
    .select("id, razao_social, cnpj, status, limite_credito, prazo_dias, motivo, created_at, cliente:customers(name, email, telefone)")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .order("created_at", { ascending: false })
    .limit(300);
  const corporativas: CorporativaCad[] = (corpRows ?? []).map((c) => {
    const cli = (Array.isArray(c.cliente) ? c.cliente[0] : c.cliente) as
      | { name: string | null; email: string | null; telefone: string | null }
      | null
      | undefined;
    return {
      id: c.id,
      razaoSocial: c.razao_social,
      cnpj: c.cnpj,
      status: c.status,
      limite: Number(c.limite_credito ?? 0),
      prazoDias: c.prazo_dias ?? 0,
      motivo: c.motivo,
      criadoEm: c.created_at,
      email: cli?.email ?? "",
      telefone: cli?.telefone ?? "",
    };
  });

  // F8.1: emitente real (antes era formulário de exemplo)
  const emp = empRes.data;
  const sefaz = sefazRes.data;
  const empresa: EmpresaCad | null = emp
    ? {
        razaoSocial: emp.razao_social,
        fantasia: emp.fantasia ?? "",
        cnpj: mascaraCnpj(emp.cnpj),
        ie: emp.ie ?? "",
        im: emp.im ?? "",
        regime: emp.regime ?? "simples",
        email: emp.email ?? "",
        telefone: emp.telefone ?? "",
        cep: mascaraCep(emp.endereco?.cep ?? ""),
        uf: emp.endereco?.uf ?? "",
        cidade: emp.endereco?.cidade ?? "",
        logradouro: emp.endereco?.logradouro ?? "",
        numero: emp.endereco?.numero ?? "",
        bairro: (emp.endereco as { bairro?: string } | null)?.bairro ?? "",
        complemento: emp.endereco?.complemento ?? "",
        expCep: mascaraCep(emp.endereco_expedicao?.cep ?? ""),
        expUf: emp.endereco_expedicao?.uf ?? "",
        expCidade: emp.endereco_expedicao?.cidade ?? "",
        expLogradouro: emp.endereco_expedicao?.logradouro ?? "",
        expNumero: emp.endereco_expedicao?.numero ?? "",
        expBairro: emp.endereco_expedicao?.bairro ?? "",
        expComplemento: emp.endereco_expedicao?.complemento ?? "",
        site: emp.site ?? "",
        ambiente: sefaz?.ambiente ?? "homologacao",
        serieNfe: String(sefaz?.serie_nfe ?? 1),
        serieNfce: String(sefaz?.serie_nfce ?? 1),
        cfopPadrao: sefaz?.cfop_padrao ?? "5102",
        pedirDocumento: sefaz?.pedir_documento ?? true,
      }
    : null;

  // F8.1: produtos reais com fiscal/comercial/preço em um passe só
  const produtos: ProdutoCad[] = (prodRes.data ?? []).map((p) => {
    const embF = p.item_fiscal_data as unknown;
    const f = (Array.isArray(embF) ? embF[0] : embF) as {
      gtin: string | null;
      ncm: string | null;
      cst_csosn: string | null;
      cest: string | null;
      origem: string | null;
      unit: string | null;
      icms_rate: number | null;
      ipi_rate: number | null;
      weight_kg: number | null;
      weight_gross_kg: number | null;
      cst_pis: string | null;
      cst_cofins: string | null;
      icms_base_pct: number | null;
      cst_ibscbs: string | null;
      cclass_trib: string | null;
      gtin_tributavel: string | null;
    } | null;
    const embC = p.item_commercial_data as unknown;
    const c = (Array.isArray(embC) ? embC[0] : embC) as {
      // 0033: preco_custo = o que o operador digita; cost_price = custo medio
      // ponderado (mantido pelo modulo de Compras, 0017).
      preco_custo: number | null;
      cost_price: number | null;
      margin_percent: number | null;
      min_stock: number | null;
    } | null;
    const embS = p.item_supplier_data as unknown;
    const sf = (Array.isArray(embS) ? embS[0] : embS) as {
      supplier_sku: string | null;
      manufacturer_ref: string | null;
      supplier_name: string | null;
      manufacturer: string | null;
      source_type: string | null;
      source_url: string | null;
      pack_qty: number | null;
      master_qty: number | null;
      gtin_inner: string | null;
      gtin_master: string | null;
      emb_comprimento_cm: number | null;
      emb_altura_cm: number | null;
      emb_largura_cm: number | null;
      emb_peso_kg: number | null;
      master_comprimento_cm: number | null;
      master_altura_cm: number | null;
      master_largura_cm: number | null;
      master_peso_kg: number | null;
    } | null;
    const precos = (Array.isArray(p.item_prices) ? p.item_prices : []) as {
      price: number;
      min_quantity: number;
      channel: string;
    }[];
    const estoqueLocais = (Array.isArray(p.item_stock_by_location) ? p.item_stock_by_location : []) as {
      location_id: string;
      stock_on_hand: number;
    }[];
    const imagensProduto = (Array.isArray(p.item_images) ? p.item_images : []) as {
      url: string;
      position: number;
    }[];
    const preco =
      precos.find((x) => x.channel === "varejo" && x.min_quantity === 1)?.price ??
      precos.find((x) => x.channel === "varejo")?.price ??
      0;
    return {
      id: p.id,
      sku: p.sku,
      nome: p.name,
      categoria: p.category ?? "",
      grupo: p.group_name ?? "",
      subgrupo: p.subgroup_name ?? "",
      estoquePorLocal: Object.fromEntries(
        estoqueLocais.map((e) => [e.location_id, Number(e.stock_on_hand ?? 0)])
      ),
      ativo: p.active,
      gtin: f?.gtin ?? "",
      ncm: f?.ncm ?? "",
      csosn: f?.cst_csosn ?? "",
      cest: f?.cest ?? "",
      origem: f?.origem ?? "0",
      unit: f?.unit ?? "UN",
      icmsPct: Number(f?.icms_rate ?? 0),
      ipiPct: Number(f?.ipi_rate ?? 0),
      pesoLiquido: Number(f?.weight_kg ?? 0),
      pesoBruto: Number(f?.weight_gross_kg ?? 0),
      precoCusto: Number(c?.preco_custo ?? c?.cost_price ?? 0),
      custoMedio: Number(c?.cost_price ?? 0),
      precoVenda: Number(preco),
      minStock: Number(c?.min_stock ?? 0),
      margemPct: Number(c?.margin_percent ?? 0),
      // Bloco 2 (0031)
      fabricante: p.fabricante ?? "",
      observacoes: p.notes ?? "",
      detalhesProduto: p.detalhes_produto ?? "",
      fotoUrl: p.foto_url ?? "",
      fotos: [...imagensProduto].sort((a, b) => a.position - b.position),
      descricao: p.description ?? "",
      cstPis: f?.cst_pis ?? "",
      cstCofins: f?.cst_cofins ?? "",
      icmsBasePct: Number(f?.icms_base_pct ?? 100),
      cstIbsCbs: f?.cst_ibscbs ?? "",
      cclassTrib: f?.cclass_trib ?? "",
      gtinTributavel: f?.gtin_tributavel ?? "",
      fornecedorNome: sf?.supplier_name ?? "",
      supplierSku: sf?.supplier_sku ?? "",
      refFabricante: sf?.manufacturer_ref ?? "",
      packQty: sf?.pack_qty ?? 0,
      masterQty: sf?.master_qty ?? 0,
      gtinInner: sf?.gtin_inner ?? "",
      gtinMaster: sf?.gtin_master ?? "",
      embComprimento: Number(sf?.emb_comprimento_cm ?? 0),
      embAltura: Number(sf?.emb_altura_cm ?? 0),
      embLargura: Number(sf?.emb_largura_cm ?? 0),
      embPeso: Number(sf?.emb_peso_kg ?? 0),
      masterComprimento: Number(sf?.master_comprimento_cm ?? 0),
      masterAltura: Number(sf?.master_altura_cm ?? 0),
      masterLargura: Number(sf?.master_largura_cm ?? 0),
      masterPeso: Number(sf?.master_peso_kg ?? 0),
      sourceUrl: sf?.source_url ?? "",
      hidePriceTable: p.hide_price_table ?? false,
      emOferta: p.em_oferta ?? false,
      emDestaque: p.em_destaque ?? false,
      lancamentoAte: p.lancamento_ate ? String(p.lancamento_ate).slice(0, 10) : "",
      grupoPai: p.grupo_pai ?? null,
      cor: p.cor ?? null,
      lastAdjustedAt: p.last_adjusted_at
        ? String(p.last_adjusted_at).slice(0, 10)
        : "",
    };
  });

  type BrutoCliente = {
    id: string;
    name: string;
    email: string;
    documento: string | null;
    ie: string | null;
    uf: string | null;
    tier: string;
    points: number | string;
    created_at: string;
    orders: { count: number }[] | null;
    telefone: string | null;
    whatsapp: string | null;
    nascimento: string | null;
    cep: string | null;
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    observacoes: string | null;
    limite_credito: number | string | null;
    ativo: boolean | null;
    foto_url: string | null;
  };
  const clientes: ClienteCad[] = ((cliRes.data ?? []) as unknown as BrutoCliente[]).map((c) => ({
    id: c.id,
    nome: c.name,
    email: c.email,
    documento: c.documento ?? "",
    ie: c.ie ?? "",
    uf: c.uf ?? "",
    tier: c.tier,
    pontos: Number(c.points ?? 0),
    criadoEm: c.created_at,
    pedidos: Array.isArray(c.orders) ? Number(c.orders[0]?.count ?? 0) : 0,
    telefone: mascaraTelefone(c.telefone ?? ""),
    whatsapp: mascaraTelefone(c.whatsapp ?? ""),
    nascimento: c.nascimento ? String(c.nascimento).slice(0, 10) : "",
    cep: mascaraCep(c.cep ?? ""),
    logradouro: c.logradouro ?? "",
    numero: c.numero ?? "",
    complemento: c.complemento ?? "",
    bairro: c.bairro ?? "",
    cidade: c.cidade ?? "",
    observacoes: c.observacoes ?? "",
    limiteCredito: Number(c.limite_credito ?? 0),
    ativo: c.ativo ?? true,
    fotoUrl: c.foto_url ?? "",
  }));

  // 0057: setor -> grupo da loja, na ordem do menu (falha = lista vazia).
  const setoresLoja = (await carregarGrupos(admin)).flatMap((g) =>
    g.setores.map((nome) => ({ nome, grupo: tituloGrupo(g.nome) }))
  );

  return (
    <CadastrosTelaUnica
      fornecedoresReais={fornecedoresReais}
      revendas={revendas}
      corporativas={corporativas}
      empresa={empresa}
      produtos={produtos}
      clientes={clientes}
      locaisEstoque={locaisEstoque}
      setoresLoja={setoresLoja}
    />
  );
}
