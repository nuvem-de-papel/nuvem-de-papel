-- 0064 - teste do cliente de e-mail (contas, pastas, regras, lixo, acesso).
-- Cria usuários, contas, pastas, regras e mensagens de teste e DESFAZ TUDO no
-- fim: a resposta sempre vem como mensagem vermelha.
-- Esperado: "TESTE 0064 OK - falhas = 0".
do $teste$
declare
  v_tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  v_master constant uuid := '30000000-0000-4000-8000-000000006401';
  v_dono constant uuid := '30000000-0000-4000-8000-000000006402';
  v_outro constant uuid := '30000000-0000-4000-8000-000000006403';
  v_empresa uuid;
  v_gmail uuid;
  v_cliente uuid;
  v_sub uuid;
  v_msg uuid;
  v_falhas integer := 0;
  v_rel text := '';
  v_ok boolean;
  v_erro text;
  v_txt text;
  v_n integer;
  v_pasta uuid;
begin
  -- 1) estrutura
  v_ok := to_regclass('public.email_accounts') is not null
      and to_regclass('public.email_account_access') is not null
      and to_regclass('public.email_folders') is not null
      and to_regclass('public.email_rules') is not null;
  v_rel := v_rel || format(E'\n%s 1 tabelas novas existem', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  select bool_and(c.relrowsecurity) into v_ok
    from pg_class c
   where c.oid in ('public.email_accounts'::regclass, 'public.email_account_access'::regclass,
                   'public.email_folders'::regclass, 'public.email_rules'::regclass);
  v_ok := v_ok and not has_table_privilege('authenticated', 'public.email_accounts', 'select')
               and not has_table_privilege('anon', 'public.email_accounts', 'select');
  v_rel := v_rel || format(E'\n%s 2 RLS ligada e senhas cifradas fora do alcance de anon/authenticated', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 3) mensagens antigas foram para a conta da empresa
  select id into v_empresa from email_accounts where tenant_id = v_tenant and kind = 'empresa' order by created_at limit 1;
  select count(*) into v_n from email_messages where account_id is null or folder is null;
  v_ok := v_empresa is not null and v_n = 0;
  v_rel := v_rel || format(E'\n%s 3 conta da empresa existe e nenhuma mensagem sem conta/pasta (sem conta: %s)', case when v_ok then 'ok ' else 'ERRO' end, v_n);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- cenario: master, dono do Gmail e um gestor sem acesso
  insert into auth.users (id, email) values
    (v_master, 'master-0064@e2e.local'), (v_dono, 'dono-0064@e2e.local'), (v_outro, 'outro-0064@e2e.local');
  insert into profiles (id, tenant_id, email, full_name, role, status) values
    (v_master, v_tenant, 'master-0064@e2e.local', 'Master 0064', 'master', 'ativo'),
    (v_dono, v_tenant, 'dono-0064@e2e.local', 'Dono 0064', 'gerente', 'ativo'),
    (v_outro, v_tenant, 'outro-0064@e2e.local', 'Outro 0064', 'gerente', 'ativo');
  insert into email_accounts (tenant_id, kind, address, display_name, owner_user_id)
  values (v_tenant, 'gmail', 'teste0064@gmail.com', 'Gmail 0064', v_dono)
  returning id into v_gmail;

  -- 4) chegada sem conta nem pasta: vai para a empresa, Entrada
  insert into email_messages (tenant_id, direction, status, from_email, subject)
  values (v_tenant, 'inbound', 'received', 'alguem@exemplo.com.br', 'Teste 0064')
  returning id into v_msg;
  select account_id::text || '/' || folder into v_txt from email_messages where id = v_msg;
  v_ok := v_txt = v_empresa::text || '/inbox';
  v_rel := v_rel || format(E'\n%s 4 chegada sem conta cai na Entrada da empresa', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 5) envio vai para Enviados; rascunho para Rascunhos
  insert into email_messages (tenant_id, direction, status, from_email, subject, account_id)
  values (v_tenant, 'outbound', 'queued', 'teste0064@gmail.com', 'Envio 0064', v_gmail),
         (v_tenant, 'outbound', 'draft', 'teste0064@gmail.com', 'Rascunho 0064', v_gmail);
  select string_agg(folder, ',' order by subject) into v_txt from email_messages where account_id = v_gmail;
  v_ok := v_txt = 'sent,drafts';
  v_rel := v_rel || format(E'\n%s 5 envio em Enviados e rascunho em Rascunhos (veio %s)', case when v_ok then 'ok ' else 'ERRO' end, v_txt);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 6) pasta do cliente com subpasta; pasta não entra nela mesma
  insert into email_folders (tenant_id, account_id, name) values (v_tenant, v_gmail, 'Cliente Mariana') returning id into v_cliente;
  insert into email_folders (tenant_id, account_id, name, parent_id) values (v_tenant, v_gmail, 'Orçamentos', v_cliente) returning id into v_sub;
  v_erro := '';
  begin
    update email_folders set parent_id = v_sub where id = v_cliente;
  exception when others then v_erro := sqlerrm;
  end;
  v_ok := v_erro like '%dentro dela mesma%';
  v_rel := v_rel || format(E'\n%s 6 subpasta criada e ciclo recusado (%s)', case when v_ok then 'ok ' else 'ERRO' end, left(v_erro, 50));
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 7) nome repetido na mesma pasta-mãe é recusado
  v_erro := '';
  begin
    insert into email_folders (tenant_id, account_id, name) values (v_tenant, v_gmail, 'cliente mariana');
  exception when unique_violation then v_erro := 'dup';
  end;
  v_ok := v_erro = 'dup';
  v_rel := v_rel || format(E'\n%s 7 pasta com nome repetido recusada', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 8) regra por remetente leva para a pasta do cliente
  insert into email_rules (tenant_id, account_id, match_type, pattern, action, folder_id)
  values (v_tenant, v_gmail, 'remetente', 'Mariana@Exemplo.com.br', 'pasta', v_cliente);
  insert into email_messages (tenant_id, direction, status, from_email, subject, account_id, external_message_id)
  values (v_tenant, 'inbound', 'received', 'mariana@exemplo.com.br', 'Orçamento', v_gmail, '<m1-0064@x>')
  returning id into v_msg;
  select folder || '/' || coalesce(folder_id::text, '-') into v_txt from email_messages where id = v_msg;
  v_ok := v_txt = 'custom/' || v_cliente::text;
  v_rel := v_rel || format(E'\n%s 8 e-mail do cliente cai direto na pasta dele', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 9) regra por domínio (também subdomínio) e regra de spam
  insert into email_rules (tenant_id, account_id, match_type, pattern, action, folder_id)
  values (v_tenant, v_gmail, 'dominio', 'graficaaquarela.com.br', 'pasta', v_sub);
  insert into email_rules (tenant_id, account_id, match_type, pattern, action)
  values (v_tenant, v_gmail, 'remetente', 'promo@spam.example', 'spam');
  insert into email_messages (tenant_id, direction, status, from_email, subject, account_id, external_message_id) values
    (v_tenant, 'inbound', 'received', 'nf@vendas.graficaaquarela.com.br', 'NF', v_gmail, '<m2-0064@x>'),
    (v_tenant, 'inbound', 'received', 'promo@spam.example', 'Ganhe', v_gmail, '<m3-0064@x>'),
    (v_tenant, 'inbound', 'received', 'livre@exemplo.org', 'Oi', v_gmail, '<m4-0064@x>');
  select string_agg(folder, ',' order by external_message_id) into v_txt
    from email_messages where account_id = v_gmail and external_message_id in ('<m2-0064@x>', '<m3-0064@x>', '<m4-0064@x>');
  v_ok := v_txt = 'custom,spam,inbox';
  v_rel := v_rel || format(E'\n%s 9 domínio vai para a pasta, spam vai para o Spam, resto na Entrada (veio %s)', case when v_ok then 'ok ' else 'ERRO' end, v_txt);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 10) o mesmo Message-ID pode chegar em duas contas, mas não duas vezes na mesma
  insert into email_messages (tenant_id, direction, status, from_email, subject, account_id, external_message_id)
  values (v_tenant, 'inbound', 'received', 'x@exemplo.org', 'Dup', v_empresa, '<m4-0064@x>');
  v_erro := '';
  begin
    insert into email_messages (tenant_id, direction, status, from_email, subject, account_id, external_message_id)
    values (v_tenant, 'inbound', 'received', 'x@exemplo.org', 'Dup', v_gmail, '<m4-0064@x>');
  exception when unique_violation then v_erro := 'dup';
  end;
  v_ok := v_erro = 'dup';
  v_rel := v_rel || format(E'\n%s 10 duplicata recusada só dentro da mesma conta', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 11) pasta "custom" sem folder_id é recusada
  v_erro := '';
  begin
    update email_messages set folder = 'custom', folder_id = null where id = v_msg;
  exception when check_violation then v_erro := 'check';
  end;
  v_ok := v_erro = 'check';
  v_rel := v_rel || format(E'\n%s 11 mensagem em pasta de cliente exige a pasta', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 12) apagar a pasta do cliente devolve as mensagens (também da subpasta) para a Entrada
  delete from email_folders where id = v_cliente;
  select count(*) into v_n from email_messages
   where account_id = v_gmail and external_message_id in ('<m1-0064@x>', '<m2-0064@x>') and folder = 'inbox' and folder_id is null;
  v_ok := v_n = 2 and not exists (select 1 from email_rules where account_id = v_gmail and action = 'pasta');
  v_rel := v_rel || format(E'\n%s 12 pasta apagada: mensagens voltam para a Entrada e as regras dela saem (%s de 2)', case when v_ok then 'ok ' else 'ERRO' end, v_n);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 13) acesso: master vê tudo, dono vê a dele, outro gestor não vê
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', v_master), true);
  v_ok := email_pode_ver_conta(v_gmail) and email_pode_ver_conta(v_empresa);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', v_dono), true);
  v_ok := v_ok and email_pode_ver_conta(v_gmail);
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', v_outro), true);
  v_ok := v_ok and not email_pode_ver_conta(v_gmail);
  v_rel := v_rel || format(E'\n%s 13 master vê tudo, dono vê a conta dele, outro gestor não vê', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 14) chave do master libera; RLS da caixa segue a chave
  insert into email_account_access (account_id, user_id, granted_by) values (v_gmail, v_outro, v_master);
  v_erro := '';
  begin
    execute 'set local role authenticated';
    select count(*) into v_n from email_messages where account_id = v_gmail;
    execute 'reset role';
  exception when others then
    v_erro := sqlerrm;
    execute 'reset role';
  end;
  v_ok := v_erro = '' and email_pode_ver_conta(v_gmail) and v_n = 6;
  v_rel := v_rel || format(E'\n%s 14 com a chave ligada o outro gestor lê a caixa (6 esperadas, veio %s%s)',
    case when v_ok then 'ok ' else 'ERRO' end, coalesce(v_n::text, 'nada'),
    case when v_erro = '' then '' else '; erro: ' || left(v_erro, 60) end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  -- 15) sem a chave, a RLS esconde tudo
  delete from email_account_access where account_id = v_gmail and user_id = v_outro;
  begin
    execute 'set local role authenticated';
    select count(*) into v_n from email_messages where account_id = v_gmail;
    execute 'reset role';
  exception when others then
    v_n := -1;
    execute 'reset role';
  end;
  v_ok := v_n = 0;
  v_rel := v_rel || format(E'\n%s 15 chave desligada: o outro gestor não vê nada (veio %s)', case when v_ok then 'ok ' else 'ERRO' end, v_n);
  if not v_ok then v_falhas := v_falhas + 1; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 16) rascunho é status válido e a pasta é preenchida mesmo vinda de código antigo
  select count(*) into v_n from email_messages where account_id = v_gmail and status = 'draft' and folder = 'drafts';
  v_ok := v_n = 1;
  v_rel := v_rel || format(E'\n%s 16 rascunho aceito', case when v_ok then 'ok ' else 'ERRO' end);
  if not v_ok then v_falhas := v_falhas + 1; end if;

  raise exception E'TESTE 0064 % - falhas = % (nada foi gravado)%',
    case when v_falhas = 0 then 'OK' else 'FALHOU' end, v_falhas, v_rel;
end
$teste$;
