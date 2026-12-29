-- Sprint 1: conta, contato, consentimento, grupo econômico, carteira e importação.

-- CNPJ alfanumérico: valor de cada caractere = código ASCII - 48 (Receita Federal, em vigor desde julho de 2026).
create function crm.cnpj_valido(p text) returns boolean language plpgsql immutable strict set search_path = pg_catalog as $$
declare
  pesos int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  n int; i int; soma int; resto int; dv int;
begin
  if p !~ '^[0-9A-Z]{12}[0-9]{2}$' or p ~ '^(.)\1{13}$' then return false; end if;
  for n in 12..13 loop
    soma := 0;
    for i in 1..n loop
      soma := soma + (ascii(substr(p, i, 1)) - 48) * pesos[13 - n + i];
    end loop;
    resto := soma % 11;
    dv := case when resto < 2 then 0 else 11 - resto end;
    if dv <> ascii(substr(p, n + 1, 1)) - 48 then return false; end if;
  end loop;
  return true;
end $$;

create function crm.normaliza(p text) returns text language sql immutable parallel safe set search_path = pg_catalog
  as $$ select lower(public.unaccent('public.unaccent'::regdictionary, coalesce(p, ''))) $$;

create type crm.tipo_conta as enum ('confeccao','marca','lojista');

create table crm.conta (
  id uuid primary key default gen_random_uuid(),
  cnpj text not null unique check (crm.cnpj_valido(cnpj)),
  razao_social text not null check (length(razao_social) between 2 and 200),
  nome_fantasia text not null check (length(nome_fantasia) between 2 and 200),
  tipo crm.tipo_conta not null,
  segmentos text[] not null check (cardinality(segmentos) > 0 and segmentos <@ array['praia','intima','esportiva','outro']),
  uf crm.uf not null,
  cidade text not null check (length(cidade) between 2 and 120),
  matriz_id uuid references crm.conta(id) check (matriz_id <> id),
  representante_id uuid not null references crm.usuario(id),
  regiao_id uuid not null references crm.regiao(id),
  codigo_externo text unique,
  observacao text check (length(observacao) <= 2000),
  ativa boolean not null default true,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  busca text generated always as (crm.normaliza(nome_fantasia || ' ' || razao_social || ' ' || cidade) || ' ' || lower(cnpj)) stored
);
create index on crm.conta (representante_id);
create index on crm.conta (regiao_id);
create index on crm.conta (matriz_id);
create index on crm.conta using gin (busca public.gin_trgm_ops);

create table crm.contato (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references crm.conta(id),
  nome text not null check (length(nome) between 2 and 120),
  papel text not null check (papel in ('compras','financeiro','qualidade','diretoria','logistica','outro')),
  email text check (length(email) <= 200),
  telefone text check (length(telefone) <= 30),
  principal boolean not null default false,
  anonimizado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index on crm.contato (conta_id);
create unique index on crm.contato (conta_id) where principal and anonimizado_em is null;

-- Cada autorização ou recusa vira uma linha nova; vale a mais recente.
create table crm.consentimento (
  id bigint generated always as identity primary key,
  contato_id uuid not null references crm.contato(id),
  canal text not null check (canal in ('email','whatsapp')),
  concedido boolean not null,
  origem text not null check (length(origem) between 2 and 200),
  autor_id uuid not null default crm.uid() references crm.usuario(id),
  em timestamptz not null default now()
);
create index on crm.consentimento (contato_id, canal, id desc);

create table crm.carteira (
  id bigint generated always as identity primary key,
  conta_id uuid not null references crm.conta(id),
  representante_id uuid not null references crm.usuario(id),
  regiao_id uuid not null references crm.regiao(id),
  inicio timestamptz not null default now(),
  fim timestamptz,
  motivo text,
  autor_id uuid references crm.usuario(id),
  exclude using gist (conta_id with =, tstzrange(inicio, fim) with &&)
);
create unique index on crm.carteira (conta_id) where fim is null;

create function crm.conta_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare p crm.perfil := crm.perfil_atual();
begin
  if tg_op = 'UPDATE' then
    new.versao := old.versao + 1;
    if p = 'representante' and (new.representante_id, new.regiao_id, new.cnpj, new.ativa) is distinct from (old.representante_id, old.regiao_id, old.cnpj, old.ativa) then
      raise exception 'Só a gerência pode mudar CNPJ, situação ou responsável da conta.';
    end if;
    if p = 'administrador' and (new.razao_social, new.nome_fantasia, new.cnpj, new.matriz_id, new.observacao) is distinct from (old.razao_social, old.nome_fantasia, old.cnpj, old.matriz_id, old.observacao)
       and current_setting('app.importacao', true) is distinct from 'sim' then
      raise exception 'O administrador só transfere contas, não altera o cadastro.';
    end if;
  end if;
  if tg_op = 'INSERT' or (new.representante_id, new.regiao_id) is distinct from (old.representante_id, old.regiao_id) then
    if not exists (select 1 from crm.usuario where id = new.representante_id and perfil = 'representante' and ativo) then
      raise exception 'O responsável pela conta precisa ser um representante ativo.';
    end if;
    -- A região vem do representante. Se ele atende mais de uma, vale a que contém o estado da conta.
    if new.regiao_id is null or not exists (select 1 from crm.representante_regiao where representante_id = new.representante_id and regiao_id = new.regiao_id) then
      select rr.regiao_id into new.regiao_id from crm.representante_regiao rr
        left join crm.regiao_uf u on u.regiao_id = rr.regiao_id and u.uf = new.uf
        where rr.representante_id = new.representante_id order by (u.uf is not null) desc, rr.principal desc limit 1;
      if new.regiao_id is null then raise exception 'O representante ainda não tem região definida.'; end if;
    end if;
  end if;
  if new.matriz_id is not null and (tg_op = 'INSERT' or new.matriz_id is distinct from old.matriz_id) then
    if exists (select 1 from crm.conta where id = new.matriz_id and matriz_id is not null) then
      raise exception 'A conta escolhida como matriz já é filial de outra.';
    end if;
    if exists (select 1 from crm.conta where matriz_id = new.id) then
      raise exception 'Esta conta tem filiais e não pode virar filial.';
    end if;
  end if;
  return new;
end $$;
create trigger conta_guarda before insert or update on crm.conta for each row execute function crm.conta_guarda();

create function crm.conta_carteira() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare agora timestamptz := clock_timestamp();
begin
  if tg_op = 'UPDATE' and (new.representante_id, new.regiao_id) is not distinct from (old.representante_id, old.regiao_id) then return null; end if;
  update crm.carteira set fim = agora where conta_id = new.id and fim is null;
  insert into crm.carteira (conta_id, representante_id, regiao_id, inicio, motivo, autor_id)
  values (new.id, new.representante_id, new.regiao_id, agora,
          coalesce(nullif(current_setting('app.motivo', true), ''), case when tg_op = 'INSERT' then 'Cadastro' else 'Alteração' end), crm.uid());
  return null;
end $$;
create trigger conta_carteira after insert or update on crm.conta for each row execute function crm.conta_carteira();

create function crm.usuario_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (old.ativo and not new.ativo) or new.perfil <> old.perfil then
    if exists (select 1 from crm.conta where representante_id = old.id and ativa) then
      raise exception 'Transfira as contas deste representante antes de continuar.';
    end if;
    if exists (select 1 from crm.regiao where gerente_id = old.id and ativa) then
      raise exception 'Defina outro gerente para a região antes de continuar.';
    end if;
    if old.perfil = 'administrador' and not exists (select 1 from crm.usuario where perfil = 'administrador' and ativo and id <> old.id) then
      raise exception 'O CRM precisa de ao menos um administrador ativo.';
    end if;
  end if;
  return new;
end $$;
create trigger usuario_guarda before update on crm.usuario for each row execute function crm.usuario_guarda();

-- Ao mudar o representante de região, as contas precisam acompanhar.
create function crm.representante_regiao_saida() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if exists (select 1 from crm.conta where representante_id = old.representante_id and regiao_id = old.regiao_id)
     and not exists (select 1 from crm.representante_regiao where representante_id = old.representante_id and regiao_id = old.regiao_id) then
    raise exception 'O representante tem contas nesta região. Transfira as contas antes.';
  end if;
  return null;
end $$;
create constraint trigger representante_regiao_saida after delete on crm.representante_regiao
  deferrable initially deferred for each row execute function crm.representante_regiao_saida();

alter table crm.conta enable row level security;
alter table crm.contato enable row level security;
alter table crm.consentimento enable row level security;
alter table crm.carteira enable row level security;

create policy ler on crm.conta for select using (
  (select crm.perfil_atual()) in ('diretora','administrador','atendimento','qualidade','marketing')
  or ((select crm.perfil_atual()) = 'gerente' and regiao_id = any((select crm.minhas_regioes())::uuid[]))
  or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid())));
create policy incluir on crm.conta for insert with check (
  (select crm.perfil_atual()) in ('diretora','administrador')
  or ((select crm.perfil_atual()) = 'gerente' and regiao_id = any((select crm.minhas_regioes())::uuid[]))
  or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid())));
create policy alterar on crm.conta for update using (
  (select crm.perfil_atual()) in ('diretora','administrador')
  or ((select crm.perfil_atual()) = 'gerente' and regiao_id = any((select crm.minhas_regioes())::uuid[]))
  or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid())));

-- Contato é dado pessoal: qualidade, marketing e administrador não leem.
create policy ler on crm.contato for select using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora','atendimento')
  and exists (select 1 from crm.conta c where c.id = conta_id));
create policy incluir on crm.contato for insert with check (
  (select crm.perfil_atual()) in ('representante','gerente','diretora','administrador')
  and exists (select 1 from crm.conta c where c.id = conta_id));
create policy alterar on crm.contato for update using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora')
  and exists (select 1 from crm.conta c where c.id = conta_id));
create policy ler on crm.consentimento for select using (exists (select 1 from crm.contato c where c.id = contato_id));
create policy incluir on crm.consentimento for insert with check (
  autor_id = (select crm.uid()) and (select crm.perfil_atual()) in ('representante','gerente','diretora')
  and exists (select 1 from crm.contato c where c.id = contato_id));
create policy ler on crm.carteira for select using (exists (select 1 from crm.conta c where c.id = conta_id));

grant select, insert, update on crm.conta, crm.contato to crm_app;
grant select, insert on crm.consentimento to crm_app;
grant select on crm.carteira to crm_app;

create trigger auditar after insert or update or delete on crm.conta for each row execute function crm.auditar();
create trigger auditar after insert or update or delete on crm.contato for each row execute function crm.auditar('{nome,email,telefone}');

-- ---------- Importação em duas etapas ----------
create table crm.importacao (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('contas','pedidos')),
  arquivo text not null check (length(arquivo) <= 200),
  situacao text not null default 'conferencia' check (situacao in ('conferencia','gravada','descartada')),
  autor_id uuid not null default crm.uid() references crm.usuario(id),
  criado_em timestamptz not null default now(),
  concluida_em timestamptz,
  gravados int
);
create table crm.importacao_linha (
  importacao_id uuid not null references crm.importacao(id) on delete cascade,
  linha int not null,
  dados jsonb not null,
  erros text[] not null default '{}',
  ignorada boolean not null default false,
  primary key (importacao_id, linha)
);
alter table crm.importacao enable row level security;
alter table crm.importacao_linha enable row level security;
create policy tudo on crm.importacao for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy tudo on crm.importacao_linha for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
grant select, insert, update on crm.importacao to crm_app;
grant select, insert, update, delete on crm.importacao_linha to crm_app;
create trigger auditar after insert or update on crm.importacao for each row execute function crm.auditar();
