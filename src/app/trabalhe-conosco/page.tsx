import type { Metadata } from "next";
import { FormTrabalhe } from "@/components/institucional/FormTrabalhe";
import { PaginaHero } from "@/components/institucional/PaginaHero";

// Trabalhe conosco (24/12/2026): candidatura com curriculo anexado, enviada por
// e-mail para a caixa da loja. Antes era so um texto no rodape.
export const metadata: Metadata = {
  title: "Trabalhe conosco — Nuvem de Papel",
  description: "Quer trabalhar na Nuvem de Papel? Envie o seu currículo pelo site.",
};

export default function TrabalheConoscoPage() {
  return (
    <PaginaHero
      video="sobre"
      className="form-pagina"
      titulo="Trabalhe conosco"
      chamada="Gosta de papelaria, criatividade e organização? Envie o seu currículo."
    >
      <div className="form-pagina-grade">
        <section className="form-pagina-cartao" aria-labelledby="trabalhe-form">
          <h2 id="trabalhe-form">Envie o seu currículo</h2>
          <FormTrabalhe />
        </section>
        <aside className="form-pagina-cartao form-pagina-lado" aria-labelledby="trabalhe-como">
          <h2 id="trabalhe-como">Como funciona</h2>
          <ol>
            <li>Preencha os dados e anexe o currículo.</li>
            <li>A equipe lê cada currículo.</li>
            <li>Se o seu perfil combinar com uma vaga, entramos em contato.</li>
          </ol>
          <p>O currículo fica guardado por até 12 meses e só é usado para processos seletivos.</p>
        </aside>
      </div>
    </PaginaHero>
  );
}
