-- 0065_endereco_expedicao.sql - endereço de expedição separado do fiscal (23/12/2026).
-- Decisão do Joaquim: a loja passou a expedir da Travessa Adelino Berto, 26
-- (CEP 13405-363), mas o CNPJ ainda está na Travessa Colonial, 56 até a Junta
-- Comercial e a Receita atualizarem. Então:
--   * tenant_company.endereco           = endereço FISCAL (NF-e / NFC-e), não muda aqui;
--   * tenant_company.endereco_expedicao = de onde os pedidos saem (origem do frete).
-- O frete (Frenet e freight_tabelas.origem_cep) usa a expedição; vazia = usa o fiscal.
-- Só estrutura: os dados entram pelo SQL manual de cada banco.
-- Idempotente (pode rodar de novo sem erro).

alter table tenant_company
  add column if not exists endereco_expedicao jsonb not null default '{}'::jsonb;

comment on column tenant_company.endereco_expedicao is
  'Endereço de expedição (origem do frete). Mesmo formato de endereco (cep, uf, cidade, logradouro, numero, bairro, complemento). Vazio = frete usa endereco (fiscal).';
