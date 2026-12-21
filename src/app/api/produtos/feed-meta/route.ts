import { NextRequest, NextResponse } from "next/server";
import { getItensFeedCatalogo } from "@/lib/products";

// Feed do catalogo do Meta (21/12/2026): o Gerenciador de Comercio le este CSV
// em horario agendado e o catalogo vai para a loja do WhatsApp Business.
// Um item por modelo (grade junta pelo item_group_id), so preco de varejo
// (atacado e corporativo nunca saem aqui). So vai produto ativo e com saldo
// (regra do Joaquim, 21/12/2026: inativo ou com estoque zero nao aparece).
// Tambem fica de fora o que o Meta recusaria: item sem preco ou sem foto.
// Leitura publica: os mesmos dados da vitrine.
export const dynamic = "force-dynamic";

const COLUNAS = [
  "id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "link",
  "image_link",
  "brand",
  "item_group_id",
] as const;

const MARCA = "Nuvem de Papel";

function celula(valor: string) {
  const limpo = valor.replace(/\s+/g, " ").trim();
  return `"${limpo.replace(/"/g, '""')}"`;
}

function absoluta(url: string, origem: string) {
  if (/^https?:\/\//i.test(url)) return url;
  return `${origem}${url.startsWith("/") ? "" : "/"}${url}`;
}

export async function GET(req: NextRequest) {
  const origem = req.nextUrl.origin;
  const itens = await getItensFeedCatalogo();

  // Principal de grade (tem modelos apontando para ele) tambem leva o item_group_id.
  const paisComModelos = new Set(itens.map((p) => p.grupoPai).filter((g): g is string => !!g));

  const linhas: string[] = [COLUNAS.join(",")];
  let ignorados = 0;
  for (const p of itens) {
    if (!(p.price > 0) || !p.fotoUrl || !((p.estoque ?? 0) > 0)) {
      ignorados++;
      continue;
    }
    const ehModelo = !!p.grupoPai && p.grupoPai !== p.sku;
    const grupo = ehModelo ? p.grupoPai! : paisComModelos.has(p.sku) ? p.sku : "";
    const caminho = ehModelo
      ? `/produtos/${encodeURIComponent(p.grupoPai!)}?v=${encodeURIComponent(p.sku)}`
      : `/produtos/${encodeURIComponent(p.sku)}`;
    const titulo = p.cor && !p.name.toLowerCase().includes(p.cor.toLowerCase()) ? `${p.name} - ${p.cor}` : p.name;
    const valores: Record<(typeof COLUNAS)[number], string> = {
      id: p.sku,
      title: titulo.slice(0, 200),
      description: (p.description?.trim() || titulo).slice(0, 9999),
      availability: "in stock",
      condition: "new",
      price: `${p.price.toFixed(2)} BRL`,
      link: `${origem}${caminho}`,
      image_link: absoluta(p.fotoUrl, origem),
      brand: MARCA,
      item_group_id: grupo,
    };
    linhas.push(COLUNAS.map((c) => celula(valores[c])).join(","));
  }

  return new NextResponse(linhas.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600",
      "X-Itens-Feed": String(linhas.length - 1),
      "X-Itens-Ignorados": String(ignorados),
    },
  });
}
