-- 0062 - teste da baixa automatica por local. Roda um cenario num produto de
-- teste e DESFAZ TUDO no fim: a resposta sempre vem como mensagem vermelha.
-- Esperado: "TESTE 0062 OK - falhas = 0".
do $teste$
declare
  v_tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  v_item uuid;
  v_lj uuid;
  v_dp uuid;
  v_cd uuid;
  v_falhas integer := 0;
  v_rel text := '';
  v_ok boolean;
  v_erro text;

  -- leituras
  v_avail integer;
  v_fis integer;
  v_vit integer;
  v_qlj integer;
  v_qdp integer;
  v_qcd integer;
begin
  select id into v_lj from stock_locations where tenant_id = v_tenant and code = 'loja';
  select id into v_dp from stock_locations where tenant_id = v_tenant and code = 'deposito';
  select id into v_cd from stock_locations where tenant_id = v_tenant and code = 'cd';

  insert into catalog_items (tenant_id, sku, name, category, active)
  values (v_tenant, 'TESTE-0062-' || substr(md5(random()::text), 1, 8), 'Teste 0062', 'E2E', false)
  returning id into v_item;

  -- 1) Cadastro: LJ = 5 -> ledger 5, vitrine 5
  insert into item_stock_by_location (item_id, location_id, stock_on_hand) values (v_item, v_lj, 5);
  select stock_available, stock_on_hand into v_avail, v_fis from item_stock where item_id = v_item;
  select stock_on_hand into v_vit from item_stock_cd_public where item_id = v_item;
  v_ok := v_avail = 5 and v_fis = 5 and v_vit = 5;
  v_rel := v_rel || format(E'\n%s 1 cadastro LJ=5 vira ledger 5 e vitrine 5 (%s/%s/%s)', case when v_ok then 'ok ' else 'ERRO' end, v_avail, v_fis, v_vit);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 2) Cadastro: CD = 3 -> ledger 8 (Comprar vale para qualquer local)
  insert into item_stock_by_location (item_id, location_id, stock_on_hand) values (v_item, v_cd, 3);
  select stock_on_hand into v_vit from item_stock_cd_public where item_id = v_item;
  v_ok := v_vit = 8;
  v_rel := v_rel || format(E'\n%s 2 CD=3 soma na vitrine: 8 (%s)', case when v_ok then 'ok ' else 'ERRO' end, v_vit);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 3) Venda de 6: tira 5 da LJ e 1 do CD
  perform register_stock_movement(v_item, 'venda', 6, 'manual', null, 'teste 0062', null);
  select coalesce(max(stock_on_hand) filter (where location_id = v_lj), 0),
         coalesce(max(stock_on_hand) filter (where location_id = v_dp), 0),
         coalesce(max(stock_on_hand) filter (where location_id = v_cd), 0)
    into v_qlj, v_qdp, v_qcd
    from item_stock_by_location where item_id = v_item;
  select stock_on_hand into v_fis from item_stock where item_id = v_item;
  v_ok := v_qlj = 0 and v_qdp = 0 and v_qcd = 2 and v_fis = 2;
  v_rel := v_rel || format(E'\n%s 3 venda de 6 tira LJ primeiro: LJ=%s DP=%s CD=%s ledger=%s', case when v_ok then 'ok ' else 'ERRO' end, v_qlj, v_qdp, v_qcd, v_fis);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 4) Devolucao de 1 volta para a LJ
  perform register_stock_movement(v_item, 'devolucao', 1, 'manual', null, 'teste 0062', null);
  select stock_on_hand into v_qlj from item_stock_by_location where item_id = v_item and location_id = v_lj;
  v_ok := v_qlj = 1;
  v_rel := v_rel || format(E'\n%s 4 devolucao volta para a LJ: LJ=%s', case when v_ok then 'ok ' else 'ERRO' end, v_qlj);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 5) Reserva de 3 (pedido do site nao pago): vitrine 0, locais iguais
  perform register_stock_movement(v_item, 'reserva', 3, 'manual', null, 'teste 0062', null);
  select stock_on_hand into v_vit from item_stock_cd_public where item_id = v_item;
  select sum(stock_on_hand) into v_qlj from item_stock_by_location where item_id = v_item;
  v_ok := v_vit = 0 and v_qlj = 3;
  v_rel := v_rel || format(E'\n%s 5 reserva: vitrine 0 (sob consulta), locais somam 3 (%s/%s)', case when v_ok then 'ok ' else 'ERRO' end, v_vit, v_qlj);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 6) Cadastro tenta zerar o CD com tudo reservado: recusa e nao muda nada
  v_erro := '';
  begin
    update item_stock_by_location set stock_on_hand = 0 where item_id = v_item and location_id = v_cd;
  exception when others then
    v_erro := sqlerrm;
  end;
  select stock_on_hand into v_qcd from item_stock_by_location where item_id = v_item and location_id = v_cd;
  v_ok := v_erro like 'ESTOQUE_INSUFICIENTE%' and v_qcd = 2;
  v_rel := v_rel || format(E'\n%s 6 nao deixa baixar abaixo do reservado: CD=%s (%s)', case when v_ok then 'ok ' else 'ERRO' end, v_qcd, left(v_erro, 30));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 7) Libera a reserva e zera o CD pelo cadastro: ledger 1
  perform register_stock_movement(v_item, 'liberacao', 3, 'manual', null, 'teste 0062', null);
  update item_stock_by_location set stock_on_hand = 0 where item_id = v_item and location_id = v_cd;
  select stock_available, stock_on_hand into v_avail, v_fis from item_stock where item_id = v_item;
  v_ok := v_avail = 1 and v_fis = 1;
  v_rel := v_rel || format(E'\n%s 7 cadastro CD=0 vira ajuste no ledger: %s/%s', case when v_ok then 'ok ' else 'ERRO' end, v_avail, v_fis);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 8) Venda maior que o estoque: ESTOQUE_INSUFICIENTE
  v_erro := '';
  begin
    perform register_stock_movement(v_item, 'venda', 2, 'manual', null, 'teste 0062', null);
  exception when others then
    v_erro := sqlerrm;
  end;
  v_ok := v_erro like 'ESTOQUE_INSUFICIENTE%';
  v_rel := v_rel || format(E'\n%s 8 venda acima do estoque e barrada', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 9) Prioridades, gatilhos e leitura da vitrine
  v_ok := (select priority from stock_locations where id = v_lj) = 1
      and (select priority from stock_locations where id = v_dp) = 2
      and (select priority from stock_locations where id = v_cd) = 3
      and exists (select 1 from pg_trigger where tgname = 'trg_stock_movements_espelho_local' and tgenabled = 'O')
      and exists (select 1 from pg_trigger where tgname = 'trg_item_stock_by_location_ledger' and tgenabled = 'O')
      and has_table_privilege('anon', 'public.item_stock_cd_public', 'select')
      and not has_function_privilege('anon', 'public.estoque_local_para_ledger()', 'execute');
  v_rel := v_rel || format(E'\n%s 9 prioridade LJ=1 DP=2 CD=3, gatilhos ligados, vitrine publica', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 10) Apagar o produto continua funcionando
  v_erro := '';
  begin
    delete from item_stock_by_location where item_id = v_item;
    delete from catalog_items where id = v_item;
  exception when others then
    v_erro := sqlerrm;
  end;
  v_ok := v_erro = '' or v_erro like '%stock_movements%';
  v_rel := v_rel || format(E'\n%s 10 limpar o produto de teste (%s)', case when v_ok then 'ok ' else 'ERRO' end, coalesce(nullif(left(v_erro, 40), ''), 'sem erro'));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  raise exception E'TESTE 0062 % - falhas = % (nada foi gravado)%',
    case when v_falhas = 0 then 'OK' else 'FALHOU' end, v_falhas, v_rel;
end
$teste$;
