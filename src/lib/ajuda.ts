// Perguntas da Central de ajuda (23/12/2026), em frases curtas (VLibras).
// 24/12/2026: saiu de src/app/ajuda/page.tsx para a pagina /contato mostrar as
// perguntas do assunto escolhido antes do envio. Trocas: ate a area do cliente
// ganhar o pedido de troca, o caminho e o WhatsApp.

export const WHATSAPP = "https://wa.me/5519993631145";

export type Pergunta = { p: string; r: string[] };
export type Grupo = { id: string; titulo: string; itens: Pergunta[] };

export const GRUPOS_AJUDA: Grupo[] = [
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
