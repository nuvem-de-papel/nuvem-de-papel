import { test } from "node:test";
import assert from "node:assert/strict";
import { lerTudo } from "./ler-tudo";

// banco falso: devolve a fatia pedida, com teto de 1.000 por consulta (igual ao Supabase)
function bancoFalso(total: number, teto = 1000) {
  const linhas = Array.from({ length: total }, (_, i) => ({ id: i }));
  const pedidos: Array<[number, number]> = [];
  const montar = async (de: number, ate: number) => {
    pedidos.push([de, ate]);
    return { data: linhas.slice(de, Math.min(ate + 1, de + teto)), error: null };
  };
  return { montar, pedidos };
}

test("1.143 linhas vêm inteiras em 2 blocos", async () => {
  const b = bancoFalso(1143);
  const r = await lerTudo(b.montar);
  assert.equal(r.error, null);
  assert.equal(r.data.length, 1143);
  assert.equal(new Set(r.data.map((x) => x.id)).size, 1143);
  assert.deepEqual(b.pedidos, [[0, 999], [1000, 1999]]);
});

test("lista pequena e lista vazia: 1 consulta só", async () => {
  const p = bancoFalso(493);
  assert.equal((await lerTudo(p.montar)).data.length, 493);
  assert.equal(p.pedidos.length, 1);
  const v = bancoFalso(0);
  assert.equal((await lerTudo(v.montar)).data.length, 0);
  assert.equal(v.pedidos.length, 1);
});

test("exatamente 2.000: pede o 3º bloco, que vem vazio", async () => {
  const b = bancoFalso(2000);
  const r = await lerTudo(b.montar);
  assert.equal(r.data.length, 2000);
  assert.equal(b.pedidos.length, 3);
});

test("erro no 2º bloco devolve o erro e o que já leu", async () => {
  let n = 0;
  const r = await lerTudo<{ id: number }>(async (de) => {
    n++;
    if (n === 2) return { data: null, error: { message: "falhou" } };
    return { data: Array.from({ length: 1000 }, (_, i) => ({ id: de + i })), error: null };
  });
  assert.equal(r.error?.message, "falhou");
  assert.equal(r.data.length, 1000);
});

test("trava contra laço infinito", async () => {
  const r = await lerTudo(async () => ({ data: [1, 2], error: null }), 2);
  assert.match(r.error?.message ?? "", /passou de 200 blocos/);
  assert.equal(r.data.length, 400);
});
