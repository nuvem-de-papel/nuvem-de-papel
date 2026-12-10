"use server";

// Busca sob demanda da Nova venda (24/11/2026, pedido do Joaquim): a tela nao
// carrega mais o catalogo inteiro nem a lista de clientes. Produto entra por
// codigo de barras, SKU ou nome; cliente so aparece quando o operador procura.
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import type { ClienteLista, ItemLista } from "@/components/vendas/ConsoleVendaManual";

const EMAIL_BALCAO = "balcao@nuvemdepapel.com.br";

async function gestor(): Promise<ReturnType<typeof createAdminClient> | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient();
  const { data: perfil } = await admin
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (!perfil || perfil.status !== "ativo" || !PAPEIS_GESTAO.includes(perfil.role)) return null;
  return admin;
}

// tira o que quebra o filtro .or() do PostgREST (virgula, parenteses, curinga)
function limparTermo(v: string): string {
  return String(v ?? "")
    .replace(/[,()%*\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

type PrecoLinha = {
  channel: string;
  price: number | string;
  min_quantity: number;
  valid_from: string | null;
  valid_until: string | null;
};

// mesma regra do PDV (pdv/page.tsx:152-160): menor faixa vigente por canal
function montarItem(r: {
  id: string;
  sku: string;
  name: string;
  item_stock: unknown;
  item_prices: unknown;
}): ItemLista | null {
  const agoraMs = Date.now();
  const estRaw = r.item_stock;
  const est = (Array.isArray(estRaw) ? estRaw[0] : estRaw) as { stock_available: number } | null;
  const precos = (r.item_prices ?? []) as PrecoLinha[];
  const vigente = (p: PrecoLinha) => {
    const vf = p.valid_from ? Date.parse(p.valid_from) : 0;
    const vt = p.valid_until ? Date.parse(p.valid_until) : Number.POSITIVE_INFINITY;
    return vf <= agoraMs && vt > agoraMs;
  };
  const base = (canal: string) =>
    precos
      .filter((p) => p.channel === canal && vigente(p))
      .sort((a, b) => a.min_quantity - b.min_quantity)[0] ?? null;
  const varejo = base("varejo");
  const atacado = base("atacado");
  const pVarejo = varejo ? Number(varejo.price) : null;
  const pAtacado = atacado ? Number(atacado.price) : pVarejo;
  if (pVarejo === null && pAtacado === null) return null;
  return {
    id: r.id,
    sku: r.sku,
    name: r.name,
    precoVarejo: pVarejo ?? pAtacado!,
    precoAtacado: pAtacado,
    estoque: est ? Number(est.stock_available) : null,
  };
}

export type ResultadoBuscaItens = {
  ok: boolean;
  erro?: string;
  itens: ItemLista[];
  exato: boolean; // codigo de barras/SKU bateu inteiro: a tela ja adiciona
};

export async function buscarItensVendaManual(termoBruto: string): Promise<ResultadoBuscaItens> {
  const admin = await gestor();
  if (!admin) return { ok: false, erro: "Sem permissão.", itens: [], exato: false };
  const termo = limparTermo(termoBruto);
  if (termo.length < 2) return { ok: true, itens: [], exato: false };

  const SELECT =
    "id, sku, name, item_stock(stock_available), item_prices(channel, price, min_quantity, valid_from, valid_until)";

  // 1) codigo exato: GTIN (item_fiscal_data) ou SKU inteiro
  const idsGtin: string[] = [];
  if (/^\d{8,14}$/.test(termo)) {
    const { data: g } = await admin.from("item_fiscal_data").select("item_id").eq("gtin", termo).limit(5);
    for (const l of g ?? []) idsGtin.push(l.item_id as string);
  }
  const filtroExato = idsGtin.length
    ? `sku.eq.${termo},id.in.(${idsGtin.join(",")})`
    : `sku.eq.${termo}`;
  const { data: exatos } = await admin
    .from("catalog_items")
    .select(SELECT)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("active", true)
    .or(filtroExato)
    .limit(5);
  const itensExatos = (exatos ?? []).map(montarItem).filter((i): i is ItemLista => i !== null);
  if (itensExatos.length === 1) return { ok: true, itens: itensExatos, exato: true };

  // 2) parte do nome ou do SKU
  const { data, error } = await admin
    .from("catalog_items")
    .select(SELECT)
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("active", true)
    .or(`name.ilike.%${termo}%,sku.ilike.%${termo}%`)
    .order("name", { ascending: true })
    .limit(12);
  if (error) return { ok: false, erro: "Falha na busca de produtos.", itens: [], exato: false };
  const itens = (data ?? []).map(montarItem).filter((i): i is ItemLista => i !== null);
  return { ok: true, itens: itens.slice(0, 10), exato: false };
}

export type ResultadoBuscaClientes = { ok: boolean; erro?: string; clientes: ClienteLista[] };

export async function buscarClientesVendaManual(termoBruto: string): Promise<ResultadoBuscaClientes> {
  const admin = await gestor();
  if (!admin) return { ok: false, erro: "Sem permissão.", clientes: [] };
  const termo = limparTermo(termoBruto);
  if (termo.length < 2) return { ok: true, clientes: [] };

  const digitos = termo.replace(/\D/g, "");
  const filtros = [`name.ilike.%${termo}%`];
  if (digitos.length >= 3) {
    filtros.push(`documento.ilike.%${digitos}%`, `telefone.ilike.%${digitos}%`);
  }
  const { data, error } = await admin
    .from("customers")
    .select("id, name, documento, telefone, cep, logradouro, numero, complemento, bairro, cidade, uf")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("ativo", true)
    .neq("email", EMAIL_BALCAO)
    .or(filtros.join(","))
    .order("name", { ascending: true })
    .limit(8);
  if (error) return { ok: false, erro: "Falha na busca de clientes.", clientes: [] };
  return {
    ok: true,
    clientes: (data ?? []).map((c) => ({
      id: c.id,
      nome: c.name,
      documento: c.documento ?? null,
      telefone: c.telefone ?? null,
      cep: c.cep ?? null,
      logradouro: c.logradouro ?? null,
      numero: c.numero ?? null,
      complemento: c.complemento ?? null,
      bairro: c.bairro ?? null,
      cidade: c.cidade ?? null,
      uf: c.uf ?? null,
    })),
  };
}
