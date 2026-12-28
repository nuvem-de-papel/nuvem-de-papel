import { test } from "node:test";
import assert from "node:assert/strict";
import { lerReplyTo, replyToDoRecebido } from "./email-reply-to";
import {
  ASSUNTOS,
  ehEmail,
  ehRepeticao,
  limpar,
  montarHtml,
  nomeCurriculo,
  pareceRobo,
  passouDoLimite,
  telefoneValido,
  tipoCurriculo,
} from "./formulario-site";

test("e-mail e telefone", () => {
  assert.equal(ehEmail("maria@exemplo.com.br"), true);
  assert.equal(ehEmail("maria@exemplo"), false);
  assert.equal(ehEmail("ma ria@exemplo.com"), false);
  assert.equal(telefoneValido("(19) 99363-1145"), true);
  assert.equal(telefoneValido("+55 19 3433-1145"), true);
  assert.equal(telefoneValido("99363-1145"), false);
});

test("robo: armadilha preenchida ou envio rapido demais", () => {
  const agora = 1_000_000;
  assert.equal(pareceRobo("", agora - 5000, agora), false);
  assert.equal(pareceRobo("http://spam", agora - 5000, agora), true);
  assert.equal(pareceRobo("", agora - 1000, agora), true);
  assert.equal(pareceRobo("", NaN, agora), true);
});

test("curriculo: tipo pelos primeiros bytes e nome sem acento", () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  assert.equal(tipoCurriculo("cv.PDF", pdf)?.mime, "application/pdf");
  assert.equal(tipoCurriculo("cv.docx", zip)?.ext, "docx");
  assert.equal(tipoCurriculo("cv.pdf", zip), null); // nome diz pdf, conteudo nao
  assert.equal(tipoCurriculo("cv.exe", pdf), null);
  assert.equal(nomeCurriculo("João da Conceição", "pdf"), "curriculo-joao-da-conceicao.pdf");
});

test("html escapa o que a pessoa digitou", () => {
  const h = montarHtml("T", [["Mensagem", "<script>x</script>\nlinha 2"], ["Vazio", ""]], "r");
  assert.ok(h.includes("&lt;script&gt;"));
  assert.ok(!h.includes("<script>"));
  assert.ok(h.includes("linha 2") && h.includes("<br>"));
  assert.ok(!h.includes("Vazio"));
  assert.equal(limpar("  a\u0000b  ", 10), "ab");
});

test("limite de 5 envios por IP em 10 minutos", () => {
  const t = 5_000_000;
  for (let i = 0; i < 5; i++) assert.equal(passouDoLimite("1.2.3.4", t + i), false);
  assert.equal(passouDoLimite("1.2.3.4", t + 10), true);
  assert.equal(passouDoLimite("5.6.7.8", t + 10), false);
  assert.equal(passouDoLimite("1.2.3.4", t + 11 * 60 * 1000), false);
});

test("assuntos com grupo da ajuda", () => {
  assert.deepEqual(
    ASSUNTOS.filter((a) => a.grupoAjuda).map((a) => a.grupoAjuda),
    ["produtos", "pagamento", "entrega", "trocas"]
  );
});

test("Reply-To dos cabecalhos (objeto ou lista)", () => {
  assert.deepEqual(lerReplyTo({ "Reply-To": "Maria <MARIA@ex.com>" }), ["maria@ex.com"]);
  assert.deepEqual(lerReplyTo([{ name: "reply-to", value: "a@ex.com, \"B, C\" <b@ex.com>" }]), ["a@ex.com", "b@ex.com"]);
  assert.deepEqual(lerReplyTo({ from: "x@ex.com" }), []);
  assert.deepEqual(lerReplyTo(null), []);
  assert.deepEqual(lerReplyTo({ "reply-to": "nao-e-email" }), []);
  assert.deepEqual(replyToDoRecebido({ reply_to: ["Ana <ana@ex.com>"], headers: { "reply-to": "b@ex.com" } }), ["ana@ex.com"]);
  assert.deepEqual(replyToDoRecebido({ reply_to: null, headers: { "reply-to": "b@ex.com" } }), ["b@ex.com"]);
  assert.deepEqual(replyToDoRecebido({}), []);
});

test("envio repetido (28/12/2026)", () => {
  const html = "<p>oi</p>";
  const p = "maria@exemplo.com.br";
  assert.equal(ehRepeticao([], html, p), false);
  assert.equal(ehRepeticao([{ html, reply_to: [p], status: "sent" }], html, p), true);
  assert.equal(ehRepeticao([{ html, reply_to: [p], status: "queued" }], html, p), true);
  assert.equal(ehRepeticao([{ html, reply_to: [p], status: "failed" }], html, p), false);
  assert.equal(ehRepeticao([{ html: "<p>outro</p>", reply_to: [p], status: "sent" }], html, p), false);
  assert.equal(ehRepeticao([{ html, reply_to: ["joao@exemplo.com.br"], status: "sent" }], html, p), false);
  assert.equal(ehRepeticao([{ html, reply_to: null, status: "sent" }], html, p), false);
});
