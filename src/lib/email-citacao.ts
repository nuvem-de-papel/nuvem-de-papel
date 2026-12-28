// Citacao no Responder / Encaminhar (28/12/2026). O editor (TipTap, so
// StarterKit) nao tem tabela: ao citar, todas as celulas viravam um paragrafo
// so ("NomeJoaquimE-mailjoaquim@..."), como nos e-mails dos formularios do
// site. Aqui cada linha de tabela vira um paragrafo: "Nome: Joaquim" quando a
// linha tem titulo (th) e valor (td); celulas comuns separadas por espaco.
// So muda o texto citado; o e-mail guardado continua igual.
export function tabelasParaParagrafos(html: string): string {
  if (!/<table[\s>]/i.test(html)) return html;
  return html
    .replace(/<\/th>\s*(?=<td[\s>])/gi, ": ")
    .replace(/<\/t[hd]>\s*(?=<t[hd][\s>])/gi, " ")
    .replace(/<tr(?:\s[^>]*)?>/gi, "<p>")
    .replace(/<\/tr>/gi, "</p>")
    .replace(/<\/?(?:table|thead|tbody|tfoot|th|td|colgroup|col|caption)(?:\s[^>]*)?>/gi, "");
}
