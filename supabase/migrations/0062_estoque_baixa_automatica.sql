-- 0062_estoque_baixa_automatica.sql - Estoque por local com baixa automatica.
--
-- Pedido do Joaquim (17/12/2026, "ok estoque"):
--   * o botao Comprar do site vale para estoque em qualquer local (CD, DP, LJ),
--     nao so no CD (0049);
--   * a loja (LJ) e o local principal: a venda tira primeiro da LJ, depois do
--     Deposito, depois do CD; devolucao, cancelamento e entrada voltam para a LJ;
--   * a venda baixa o estoque sozinha (site, PDV, venda manual, corporativo);
--   * no Cadastro de Produto os campos continuam na ordem CD, DP, LJ (a tela
--     passa a ordenar por codigo, nao pela prioridade).
--
-- Como funciona (dois espelhos, um em cada sentido):
--   1) stock_movements (ledger da 0007) -> item_stock_by_location: todo
--      movimento fisico (venda, entrada, devolucao, ajuste) muda o saldo por
--      local. Reserva e liberacao nao mexem no fisico.
--   2) item_stock_by_location (Cadastro de Produto) -> ledger: mudar o saldo de
--      um local gera um 'ajuste' no ledger (fica no historico de movimentos).
--   A trava app.estoque_espelho (local da transacao) impede um espelho de
--   disparar o outro.
--   O ledger continua sendo quem barra a venda sem saldo (lock de linha,
--   ESTOQUE_INSUFICIENTE). Produto sem nenhum estoque lancado segue "sem
--   controle", como antes (PDV vende livre; site mostra sob consulta).
--
-- Vitrine: item_stock_cd_public (nome mantido para nao mexer no codigo) passa
-- a ser o saldo LIVRE do produto = soma dos locais menos o que esta reservado
-- em pedido do site ainda nao pago (item_stock_public.stock_available).

begin;

-- 1) Prioridade de consumo: Loja=1, Deposito=2, CD=3 ------------------------
update stock_locations
   set priority = case code when 'loja' then 1 when 'deposito' then 2 when 'cd' then 3 else priority end
 where tenant_id = '00000000-0000-0000-0000-000000000001'
   and code in ('loja', 'deposito', 'cd');

comment on column stock_locations.priority is
  'Ordem da baixa automatica (0062): menor numero primeiro (Loja=1, Deposito=2, CD=3). Entrada, devolucao e cancelamento vao para o local de menor numero.';

-- 2) Ledger -> saldo por local ------------------------------------------------
create or replace function estoque_local_aplicar_movimento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fis integer;
  v_resta integer;
  v_tira integer;
  v_loc uuid;
  r record;
begin
  if coalesce(current_setting('app.estoque_espelho', true), '') = 'on' then
    return null;
  end if;

  -- quantity ja vem com sinal (venda < 0; entrada/devolucao > 0; ajuste +/-)
  v_fis := case when new.movement_type in ('venda', 'entrada', 'devolucao', 'ajuste')
                then new.quantity else 0 end;
  if v_fis = 0 then
    return null;
  end if;

  perform set_config('app.estoque_espelho', 'on', true);

  if v_fis > 0 then
    select id into v_loc
      from stock_locations
     where tenant_id = new.tenant_id and active
     order by priority, code
     limit 1;
    if v_loc is not null then
      insert into item_stock_by_location (item_id, location_id, stock_on_hand, updated_at)
      values (new.item_id, v_loc, v_fis, now())
      on conflict (item_id, location_id) do update
        set stock_on_hand = item_stock_by_location.stock_on_hand + excluded.stock_on_hand,
            updated_at = now();
    end if;
  else
    v_resta := -v_fis;
    for r in
      select s.location_id, s.stock_on_hand
        from item_stock_by_location s
        join stock_locations l on l.id = s.location_id
       where s.item_id = new.item_id
         and l.tenant_id = new.tenant_id
         and s.stock_on_hand > 0
       order by l.active desc, l.priority, l.code
         for update of s
    loop
      exit when v_resta <= 0;
      v_tira := least(v_resta, r.stock_on_hand);
      update item_stock_by_location
         set stock_on_hand = stock_on_hand - v_tira, updated_at = now()
       where item_id = new.item_id and location_id = r.location_id;
      v_resta := v_resta - v_tira;
    end loop;
    -- v_resta > 0 so acontece se o saldo por local ja estava abaixo do ledger:
    -- nao ha de onde tirar, os locais ficam em 0.
  end if;

  perform set_config('app.estoque_espelho', 'off', true);
  return null;
end $$;

drop trigger if exists trg_stock_movements_espelho_local on stock_movements;
create trigger trg_stock_movements_espelho_local
  after insert on stock_movements
  for each row execute function estoque_local_aplicar_movimento();

-- 3) Saldo por local (Cadastro de Produto) -> ledger --------------------------
create or replace function estoque_local_para_ledger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item uuid;
  v_delta integer;
begin
  if coalesce(current_setting('app.estoque_espelho', true), '') = 'on' then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_item := old.item_id;
    v_delta := -old.stock_on_hand;
    -- produto sendo apagado (cascade): nao ha ledger para acertar
    if not exists (select 1 from catalog_items where id = v_item) then
      return null;
    end if;
  elsif tg_op = 'INSERT' then
    v_item := new.item_id;
    v_delta := new.stock_on_hand;
  else
    if new.item_id <> old.item_id then
      raise exception 'ESTOQUE_LOCAL_TROCA_ITEM: nao mude o item de uma linha de estoque';
    end if;
    v_item := new.item_id;
    v_delta := new.stock_on_hand - old.stock_on_hand;
  end if;

  if v_delta = 0 then
    return null;
  end if;

  perform set_config('app.estoque_espelho', 'on', true);
  perform register_stock_movement(
    v_item, 'ajuste', v_delta, 'manual', null, 'cadastro: estoque por local', auth.uid());
  perform set_config('app.estoque_espelho', 'off', true);
  return null;
end $$;

drop trigger if exists trg_item_stock_by_location_ledger on item_stock_by_location;
create trigger trg_item_stock_by_location_ledger
  after insert or update or delete on item_stock_by_location
  for each row execute function estoque_local_para_ledger();

revoke all on function estoque_local_aplicar_movimento() from public, anon, authenticated;
revoke all on function estoque_local_para_ledger() from public, anon, authenticated;

-- 4) Alinhamento inicial -------------------------------------------------------
--   * item com saldo por local lancado: o ledger passa a ser a soma dos locais;
--   * item so com ledger (ex.: entrada de compra): o saldo vai para a Loja.
--   Item que nao pode ser alinhado (ex.: reserva maior que a soma) fica como
--   esta e aparece num aviso (NOTICE); nao derruba a migration.
do $alinha$
declare
  v_tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  v_loja uuid;
  r record;
begin
  select id into v_loja from stock_locations
   where tenant_id = v_tenant and active order by priority, code limit 1;

  perform set_config('app.estoque_espelho', 'on', true);

  for r in
    with soma as (
      select s.item_id, sum(s.stock_on_hand)::integer as total
        from item_stock_by_location s
        join stock_locations l on l.id = s.location_id
       where l.tenant_id = v_tenant
       group by s.item_id
    )
    select so.item_id, so.total - coalesce(i.stock_on_hand, 0) as diff
      from soma so
      left join item_stock i on i.item_id = so.item_id
     where so.total - coalesce(i.stock_on_hand, 0) <> 0
       and (i.item_id is not null or so.total > 0)
  loop
    begin
      perform register_stock_movement(
        r.item_id, 'ajuste', r.diff, 'manual', null, '0062: alinhado com o estoque por local', null);
    exception when others then
      raise notice '0062: item % nao alinhado (%)', r.item_id, sqlerrm;
    end;
  end loop;

  if v_loja is not null then
    insert into item_stock_by_location (item_id, location_id, stock_on_hand, updated_at)
    select i.item_id, v_loja, i.stock_on_hand, now()
      from item_stock i
      join catalog_items ci on ci.id = i.item_id and ci.tenant_id = v_tenant
     where i.stock_on_hand > 0
       and not exists (select 1 from item_stock_by_location s where s.item_id = i.item_id)
    on conflict (item_id, location_id) do nothing;
  end if;

  perform set_config('app.estoque_espelho', 'off', true);
end
$alinha$;

-- 5) Vitrine: saldo livre de todos os locais ------------------------------------
create or replace view item_stock_cd_public as
  select p.item_id, p.stock_available as stock_on_hand
    from item_stock_public p
    join catalog_items ci on ci.id = p.item_id
   where ci.tenant_id = '00000000-0000-0000-0000-000000000001';

comment on view item_stock_cd_public is
  '0062: saldo LIVRE para a vitrine e o orcamento = soma de CD, Deposito e Loja menos o reservado em pedido do site nao pago. Nome antigo (0049) mantido.';

grant select on item_stock_cd_public to anon, authenticated;

commit;
