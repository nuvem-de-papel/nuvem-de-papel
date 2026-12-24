import type { Metadata } from "next";
import Link from "next/link";
import { FormContato } from "@/components/institucional/FormContato";
import { PaginaHero } from "@/components/institucional/PaginaHero";
import { GRUPOS_AJUDA, WHATSAPP } from "@/lib/ajuda";

// Contato (24/12/2026): formulario que vira e-mail para a caixa da loja
// (contato@, Caixa de e-mails do portal). Pedido do Joaquim: o rodape so tinha
// o texto "Contato", sem como mandar mensagem.
export const metadata: Metadata = {
  title: "Contato — Nuvem de Papel",
  description: "Fale com a Nuvem de Papel: dúvidas, sugestões, pedidos, trocas e compras para empresas.",
};

export default function ContatoPage() {
  return (
    <PaginaHero
      video="ajuda"
      className="form-pagina"
      titulo="Fale com a Nuvem de Papel"
      chamada="Mande a sua dúvida, sugestão ou pedido. A equipe responde no seu e-mail."
    >
      <div className="form-pagina-grade">
        <section className="form-pagina-cartao" aria-labelledby="contato-form">
          <h2 id="contato-form">Envie uma mensagem</h2>
          <FormContato grupos={GRUPOS_AJUDA} />
        </section>
        <aside className="form-pagina-cartao form-pagina-lado" aria-labelledby="contato-outros">
          <h2 id="contato-outros">Outros jeitos de falar com a loja</h2>
          <p>
            <a className="form-pagina-whats" href={WHATSAPP} target="_blank" rel="noopener noreferrer">
              Falar pelo WhatsApp
            </a>
          </p>
          <p>
            E-mail: <a href="mailto:contato@nuvemdepapel.com.br">contato@nuvemdepapel.com.br</a>
          </p>
          <p>Atendimento de segunda a sábado, das 8 horas às 18 horas e 30 minutos.</p>
          <p>
            <Link href="/ajuda">Central de ajuda</Link>
          </p>
          <p>
            <Link href="/trabalhe-conosco">Quer trabalhar com a gente?</Link>
          </p>
        </aside>
      </div>
    </PaginaHero>
  );
}
