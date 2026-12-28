import { createClient } from "@/lib/supabase/server";
import { lerTudo } from "@/lib/supabase/ler-tudo";
import { carregarGrupos } from "@/lib/gruposSetores";
import { ehLancamento } from "@/lib/lancamento";

export type VarejoProduct = {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  price: number;
  /** Saldo livre CD+DP+LJ (0062; antes so CD, 0049). 0 = sob consulta: vitrine oferece pedido de orcamento. */
  estoque: number | null;
  /** Foto real do produto (0032, catalog_items.foto_url). null = sem foto. */
  fotoUrl: string | null;
  /** Descrição pública (0038, catalog_items.description). null = sem descrição. */
  description: string | null;
  /** Grade (0051): SKU do produto pai. null = item sem grade. */
  grupoPai: string | null;
  /** Grade (0051): rótulo da variante (ex.: Modelo 2). */
  cor: string | null;
  /** Oferta (0053): aparece no banner de Ofertas. */
  emOferta: boolean;
  /** Destaque (0053): aparece no banner de Destaques. */
  emDestaque: boolean;
  /** Lancamento (0055): lancamento_ate >= hoje (Brasilia). Carrossel + selo Novo. */
  emLancamento: boolean;
  /**
   * Grade (17/12/2026): quantos modelos ativos com preco o card resume
   * (principal incluido). > 1 = card mostra o menor preco, soma o saldo e troca
   * o carrinho por "Escolher modelo". So a vitrine preenche; a pagina do produto nao.
   */
  modelos?: number;
};

type ItemPriceWithCatalogItem = {
  price: number | string;
  min_quantity: number;
  catalog_items: {
    id: string;
    sku: string;
    name: string;
    category: string | null;
    active: boolean;
    foto_url: string | null;
    description: string | null;
    grupo_pai: string | null;
    cor: string | null;
    em_oferta: boolean;
    em_destaque: boolean;
    lancamento_ate: string | null;
    item_images: { url: string; position: number }[] | null;
  };
};

// Itens da vitrine um por um (sem juntar a grade): cada modelo com o preco
// exato do canal, foto principal e saldo livre. Usado pela vitrine (que depois
// junta a grade em cards) e pelo feed do catalogo do Meta/WhatsApp (21/12/2026).
async function carregarItensVitrine(
  supabase: ReturnType<typeof createClient>,
  channel: "varejo" | "atacado"
): Promise<VarejoProduct[]> {
  const agora = new Date().toISOString();
  // 28/12/2026: lerTudo em blocos de 1.000 (o Supabase corta em 1.000 linhas).
  // O desempate por item_id deixa a ordem unica (chave: item_id, channel,
  // min_quantity, valid_from), entao a "primeira linha e a base" continua valendo.
  const { data, error } = await lerTudo((de, ate) => supabase
    .from("item_prices")
    .select(
      "price, min_quantity, valid_from, valid_until, catalog_items!inner(id, sku, name, category, active, foto_url, description, grupo_pai, cor, em_oferta, em_destaque, lancamento_ate, item_images(url, position))"
    )
    .eq("channel", channel)
    .eq("catalog_items.active", true)
    .lte("valid_from", agora)
    .or(`valid_until.is.null,valid_until.gt.${agora}`)
    .order("min_quantity", { ascending: true })
    .order("valid_from", { ascending: false })
    .order("item_id", { ascending: true })
    .range(de, ate)
    .returns<ItemPriceWithCatalogItem[]>());

  if (error) {
    console.error("carregarItensVitrine:", error.message);
    return [];
  }

  // Saldo livre CD+DP+LJ (0062) e a unica fonte de venda da vitrine. Falha ou sem
  // linha = 0 (sob consulta): fail-closed, nunca vende sem saldo confirmado.
  const { data: cdRows, error: cdError } = await lerTudo((de, ate) => supabase
    .from("item_stock_cd_public")
    .select("item_id, stock_on_hand")
    .order("item_id", { ascending: true })
    .range(de, ate)
    .returns<{ item_id: string; stock_on_hand: number }[]>());
  if (cdError) console.error("carregarItensVitrine cd:", cdError.message);
  const saldoCd = new Map((cdRows ?? []).map((r) => [r.item_id, Number(r.stock_on_hand)]));

  const porItem = new Map<string, VarejoProduct>();
  for (const row of data ?? []) {
    const item = row.catalog_items;
    if (porItem.has(item.id)) continue; // ordenado: primeira linha é a base
    porItem.set(item.id, {
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      price: Number(row.price),
      estoque: saldoCd.get(item.id) ?? 0,
      // 0048: capa real (item_images, position=0) tem prioridade sobre o
      // foto_url antigo (URL do fornecedor, so pros produtos importados
      // pela Busca Web).
      fotoUrl:
        (item.item_images ?? []).find((img) => img.position === 0)?.url ??
        item.foto_url,
      description: item.description,
      grupoPai: item.grupo_pai,
      cor: item.cor,
      emOferta: item.em_oferta,
      emDestaque: item.em_destaque,
      emLancamento: ehLancamento(item.lancamento_ate),
    });
  }

  return [...porItem.values()];
}

/** Feed do catalogo (Meta/WhatsApp): sempre preco de varejo, um item por modelo. */
export async function getItensFeedCatalogo(): Promise<VarejoProduct[]> {
  return carregarItensVitrine(createClient(), "varejo");
}

// Vitrine da loja: visitante/equipe veem varejo; revenda ativa ve atacado
// (mesmo SKU, preço B). Faixa vigente escolhida por menor min_quantity —
// "preço a partir de" — mesma regra de exibição do PDV (F6).
export async function getStoreProducts(): Promise<VarejoProduct[]> {
  const supabase = createClient();

  let channel: "varejo" | "atacado" = "varejo";
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, status")
      .eq("id", user.id)
      .maybeSingle();
    if (profile?.status === "ativo" && profile.role === "revenda") {
      channel = "atacado";
    }
  }

  const todos = await carregarItensVitrine(supabase, channel);
  // Grade (0051): variante (ex.: BLT38A) nao vira card proprio - aparece
  // na pagina do produto principal (BLT38). Desde 17/12/2026 o card do
  // principal resume os modelos: menor preco e saldo somado.
  const modelosDe = new Map<string, VarejoProduct[]>();
  for (const p of todos) {
    if (!p.grupoPai || p.grupoPai === p.sku) continue;
    const lista = modelosDe.get(p.grupoPai) ?? [];
    lista.push(p);
    modelosDe.set(p.grupoPai, lista);
  }
  const cards: VarejoProduct[] = [];
  for (const p of todos) {
    if (p.grupoPai && p.grupoPai !== p.sku) continue;
    const filhos = modelosDe.get(p.sku);
    if (!filhos?.length) {
      cards.push(p);
      continue;
    }
    const grade = [p, ...filhos];
    const comPreco = grade.filter((m) => m.price > 0);
    cards.push({
      ...p,
      price: comPreco.length ? Math.min(...comPreco.map((m) => m.price)) : p.price,
      estoque: grade.reduce((soma, m) => soma + Math.max(0, m.estoque ?? 0), 0),
      modelos: grade.length,
    });
  }
  return cards;
}

// ---------- Pagina do produto (grade, 0051) ----------
export type PaginaProduto = {
  principal: VarejoProduct;
  selecionado: VarejoProduct;
  variantes: VarejoProduct[];
  /** Info/detalhes do produto principal: item_images position 1-4. */
  galeria: string[];
};

type ItemPagina = {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  active: boolean;
  foto_url: string | null;
  description: string | null;
  grupo_pai: string | null;
  cor: string | null;
  em_oferta: boolean;
  em_destaque: boolean;
  lancamento_ate: string | null;
  item_images: { url: string; position: number }[] | null;
  item_prices:
    | { price: number | string; min_quantity: number; valid_from: string; valid_until: string | null; channel: string }[]
    | null;
};

// Pagina do produto: SKU pedido pode ser o principal ou uma variante.
// Grade = principal (sku = grupo) + variantes (grupo_pai = grupo).
// Preco e saldo sao de varejo/CD (mesma fonte da vitrine: fail-closed).
export async function getPaginaProduto(
  sku: string,
  varianteSku?: string | null
): Promise<PaginaProduto | null> {
  const supabase = createClient();

  const { data: base } = await supabase
    .from("catalog_items")
    .select("sku, grupo_pai, active")
    .eq("sku", sku)
    .maybeSingle();
  if (!base || !base.active) return null;
  const grupo = base.grupo_pai ?? base.sku;

  const { data, error } = await supabase
    .from("catalog_items")
    .select(
      "id, sku, name, category, active, foto_url, description, grupo_pai, cor, em_oferta, em_destaque, lancamento_ate, item_images(url, position), item_prices(price, min_quantity, valid_from, valid_until, channel)"
    )
    .or(`sku.eq.${grupo},grupo_pai.eq.${grupo}`)
    .eq("active", true)
    .returns<ItemPagina[]>();
  if (error) {
    console.error("getPaginaProduto:", error.message);
    return null;
  }
  if (!data || data.length === 0) return null;

  const { data: cdRows, error: cdError } = await supabase
    .from("item_stock_cd_public")
    .select("item_id, stock_on_hand")
    .in("item_id", data.map((i) => i.id))
    .returns<{ item_id: string; stock_on_hand: number }[]>();
  if (cdError) console.error("getPaginaProduto cd:", cdError.message);
  const saldoCd = new Map((cdRows ?? []).map((r) => [r.item_id, Number(r.stock_on_hand)]));

  const agora = Date.now();
  const paraProduto = (item: ItemPagina): VarejoProduct => {
    const vigentes = (item.item_prices ?? [])
      .filter(
        (p) =>
          p.channel === "varejo" &&
          new Date(p.valid_from).getTime() <= agora &&
          (!p.valid_until || new Date(p.valid_until).getTime() > agora)
      )
      .sort((a, b) => a.min_quantity - b.min_quantity);
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      price: vigentes[0] ? Number(vigentes[0].price) : 0,
      estoque: saldoCd.get(item.id) ?? 0,
      fotoUrl:
        (item.item_images ?? []).find((img) => img.position === 0)?.url ?? item.foto_url,
      description: item.description,
      grupoPai: item.grupo_pai,
      cor: item.cor,
      emOferta: item.em_oferta,
      emDestaque: item.em_destaque,
      emLancamento: ehLancamento(item.lancamento_ate),
    };
  };

  const principalRaw = data.find((i) => i.sku === grupo);
  if (!principalRaw) return null;
  const principal = paraProduto(principalRaw);
  const variantes = data
    .map(paraProduto)
    .sort((a, b) => (a.sku === grupo ? -1 : b.sku === grupo ? 1 : a.sku.localeCompare(b.sku)));
  const selecionado =
    (varianteSku ? variantes.find((v) => v.sku === varianteSku) : undefined) ?? principal;
  const galeria = (principalRaw.item_images ?? [])
    .filter((img) => img.position >= 1 && img.position <= 4)
    .sort((a, b) => a.position - b.position)
    .map((img) => img.url);

  return { principal, selecionado, variantes, galeria };
}

// ---------- "Combina com" (pagina do produto) ----------
// Sorteio a cada carregamento: produtos de setores que pertencem a algum
// grupo da loja (0057), em ordem aleatoria, sem o proprio produto, sem
// inativos (getStoreProducts ja filtra) e sem produtos sem estoque. Nao
// depende do setor do produto clicado. Setor sem grupo (fixtures E2E, setor
// novo ainda nao mapeado) fica de fora.
export async function getCombinaCom(excluirSku: string): Promise<VarejoProduct[]> {
  const [todos, grupos] = await Promise.all([getStoreProducts(), carregarGrupos(createClient())]);
  const mapeados = new Set(grupos.flatMap((g) => g.setores.map((s) => s.trim().toLocaleUpperCase("pt-BR"))));
  const elegiveis = todos.filter(
    (p) => p.sku !== excluirSku && !!p.category && mapeados.has(p.category.trim().toLocaleUpperCase("pt-BR"))
  );
  for (let i = elegiveis.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [elegiveis[i], elegiveis[j]] = [elegiveis[j], elegiveis[i]];
  }
  return elegiveis;
}
