import type { Metadata } from "next";
import Link from "next/link";
import { AbasLaterais, type Aba } from "@/components/institucional/AbasLaterais";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Central de ajuda (23/12/2026). Perguntas por grupo, em frases curtas (VLibras).
// Trocas: ate a area do cliente ganhar o pedido de troca, o caminho e o WhatsApp.
export const metadata: Metadata = {
  title: "Central de ajuda — Nuvem de Papel",
  description: "Dúvidas sobre produtos, pedidos, pagamento, entrega, frete, trocas e devoluções na Nuvem de Papel.",
};

const WHATSAPP = "https://wa.me/5519993631145";

type Pergunta = { p: string; r: string[] };
type Grupo = { id: string; titulo: string; itens: Pergunta[] };

const GRUPOS: Grupo[] = [
  {
    id: "produtos",
    titulo: "Produtos",
    itens: [
      { p: "Como sei se o produto tem em estoque?", r: ["A loja mostra só os produtos disponíveis.", "Se o produto está na página, ele pode ser comprado."] },
      { p: "Onde vejo as cores, as medidas e os detalhes?", r: ["Clique no produto.", "A página do produto mostra as fotos, a descrição e as opções de cor."] },
      { p: "Vocês vendem para empresas e revendedores?", r: ["Sim. Empresas compram pelo Corporativo, com condições próprias."] },
    ],
  },
  {
    id: "pagamento",
    titulo: "Pedidos e pagamento",
    itens: [
      { p: "Quais são as formas de pagamento?", r: ["Pix ou cartão de crédito.", "O boleto é só para empresas cadastradas no Corporativo."] },
      { p: "Como acompanho o meu pedido?", r: ["Entre na sua conta e clique em Pedidos.", "Lá aparecem a situação e o rastreio de cada pedido."] },
    ],
  },
  {
    id: "entrega",
    titulo: "Entrega e frete",
    itens: [
      { p: "Como é calculado o frete?", r: ["O frete aparece no checkout, depois que você informa o CEP.", "Você escolhe entre as opções de Correios e transportadora."] },
      { p: "Posso retirar na loja?", r: ["Sim, sem custo.", "Escolha Retirar na loja no checkout."] },
    ],
  },
  {
    id: "trocas",
    titulo: "Trocas e devoluções",
    itens: [
      { p: "Me arrependi da compra. O que faço?", r: ["Você tem até 7 dias depois de receber o pedido para desistir.", "O produto precisa estar sem uso e na embalagem."] },
      { p: "O produto chegou com defeito ou errado.", r: ["Avise a loja assim que perceber.", "Mande o número do pedido e uma foto do produto."] },
      { p: "Como peço a troca ou a devolução?", r: ["Fale com a loja pelo WhatsApp, com o número do pedido.", "Em breve, o pedido de troca também vai ficar na sua Área do cliente."] },
    ],
  },
];

// 24/12/2026: video de fundo e menu lateral; o assunto escolhido abre no centro.
// Assunto novo: so acrescentar um grupo em GRUPOS.
export default function AjudaPage() {
  const abas: Aba[] = [
    ...GRUPOS.map((g) => ({
      id: g.id,
      rotulo: g.titulo,
      conteudo: (
        <>
          <h2>{g.titulo}</h2>
          {g.itens.map((it, i) => (
            <details key={it.p} className="ajuda-item" open={i === 0}>
              <summary>{it.p}</summary>
              {it.r.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </details>
          ))}
        </>
      ),
    })),
    {
      id: "contato",
      rotulo: "Não achou a resposta?",
      conteudo: (
        <>
          <h2>Não achou a resposta?</h2>
          <p>
            <a href={WHATSAPP} target="_blank" rel="noopener noreferrer">
              Falar com a loja pelo WhatsApp
            </a>
          </p>
          <p>O atendimento funciona de segunda a sábado, das 8 horas às 18 horas e 30 minutos.</p>
          <p>
            <Link href="/como-navegar">Como navegar no site</Link>
          </p>
        </>
      ),
    },
  ];
  return (
    <PaginaHero
      video="ajuda"
      className="guia-abas"
      titulo="Central de ajuda"
      chamada="Escolha um assunto no menu e clique na pergunta para ver a resposta."
    >
      <AbasLaterais titulo="Assuntos da ajuda" abas={abas} centro />
    </PaginaHero>
  );
}
