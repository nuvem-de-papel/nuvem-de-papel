-- 0061_documento_cupom.sql - Venda direta sem cadastro (consumidor balcao)
-- + CPF/CNPJ opcional no comprovante nao fiscal.
--
-- Regra do cliente (24/11/2026), igual ao PDV:
--   * venda direta (balcao, retirada, telefone) NAO exige cadastro: o cliente
--     e o consumidor balcao - o MESMO registro que o PDV usa
--     (balcao@nuvemdepapel.com.br, 0015:212-223). Nada de e-mail ou cliente
--     novo: a funcao so PROCURA o balcao; se nao existir, recusa
--     (BALCAO_AUSENTE) em vez de criar;
--   * pix, dinheiro, debito e cartao liberados sem cadastro;
--   * boleto e fiado: regra a confirmar com o cliente -> continuam exigindo
--     cliente identificado (CLIENTE_OBRIGATORIO_PRAZO);
--   * "Quer CPF ou CNPJ no cupom?": o documento vai em orders.documento_cupom
--     (so digitos, 11 ou 14). O digito verificador e conferido na server
--     action (documentoValido, src/lib/documento.ts). O documento NUNCA vai
--     para o registro do Cliente Balcao (ele e compartilhado por todas as
--     vendas sem cadastro);
--   * o comprovante com CPF/CNPJ continua NAO FISCAL (NFC-e nao credenciada).
--
-- O corpo da funcao e o da 0040 com tres mudancas: parametro novo
-- p_documento_cupom, ramo "sem cliente = balcao" e a coluna no insert de
-- orders. Assinatura muda -> DROP da antiga (senao vira sobrecarga) e
-- revoke/grant de novo.

begin;

alter table orders add column if not exists documento_cupom text;

alter table orders drop constraint if exists orders_documento_cupom_check;
alter table orders add constraint orders_documento_cupom_check
  check (documento_cupom is null or documento_cupom ~ '^([0-9]{11}|[0-9]{14})$');

comment on column orders.documento_cupom is
  'CPF (11) ou CNPJ (14) so com digitos, impresso no comprovante NAO fiscal da venda direta. DV conferido na server action. Nao e o documento do cliente.';

drop function if exists public.manual_register_sale(
  jsonb, text, sales_channel, integer, numeric, uuid, jsonb, jsonb, text);

create or replace function manual_register_sale(
  p_items jsonb,
  p_payment_method text,
  p_channel sales_channel default 'varejo',
  p_installments integer default 1,
  p_discount numeric default 0,
  p_customer_id uuid default null,
  p_customer jsonb default null,
  p_entrega jsonb default null,
  p_idempotency_key text default null,
  p_documento_cupom text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := '00000000-0000-0000-0000-000000000001';
  v_key text := coalesce(nullif(trim(coalesce(p_idempotency_key, '')), ''), '');
  v_order uuid;
  v_customer uuid;
  v_balcao uuid;
  v_title uuid;
  v_inst uuid;
  v_entrega uuid;
  v_sub numeric(12,2) := 0;
  v_desc numeric(12,2) := coalesce(p_discount, 0);
  v_total numeric(12,2);
  v_base numeric(12,2);
  v_amount numeric(12,2);
  v_price numeric;
  v_doc text;
  v_cupom text := nullif(regexp_replace(coalesce(p_documento_cupom, ''), '[^0-9]', '', 'g'), '');
  v_dup jsonb;
  rec record;
begin
  if length(v_key) < 8 then
    raise exception 'CHAVE_IDEMPOTENCIA_INVALIDA';
  end if;
  if p_payment_method not in ('dinheiro', 'pix', 'debito', 'cartao', 'boleto', 'fiado') then
    raise exception 'FORMA_PAGAMENTO_INVALIDA: %', p_payment_method;
  end if;
  if p_installments is null or p_installments < 1 or p_installments > 12 then
    raise exception 'PARCELAS_INVALIDAS';
  end if;
  if p_payment_method in ('dinheiro', 'pix', 'debito') and p_installments <> 1 then
    raise exception 'PARCELAS_SO_NO_PRAZO';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'CARRINHO_VAZIO';
  end if;
  if v_desc < 0 then
    raise exception 'DESCONTO_INVALIDO';
  end if;
  if v_cupom is not null and v_cupom !~ '^([0-9]{11}|[0-9]{14})$' then
    raise exception 'DOCUMENTO_CUPOM_INVALIDO';
  end if;

  -- idempotencia: a mesma chave nunca cria duas vendas.
  select jsonb_build_object('order_id', o.id, 'total', o.total_amount,
                            'duplicate', true)
    into v_dup
    from orders o
   where o.tenant_id = v_tenant and o.idempotency_key = v_key;
  if v_dup is not null then
    return v_dup;
  end if;

  -- consumidor balcao: o mesmo registro do PDV. So procura, nunca cria.
  select id into v_balcao from customers
   where tenant_id = v_tenant and email = 'balcao@nuvemdepapel.com.br';

  -- cliente: existente (ativo), criacao rapida PF/PJ ou consumidor balcao.
  v_customer := p_customer_id;
  if v_customer is not null then
    select id into v_customer from customers
     where id = v_customer and tenant_id = v_tenant and ativo;
    if v_customer is null then
      raise exception 'CLIENTE_INEXISTENTE_OU_BLOQUEADO';
    end if;
  elsif p_customer is not null and jsonb_typeof(p_customer) = 'object' then
    v_doc := regexp_replace(coalesce(p_customer->>'documento', ''), '[^0-9]', '', 'g');
    if coalesce(nullif(trim(p_customer->>'nome'), ''), '') = '' then
      raise exception 'CLIENTE_NOME_OBRIGATORIO';
    end if;
    if v_doc !~ '^[0-9]{11}$|^[0-9]{14}$' then
      raise exception 'CLIENTE_DOCUMENTO_INVALIDO: %', v_doc;
    end if;
    if coalesce(nullif(trim(p_customer->>'telefone'), ''), '') !~ '^[0-9]{10,11}$' then
      raise exception 'CLIENTE_TELEFONE_INVALIDO';
    end if;
    select id into v_customer from customers
     where tenant_id = v_tenant and documento = v_doc;
    if v_customer is not null then
      select id into v_customer from customers
       where id = v_customer and tenant_id = v_tenant and ativo;
      if v_customer is null then
        raise exception 'CLIENTE_BLOQUEADO';
      end if;
    else
      insert into customers (tenant_id, name, email, documento, telefone,
                             whatsapp, cep, logradouro, numero, complemento,
                             bairro, cidade, uf)
      values (v_tenant,
              nullif(trim(p_customer->>'nome'), ''),
              'vendamanual-' || left(gen_random_uuid()::text, 8) || '@nuvemdepapel.com.br',
              v_doc,
              regexp_replace(coalesce(p_customer->>'telefone', ''), '[^0-9]', '', 'g'),
              nullif(regexp_replace(coalesce(p_customer->>'whatsapp', ''), '[^0-9]', '', 'g'), ''),
              nullif(regexp_replace(coalesce(p_customer->>'cep', ''), '[^0-9]', '', 'g'), ''),
              nullif(trim(coalesce(p_customer->>'logradouro', '')), ''),
              nullif(trim(coalesce(p_customer->>'numero', '')), ''),
              nullif(trim(coalesce(p_customer->>'complemento', '')), ''),
              nullif(trim(coalesce(p_customer->>'bairro', '')), ''),
              nullif(trim(coalesce(p_customer->>'cidade', '')), ''),
              nullif(upper(trim(coalesce(p_customer->>'uf', ''))), ''))
      returning id into v_customer;
    end if;
  else
    if v_balcao is null then
      raise exception 'BALCAO_AUSENTE';
    end if;
    v_customer := v_balcao;
  end if;

  -- boleto e fiado: so com cliente identificado (regra a confirmar).
  if p_payment_method in ('boleto', 'fiado')
     and v_balcao is not null and v_customer = v_balcao then
    raise exception 'CLIENTE_OBRIGATORIO_PRAZO';
  end if;

  for rec in
    select elem->>'item_id' as item_id,
           (elem->>'quantity')::integer as quantity
      from jsonb_array_elements(p_items) as elem
  loop
    if rec.item_id is null
       or rec.item_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'ITEM_INVALIDO: %', rec.item_id;
    end if;
    if rec.quantity is null or rec.quantity < 1 or rec.quantity > 99999 then
      raise exception 'QUANTIDADE_INVALIDA';
    end if;
  end loop;

  if p_entrega is not null then
    if jsonb_typeof(p_entrega) <> 'object'
       or coalesce(nullif(trim(p_entrega->>'logradouro'), ''), '') = '' then
      raise exception 'ENTREGA_ENDERECO_INVALIDO';
    end if;
    if coalesce(p_entrega->>'prazo', '') <> ''
       and coalesce(p_entrega->>'prazo', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'ENTREGA_PRAZO_INVALIDO';
    end if;
  end if;

  insert into orders
    (tenant_id, customer_id, channel, status, total_amount, payment_method,
     idempotency_key, origem, etapa, convertido_em, venda_numero, condicao,
     discount_amount, documento_cupom)
  values
    (v_tenant, v_customer, p_channel, 'pago', 0, p_payment_method, v_key,
     'manual', 'venda', now(),
     'V-' || lpad(nextval('seq_venda_numero')::text, 4, '0'),
     case when p_installments > 1 then p_installments || 'x' else 'À vista' end,
     v_desc, v_cupom)
  returning id into v_order;

  for rec in
    select elem->>'item_id' as item_id_raw,
           (elem->>'item_id')::uuid as item_id,
           (elem->>'quantity')::integer as quantity
      from jsonb_array_elements(p_items) as elem
  loop
    select resolve_price(rec.item_id, p_channel, rec.quantity)
      into v_price
      from catalog_items ci
     where ci.id = rec.item_id
       and ci.tenant_id = v_tenant
       and ci.active;
    if v_price is null then
      raise exception 'SEM_PRECO_OU_INATIVO: %', rec.item_id;
    end if;

    v_sub := v_sub + v_price * rec.quantity;

    insert into order_items
      (tenant_id, order_id, item_id, sku, name, unit_price, quantity, total)
    select v_tenant, v_order, ci.id, ci.sku, ci.name, v_price, rec.quantity,
           v_price * rec.quantity
      from catalog_items ci
     where ci.id = rec.item_id and ci.tenant_id = v_tenant;

    perform register_stock_movement(
      rec.item_id, 'venda', rec.quantity, 'order', v_order, 'venda manual', null);
  end loop;

  if v_sub <= 0 then
    raise exception 'TOTAL_INVALIDO';
  end if;
  if v_desc >= v_sub then
    raise exception 'DESCONTO_EXCEDE_SUBTOTAL';
  end if;
  v_total := v_sub - v_desc;

  update orders set total_amount = v_total where id = v_order;

  v_title := gen_random_uuid();
  insert into financial_titles
    (id, tenant_id, code, direction, status, principal_amount, issue_date,
     due_date, source_type, source_id, customer_id, idempotency_key)
  values
    (v_title, v_tenant, 'FIN-' || upper(substr(v_title::text, 1, 8)),
     'receivable', 'aberto', v_total, current_date,
     case p_payment_method
       when 'cartao' then (current_date + make_interval(months => p_installments))::date
       when 'boleto' then (current_date + 3 + make_interval(months => p_installments - 1))::date
       else (current_date + 30 + make_interval(months => p_installments - 1))::date
     end,
     'manual', v_order, v_customer, v_key || ':titulo');

  v_base := trunc(v_total / p_installments, 2);
  if v_base = 0 then
    raise exception 'VALOR_PARCELA_INVALIDA';
  end if;
  for i in 1..p_installments loop
    v_amount := case
      when i = p_installments then v_total - v_base * (p_installments - 1)
      else v_base
    end;
    insert into financial_installments
      (tenant_id, title_id, number, due_date, principal_amount)
    values
      (v_tenant, v_title, i,
       case p_payment_method
         when 'cartao' then (current_date + make_interval(months => i))::date
         when 'boleto' then (current_date + 3 + make_interval(months => i - 1))::date
         else (current_date + 30 + make_interval(months => i - 1))::date
       end, v_amount)
    returning id into v_inst;
  end loop;

  if p_payment_method in ('dinheiro', 'pix', 'debito') then
    perform financial_settle(
      v_inst, v_total, p_payment_method, v_key || ':baixa', 'venda manual');
  end if;

  if p_entrega is not null then
    insert into entregas
      (tenant_id, order_id, status, endereco, transportadora, prazo, observacao)
    values
      (v_tenant, v_order, 'aguardando',
       jsonb_build_object(
         'cep', nullif(regexp_replace(coalesce(p_entrega->>'cep', ''), '[^0-9]', '', 'g'), ''),
         'logradouro', nullif(trim(coalesce(p_entrega->>'logradouro', '')), ''),
         'numero', nullif(trim(coalesce(p_entrega->>'numero', '')), ''),
         'complemento', nullif(trim(coalesce(p_entrega->>'complemento', '')), ''),
         'bairro', nullif(trim(coalesce(p_entrega->>'bairro', '')), ''),
         'cidade', nullif(trim(coalesce(p_entrega->>'cidade', '')), ''),
         'uf', nullif(upper(trim(coalesce(p_entrega->>'uf', ''))), '')),
       nullif(trim(coalesce(p_entrega->>'transportadora', '')), ''),
       nullif(coalesce(p_entrega->>'prazo', ''), '')::date,
       nullif(trim(coalesce(p_entrega->>'observacao', '')), ''))
    returning id into v_entrega;
  end if;

  return jsonb_build_object(
    'order_id', v_order,
    'customer_id', v_customer,
    'title_id', v_title,
    'entrega_id', v_entrega,
    'total', v_total,
    'subtotal', v_sub,
    'desconto', v_desc,
    'consumidor_final', coalesce(v_customer = v_balcao, false),
    'documento_cupom', v_cupom,
    'duplicate', false
  );
end $$;

revoke execute on function manual_register_sale(jsonb, text, sales_channel, integer, numeric, uuid, jsonb, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function manual_register_sale(jsonb, text, sales_channel, integer, numeric, uuid, jsonb, jsonb, text, text)
  to service_role;

commit;
