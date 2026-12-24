-- 0065 - teste do endereço de expedição (origem do frete separada do fiscal).
-- Não grava nada: a resposta sempre vem como mensagem vermelha.
-- Esperado: "TESTE 0065 OK - falhas = 0".
do $teste$
declare
  v_tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  v_falhas integer := 0;
  v_rel text := '';
  v_ok boolean;
  v_txt text;
  v_exp text;
  v_fis text;
begin
  -- 1) coluna existe, jsonb, not null, default '{}'
  select data_type = 'jsonb' and is_nullable = 'NO' and column_default like '''{}''::jsonb%'
    into v_ok
    from information_schema.columns
   where table_schema = 'public' and table_name = 'tenant_company' and column_name = 'endereco_expedicao';
  v_ok := coalesce(v_ok, false);
  v_rel := v_rel || format(E'\n%s 1 coluna endereco_expedicao jsonb not null default {}', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 2) RLS continua ligada e anon não lê a empresa
  select c.relrowsecurity into v_ok from pg_class c where c.oid = 'public.tenant_company'::regclass;
  v_rel := v_rel || format(E'\n%s 2 RLS ligada em tenant_company', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 3) expedição da loja preenchida com CEP de 8 dígitos
  select endereco_expedicao->>'cep', endereco->>'cep' into v_exp, v_fis
    from tenant_company where tenant_id = v_tenant;
  v_ok := coalesce(v_exp, '') ~ '^[0-9]{8}$';
  v_rel := v_rel || format(E'\n%s 3 expedição com CEP (expedição %s, fiscal %s)', case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_exp, 'vazio'), coalesce(v_fis, 'vazio'));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 4) tabela de reserva do frete existe para a origem de expedição
  select count(*)::text into v_txt from freight_tabelas where tenant_id = v_tenant and origem_cep = v_exp;
  v_ok := v_txt::int > 0;
  v_rel := v_rel || format(E'\n%s 4 reserva do frete na origem de expedição (%s linhas)', case when v_ok then 'ok ' else 'ERRO' end, v_txt);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 5) nenhuma linha da reserva ficou na origem fiscal (a que foi movida para a expedição)
  --    Só faz sentido quando expedição e fiscal são diferentes.
  select count(*)::text into v_txt from freight_tabelas
   where tenant_id = v_tenant and origem_cep = v_fis and v_fis is distinct from v_exp;
  v_ok := v_txt::int = 0;
  v_rel := v_rel || format(E'\n%s 5 nenhuma linha da reserva na origem fiscal %s (%s)', case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_fis, 'vazio'), v_txt);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 6) só informa (não conta como falha): linhas de reserva em origens antigas,
  --    que o checkout nunca lê (ele filtra pela origem de expedição ou fiscal).
  --    Ex.: 09850730, padrão antigo do importador, mantido por decisão de 23/12/2026
  --    (nada se apaga; ver docs/AGENTS-detalhes-2026-11-24.md).
  select coalesce(string_agg(origem_cep || '=' || n, ', ' order by origem_cep), 'nenhuma')
    into v_txt
    from (select origem_cep, count(*) n from freight_tabelas
           where tenant_id = v_tenant and origem_cep is distinct from v_exp
             and origem_cep is distinct from v_fis
           group by origem_cep) x;
  v_rel := v_rel || format(E'\ninfo 6 origens antigas sem uso (não é falha): %s', v_txt);

  raise exception E'TESTE 0065 % - falhas = % (nada foi gravado)%',
    case when v_falhas = 0 then 'OK' else 'FALHOU' end, v_falhas, v_rel;
end
$teste$;
