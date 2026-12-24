"use server";

import { enviarFormulario } from "@/lib/formulario-envio";
import {
  AREAS,
  CAMPO_ARMADILHA,
  ENTIDADE_TRABALHE,
  MAX_CURRICULO,
  ehEmail,
  limpar,
  montarHtml,
  nomeCurriculo,
  pareceRobo,
  telefoneValido,
  tipoCurriculo,
  type ResultadoForm,
} from "@/lib/formulario-site";

// Trabalhe conosco (24/12/2026): candidatura com curriculo anexado (PDF ou
// Word, ate 3 MB), enviada por e-mail para a caixa da loja com Reply-To da
// pessoa. O aceite de uso dos dados (LGPD) e obrigatorio.
export async function enviarCandidatura(form: FormData): Promise<ResultadoForm> {
  if (pareceRobo(limpar(form.get(CAMPO_ARMADILHA), 200), Number(form.get("inicio")))) {
    return { ok: true };
  }
  const nome = limpar(form.get("nome"), 120);
  const email = limpar(form.get("email"), 200).toLowerCase();
  const telefone = limpar(form.get("telefone"), 30);
  const cidade = limpar(form.get("cidade"), 80);
  const area = limpar(form.get("area"), 60);
  const mensagem = limpar(form.get("mensagem"), 4000);
  const aceite = form.get("aceite") === "sim";
  const arquivo = form.get("curriculo");

  if (nome.length < 3) return { ok: false, erro: "Informe o seu nome completo." };
  if (!ehEmail(email)) return { ok: false, erro: "Informe um e-mail válido." };
  if (!telefoneValido(telefone)) return { ok: false, erro: "Informe o telefone com DDD, por exemplo (19) 99999-9999." };
  if (cidade.length < 2) return { ok: false, erro: "Informe a sua cidade." };
  if (!AREAS.includes(area)) return { ok: false, erro: "Escolha a área de interesse." };
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, erro: "Anexe o seu currículo." };
  if (arquivo.size > MAX_CURRICULO) return { ok: false, erro: "O currículo pode ter até 3 MB." };
  if (!aceite) return { ok: false, erro: "Marque a autorização de uso dos dados para enviar." };

  const dados = Buffer.from(await arquivo.arrayBuffer());
  const tipo = tipoCurriculo(arquivo.name, dados.subarray(0, 8));
  if (!tipo) return { ok: false, erro: "O currículo precisa ser um arquivo PDF ou Word (.doc ou .docx)." };

  const html = montarHtml(
    `Candidatura pelo site: ${area}`,
    [
      ["Nome", nome],
      ["E-mail", email],
      ["Telefone", telefone],
      ["Cidade", cidade],
      ["Área de interesse", area],
      ["Sobre a pessoa", mensagem],
      ["Currículo", `${nomeCurriculo(nome, tipo.ext)} (anexo)`],
      ["Autorização", "A pessoa autorizou guardar o currículo por até 12 meses para processos seletivos."],
    ],
    "Candidatura enviada pelo Trabalhe conosco do site. Clique em Responder para falar com a pessoa."
  );
  return enviarFormulario({
    entidade: ENTIDADE_TRABALHE,
    assunto: `[Trabalhe conosco] ${area} — ${nome}`,
    html,
    replyTo: email,
    anexos: [{ filename: nomeCurriculo(nome, tipo.ext), contentType: tipo.mime, dados }],
  });
}
