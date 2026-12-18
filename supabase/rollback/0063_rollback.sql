-- 0063_rollback.sql - volta a view item_stock_cd_public a rodar com a
-- permissao do dono (como era ate a 0062). O alerta do Security Advisor volta.
begin;

alter view public.item_stock_cd_public reset (security_invoker);

comment on view public.item_stock_cd_public is
  '0062: saldo LIVRE para a vitrine e o orcamento = soma de CD, Deposito e Loja menos o reservado em pedido do site nao pago. Nome antigo (0049) mantido.';

commit;
