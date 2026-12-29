-- Sprint 2: artigos, tabela de preço, proposta, pedido e aprovação de desconto.
create type crm.unidade as enum ('m','kg','pc');

create table crm.artigo (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z0-9._-]{1,40}$'),
  nome text not null check (length(nome) between 2 and 160),
  unidade crm.unidade not null,
  exige_lote boolean not null default true,
  codigo_externo text unique,
  ativo boolean not null default true
);
create table crm.artigo_cor (
  id uuid primary key default gen_random_uuid(),
  artigo_id uuid not null references crm.artigo(id),
  nome text not null check (length(nome) between 2 and 80),
  codigo_externo text unique,
  ativa boolean not null default true,
  unique (artigo_id, nome),
  unique (id, artigo_id)
);
create table crm.condicao_pagamento (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique check (length(nome) between 2 and 80),
  ativa boolean not null default true
);

create table crm.tabela_preco (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 2 and 80),
  inicio date not null,
  fim date,
  publicada boolean not null default false,
  criado_em timestamptz not null default now(),
  check (fim is null or fim >= inicio),
  exclude using gist (daterange(inicio, fim, '[]') with &&) where (publicada)
);
create table crm.tabela_preco_item (
  tabela_id uuid not null references crm.tabela_preco(id),
  artigo_id uuid not null references crm.artigo(id),
  preco numeric(14,4) not null check (preco > 0),
  primary key (tabela_id, artigo_id)
);
create function crm.preco_item_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select publicada from crm.tabela_preco where id = coalesce(new.tabela_id, old.tabela_id)) then
    raise exception 'Tabela publicada não muda. Crie uma nova tabela com a nova vigência.';
  end if;
  return coalesce(new, old);
end $$;
create trigger preco_item_guarda before insert or update or delete on crm.tabela_preco_item for each row execute function crm.preco_item_guarda();

create function crm.preco_vigente(p_artigo uuid, p_dia date default current_date) returns numeric language sql stable security definer set search_path = pg_catalog
  as $$ select i.preco from crm.tabela_preco t join crm.tabela_preco_item i on i.tabela_id = t.id
        where t.publicada and i.artigo_id = p_artigo and daterange(t.inicio, t.fim, '[]') @> p_dia $$;

create sequence crm.proposta_numero start 1001;
create sequence crm.pedido_numero start 10001;

create table crm.proposta (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('crm.proposta_numero'),
  conta_id uuid not null references crm.conta(id),
  contato_id uuid references crm.contato(id),
  representante_id uuid not null references crm.usuario(id),
  regiao_id uuid not null references crm.regiao(id),
  situacao text not null default 'rascunho' check (situacao in ('rascunho','enviada','aceita','recusada')),
  validade date not null,
  condicao_id uuid not null references crm.condicao_pagamento(id),
  desconto_pct numeric(5,2) not null default 0 check (desconto_pct >= 0 and desconto_pct < 100),
  subtotal numeric(16,2) not null default 0,
  total numeric(16,2) generated always as (round(subtotal * (1 - desconto_pct / 100), 2)) stored,
  observacao text check (length(observacao) <= 1000),
  motivo_recusa text,
  versao int not null default 1,
  criado_por uuid not null default crm.uid() references crm.usuario(id),
  criado_em timestamptz not null default now(),
  check (situacao <> 'recusada' or length(motivo_recusa) > 0)
);
create index on crm.proposta (conta_id);
create table crm.proposta_item (
  id uuid primary key default gen_random_uuid(),
  proposta_id uuid not null references crm.proposta(id),
  ordem int not null,
  artigo_id uuid not null,
  cor_id uuid not null,
  quantidade numeric(14,3) not null check (quantidade > 0 and quantidade < 10000000),
  unidade crm.unidade not null,
  preco numeric(14,4) not null check (preco > 0),
  total numeric(16,2) generated always as (round(quantidade * preco, 2)) stored,
  foreign key (cor_id, artigo_id) references crm.artigo_cor (id, artigo_id)
);
create index on crm.proposta_item (proposta_id);

create type crm.situacao_pedido as enum ('rascunho','em_aprovacao','confirmado','em_preparacao','entregue_parcial','entregue','cancelado');

create table crm.pedido (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('crm.pedido_numero'),
  codigo_externo text unique,
  origem text not null default 'crm' check (origem in ('crm','importacao')),
  conta_id uuid not null references crm.conta(id),
  contato_id uuid references crm.contato(id),
  representante_id uuid not null references crm.usuario(id),
  regiao_id uuid not null references crm.regiao(id),
  proposta_id uuid unique references crm.proposta(id),
  situacao crm.situacao_pedido not null default 'rascunho',
  data date not null default current_date,
  data_prometida date,
  condicao_id uuid not null references crm.condicao_pagamento(id),
  desconto_pct numeric(5,2) not null default 0 check (desconto_pct >= 0 and desconto_pct < 100),
  motivo_desconto text check (length(motivo_desconto) <= 500),
  subtotal numeric(16,2) not null default 0,
  total numeric(16,2) generated always as (round(subtotal * (1 - desconto_pct / 100), 2)) stored,
  observacao text check (length(observacao) <= 1000),
  motivo_cancelamento text check (length(motivo_cancelamento) <= 500),
  chave uuid unique,
  versao int not null default 1,
  criado_por uuid not null default crm.uid() references crm.usuario(id),
  criado_em timestamptz not null default now(),
  check (situacao in ('rascunho','em_aprovacao','cancelado') or data_prometida is not null or origem = 'importacao'),
  check (situacao <> 'cancelado' or origem = 'importacao' or length(motivo_cancelamento) > 0)
);
create index on crm.pedido (conta_id, data desc);
create index on crm.pedido (situacao, data_prometida);
create index on crm.pedido (data desc, numero desc);
create table crm.pedido_item (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references crm.pedido(id),
  ordem int not null,
  artigo_id uuid not null,
  cor_id uuid not null,
  quantidade numeric(14,3) not null check (quantidade > 0 and quantidade < 10000000),
  unidade crm.unidade not null,
  preco numeric(14,4) not null check (preco >= 0),
  total numeric(16,2) generated always as (round(quantidade * preco, 2)) stored,
  foreign key (cor_id, artigo_id) references crm.artigo_cor (id, artigo_id),
  unique (id, pedido_id)
);
create index on crm.pedido_item (pedido_id);

create table crm.pedido_evento (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references crm.pedido(id),
  de crm.situacao_pedido,
  para crm.situacao_pedido not null,
  motivo text,
  autor_id uuid references crm.usuario(id),
  em timestamptz not null default clock_timestamp()
);
create index on crm.pedido_evento (pedido_id, id);

create table crm.aprovacao (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references crm.pedido(id),
  nivel text not null check (nivel in ('gerente','diretora')),
  desconto_pct numeric(5,2) not null,
  total numeric(16,2) not null,
  motivo text not null check (length(motivo) between 3 and 500),
  situacao text not null default 'pendente' check (situacao in ('pendente','aprovada','recusada','cancelada')),
  solicitante_id uuid not null default crm.uid() references crm.usuario(id),
  decidido_por uuid references crm.usuario(id),
  comentario text check (length(comentario) <= 500),
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  check (decidido_por is distinct from solicitante_id or situacao = 'cancelada')
);
create unique index on crm.aprovacao (pedido_id) where situacao = 'pendente';

create function crm.limite_desconto(p crm.perfil) returns numeric language sql stable security definer set search_path = pg_catalog
  as $$ select case p when 'representante' then limite_representante when 'gerente' then limite_gerente when 'diretora' then 100 else 0 end from crm.configuracao $$;

-- Última barreira: mesmo com falha na API, o banco não aceita etapa fora de ordem nem desconto sem alçada.
create function crm.pedido_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare p crm.perfil := crm.perfil_atual(); importando boolean;
begin
  if tg_op = 'INSERT' then
    if new.situacao <> 'rascunho' then raise exception 'Todo pedido começa como rascunho.'; end if;
    return new;
  end if;
  new.versao := old.versao + 1;
  if (new.numero, new.origem, new.criado_por, new.criado_em, new.proposta_id) is distinct from (old.numero, old.origem, old.criado_por, old.criado_em, old.proposta_id) then
    raise exception 'Número, origem e proposta do pedido não mudam.';
  end if;
  if old.situacao in ('entregue','cancelado') then
    raise exception 'Pedido % não muda. Registre um ajuste com o motivo.', case old.situacao when 'entregue' then 'entregue' else 'cancelado' end;
  end if;
  if old.situacao <> 'rascunho' and
     (new.conta_id, new.contato_id, new.condicao_id, new.desconto_pct, new.motivo_desconto, new.subtotal, new.representante_id, new.regiao_id, new.data, new.data_prometida)
     is distinct from
     (old.conta_id, old.contato_id, old.condicao_id, old.desconto_pct, old.motivo_desconto, old.subtotal, old.representante_id, old.regiao_id, old.data, old.data_prometida) then
    raise exception 'Só pedido em rascunho pode ser alterado.';
  end if;
  if new.situacao <> old.situacao then
    importando := old.origem = 'importacao' and old.situacao = 'rascunho' and p in ('administrador','diretora');
    if not importando and not (old.situacao, new.situacao) in (
      ('rascunho','em_aprovacao'), ('rascunho','confirmado'), ('rascunho','cancelado'),
      ('em_aprovacao','confirmado'), ('em_aprovacao','rascunho'), ('em_aprovacao','cancelado'),
      ('confirmado','em_preparacao'), ('confirmado','cancelado'), ('confirmado','entregue_parcial'), ('confirmado','entregue'),
      ('em_preparacao','cancelado'), ('em_preparacao','entregue_parcial'), ('em_preparacao','entregue'),
      ('entregue_parcial','entregue')) then
      raise exception 'O pedido não pode passar de % para %.', old.situacao, new.situacao;
    end if;
    if new.situacao = 'confirmado' and not importando then
      if new.subtotal <= 0 then raise exception 'O pedido precisa de ao menos um item.'; end if;
      if new.desconto_pct > crm.limite_desconto('representante')
         and not (old.situacao = 'rascunho' and new.desconto_pct <= crm.limite_desconto(p))
         and not exists (select 1 from crm.aprovacao a where a.pedido_id = new.id and a.situacao = 'aprovada'
                         and a.desconto_pct = new.desconto_pct and a.total = round(new.subtotal * (1 - new.desconto_pct / 100), 2)) then
        raise exception 'O desconto deste pedido precisa de aprovação.';
      end if;
    end if;
    insert into crm.pedido_evento (pedido_id, de, para, motivo, autor_id)
    values (new.id, old.situacao, new.situacao, nullif(current_setting('app.motivo', true), ''), crm.uid());
  end if;
  return new;
end $$;
create trigger pedido_guarda before insert or update on crm.pedido for each row execute function crm.pedido_guarda();

create function crm.pedido_item_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select situacao from crm.pedido where id = coalesce(new.pedido_id, old.pedido_id)) <> 'rascunho' then
    raise exception 'Os itens só mudam enquanto o pedido é rascunho.';
  end if;
  return coalesce(new, old);
end $$;
create trigger pedido_item_guarda before insert or update or delete on crm.pedido_item for each row execute function crm.pedido_item_guarda();

create function crm.proposta_item_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select situacao from crm.proposta where id = coalesce(new.proposta_id, old.proposta_id)) <> 'rascunho' then
    raise exception 'Os itens só mudam enquanto a proposta é rascunho.';
  end if;
  return coalesce(new, old);
end $$;
create trigger proposta_item_guarda before insert or update or delete on crm.proposta_item for each row execute function crm.proposta_item_guarda();

create function crm.proposta_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  new.versao := old.versao + 1;
  if old.situacao in ('aceita','recusada') then raise exception 'Proposta encerrada não muda.'; end if;
  if old.situacao = 'enviada' and (new.situacao = 'rascunho' or
     (new.conta_id, new.condicao_id, new.desconto_pct, new.subtotal, new.validade) is distinct from (old.conta_id, old.condicao_id, old.desconto_pct, old.subtotal, old.validade)) then
    raise exception 'Proposta enviada não muda. Crie outra a partir dela.';
  end if;
  return new;
end $$;
create trigger proposta_guarda before update on crm.proposta for each row execute function crm.proposta_guarda();

-- Quem pede não decide, e cada nível só decide o que lhe cabe.
create function crm.aprovacao_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare p crm.perfil := crm.perfil_atual();
begin
  if tg_op = 'INSERT' then
    if new.situacao <> 'pendente' then raise exception 'A aprovação começa pendente.'; end if;
    return new;
  end if;
  if old.situacao <> 'pendente' then raise exception 'Este desconto já foi decidido.'; end if;
  if (new.pedido_id, new.nivel, new.desconto_pct, new.total, new.motivo, new.solicitante_id) is distinct from (old.pedido_id, old.nivel, old.desconto_pct, old.total, old.motivo, old.solicitante_id) then
    raise exception 'O pedido de aprovação não muda.';
  end if;
  if new.situacao = 'cancelada' then return new; end if;
  if new.decidido_por is distinct from crm.uid() then raise exception 'A decisão precisa ser de quem está usando o CRM.'; end if;
  if p not in ('gerente','diretora') or (p = 'gerente' and (old.nivel = 'diretora' or old.desconto_pct > crm.limite_desconto('gerente'))) then
    raise exception 'Este desconto está acima da sua alçada.';
  end if;
  return new;
end $$;
create trigger aprovacao_guarda before insert or update on crm.aprovacao for each row execute function crm.aprovacao_guarda();

-- ---------- Políticas ----------
alter table crm.artigo enable row level security;
alter table crm.artigo_cor enable row level security;
alter table crm.condicao_pagamento enable row level security;
alter table crm.tabela_preco enable row level security;
alter table crm.tabela_preco_item enable row level security;
alter table crm.proposta enable row level security;
alter table crm.proposta_item enable row level security;
alter table crm.pedido enable row level security;
alter table crm.pedido_item enable row level security;
alter table crm.pedido_evento enable row level security;
alter table crm.aprovacao enable row level security;

create policy ler on crm.artigo for select using ((select crm.perfil_atual()) is not null);
create policy escrever on crm.artigo for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy ler on crm.artigo_cor for select using ((select crm.perfil_atual()) is not null);
create policy escrever on crm.artigo_cor for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy ler on crm.condicao_pagamento for select using ((select crm.perfil_atual()) is not null);
create policy escrever on crm.condicao_pagamento for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy ler on crm.tabela_preco for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora','administrador'));
create policy escrever on crm.tabela_preco for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy ler on crm.tabela_preco_item for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora','administrador'));
create policy escrever on crm.tabela_preco_item for all using ((select crm.perfil_atual()) in ('administrador','diretora'));

create policy ler on crm.proposta for select using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy incluir on crm.proposta for insert with check (
  (select crm.perfil_atual()) in ('representante','gerente','diretora') and criado_por = (select crm.uid())
  and exists (select 1 from crm.conta c where c.id = conta_id));
create policy alterar on crm.proposta for update using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora') and exists (select 1 from crm.conta c where c.id = conta_id));
create policy tudo on crm.proposta_item for all using (exists (select 1 from crm.proposta p where p.id = proposta_id));

create policy ler on crm.pedido for select using (
  (select crm.perfil_atual()) in ('diretora','administrador','atendimento','qualidade')
  or ((select crm.perfil_atual()) in ('representante','gerente') and conta_id in (select id from crm.conta)));
create policy incluir on crm.pedido for insert with check (
  criado_por = (select crm.uid()) and exists (select 1 from crm.conta c where c.id = conta_id)
  and case origem when 'importacao' then (select crm.perfil_atual()) in ('administrador','diretora')
      else (select crm.perfil_atual()) in ('representante','gerente','diretora') end);
create policy alterar on crm.pedido for update using (
  ((select crm.perfil_atual()) in ('representante','gerente','diretora') and exists (select 1 from crm.conta c where c.id = conta_id))
  or ((select crm.perfil_atual()) = 'administrador' and origem = 'importacao'));
create policy ler on crm.pedido_item for select using (exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy escrever on crm.pedido_item for all using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora','administrador') and exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy ler on crm.pedido_evento for select using (exists (select 1 from crm.pedido p where p.id = pedido_id));

create policy ler on crm.aprovacao for select using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora') and exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy incluir on crm.aprovacao for insert with check (
  solicitante_id = (select crm.uid()) and (select crm.perfil_atual()) in ('representante','gerente') and exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy alterar on crm.aprovacao for update using (
  (select crm.perfil_atual()) in ('representante','gerente','diretora') and exists (select 1 from crm.pedido p where p.id = pedido_id));

grant select, insert, update on crm.artigo, crm.artigo_cor, crm.condicao_pagamento, crm.tabela_preco, crm.proposta, crm.pedido, crm.aprovacao to crm_app;
grant select, insert, update, delete on crm.tabela_preco_item, crm.proposta_item, crm.pedido_item to crm_app;
grant select on crm.pedido_evento to crm_app;
grant usage on sequence crm.proposta_numero, crm.pedido_numero to crm_app;

do $$ declare t text; begin
  foreach t in array array['artigo','artigo_cor','condicao_pagamento','tabela_preco','proposta','proposta_item','pedido','pedido_item','aprovacao'] loop
    execute format('create trigger auditar after insert or update or delete on crm.%I for each row execute function crm.auditar()', t);
  end loop;
end $$;
