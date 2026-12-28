// Leitura completa de listas grandes (28/12/2026).
//
// O Supabase (PostgREST) devolve no maximo 1.000 linhas por consulta, mesmo
// com .limit(5000). Com 1.143 produtos no TESTE, o Cadastro mostrava 1.000 e
// o resto sumia sem aviso. lerTudo pede de 1.000 em 1.000 com .range() ate
// vir um bloco menor que o tamanho, e junta tudo.
//
// Regra de uso: a consulta precisa de ordem FIXA e unica (ex.: .order("name")
// seguido de .order("id")), senao um item pode repetir ou sumir entre blocos.
// O "montar" e chamado uma vez por bloco: o builder do Supabase nao e reusado.

export const TAMANHO_BLOCO = 1000;
// trava contra laco infinito: 200 blocos = 200 mil linhas
const MAX_BLOCOS = 200;

type Resposta<T> = { data: T[] | null; error: { message: string } | null };

export async function lerTudo<T>(
  montar: (de: number, ate: number) => PromiseLike<Resposta<T>>,
  tamanho: number = TAMANHO_BLOCO
): Promise<{ data: T[]; error: { message: string } | null }> {
  const todos: T[] = [];
  for (let bloco = 0; bloco < MAX_BLOCOS; bloco++) {
    const de = bloco * tamanho;
    const { data, error } = await montar(de, de + tamanho - 1);
    if (error) return { data: todos, error };
    const lote = data ?? [];
    todos.push(...lote);
    if (lote.length < tamanho) return { data: todos, error: null };
  }
  return { data: todos, error: { message: `lerTudo: passou de ${MAX_BLOCOS} blocos` } };
}
