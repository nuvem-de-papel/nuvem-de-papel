// Blog da Nuvem de Papel (24/12/2026): 4 categorias e 12 artigos.
// Artigos no codigo, sem banco. Fonte: docs/blog/ (especificacao do Joaquim).
// Para publicar um novo: acrescente um item em blog-artigos-a.ts ou -b.ts.
// Texto em frases curtas e diretas, para o VLibras ler bem.
// Negrito no texto: **assim** (renderizado por TextoBlog).
import { ARTIGOS_A } from "@/lib/blog-artigos-a";
import { ARTIGOS_B } from "@/lib/blog-artigos-b";

export const SITE_URL = "https://nuvemdepapel.com.br";
export const WHATSAPP_URL = "https://wa.me/5519993631145";
export const INSTAGRAM_URL = "https://www.instagram.com/nuvemdepapel_papelaria10/";

// O openGraph de uma pagina substitui o do layout inteiro; por isso as paginas
// do blog repetem estes campos (sem foto propria ainda: decisao 3a, 24/12).
export const OG_BASE = { siteName: "Nuvem de Papel", locale: "pt_BR", images: ["/logo/nuvem-de-papel.png"] };

export const CATEGORIAS = [
  {
    slug: "cultura-e-tendencias",
    nome: "Cultura & Tendências",
    descricao: "História da papelaria criativa, estética kawaii, lançamentos e curiosidades de design.",
  },
  {
    slug: "organizacao-e-estudos",
    nome: "Organização & Estudos",
    descricao: "Métodos de planejamento, bullet journal, uso de planners semanais e memorização visual.",
  },
  {
    slug: "guia-de-materiais",
    nome: "Guia de Materiais",
    descricao: "Comparativos de pontas de caneta, gramaturas de papel, conservação de adesivos e marca-textos.",
  },
  {
    slug: "presentes-e-inspiracao",
    nome: "Presentes & Inspiração",
    descricao: "Sugestões de kits por perfil, volta às aulas, home office e datas sazonais.",
  },
] as const;

export type CategoriaSlug = (typeof CATEGORIAS)[number]["slug"];
export type Categoria = (typeof CATEGORIAS)[number];

// Grupos da loja (src/lib/categoriasProdutos.ts). O link vira /produtos#<grupo>;
// grupo ainda sem produto ativo abre o catalogo no topo.
export type GrupoLoja =
  | "cadernos"
  | "papeis-e-agendas"
  | "lapis-e-canetas"
  | "arte-e-pintura"
  | "material-escolar"
  | "escritorio-e-organizacao"
  | "adesivos-e-presentes";

export type Lista = { tipo: "pontos" | "numeros" | "checklist"; itens: string[] };
export type Bloco = { titulo: string; paragrafos?: string[]; lista?: Lista; fechamento?: string[] };
export type ItemCitado = { nome: string; grupo: GrupoLoja };

export type Post = {
  slug: string;
  categoria: CategoriaSlug;
  semana: number;
  titulo: string; // <h1>
  tituloSeo: string; // <title> e Open Graph
  descricao: string; // meta description, ate 155 caracteres
  resumo: string; // texto do cartao na lista
  data: string; // AAAA-MM-DD
  icone: string;
  abertura: string[]; // ate 3 linhas, responde a duvida principal
  blocos: Bloco[];
  itens: ItemCitado[]; // bloco "Itens citados neste artigo"
  cta: { titulo: string; texto: string; botao: string; grupo?: GrupoLoja; instagram?: boolean };
  // Opcionais (24/12/2026). Sem eles o cartao mostra o icone e o artigo fica sem video.
  capa?: string; // imagem do cartao, ex.: /blog/capas/<slug>.jpg (16:9)
  videoCapa?: string; // video curto do cartao, mp4 sem som (usa capa como poster)
  youtube?: string; // so o id do video (o que vem depois de v= no link), mostrado depois da abertura
};

// Mais novo primeiro; na mesma data, a semana menor vem antes (o piloto e o destaque).
export const POSTS: Post[] = [...ARTIGOS_A, ...ARTIGOS_B].sort(
  (a, b) => b.data.localeCompare(a.data) || a.semana - b.semana,
);

export function categoriaPorSlug(slug: string): Categoria | undefined {
  return CATEGORIAS.find((c) => c.slug === slug);
}

export function postsDaCategoria(slug: string): Post[] {
  return POSTS.filter((p) => p.categoria === slug);
}

export function postPorSlug(categoria: string, slug: string): Post | undefined {
  return POSTS.find((p) => p.categoria === categoria && p.slug === slug);
}

export function urlPost(p: Pick<Post, "categoria" | "slug">): string {
  return `/blog/${p.categoria}/${p.slug}`;
}

export function urlGrupo(grupo?: GrupoLoja): string {
  return grupo ? `/produtos#${grupo}` : "/produtos";
}

export function dataBr(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

// Os 3 artigos de 23/12/2026 (/blog/<slug>) sairam; o redirect 301 de cada
// endereco antigo fica no next.config.mjs.
