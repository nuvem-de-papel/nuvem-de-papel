// fornecedor-import.ts - "Busca web": importador de cadastro de produto por
// link de QUALQUER site (nao so Reval/Tilibra mais - ver importarProdutoPorLink,
// bloco de 09/11/2026). O Reval continua com parser proprio (campos fiscais e
// de logistica completos); qualquer outro link cai no parser generico
// (Open Graph + JSON-LD schema.org/Product), que traz menos campos mas
// funciona na maioria dos sites com pagina de produto padrao.
//
// Por que aqui e nao no browser: o fetch roda no SERVIDOR (Node), que nao
// sofre CORS - o browser bloquearia a chamada pro site deles. O form cola o
// link, a server action busca, parseia e devolve JSON ja preenchido.
//
// Seguranca (SSRF): como agora aceitamos QUALQUER https, urlSeguraParaBusca()
// resolve o host e bloqueia IP privado/loopback/link-local antes de buscar -
// nao da pra apontar pro metadata da nuvem nem pra rede interna. Redirects
// (301/302...) sao seguidos a mao e cada salto passa pelo mesmo guard
// (buscarSeguindoRedirectsSeguros, 18/12/2026). Nao protege
// 100% contra DNS rebinding (o IP poderia mudar entre o check e o fetch) -
// risco aceitavel aqui porque a action exige login de gestor (gestaoAtual())
// nunca e publica.
//
// Por que regex e nao cheerio: a pagina do Reval e ASP.NET WebForms server-
// rendered (sem JavaScript) e a tabela de caracteristicas e FIXA
// (<th class="label">X</th><td class="data">Y</td>). Entao bate um regex
// simples por cima do HTML cru - sem dependencia nova, sem navegador
// headless. Parser DEFENSIVO: campo que nao vier vira null e nao quebra o
// resto (o Reval pode mudar o HTML a qualquer momento).
//
// O unico campo que NAO vem e o PRECO ("faca login" - restrito a login de
// CNPJ). Peso e dimensoes vem POR EMBALAGEM e por MASTER; o peso UNITARIO se
// calcula (peso emb / qtd emb = 1,39 / 4 = 0,3475 kg/un).

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type ProdutoFornecedor = {
  // identificacao
  codigo: string | null;          // 114148 (codigo do fornecedor)
  refFabricante: string | null;   // 354945 (ref Tilibra)
  nome: string | null;            // "Agenda 2027 Spice..."
  categoria: string | null;       // breadcrumb: "Papelaria e Escritorio"
  fornecedor: string | null;      // "TILIBRA"
  fabricante: string | null;      // derivado do fornecedor
  descricao: string | null;       // detalhes livres (capa dura, 160 fls...)
  observacoes: string | null;     // texto descritivo (o "Detalhes do Produto")
  fotoUrl: string | null;         // imagem principal (imagem/produtos/m/XXX.jpg)

  // fiscal
  ncm: string | null;             // 48201000
  cest: string | null;            // 1902000
  origem: string | null;          // "NACIONAL" -> 0 / "IMPORTADO" -> 1
  gtinUnitario: string | null;    // 7891027354947 (venda/unidade)
  gtinEmbalagem: string | null;   // 7891027019150 (PCT.C/04)
  gtinMaster: string | null;      // 17891027354944 (DUN-14)

  // embalagem / logistica (cm e kg, como vem do site)
  embalagem: string | null;       // "PCT.C/04"
  qtdEmbalagem: number | null;    // 4
  qtdMaster: number | null;       // 5
  pesoEmbalagemKg: number | null; // 1,39
  embComprimentoCm: number | null;
  embAlturaCm: number | null;
  embLarguraCm: number | null;
  pesoMasterKg: number | null;    // 7,22
  masterComprimentoCm: number | null;
  masterAlturaCm: number | null;
  masterLarguraCm: number | null;

  // derivados (nao vem do site - calculados aqui)
  pesoUnitarioKg: number | null;  // pesoEmbalagem / qtdEmbalagem
};

// limites de rede: nao vale bater no site deles pra sempre (o form usa cache
// por SKU; aqui a gente so limita o tamanho e o tempo da resposta).
const MAX_HTML = 2_000_000; // 2 MB - pagina de produto real fica < 200 KB
const TIMEOUT_MS = 12_000;

const UA_NAVEGADOR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// aceita so link do Reval (host conhecido) - nada de SSRF apontando pra
// rede interna ou pra qualquer site aleatorio.
export function ehLinkReval(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return host === "reval.net" || host.endsWith(".reval.net");
}

// numero brasileiro: "1,39" -> 1.39 | "21,5" -> 21.5 | "1.234,50" -> 1234.5
function numBr(v: string | null): number | null {
  if (!v) return null;
  const limpo = v.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

// inteiro a partir de embalagem tipo "PCT.C/04" -> 4 (usado como fallback
// quando o site nao traz a qtd explicita).
function qtdDeEmbalagem(v: string | null): number | null {
  if (!v) return null;
  const m = v.match(/(\d+)\s*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

// remove tags de HTML, entidades e espacos sobrando - o valor vem como
// "<span class=...>48201000</span>" e a gente quer so "48201000".
function textoLimpo(v: string | null): string | null {
  if (!v) return null;
  const t = v
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 0 ? t : null;
}

// chave de busca sem acento/caixa - o HTML real do Reval traz "Código de
// Barras" acentuado, mas um template ou cache pode vir sem. Normalizar evita
// lookup exato quebrando por causa de acento so.
function chaveNormal(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// extrai o nome do produto. O Reval JA MUDOU a marcacao (15/10/2026): era
// <h1 class="product-name">texto</h1> e virou <div class="product-name"><h2
// itemprop="name"><span id="MainContent_lblDescricao">texto</span></h2></div> -
// o unico <h1> que sobrou na pagina e o do LOGO (sem texto). Por isso a cadeia
// defensiva, nesta ordem: 1) elemento com class product-name; 2) o span com id
// MainContent_lblDescricao; 3) a meta kdt:product (name=...); 4) o primeiro
// <h1> com texto de verdade (cai fora o do logo, que so tem <img>).
function extrairTitulo(html: string): string | null {
  const porClasse = html.match(
    /<(?:h[1-6]|div|span)[^>]*class=["'][^"']*product-name[^"']*["'][^>]*>([\s\S]*?)<\//i
  );
  const porClasseTxt = textoLimpo(porClasse?.[1] ?? null);
  if (porClasseTxt) return porClasseTxt;

  const porId = html.match(/<span[^>]*id=["']MainContent_lblDescricao["'][^>]*>([\s\S]*?)<\/span>/i);
  const porIdTxt = textoLimpo(porId?.[1] ?? null);
  if (porIdTxt) return porIdTxt;

  const meta = html.match(/<meta[^>]*name=["']kdt:product["'][^>]*content=["']([^"']*)["']/i);
  const metaTxt = textoLimpo(meta?.[1]?.match(/\bname=(.+)$/i)?.[1]?.trim() ?? null);
  if (metaTxt) return metaTxt;

  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Txt = textoLimpo(h1?.[1] ?? null);
  return h1Txt && !/reval/i.test(h1Txt) ? h1Txt : null;
}

function extrairBreadcrumb(html: string): string | null {
  // nav de breadcrumb: <li><a href="/">Papelaria e Escritorio</a></li>
  const m = html.match(/<nav[^>]*breadcrumb[^>]*>([\s\S]*?)<\/nav>/i);
  if (!m) return null;
  const links = [...m[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((a) => textoLimpo(a[1]))
    .filter((x): x is string => !!x && x.toLowerCase() !== "inicio");
  // devolve o PRIMEIRO nivel util (a categoria de 1o nivel, ex. "Papelaria e
  // Escritorio") - e o que vira catalog_items.category no nosso form.
  return links[0] ?? null;
}

// a tabela de caracteristicas e fixa: <th class="label">X</th><td class="data">Y</td>
function extrairTabela(html: string): Map<string, string> {
  const mapa = new Map<string, string>();
  const re = /<th[^>]*class="[^"]*label[^"]*"[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*class="[^"]*data[^"]*"[^>]*>([\s\S]*?)<\/td>/gi;
  for (const m of html.matchAll(re)) {
    const chave = textoLimpo(m[1]);
    const valor = textoLimpo(m[2]);
    if (chave && valor) mapa.set(chaveNormal(chave), valor);
  }
  return mapa;
}

// os detalhes vem como pares "Capa: dura" - guardamos como texto corrido
// (uma linha por par) pra exibir no form sem virar json de cubagem. O marcador
// "Detalhes do Produto" e seguido de <ul><li>...</li></ul>; nao exigimos um
// terminador fixo (a pagina pode terminar ali), so pegamos os <li> ate 4000
// chars depois do marcador.
// os detalhes vem em duas formas possiveis do site (verificado no 080000 e no
// 052458 em 15/10/2026): (a) <h3>Detalhes do produto</h3><p>texto corrido</p>
// - a forma atual; (b) <ul><li>Capa: dura</li>...</ul> - forma antiga. A chave
// e ancorar NO <h3>: o site tem varias frases depois e o 1o <p> sem ancorar
// capturava a frase de login ("Os precos e condicoes sao exclusivos...").
function extrairDetalhes(html: string): string | null {
  // o site real usa <h3> (verificado no 080000/052458), mas aceitamos h2-h4
  // pra nao quebrar se o fornecedor trocar o nivel do heading de novo.
  const bloco = html.match(
    /<h[2-4][^>]*>\s*Detalhes do\s*Produto\s*<\/h[2-4]>([\s\S]{0,2000})/i
  )?.[1] ?? "";
  if (!bloco) return null;

  // (b) pares "Capa: dura" como <li> - uma linha por par.
  const linhas = [...bloco.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((li) => textoLimpo(li[1]))
    .filter(Boolean);
  if (linhas.length > 0) return linhas.join("\n");

  // (a) texto corrido no <p> logo apos o <h3>.
  const p = bloco.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  return textoLimpo(p?.[1] ?? null);
}

// imagem principal do produto: o Reval serve ela em /imagem/produtos/{g|m|pp}/
// {codigo}[sufixo].jpg - "m" = media (a do cadastro), "pp" = miniatura de 54px
// (NAO serve), "g" = 1200px (aparece so no HTML renderizado por JS, nao vem no
// fetch cru do servidor). Por isso a ordem e g -> m -> pp: no HTML cru achamos
// "m" (080000, 15/10/2026) e "g" fica pronto pro caso de o site passar a
// servi-la direto. O fallback monta /m/{codigo}.jpg - as 3 URLs (g/m/pp) do
// codigo sem sufixo retornam 200, entao o fallback nao gera link quebrado.
function extrairFoto(html: string, codigo: string | null): string | null {
  const acharImg = (dir: string) => {
    const re = new RegExp(
      `<img[^>]*src=["']https?:\\/\\/[^"']*\\/imagem\\/produtos\\/${dir}\\/[^"']+["']`,
      "i"
    );
    const m = html.match(re);
    return m?.[0]?.match(/src=["']([^"']+)["']/i)?.[1]?.trim() ?? null;
  };
  let src = acharImg("g") ?? acharImg("m") ?? acharImg("pp");
  // fallback: o site serve a foto media por /imagem/produtos/m/{codigo}.jpg
  // (mesmo codigo da tabela, ex. 080000). Usado quando a tag <img> nao vem.
  if (!src && codigo && /^[0-9]{6,13}$/.test(codigo)) {
    src = `https://www.reval.net/imagem/produtos/m/${codigo}.jpg`;
  }
  if (!src) return null;
  // o site mistura http e https; normaliza pra https (o browser bloqueia
  // conteudo misto e o cadastro e servido em https).
  return src.replace(/^http:\/\//i, "https://");
}

// "NACIONAL" -> "0", "IMPORTADA"/"IMPORTADO" -> "1", resto -> null
function origemCodigo(v: string | null): string | null {
  if (!v) return null;
  const t = v.toUpperCase();
  if (t.includes("NACIONAL")) return "0";
  if (t.includes("IMPORT")) return "1";
  return null;
}

// vira um DUN-14 (14 dig) no GTIN-13 correspondente? NAO - o DV do DUN-14 e
// proprio. Aqui so normalizamos: se vier 14 dig, mantem 14 (o banco tem o
// dun14_dv_valido); se vier 8/13, mantem.
function normalizaGtin(v: string | null): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, "");
  if (/^[0-9]{8}$/.test(d) || /^[0-9]{13}$/.test(d) || /^[0-9]{14}$/.test(d)) return d;
  return null;
}

// ---------------------------------------------------------------- parse ---
// funcao PURA (sem rede) - exportada pra ser testada com fixture HTML offline
// (o E2E nao deve depender da rede do Reval, que pode cair/mudar).
export function parsePaginaReval(html: string, urlOrigem: string): ProdutoFornecedor {
  const tab = extrairTabela(html);
  const get = (...chaves: string[]) => {
    for (const c of chaves) {
      const v = tab.get(chaveNormal(c));
      if (v) return v;
    }
    return null;
  };

  const embalagem = get("Embalagem", "Embalagem de Venda");
  const qtdEmb = numBr(get("Qtd. Embalagem")) ?? qtdDeEmbalagem(embalagem);
  const pesoEmb = numBr(get("Peso (kg)", "Peso Embalagem (kg)", "Peso"));

  const codigo = get("Código", "Codigo", "Código do Produto") ?? extrairCodigoDaUrl(urlOrigem);

  return {
    codigo,
    refFabricante: get("Ref.", "Ref. Fabricante", "Referência", "Referencia"),
    nome: extrairTitulo(html),
    categoria: extrairBreadcrumb(html),
    fornecedor: get("Fornecedor", "Fabricante"),
    fabricante: get("Fabricante", "Fornecedor"),
    descricao: extrairDetalhes(html),
    observacoes: extrairDetalhes(html),
    fotoUrl: extrairFoto(html, codigo),

    ncm: normalizaDigitos(get("NCM"), 8),
    cest: normalizaDigitos(get("CEST"), 7),
    origem: origemCodigo(get("Origem")),
    gtinUnitario: normalizaGtin(get("Código de Barras Unitário", "Codigo de Barras Unitario", "Código de Barras")),
    gtinEmbalagem: normalizaGtin(get("Código de Barras Embalagem", "Cód. Barras Embalagem", "Código de Barras")),
    gtinMaster: normalizaGtin(get("Código de Barras Master", "Cod. Barras Master", "GTIN Master")),

    embalagem,
    qtdEmbalagem: qtdEmb,
    qtdMaster: numBr(get("Embalagem Master", "Qtd. Master")),
    pesoEmbalagemKg: pesoEmb,
    embComprimentoCm: numBr(get("Comp. Emb. (cm)", "Comprimento Embalagem (cm)")),
    embAlturaCm: numBr(get("Alt. Emb. (cm)", "Altura Embalagem (cm)")),
    embLarguraCm: numBr(get("Larg. Emb. (cm)", "Largura Embalagem (cm)")),
    pesoMasterKg: numBr(get("Peso Master (kg)", "Peso Master")),
    masterComprimentoCm: numBr(get("Comp. Master (cm)", "Comprimento Master (cm)")),
    masterAlturaCm: numBr(get("Alt. Master (cm)", "Altura Master (cm)")),
    masterLarguraCm: numBr(get("Larg. Master (cm)", "Largura Master (cm)")),

    // derivado: peso UNITARIO = peso embalagem / qtd por embalagem
    pesoUnitarioKg:
      pesoEmb && qtdEmb && qtdEmb > 0
        ? Math.round((pesoEmb / qtdEmb) * 1000) / 1000
        : null,
  };
}

function normalizaDigitos(v: string | null, tamanho: number): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, "");
  return d.length === tamanho ? d : null;
}

// ".../produto/114148" -> "114148" (fallback quando a tabela nao traz o codigo)
function extrairCodigoDaUrl(url: string): string | null {
  const m = url.match(/(\d{4,10})\/?$/);
  return m?.[1] ?? null;
}

// ------------------------------------------------------------- fetch ------
// busca a pagina no servidor (sem CORS) e devolve o objeto parseado.
// erro = null quando deu certo; a mensagem e amigavel pro form.
export async function importarProdutoReval(
  url: string
): Promise<{ ok: true; produto: ProdutoFornecedor } | { ok: false; erro: string }> {
  if (!ehLinkReval(url)) {
    return { ok: false, erro: "Link inválido: cole um endereço do Reval (https://...reval.net/...)." };
  }

  // cada salto de redirect tambem precisa ser do Reval e nao apontar pra
  // rede interna (ver buscarSeguindoRedirectsSeguros)
  const busca = await buscarSeguindoRedirectsSeguros(
    url.trim(),
    async (u) => {
      if (!ehLinkReval(u)) return { ok: false, erro: "Destino fora do Reval." };
      return urlSeguraParaBusca(u);
    },
    {
      headers: {
        // UA de browser - site deles bloqueia UA de bot/undici
        "User-Agent": UA_NAVEGADOR,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      timeoutMs: TIMEOUT_MS,
    }
  );
  if (!busca.ok) {
    return { ok: false, erro: busca.erro };
  }
  const resp = busca.resp;

  if (!resp.ok) {
    return { ok: false, erro: `O site do Reval respondeu ${resp.status} para este link.` };
  }

  const html = (await resp.text()).slice(0, MAX_HTML);
  const produto = parsePaginaReval(html, url);

  // pelo menos o nome ou o codigo precisa vir - se nao, o link nao e de
  // produto (e de busca/home) e a gente avisa em vez de gravar lixo.
  if (!produto.nome && !produto.codigo) {
    return { ok: false, erro: "Não encontrei dados de produto nesta página (confira se é o link direto do item)." };
  }

  return { ok: true, produto };
}

// ------------------------------------------------------- SSRF guard -------
// Bloco 09/11/2026: "Busca web" deixou de ser so Reval - aceita qualquer
// link https. Antes de buscar, resolve o host e bloqueia IP privado/
// loopback/link-local (nao da pra usar isso pra sondar rede interna ou
// metadata da nuvem). Ver nota de seguranca no topo do arquivo.
function ipEhPrivada(ip: string): boolean {
  if (isIP(ip) === 4) {
    const partes = ip.split(".").map(Number);
    const [a, b] = partes;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local (inclui metadata 169.254.169.254)
    if (a === 0) return true; // "esta rede"
    if (a >= 224) return true; // multicast/reservado
    return false;
  }
  if (isIP(ip) === 6) {
    const low = ip.toLowerCase();
    if (low === "::1") return true; // loopback
    if (low.startsWith("fe8") || low.startsWith("fe9") || low.startsWith("fea") || low.startsWith("feb")) return true; // link-local fe80::/10
    if (low.startsWith("fc") || low.startsWith("fd")) return true; // unique local fc00::/7
    if (low.startsWith("::ffff:")) {
      const v4 = low.split(":").pop() ?? "";
      if (v4.includes(".")) return ipEhPrivada(v4);
    }
    return false;
  }
  return true; // formato de IP desconhecido -> trata como inseguro
}

export async function urlSeguraParaBusca(
  urlStr: string
): Promise<{ ok: true } | { ok: false; erro: string }> {
  let u: URL;
  try {
    u = new URL(urlStr.trim());
  } catch {
    return { ok: false, erro: "Link inválido." };
  }
  if (u.protocol !== "https:") return { ok: false, erro: "Cole um link https://." };
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, erro: "Esse endereço não é permitido." };
  }
  if (isIP(host)) {
    if (ipEhPrivada(host)) return { ok: false, erro: "Esse endereço aponta pra rede interna — não permitido." };
    return { ok: true };
  }
  let enderecos: { address: string }[];
  try {
    enderecos = await lookup(host, { all: true });
  } catch {
    return { ok: false, erro: "Não consegui resolver esse endereço." };
  }
  if (enderecos.length === 0 || enderecos.some((e) => ipEhPrivada(e.address))) {
    return { ok: false, erro: "Esse endereço aponta pra rede interna — não permitido." };
  }
  return { ok: true };
}

// ----------------------------------------- redirecionamento seguro --------
// 18/12/2026: antes o fetch usava redirect: "follow" - o host do 1o link era
// conferido, mas um 301/302 podia levar pra 169.254.169.254, localhost ou
// rede interna sem checagem nenhuma (brecha de SSRF). Agora o redirect e
// manual: cada salto (Location) passa pelo mesmo `validar` do link original,
// com limite de saltos. `validar` recebe a URL absoluta do salto.
export const MAX_REDIRECTS = 5;

export async function buscarSeguindoRedirectsSeguros(
  urlInicial: string,
  validar: (url: string) => Promise<{ ok: true } | { ok: false; erro: string }>,
  init: { headers: Record<string, string>; timeoutMs: number }
): Promise<{ ok: true; resp: Response; urlFinal: string } | { ok: false; erro: string }> {
  let atual = urlInicial;
  // um unico prazo pra cadeia toda (e nao 12 s por salto)
  const signal = AbortSignal.timeout(init.timeoutMs);
  for (let salto = 0; salto <= MAX_REDIRECTS; salto++) {
    const check = await validar(atual);
    if (!check.ok) {
      return {
        ok: false,
        erro: salto === 0 ? check.erro : `O link redireciona para um endereço não permitido. ${check.erro}`,
      };
    }
    let resp: Response;
    try {
      resp = await fetch(atual, { headers: init.headers, redirect: "manual", signal });
    } catch {
      return { ok: false, erro: "Não consegui acessar esse link (rede ou site fora do ar)." };
    }
    if (resp.status < 300 || resp.status >= 400) {
      return { ok: true, resp, urlFinal: atual };
    }
    const location = resp.headers.get("location");
    if (!location) return { ok: true, resp, urlFinal: atual }; // 3xx sem destino: devolve como esta
    try {
      atual = new URL(location, atual).toString();
    } catch {
      return { ok: false, erro: "O link redireciona para um endereço inválido." };
    }
    // descarta o corpo do 3xx antes do proximo salto
    try {
      await resp.body?.cancel();
    } catch {
      // ignora: so liberando a conexao
    }
  }
  return { ok: false, erro: `O link redireciona mais de ${MAX_REDIRECTS} vezes — não permitido.` };
}

// ------------------------------------------------- parser generico --------
// Open Graph + JSON-LD (schema.org/Product) - cobre a maioria dos sites com
// pagina de produto padrao (inclusive provavelmente Mercado Livre). Amazon e
// Shopee tem bloqueio anti-bot forte: o fetch simples de servidor pode vir
// vazio ou com pagina de "verificacao" - nesse caso o parser so nao acha nada
// e a action devolve aviso (nao e bug nosso, e bloqueio deles).
function extrairJsonLd(html: string): Record<string, unknown>[] {
  const blocos: Record<string, unknown>[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const itens = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of itens) {
        if (item && typeof item === "object") {
          const graph = (item as Record<string, unknown>)["@graph"];
          if (Array.isArray(graph)) blocos.push(...(graph as Record<string, unknown>[]));
          else blocos.push(item as Record<string, unknown>);
        }
      }
    } catch {
      // bloco de JSON-LD invalido - ignora, nao quebra o resto do parse
    }
  }
  return blocos;
}

function achaProdutoJsonLd(blocos: Record<string, unknown>[]): Record<string, unknown> | null {
  for (const b of blocos) {
    const tipo = b["@type"];
    const tipos = Array.isArray(tipo) ? tipo : [tipo];
    if (tipos.includes("Product")) return b;
  }
  return null;
}

function extrairMeta(html: string, prop: string): string | null {
  const p1 = new RegExp(`<meta[^>]*(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i");
  const p2 = new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i");
  const m = html.match(p1) ?? html.match(p2);
  return textoLimpo(m?.[1] ?? null);
}

function extrairTituloGenerico(html: string): string | null {
  return extrairMeta(html, "og:title") ?? textoLimpo(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? null);
}

function imagemDeJsonLd(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return imagemDeJsonLd(v[0]);
  if (typeof v === "object" && typeof (v as { url?: unknown }).url === "string") {
    return (v as { url: string }).url;
  }
  return null;
}

function gtinDeJsonLd(p: Record<string, unknown>): string | null {
  for (const campo of ["gtin13", "gtin", "gtin14", "gtin8", "gtin12"]) {
    const v = p[campo];
    if (typeof v === "string" || typeof v === "number") {
      const n = normalizaGtin(String(v));
      if (n) return n;
    }
  }
  return null;
}

export function parsePaginaGenerica(html: string, urlOrigem: string): ProdutoFornecedor {
  const blocos = extrairJsonLd(html);
  const produto = achaProdutoJsonLd(blocos);

  const ofertas = produto ? (Array.isArray(produto.offers) ? produto.offers[0] : produto.offers) : null;
  void ofertas; // preco restrito/variavel - nao preenchemos preco por link generico, so fiscal/identificacao

  const nomeJsonLd = produto && typeof produto.name === "string" ? produto.name : null;
  const descJsonLd = produto && typeof produto.description === "string" ? produto.description : null;
  const marcaJsonLd =
    produto && typeof produto.brand === "string"
      ? produto.brand
      : (produto?.brand as { name?: string } | undefined)?.name ?? null;

  const nome = textoLimpo(nomeJsonLd) ?? extrairTituloGenerico(html);
  const descricao = textoLimpo(descJsonLd) ?? extrairMeta(html, "og:description");
  const fotoUrl = imagemDeJsonLd(produto?.image) ?? extrairMeta(html, "og:image");
  const marca = textoLimpo(marcaJsonLd);
  const fornecedorMeta = extrairMeta(html, "og:site_name");
  const skuJsonLd = produto && (typeof produto.sku === "string" || typeof produto.sku === "number") ? String(produto.sku) : null;
  const mpnJsonLd = produto && (typeof produto.mpn === "string" || typeof produto.mpn === "number") ? String(produto.mpn) : null;
  const categoriaJsonLd = produto && typeof produto.category === "string" ? produto.category : null;

  return {
    codigo: textoLimpo(skuJsonLd ?? mpnJsonLd) ?? extrairCodigoDaUrl(urlOrigem),
    refFabricante: textoLimpo(mpnJsonLd),
    nome,
    categoria: textoLimpo(categoriaJsonLd),
    fornecedor: marca ?? fornecedorMeta,
    fabricante: marca,
    descricao,
    observacoes: descricao,
    fotoUrl: fotoUrl ? fotoUrl.replace(/^http:\/\//i, "https://") : null,

    ncm: null,
    cest: null,
    origem: null,
    gtinUnitario: produto ? gtinDeJsonLd(produto) : null,
    gtinEmbalagem: null,
    gtinMaster: null,

    embalagem: null,
    qtdEmbalagem: null,
    qtdMaster: null,
    pesoEmbalagemKg: null,
    embComprimentoCm: null,
    embAlturaCm: null,
    embLarguraCm: null,
    pesoMasterKg: null,
    masterComprimentoCm: null,
    masterAlturaCm: null,
    masterLarguraCm: null,
    pesoUnitarioKg: null,
  };
}

// ------------------------------------------------- dispatcher "Busca web" -
// Ponto de entrada unico pro form: resolve seguranca (SSRF), busca a pagina
// e escolhe o parser certo (Reval especifico x generico). O Reval continua
// trazendo mais campos (fiscal, embalagem, master) porque a pagina dele tem
// essa estrutura fixa; qualquer outro link traz o que o Open Graph/JSON-LD
// do site oferecer - normalmente nome, foto, descricao, e GTIN quando o site
// publica.
export async function importarProdutoPorLink(
  url: string
): Promise<{ ok: true; produto: ProdutoFornecedor; fonte: string } | { ok: false; erro: string }> {
  const trimmed = url.trim();
  // o 1o salto e cada redirect passam pelo mesmo guard de SSRF
  const busca = await buscarSeguindoRedirectsSeguros(trimmed, urlSeguraParaBusca, {
    headers: {
      "User-Agent": UA_NAVEGADOR,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "pt-BR,pt;q=0.9",
    },
    timeoutMs: TIMEOUT_MS,
  });
  if (!busca.ok) return { ok: false, erro: busca.erro };
  const resp = busca.resp;
  if (!resp.ok) {
    return { ok: false, erro: `O site respondeu ${resp.status} para este link.` };
  }
  const html = (await resp.text()).slice(0, MAX_HTML);

  if (ehLinkReval(trimmed)) {
    const produto = parsePaginaReval(html, trimmed);
    if (!produto.nome && !produto.codigo) {
      return { ok: false, erro: "Não encontrei dados de produto nesta página (confira se é o link direto do item)." };
    }
    return { ok: true, produto, fonte: "Reval" };
  }

  const produto = parsePaginaGenerica(html, trimmed);
  if (!produto.nome) {
    return {
      ok: false,
      erro:
        "Não encontrei dados de produto nesta página — esse site pode bloquear leitura automática " +
        "(comum em Amazon/Shopee) ou a página não segue um formato padrão de produto. Preencha à mão.",
    };
  }
  let fonte = "site";
  try {
    fonte = new URL(trimmed).hostname;
  } catch {
    // trimmed ja validado acima, nao deveria cair aqui
  }
  return { ok: true, produto, fonte };
}
