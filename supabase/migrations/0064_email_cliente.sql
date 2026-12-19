-- 0064_email_cliente.sql - cliente de e-mail completo (19/12/2026).
-- Pedido do Joaquim: caixa igual Gmail/Outlook, pastas de cliente com regra,
-- spam, lixo, rascunhos, estrela e várias contas (empresa, Gmail, Hotmail).
--
-- O que entra:
--   A) email_accounts: cada caixa (a da empresa via Resend, Gmail, Outlook).
--      A senha de app / token fica CIFRADA pelo servidor (credentials_enc,
--      AES-256-GCM com a chave EMAIL_CRED_KEY da Vercel). Nunca texto puro.
--   B) email_account_access: a "chave" do master. Gestor vê só as contas
--      dele (owner_user_id) e as liberadas aqui. Master vê todas.
--   C) email_folders: pastas criadas pelo usuário, com subpastas (parent_id).
--   D) email_rules: remetente/domínio/assunto -> pasta do cliente ou Spam.
--   E) email_messages ganha conta, pasta, estrela, lixo, Cco e rascunho.
--      Linhas antigas vão para a conta da empresa (Entrada/Enviados).
--      Um gatilho preenche conta e pasta e aplica as regras na chegada, então
--      o webhook atual da Resend continua funcionando sem mudar nada.
--   F) RLS: leitura da caixa só de quem pode ver a conta. Tabelas novas sem
--      policy (só o servidor, service_role, como nas 0005/0006/0010).
-- Regra 2: todo dado carrega tenant_id.

begin;

-- ---------------------------------------------------------- A) contas -----
create table if not exists email_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  kind text not null check (kind in ('empresa', 'gmail', 'outlook')),
  address text not null check (address ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  display_name text,
  owner_user_id uuid references profiles(id) on delete set null, -- null = conta da empresa
  active boolean not null default true,
  credentials_enc text,
  sync_state jsonb not null default '{}'::jsonb,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_email_accounts_endereco
  on email_accounts (tenant_id, lower(address));

create table if not exists email_account_access (
  account_id uuid not null references email_accounts(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  granted_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);

-- ----------------------------------------------------------- C) pastas ----
create table if not exists email_folders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  account_id uuid not null references email_accounts(id) on delete cascade,
  parent_id uuid references email_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_email_folders_nome
  on email_folders (account_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

-- pasta-mãe na mesma conta e sem ciclo (mover pasta para dentro dela mesma)
create or replace function email_folders_conferir()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_atual uuid;
  v_passos integer := 0;
begin
  if new.parent_id is null then
    return new;
  end if;
  if not exists (
    select 1 from email_folders f
     where f.id = new.parent_id and f.account_id = new.account_id
  ) then
    raise exception 'A pasta-mãe precisa ser da mesma conta.' using errcode = '23514';
  end if;
  v_atual := new.parent_id;
  while v_atual is not null loop
    if v_atual = new.id then
      raise exception 'Uma pasta não pode ficar dentro dela mesma.' using errcode = '23514';
    end if;
    v_passos := v_passos + 1;
    if v_passos > 20 then
      raise exception 'Pastas demais uma dentro da outra (máximo 20).' using errcode = '23514';
    end if;
    select f.parent_id into v_atual from email_folders f where f.id = v_atual;
  end loop;
  return new;
end;
$$;

drop trigger if exists trg_email_folders_conferir on email_folders;
create trigger trg_email_folders_conferir
  before insert or update of parent_id, account_id on email_folders
  for each row execute function email_folders_conferir();

-- ------------------------------------------------------------ D) regras ---
create table if not exists email_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  account_id uuid not null references email_accounts(id) on delete cascade,
  match_type text not null check (match_type in ('remetente', 'dominio', 'assunto')),
  pattern text not null check (length(btrim(pattern)) between 1 and 200),
  action text not null check (action in ('pasta', 'spam')),
  folder_id uuid references email_folders(id) on delete cascade,
  active boolean not null default true,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((action = 'pasta') = (folder_id is not null))
);

create unique index if not exists uq_email_rules_padrao
  on email_rules (account_id, match_type, lower(btrim(pattern)));

-- ------------------------------------------------ E) email_messages -------
alter table email_messages add column if not exists account_id uuid references email_accounts(id) on delete cascade;
alter table email_messages add column if not exists folder text;
alter table email_messages add column if not exists folder_id uuid references email_folders(id) on delete set null;
alter table email_messages add column if not exists starred boolean not null default false;
alter table email_messages add column if not exists trashed_at timestamptz;
alter table email_messages add column if not exists folder_before text;
alter table email_messages add column if not exists bcc_emails jsonb not null default '[]'::jsonb;
alter table email_messages add column if not exists remote_id text;

-- rascunho passa a ser um status válido
alter table email_messages drop constraint if exists email_messages_status_check;
alter table email_messages add constraint email_messages_status_check
  check (status in (
    'queued', 'sent', 'delivered', 'opened', 'clicked',
    'bounced', 'complained', 'received', 'failed', 'canceled', 'draft'
  ));

-- conta da empresa (a caixa que já existe: contato@ via Resend)
insert into email_accounts (tenant_id, kind, address, display_name)
select t.tenant_id, 'empresa', 'contato@nuvemdepapel.com.br', 'Nuvem de Papel'
  from (
    select '00000000-0000-0000-0000-000000000001'::uuid as tenant_id
    union
    select distinct tenant_id from email_messages
  ) t
on conflict do nothing;

update email_messages m
   set account_id = a.id
  from email_accounts a
 where m.account_id is null
   and a.tenant_id = m.tenant_id
   and a.kind = 'empresa';

update email_messages
   set folder = case
     when status = 'draft' then 'drafts'
     when direction = 'outbound' then 'sent'
     else 'inbox'
   end
 where folder is null;

alter table email_messages alter column account_id set not null;
alter table email_messages alter column folder set not null;

alter table email_messages drop constraint if exists email_messages_folder_check;
alter table email_messages add constraint email_messages_folder_check
  check (folder in ('inbox', 'sent', 'drafts', 'archive', 'spam', 'trash', 'custom'));

alter table email_messages drop constraint if exists email_messages_folder_custom_check;
alter table email_messages add constraint email_messages_folder_custom_check
  check ((folder = 'custom') = (folder_id is not null));

-- gestores que já usam a caixa continuam vendo a conta da empresa
insert into email_account_access (account_id, user_id)
select a.id, p.id
  from email_accounts a
  join profiles p on p.tenant_id = a.tenant_id
 where a.kind = 'empresa'
   and p.role = 'gerente'
   and p.status = 'ativo'
on conflict do nothing;

-- dedupe da chegada agora é por conta (o mesmo e-mail pode chegar em duas caixas)
drop index if exists uq_email_messages_dedupe_inbound;
create unique index if not exists uq_email_messages_dedupe_inbound
  on email_messages (account_id, external_message_id)
  where direction = 'inbound' and external_message_id is not null;

create index if not exists idx_email_messages_conta_pasta
  on email_messages (account_id, folder, created_at desc);

create index if not exists idx_email_messages_pasta_cliente
  on email_messages (folder_id, created_at desc)
  where folder_id is not null;

create index if not exists idx_email_messages_estrela
  on email_messages (account_id, created_at desc)
  where starred;

create index if not exists idx_email_messages_lixo
  on email_messages (trashed_at)
  where folder = 'trash';

create index if not exists idx_email_messages_remetente
  on email_messages (tenant_id, lower(from_email));

-- ao inserir: conta, pasta e regras de chegada
create or replace function email_messages_antes_inserir()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_regra record;
  v_remetente text;
  v_dominio text;
begin
  if new.account_id is null then
    select a.id into new.account_id
      from email_accounts a
     where a.tenant_id = new.tenant_id and a.kind = 'empresa'
     order by a.created_at
     limit 1;
  end if;

  if new.folder is null then
    new.folder := case
      when new.status = 'draft' then 'drafts'
      when new.direction = 'outbound' then 'sent'
      else 'inbox'
    end;
  end if;

  if new.direction = 'inbound' and new.folder = 'inbox' and new.account_id is not null then
    v_remetente := lower(btrim(coalesce(new.from_email, '')));
    v_dominio := split_part(v_remetente, '@', 2);
    select r.action, r.folder_id into v_regra
      from email_rules r
     where r.account_id = new.account_id
       and r.active
       and (
         (r.match_type = 'remetente' and lower(btrim(r.pattern)) = v_remetente)
         or (r.match_type = 'dominio' and v_dominio <> ''
             and (v_dominio = lower(btrim(r.pattern)) or v_dominio like '%.' || lower(btrim(r.pattern))))
         or (r.match_type = 'assunto'
             and position(lower(btrim(r.pattern)) in lower(coalesce(new.subject, ''))) > 0)
       )
     order by
       case r.match_type when 'remetente' then 0 when 'dominio' then 1 else 2 end,
       case r.action when 'spam' then 0 else 1 end,
       r.created_at
     limit 1;
    if found then
      if v_regra.action = 'spam' then
        new.folder := 'spam';
      else
        new.folder := 'custom';
        new.folder_id := v_regra.folder_id;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_email_messages_antes_inserir on email_messages;
create trigger trg_email_messages_antes_inserir
  before insert on email_messages
  for each row execute function email_messages_antes_inserir();

-- apagar uma pasta devolve as mensagens dela para a Entrada
create or replace function email_folders_antes_apagar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update email_messages
     set folder = 'inbox', folder_id = null, updated_at = now()
   where folder_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_email_folders_antes_apagar on email_folders;
create trigger trg_email_folders_antes_apagar
  before delete on email_folders
  for each row execute function email_folders_antes_apagar();

-- ------------------------------------------------------------- F) RLS -----
-- Quem pode ver uma conta: gestão ativa do mesmo tenant e (master, dono ou
-- liberado pela chave do master).
create or replace function email_pode_ver_conta(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from email_accounts a
      join profiles p on p.id = auth.uid()
                     and p.tenant_id = a.tenant_id
                     and p.status = 'ativo'
                     and p.role in ('master', 'gerente')
     where a.id = p_account
       and (
         p.role = 'master'
         or a.owner_user_id = p.id
         or exists (
           select 1 from email_account_access x
            where x.account_id = a.id and x.user_id = p.id
         )
       )
  );
$$;

revoke all on function email_pode_ver_conta(uuid) from public, anon;
grant execute on function email_pode_ver_conta(uuid) to authenticated;
revoke all on function email_folders_conferir() from public, anon, authenticated;
revoke all on function email_messages_antes_inserir() from public, anon, authenticated;
revoke all on function email_folders_antes_apagar() from public, anon, authenticated;

drop policy if exists "leitura da caixa (gestao)" on email_messages;
create policy "leitura da caixa (gestao)"
  on email_messages for select
  to authenticated
  using (email_pode_ver_conta(account_id));

alter table email_accounts enable row level security;
alter table email_account_access enable row level security;
alter table email_folders enable row level security;
alter table email_rules enable row level security;

revoke all on email_accounts, email_account_access, email_folders, email_rules from anon, authenticated;

commit;
