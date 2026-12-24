import type { Metadata } from "next";
import Link from "next/link";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Sobre nos (23/12/2026). Textos dos destaques "Quem somos" e "Nossa missao"
// do Instagram @nuvemdepapel_papelaria10, enviados pelo Joaquim.
// 24/12/2026: video de fundo, blocos lado a lado, cada titulo numa cor e redes com icone;
// card "Siga" removido e os 3 botoes foram para "Onde estamos"
// (previa em docs/prototipos/20261224-paginas-hero, aprovada pelo Joaquim).
export const metadata: Metadata = {
  title: "Sobre nós — Nuvem de Papel",
  description: "A Nuvem de Papel é uma papelaria criativa de Piracicaba (SP). Conheça quem somos e a nossa missão.",
};

function IconeInstagram() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4ZM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4ZM12 2c-2.7 0-3 0-4.1.1C4.3 2.3 2.3 4.3 2.1 7.9 2 9 2 9.3 2 12s0 3 .1 4.1c.2 3.6 2.2 5.6 5.8 5.8 1.1.1 1.4.1 4.1.1s3 0 4.1-.1c3.6-.2 5.6-2.2 5.8-5.8.1-1.1.1-1.4.1-4.1s0-3-.1-4.1c-.2-3.6-2.2-5.6-5.8-5.8C15 2 14.7 2 12 2Zm0 1.8c2.7 0 3 0 4 .1 2.7.1 4 1.4 4.1 4.1.1 1 .1 1.3.1 4s0 3-.1 4c-.1 2.7-1.4 4-4.1 4.1-1 .1-1.3.1-4 .1s-3 0-4-.1c-2.7-.1-4-1.4-4.1-4.1-.1-1-.1-1.3-.1-4s0-3 .1-4C3.9 5.3 5.3 4 8 3.9c1-.1 1.3-.1 4-.1Z" />
    </svg>
  );
}
function IconeFacebook() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.5c0-.9.3-1.6 1.6-1.6h1.7V4.1c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.4H7.3v3.2h2.8V22h3.4Z" />
    </svg>
  );
}
function IconeSacola() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 7V6a5 5 0 0 1 10 0v1h3l-1 14H5L4 7h3Zm2 0h6V6a3 3 0 0 0-6 0v1Zm-2.9 2 .8 10h10.2l.8-10H6.1Z" />
    </svg>
  );
}

export default function SobrePage() {
  return (
    <PaginaHero
      video="sobre"
      className="sobre"
      titulo="Sobre a Nuvem de Papel"
      chamada="Organização e Criatividade que transforma a rotina."
    >
      <div className="sobre-grade">
        <section className="sobre-bloco sobre-quem" aria-labelledby="sobre-quem">
          <h2 id="sobre-quem">Quem somos</h2>
          <p>
            A Nuvem de Papel nasceu para encantar. Somos uma papelaria que acredita na magia dos detalhes, no brilho da
            criatividade e no poder que um simples papel, lápis ou adesivo tem de transformar ideias em realidade.
          </p>
          <p>
            Aqui, cada produto é escolhido com carinho para inspirar sonhos, despertar sorrisos e tornar o cotidiano mais
            leve e colorido. Seja para estudar, planejar, criar ou presentear, temos tudo para deixar seus momentos mais
            especiais.
          </p>
          <p>
            Mais do que uma papelaria, somos um espaço de afeto, imaginação e cuidado com cada cliente. Bem-vindo(a) à
            Nuvem de Papel. Onde a criatividade voa alto!
          </p>
        </section>

        <section className="sobre-bloco sobre-missao" aria-labelledby="sobre-missao">
          <h2 id="sobre-missao">Nossa missão</h2>
          <p>
            Encantar e inspirar pessoas por meio da papelaria, oferecendo produtos que despertam criatividade, organização
            e afeto.
          </p>
          <p>
            Queremos transformar o dia a dia com itens que unem beleza, funcionalidade e carinho, criando experiências
            memoráveis para nossos clientes.
          </p>
        </section>

        <section className="sobre-bloco sobre-onde" aria-labelledby="sobre-onde">
          <h2 id="sobre-onde">Onde estamos</h2>
          <p>Travessa Adelino Berto, 26 – Vila Rezende – Piracicaba - SP – CEP 13405-363.</p>
          <p>Entregamos para todo o Brasil.</p>
          {/* 24/12/2026: botoes das redes dentro deste card, empilhados no fim (pedido do Joaquim) */}
          <nav className="sobre-redes" aria-label="Redes sociais e loja">
            <a
              className="sobre-rede sobre-rede-insta"
              href="https://www.instagram.com/nuvemdepapel_papelaria10/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram @nuvemdepapel_papelaria10 (abre em nova aba)"
            >
              <IconeInstagram />
              Instagram
            </a>
            <a
              className="sobre-rede sobre-rede-face"
              href="https://www.facebook.com/profile.php?id=61596818886747"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Facebook Nuvem de Papel Papelaria (abre em nova aba)"
            >
              <IconeFacebook />
              Facebook
            </a>
            <Link className="sobre-rede sobre-rede-loja" href="/produtos">
              <IconeSacola />
              Conhecer os produtos
            </Link>
          </nav>
        </section>
      </div>
    </PaginaHero>
  );
}
