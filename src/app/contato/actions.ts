"use server";

import { enviarFormulario } from "@/lib/formulario-envio";
import {
  ASSUNTOS,
  CAMPO_ARMADILHA,
  ENTIDADE_CONTATO,
  ehEmail,
  limpar,
  montarHtml,
  pareceRobo,
  telefoneValido,
  type ResultadoForm,
} from "@/lib/formulario-site";

// Formulario de Contato (24/12/2026): vira e-mail para a caixa da loja, com
// Reply-To da pessoa (o Responder da Caixa de e-mails vai direto para ela).
export async function enviarContato(form: FormData): Promise<ResultadoForm> {
  if (pareceRobo(limpar(form.get(CAMPO_ARMADILHA), 200), Number(form.get("inicio")))) {
    // robo: responde como se tivesse dado certo e nao envia nada
    return { ok: true };
  }
  const nome = limpar(form.get("nome"), 120);
  const email = limpar(form.get("email"), 200).toLowerCase();
  const telefone = limpar(form.get("telefone"), 30);
  const assunto = ASSUNTOS.find((a) => a.id === limpar(form.get("assunto"), 40));
  const pedido = limpar(form.get("pedido"), 40);
  const mensagem = limpar(form.get("mensagem"), 4000);

  if (nome.length < 3) return { ok: false, erro: "Informe o seu nome." };
  if (!ehEmail(email)) return { ok: false, erro: "Informe um e-mail válido." };
  if (telefone && !telefoneValido(telefone)) return { ok: false, erro: "Telefone inválido. Use o DDD, por exemplo (19) 99999-9999." };
  if (!assunto) return { ok: false, erro: "Escolha o assunto." };
  if (mensagem.length < 10) return { ok: false, erro: "Escreva a sua mensagem (pelo menos 10 letras)." };

  const html = montarHtml(
    `Contato pelo site: ${assunto.rotulo}`,
    [
      ["Nome", nome],
      ["E-mail", email],
      ["Telefone", telefone],
      ["Assunto", assunto.rotulo],
      ["Nº do pedido", assunto.pedePedido ? pedido : ""],
      ["Mensagem", mensagem],
    ],
    "Mensagem enviada pelo formulário de contato do site. Clique em Responder para falar com a pessoa."
  );
  return enviarFormulario({
    entidade: ENTIDADE_CONTATO,
    assunto: `[Contato do site] ${assunto.rotulo} — ${nome}`,
    html,
    replyTo: email,
  });
}
