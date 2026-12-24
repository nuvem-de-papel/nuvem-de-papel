import type { Metadata } from "next";
import Link from "next/link";

// Sobre nos (23/12/2026). Textos dos destaques "Quem somos" e "Nossa missao"
// do Instagram @nuvemdepapel_papelaria10, enviados pelo Joaquim.
export const metadata: Metadata = {
  title: "Sobre nós — Nuvem de Papel",
  description: "A Nuvem de Papel é uma papelaria criativa de Piracicaba (SP). Conheça quem somos e a nossa missão.",
};

export default function SobrePage() {
  return (
    <main className="guia-navegar">
      <h1>Sobre a Nuvem de Papel</h1>
      <p>
        <strong>Organização e Criatividade que transforma a rotina.</strong>
      </p>

      <h2>Quem somos</h2>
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
        Mais do que uma papelaria, somos um espaço de afeto, imaginação e cuidado com cada cliente. Bem-vindo(a) à Nuvem
        de Papel. Onde a criatividade voa alto!
      </p>

      <h2>Nossa missão</h2>
      <p>
        Encantar e inspirar pessoas por meio da papelaria, oferecendo produtos que despertam criatividade, organização e
        afeto. Queremos transformar o dia a dia com itens que unem beleza, funcionalidade e carinho, criando experiências
        memoráveis para nossos clientes.
      </p>

      <h2>Onde estamos</h2>
      <p>Travessa Adelino Berto, 26 – Vila Rezende – Piracicaba - SP – CEP 13405-363.</p>
      <p>Entregamos para todo o Brasil.</p>

      <h2>Siga a Nuvem de Papel</h2>
      <p>
        <a href="https://www.instagram.com/nuvemdepapel_papelaria10/" target="_blank" rel="noopener noreferrer">
          Instagram @nuvemdepapel_papelaria10
        </a>
      </p>
      <p>
        <a href="https://www.facebook.com/profile.php?id=61596818886747" target="_blank" rel="noopener noreferrer">
          Facebook Nuvem de Papel Papelaria
        </a>
      </p>
      <p>
        <Link href="/produtos">Conhecer os produtos</Link>
      </p>
    </main>
  );
}
