-- 0063_view_estoque_security_invoker.sql - alerta CRITICAL do Security Advisor
-- do Supabase ("Security Definer View" em public.item_stock_cd_public).
--
-- Pedido do Joaquim (18/12/2026, "ok view").
--
-- Por que a view estava assim: na 0049 ela lia item_stock_by_location, que so
-- a equipe pode ler (RLS); rodar com a permissao do dono da view era o jeito de
-- mostrar o saldo do CD na vitrine anonima.
--
-- Por que pode mudar agora: desde a 0062 ela le item_stock_public (leitura
-- publica, 0007) junto com catalog_items. Com security_invoker = true a view
-- passa a respeitar a RLS de quem consulta:
--   * visitante (anon): ve o saldo so de produto ATIVO (catalog_items_public_read,
--     0001) - a vitrine ja mostra so produto ativo, nada muda na tela;
--   * service_role (orcamento, src/app/orcamento/actions.ts): ignora RLS, nada muda.
--
-- Nao muda colunas, nome nem grants. Rollback: supabase/rollback/0063_rollback.sql.

begin;

do $guarda$
begin
  if current_setting('server_version_num')::int < 150000 then
    raise exception '0063: security_invoker exige Postgres 15 ou maior (este banco: %)', current_setting('server_version');
  end if;
  if to_regclass('public.item_stock_cd_public') is null then
    raise exception '0063: a view public.item_stock_cd_public nao existe (a 0062 foi aplicada?)';
  end if;
end
$guarda$;

alter view public.item_stock_cd_public set (security_invoker = true);

comment on view public.item_stock_cd_public is
  '0062: saldo LIVRE para a vitrine e o orcamento = soma de CD, Deposito e Loja menos o reservado em pedido do site nao pago. Nome antigo (0049) mantido. 0063: security_invoker = true (respeita a RLS de quem consulta; visitante ve so produto ativo).';

commit;
