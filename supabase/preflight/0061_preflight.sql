-- 0061 - preflight (so leitura). Tudo true = pode aplicar.
select
  to_regprocedure('public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text)') is not null
    as rpc_0040_existe,
  (select count(*) from pg_proc where proname = 'manual_register_sale') = 1 as uma_versao_so,
  not exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'orders'
                 and column_name = 'documento_cupom') as coluna_ainda_nao_existe,
  exists (select 1 from public.customers
           where tenant_id = '00000000-0000-0000-0000-000000000001'
             and email = 'balcao@nuvemdepapel.com.br' and ativo) as balcao_ativo,
  (select documento is null from public.customers
    where tenant_id = '00000000-0000-0000-0000-000000000001'
      and email = 'balcao@nuvemdepapel.com.br') as balcao_sem_documento;
