-- Sprint 0: esquemas, identidade, perfis, regiões, configuração e auditoria.
-- Os papéis crm_app (regras do CRM) e crm_auth (login) são criados pelo executor de migrações.
create extension if not exists btree_gist;
create extension if not exists pg_trgm;
create extension if not exists unaccent;

revoke all on schema public from public;
grant usage on schema public to crm_app, crm_auth;

create schema auth;
create schema crm;
grant usage on schema auth to crm_auth;
grant usage on schema crm to crm_app;

-- ---------- Tabelas do serviço de identidade (Better Auth 1.7) ----------
create table auth."user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default current_timestamp not null, "updatedAt" timestamptz default current_timestamp not null, "twoFactorEnabled" boolean);
create table auth."session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default current_timestamp not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references auth."user" ("id") on delete cascade);
create table auth."account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references auth."user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default current_timestamp not null, "updatedAt" timestamptz not null);
create table auth."verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default current_timestamp not null, "updatedAt" timestamptz default current_timestamp not null);
create table auth."twoFactor" ("id" text not null primary key, "secret" text not null, "backupCodes" text not null, "userId" text not null references auth."user" ("id") on delete cascade, "verified" boolean, "failedVerificationCount" integer, "lockedUntil" timestamptz);
create table auth."rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
create index on auth."session" ("userId");
create index on auth."account" ("userId");
create index on auth."verification" ("identifier");
create index on auth."twoFactor" ("secret");
create index on auth."twoFactor" ("userId");
create table auth.tentativa_login (
  id bigint generated always as identity primary key,
  email_hash text not null,
  em timestamptz not null default now()
);
create index on auth.tentativa_login (email_hash, em);
grant select, insert, update, delete on all tables in schema auth to crm_auth;
grant usage on all sequences in schema auth to crm_auth;

-- ---------- Usuários e equipe comercial ----------
create type crm.perfil as enum
  ('representante','gerente','diretora','atendimento','qualidade','marketing','cliente','administrador');

create table crm.usuario (
  id uuid primary key default gen_random_uuid(),
  auth_id text unique,
  nome text not null check (length(nome) between 2 and 120),
  email text not null unique check (email = lower(email)),
  perfil crm.perfil not null,
  ativo boolean not null default true,
  meta_mensal numeric(14,2) check (meta_mensal >= 0),
  substituto_id uuid references crm.usuario(id),
  codigo_externo text unique,
  criado_em timestamptz not null default now()
);

create table crm.convite (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references crm.usuario(id),
  token_hash text not null unique,
  expira_em timestamptz not null,
  usado_em timestamptz,
  criado_por uuid references crm.usuario(id),
  criado_em timestamptz not null default now()
);

create table crm.regiao (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique check (length(nome) between 2 and 60),
  gerente_id uuid references crm.usuario(id),
  meta_mensal numeric(14,2) check (meta_mensal >= 0),
  ativa boolean not null default true
);
create index on crm.regiao (gerente_id);

create domain crm.uf as text check (value in
 ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'));

create table crm.regiao_uf (
  regiao_id uuid not null references crm.regiao(id) on delete cascade,
  uf crm.uf not null,
  primary key (regiao_id, uf)
);
create table crm.representante_regiao (
  representante_id uuid not null references crm.usuario(id),
  regiao_id uuid not null references crm.regiao(id),
  principal boolean not null default true,
  primary key (representante_id, regiao_id)
);
create unique index on crm.representante_regiao (representante_id) where principal;
create table crm.representante_uf (
  representante_id uuid not null references crm.usuario(id),
  uf crm.uf not null,
  primary key (representante_id, uf)
);

-- Regras que ainda dependem de confirmação do comercial ficam aqui, e não no código.
create table crm.configuracao (
  id boolean primary key default true check (id),
  limite_representante numeric(5,2) not null default 8 check (limite_representante between 0 and 100),
  limite_gerente numeric(5,2) not null default 15 check (limite_gerente between 0 and 100),
  uf_em_uma_regiao boolean not null default true,
  representante_uma_regiao boolean not null default true,
  tolerancia_entrega_pct numeric(5,2) not null default 0 check (tolerancia_entrega_pct between 0 and 20),
  dias_validade_proposta int not null default 15 check (dias_validade_proposta between 1 and 180),
  check (limite_representante <= limite_gerente)
);
insert into crm.configuracao default values;

-- ---------- Contexto de quem está usando ----------
-- A API abre cada transação com set_config('app.usuario_id', ...). Sem isso, nada é visível.
create function crm.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('app.usuario_id', true), '')::uuid $$;

create function crm.perfil_atual() returns crm.perfil language sql stable security definer set search_path = pg_catalog
  as $$ select u.perfil from crm.usuario u where u.id = crm.uid() and u.ativo $$;

create function crm.minhas_regioes() returns uuid[] language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce(array_agg(r.id), '{}') from crm.regiao r
        where r.gerente_id = crm.uid() and crm.perfil_atual() = 'gerente' $$;

create function crm.regioes_do_representante() returns uuid[] language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce(array_agg(rr.regiao_id), '{}') from crm.representante_regiao rr where rr.representante_id = crm.uid() $$;

create function crm.representantes_da_gerencia() returns uuid[] language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce(array_agg(distinct rr.representante_id), '{}') from crm.representante_regiao rr
        where rr.regiao_id = any(crm.minhas_regioes()) $$;

-- Nome para históricos, sem abrir o cadastro completo do colega.
create function crm.nome_usuario(p uuid) returns text language sql stable security definer set search_path = pg_catalog
  as $$ select u.nome from crm.usuario u where u.id = p and crm.perfil_atual() is not null $$;
create function crm.nome_regiao(p uuid) returns text language sql stable security definer set search_path = pg_catalog
  as $$ select r.nome from crm.regiao r where r.id = p and crm.perfil_atual() is not null $$;

-- Usada só para montar a sessão, depois que o serviço de identidade validou o acesso.
create function crm.usuario_da_sessao(p_auth_id text)
  returns table (id uuid, nome text, email text, perfil crm.perfil) language sql stable security definer set search_path = pg_catalog
  as $$ select u.id, u.nome, u.email, u.perfil from crm.usuario u where u.auth_id = p_auth_id and u.ativo and u.perfil <> 'cliente' $$;

create function crm.convite_valido(p_hash text)
  returns table (usuario_id uuid, nome text, email text, auth_id text) language sql stable security definer set search_path = pg_catalog
  as $$ select u.id, u.nome, u.email, u.auth_id from crm.convite c join crm.usuario u on u.id = c.usuario_id
        where c.token_hash = p_hash and c.usado_em is null and c.expira_em > now() and u.ativo $$;

-- Consome o convite uma única vez, mesmo com duas chamadas ao mesmo tempo.
create function crm.convite_consumir(p_hash text)
  returns table (usuario_id uuid, nome text, email text, auth_id text) language sql volatile security definer set search_path = pg_catalog
  as $$ with c as (update crm.convite set usado_em = now()
          where token_hash = p_hash and usado_em is null and expira_em > now() returning usuario_id)
        select u.id, u.nome, u.email, u.auth_id from c join crm.usuario u on u.id = c.usuario_id where u.ativo $$;
create function crm.convite_vincular(p_hash text, p_auth_id text) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ update crm.usuario u set auth_id = p_auth_id from crm.convite c
        where c.token_hash = p_hash and c.usado_em > now() - interval '1 minute' and u.id = c.usuario_id and u.auth_id is null $$;

-- ---------- Auditoria: só recebe inclusões ----------
create table crm.auditoria (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  usuario_id uuid,
  ip text,
  requisicao text,
  acao text not null,
  tabela text,
  registro text,
  antes jsonb,
  depois jsonb
);
create index on crm.auditoria (em desc);
create index on crm.auditoria (tabela, registro);

create function crm.auditar() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  a jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  d jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  ocultar text[] := coalesce(tg_argv[0], '{}')::text[];
  c text;
  reg text := coalesce(d->>'id', a->>'id', d->>'regiao_id', a->>'regiao_id', d->>'representante_id', a->>'representante_id');
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(k, a->k), '{}'), coalesce(jsonb_object_agg(k, d->k), '{}') into a, d
      from jsonb_object_keys(d) k where (d->k) is distinct from (a->k);
    if d = '{}'::jsonb then return null; end if;
  end if;
  -- Dado pessoal não é copiado para a auditoria: fica registrado só que mudou.
  foreach c in array ocultar loop
    if a ? c then a := jsonb_set(a, array[c], '"(oculto)"'); end if;
    if d ? c then d := jsonb_set(d, array[c], '"(oculto)"'); end if;
  end loop;
  insert into crm.auditoria (usuario_id, ip, requisicao, acao, tabela, registro, antes, depois)
  values (crm.uid(), nullif(current_setting('app.ip', true), ''), nullif(current_setting('app.requisicao', true), ''),
          case tg_op when 'INSERT' then 'incluiu' when 'UPDATE' then 'alterou' else 'excluiu' end, tg_table_name, reg, a, d);
  return null;
end $$;

create function crm.auditar_evento(p_usuario uuid, p_ip text, p_acao text, p_detalhe jsonb) returns void
  language sql volatile security definer set search_path = pg_catalog
  as $$ insert into crm.auditoria (usuario_id, ip, acao, depois) values (p_usuario, p_ip, p_acao, p_detalhe) $$;

-- ---------- Regras da equipe ----------
create function crm.regiao_uf_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select uf_em_uma_regiao from crm.configuracao) and exists
     (select 1 from crm.regiao_uf x join crm.regiao r on r.id = x.regiao_id and r.ativa where x.uf = new.uf and x.regiao_id <> new.regiao_id) then
    raise exception 'O estado % já pertence a outra região.', new.uf;
  end if;
  return new;
end $$;
create trigger regiao_uf_guarda before insert or update on crm.regiao_uf for each row execute function crm.regiao_uf_guarda();

create function crm.representante_regiao_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select perfil from crm.usuario where id = new.representante_id) is distinct from 'representante' then
    raise exception 'Só representantes são ligados a uma região.';
  end if;
  if (select representante_uma_regiao from crm.configuracao) and exists
     (select 1 from crm.representante_regiao x where x.representante_id = new.representante_id and x.regiao_id <> new.regiao_id) then
    raise exception 'Cada representante responde a uma só região.';
  end if;
  return new;
end $$;
create trigger representante_regiao_guarda before insert or update on crm.representante_regiao for each row execute function crm.representante_regiao_guarda();

create function crm.regiao_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.gerente_id is not null and not exists (select 1 from crm.usuario where id = new.gerente_id and perfil = 'gerente' and ativo) then
    raise exception 'O responsável pela região precisa ser um gerente ativo.';
  end if;
  return new;
end $$;
create trigger regiao_guarda before insert or update on crm.regiao for each row execute function crm.regiao_guarda();

-- ---------- Políticas por linha ----------
alter table crm.usuario enable row level security;
alter table crm.convite enable row level security;
alter table crm.regiao enable row level security;
alter table crm.regiao_uf enable row level security;
alter table crm.representante_regiao enable row level security;
alter table crm.representante_uf enable row level security;
alter table crm.configuracao enable row level security;
alter table crm.auditoria enable row level security;

create policy ler on crm.usuario for select using (
  id = (select crm.uid())
  or (select crm.perfil_atual()) in ('diretora','administrador')
  or id = any((select crm.representantes_da_gerencia())::uuid[]));
create policy incluir on crm.usuario for insert with check ((select crm.perfil_atual()) = 'administrador');
create policy alterar on crm.usuario for update using ((select crm.perfil_atual()) = 'administrador');

create policy admin on crm.convite for all using ((select crm.perfil_atual()) = 'administrador');

create policy ler on crm.regiao for select using (
  (select crm.perfil_atual()) in ('diretora','administrador')
  or id = any((select crm.minhas_regioes())::uuid[])
  or id = any((select crm.regioes_do_representante())::uuid[]));
create policy escrever on crm.regiao for all using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.regiao_uf for select using ((select crm.perfil_atual()) is not null);
create policy escrever on crm.regiao_uf for all using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.representante_regiao for select using (
  representante_id = (select crm.uid()) or (select crm.perfil_atual()) in ('diretora','administrador')
  or regiao_id = any((select crm.minhas_regioes())::uuid[]));
create policy escrever on crm.representante_regiao for all using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.representante_uf for select using (
  representante_id = (select crm.uid()) or (select crm.perfil_atual()) in ('diretora','administrador')
  or representante_id = any((select crm.representantes_da_gerencia())::uuid[]));
create policy escrever on crm.representante_uf for all using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.configuracao for select using ((select crm.perfil_atual()) is not null);
create policy alterar on crm.configuracao for update using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.auditoria for select using ((select crm.perfil_atual()) = 'administrador');

grant select, insert, update on crm.usuario, crm.convite, crm.regiao to crm_app;
grant select, insert, update, delete on crm.regiao_uf, crm.representante_regiao, crm.representante_uf to crm_app;
grant select, update on crm.configuracao to crm_app;
grant select on crm.auditoria to crm_app;

create trigger auditar after insert or update or delete on crm.usuario for each row execute function crm.auditar();
create trigger auditar after insert or update or delete on crm.convite for each row execute function crm.auditar('{token_hash}');
create trigger auditar after insert or update or delete on crm.regiao for each row execute function crm.auditar();
create trigger auditar after insert or update or delete on crm.regiao_uf for each row execute function crm.auditar();
create trigger auditar after insert or update or delete on crm.representante_regiao for each row execute function crm.auditar();
create trigger auditar after insert or update or delete on crm.representante_uf for each row execute function crm.auditar();
create trigger auditar after update on crm.configuracao for each row execute function crm.auditar();
