import type { Metadata } from "next";
import Link from "next/link";
import { AbasLaterais, type Aba } from "@/components/institucional/AbasLaterais";
import { PaginaHero } from "@/components/institucional/PaginaHero";
import { GRUPOS_AJUDA as GRUPOS, WHATSAPP } from "@/lib/ajuda";

// Central de ajuda (23/12/2026). Perguntas por grupo, em frases curtas (VLibras).
// Trocas: ate a area do cliente ganhar o pedido de troca, o caminho e o WhatsApp.
export const metadata: Metadata = {
  title: "Central de ajuda — Nuvem de Papel",
  description: "Dúvidas sobre produtos, pedidos, pagamento, entrega, frete, trocas e devoluções na Nuvem de Papel.",
};

// 24/12/2026: video de fundo e menu lateral; o assunto escolhido abre no centro.
// Assunto novo: so acrescentar um grupo em src/lib/ajuda.ts (a pagina /contato usa a mesma lista).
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
