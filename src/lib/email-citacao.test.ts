import { test } from "node:test";
import assert from "node:assert/strict";
import { tabelasParaParagrafos } from "./email-citacao";
import { montarHtml } from "./formulario-site";

const texto = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("citacao: e-mail do formulario fica legivel (28/12/2026)", () => {
  const html = montarHtml("Candidatura pelo site: Vendas", [["Nome", "Joaquim"], ["E-mail", "j@exemplo.com"], ["Cidade", ""]], "Rodape.");
  const r = tabelasParaParagrafos(html);
  assert.equal(/<\/?(table|tr|th|td)[\s>]/i.test(r), false);
  assert.match(r, /<p>Nome: Joaquim<\/p>/);
  assert.match(r, /<p>E-mail: j@exemplo\.com<\/p>/);
  assert.doesNotMatch(texto(r), /NomeJoaquim/);
  assert.match(r, /<h2[^>]*>Candidatura pelo site: Vendas<\/h2>/);
});

test("citacao: celulas comuns separadas por espaco, sem tabela nada muda", () => {
  assert.equal(
    tabelasParaParagrafos('<table><tbody><tr><td>a</td><td class="x">b</td></tr><tr><td>c</td></tr></tbody></table>'),
    "<p>a b</p><p>c</p>"
  );
  const sem = "<p>Oi <b>Maria</b></p><p>tudo bem?</p>";
  assert.equal(tabelasParaParagrafos(sem), sem);
  // <tbody>/<thead> nao sao confundidos com <tr>/<th>
  assert.equal(tabelasParaParagrafos("<table><thead><tr><th>T</th></tr></thead></table>"), "<p>T</p>");
});
