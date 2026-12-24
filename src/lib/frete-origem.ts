// Origem do frete (23/12/2026, decisão do Joaquim):
// - tenant_company.endereco = endereço FISCAL (o do CNPJ, usado na NF-e/NFC-e);
// - tenant_company.endereco_expedicao (0065) = de onde a mercadoria sai.
// O frete (Frenet e tabela de reserva freight_tabelas.origem_cep) usa a
// expedição; se ela estiver vazia, cai no endereço fiscal, como antes.
// A mesma regra está repetida em scripts/importar-frete-correios.cjs e nos
// E2E e2e/frete.cjs e e2e/frete-frenet.cjs (CommonJS, sem import de TS).

type EnderecoJson = { cep?: unknown } | null | undefined;

export function cepOrigemFrete(empresa: {
  endereco?: EnderecoJson;
  endereco_expedicao?: EnderecoJson;
} | null | undefined): string {
  const exp = String(empresa?.endereco_expedicao?.cep ?? "").replace(/\D/g, "");
  if (/^\d{8}$/.test(exp)) return exp;
  return String(empresa?.endereco?.cep ?? "").replace(/\D/g, "");
}
