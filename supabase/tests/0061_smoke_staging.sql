-- 0061 - smoke comportamental. SO STAGING (grava e desfaz).
-- Tudo roda num DO que termina com raise exception: nada fica gravado.
-- Resultado vem na mensagem do erro: "SMOKE 0061: <ok>/<total> | <linhas>".
-- Item de teste: SKU-E2E-F3 (staging). Trocar o SKU se ele sumir.
do $$
declare
  v_item uuid;
  v_balcao uuid;
  r jsonb;
  v_doc text;
  v_ok int := 0;
  v_total int := 0;
  v_log text := '';
  v_err text;
  procedure_ok boolean;
begin
  select id into v_item from catalog_items where sku = 'SKU-E2E-F3';
  select id into v_balcao from customers
   where tenant_id = '00000000-0000-0000-0000-000000000001'
     and email = 'balcao@nuvemdepapel.com.br';

  -- S1: pix sem cliente + CPF valido com mascara -> balcao + documento so digitos
  r := manual_register_sale(
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
    'pix', 'varejo', 1, 0, null, null, null, 'smoke0061-s1-' || gen_random_uuid(),
    '529.982.247-25');
  select documento_cupom into v_doc from orders where id = (r->>'order_id')::uuid;
  procedure_ok := (r->>'customer_id')::uuid = v_balcao
              and (r->>'consumidor_final')::boolean
              and v_doc = '52998224725';
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S1 pix balcao+cpf=' || procedure_ok || '; ';

  -- S2: o balcao continua sem documento
  procedure_ok := (select documento is null from customers where id = v_balcao);
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S2 balcao sem doc=' || procedure_ok || '; ';

  -- S3: pix sem cupom -> documento_cupom nulo
  r := manual_register_sale(
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
    'pix', 'varejo', 1, 0, null, null, null, 'smoke0061-s3-' || gen_random_uuid(), null);
  select documento_cupom into v_doc from orders where id = (r->>'order_id')::uuid;
  procedure_ok := v_doc is null and (r->>'consumidor_final')::boolean;
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S3 pix sem cupom=' || procedure_ok || '; ';

  -- S4: cartao sem cliente -> liberado
  r := manual_register_sale(
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
    'cartao', 'varejo', 2, 0, null, null, null, 'smoke0061-s4-' || gen_random_uuid(), null);
  procedure_ok := (r->>'customer_id')::uuid = v_balcao;
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S4 cartao balcao=' || procedure_ok || '; ';

  -- S5: documento com 5 digitos -> recusa
  begin
    perform manual_register_sale(
      jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
      'pix', 'varejo', 1, 0, null, null, null, 'smoke0061-s5-' || gen_random_uuid(), '12345');
    v_err := 'nenhum';
  exception when others then v_err := sqlerrm;
  end;
  procedure_ok := v_err like 'DOCUMENTO_CUPOM_INVALIDO%';
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S5 doc invalido=' || procedure_ok || '; ';

  -- S6: fiado sem cliente -> recusa
  begin
    perform manual_register_sale(
      jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
      'fiado', 'varejo', 1, 0, null, null, null, 'smoke0061-s6-' || gen_random_uuid(), null);
    v_err := 'nenhum';
  exception when others then v_err := sqlerrm;
  end;
  procedure_ok := v_err like 'CLIENTE_OBRIGATORIO_PRAZO%';
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S6 fiado sem cliente=' || procedure_ok || '; ';

  -- S7: boleto sem cliente -> recusa
  begin
    perform manual_register_sale(
      jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)),
      'boleto', 'varejo', 1, 0, null, null, null, 'smoke0061-s7-' || gen_random_uuid(), null);
    v_err := 'nenhum';
  exception when others then v_err := sqlerrm;
  end;
  procedure_ok := v_err like 'CLIENTE_OBRIGATORIO_PRAZO%';
  v_total := v_total + 1; v_ok := v_ok + procedure_ok::int;
  v_log := v_log || 'S7 boleto sem cliente=' || procedure_ok || '; ';

  raise exception 'SMOKE 0061: %/% | %', v_ok, v_total, v_log;
end $$;
