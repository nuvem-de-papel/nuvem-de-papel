-- 0061 - teste (so leitura). Ultima coluna: FALHAS = true quando tudo passou.
with c as (
  select
    exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'orders'
               and column_name = 'documento_cupom' and data_type = 'text'
               and is_nullable = 'YES') as coluna_existe,
    exists (select 1 from pg_constraint where conname = 'orders_documento_cupom_check') as check_existe,
    to_regprocedure('public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text,text)') is not null
      as rpc_nova_existe,
    to_regprocedure('public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text)') is null
      as rpc_antiga_some,
    (select count(*) from pg_proc where proname = 'manual_register_sale') = 1 as sem_sobrecarga,
    (select prosecdef from pg_proc
      where oid = to_regprocedure('public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text,text)'))
      as rpc_definer,
    not has_function_privilege('anon', 'public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text,text)', 'execute')
      as rpc_fechada,
    has_function_privilege('service_role', 'public.manual_register_sale(jsonb,text,sales_channel,integer,numeric,uuid,jsonb,jsonb,text,text)', 'execute')
      as rpc_service,
    (select documento is null from public.customers
      where tenant_id = '00000000-0000-0000-0000-000000000001'
        and email = 'balcao@nuvemdepapel.com.br') as balcao_sem_documento,
    not exists (select 1 from public.orders
                 where documento_cupom is not null
                   and documento_cupom !~ '^([0-9]{11}|[0-9]{14})$') as cupons_validos
)
select *, (coluna_existe and check_existe and rpc_nova_existe and rpc_antiga_some and sem_sobrecarga
  and rpc_definer and rpc_fechada and rpc_service and balcao_sem_documento and cupons_validos) as "FALHAS"
from c;
