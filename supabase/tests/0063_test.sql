-- 0063 - teste da view item_stock_cd_public com security_invoker. Cria 2
-- produtos de teste (1 ativo, 1 inativo) com saldo na vitrine, le a view como
-- visitante (role anon) e DESFAZ TUDO no fim: a resposta sempre vem como
-- mensagem vermelha.
-- Esperado: "TESTE 0063 OK - falhas = 0".
do $teste$
declare
  v_tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  v_ativo uuid;
  v_inativo uuid;
  v_falhas integer := 0;
  v_rel text := '';
  v_ok boolean;
  v_erro text;
  v_qtd_ativo integer;
  v_qtd_inativo integer;
  v_linhas_inativo integer;
begin
  -- 1) A view esta com security_invoker ligado
  select coalesce(bool_or(o.option_name = 'security_invoker' and o.option_value in ('true', 'on', '1')), false)
    into v_ok
    from pg_class c
    left join lateral pg_options_to_table(c.reloptions) o on true
   where c.oid = 'public.item_stock_cd_public'::regclass;
  v_rel := v_rel || format(E'\n%s 1 view com security_invoker = true', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 2) Visitante e equipe continuam com permissao de leitura
  v_ok := has_table_privilege('anon', 'public.item_stock_cd_public', 'select')
      and has_table_privilege('authenticated', 'public.item_stock_cd_public', 'select');
  v_rel := v_rel || format(E'\n%s 2 anon e authenticated leem a view', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- cenario: 1 produto ativo (saldo 7) e 1 inativo (saldo 5) na vitrine
  insert into catalog_items (tenant_id, sku, name, category, active)
  values (v_tenant, 'TESTE-0063-A-' || substr(md5(random()::text), 1, 8), 'Teste 0063 ativo', 'E2E', true)
  returning id into v_ativo;
  insert into catalog_items (tenant_id, sku, name, category, active)
  values (v_tenant, 'TESTE-0063-I-' || substr(md5(random()::text), 1, 8), 'Teste 0063 inativo', 'E2E', false)
  returning id into v_inativo;
  insert into item_stock_public (item_id, stock_available) values (v_ativo, 7), (v_inativo, 5);

  -- 3) e 4) Lendo como visitante (anon)
  v_erro := '';
  begin
    execute 'set local role anon';
    select stock_on_hand into v_qtd_ativo from public.item_stock_cd_public where item_id = v_ativo;
    select count(*) into v_linhas_inativo from public.item_stock_cd_public where item_id = v_inativo;
    execute 'reset role';
  exception when others then
    v_erro := sqlerrm;
    execute 'reset role';
  end;
  v_ok := v_erro = '' and v_qtd_ativo = 7;
  v_rel := v_rel || format(E'\n%s 3 visitante ve o saldo do produto ativo (esperado 7, veio %s%s)',
    case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_qtd_ativo::text, 'nada'),
    case when v_erro = '' then '' else '; erro: ' || left(v_erro, 60) end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  v_ok := v_erro = '' and v_linhas_inativo = 0;
  v_rel := v_rel || format(E'\n%s 4 visitante NAO ve o saldo do produto inativo (esperado 0 linhas, veio %s)',
    case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_linhas_inativo::text, 'nada'));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 5) Sem RLS (service_role / dono, caminho do orcamento): ve os dois
  select stock_on_hand into v_qtd_inativo from public.item_stock_cd_public where item_id = v_inativo;
  select stock_on_hand into v_qtd_ativo from public.item_stock_cd_public where item_id = v_ativo;
  v_ok := v_qtd_ativo = 7 and v_qtd_inativo = 5;
  v_rel := v_rel || format(E'\n%s 5 servidor (sem RLS) ve os dois saldos (7 e 5, veio %s e %s)',
    case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_qtd_ativo::text, 'nada'), coalesce(v_qtd_inativo::text, 'nada'));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  raise exception E'TESTE 0063 % - falhas = % (nada foi gravado)%',
    case when v_falhas = 0 then 'OK' else 'FALHOU' end, v_falhas, v_rel;
end
$teste$;
