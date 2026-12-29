-- Sprint 3: lote, entrega parcial, nota fiscal, encerramento de saldo e ajuste.
create table crm.lote (
  id uuid primary key default gen_random_uuid(),
  codigo text not null check (codigo ~ '^[A-Z0-9._/-]{1,40}$'),
  artigo_id uuid not null,
  cor_id uuid not null,
  codigo_externo text unique,
  criado_em timestamptz not null default now(),
  unique (codigo, artigo_id, cor_id),
  foreign key (cor_id, artigo_id) references crm.artigo_cor (id, artigo_id)
);
create table crm.entrega (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references crm.pedido(id),
  sequencia int not null,
  data date not null,
  nota_fiscal text not null check (length(nota_fiscal) between 1 and 60),
  chave uuid unique,
  autor_id uuid not null default crm.uid() references crm.usuario(id),
  criado_em timestamptz not null default now(),
  unique (pedido_id, sequencia),
  unique (id, pedido_id)
);
create index on crm.entrega (nota_fiscal);
create table crm.entrega_item (
  id uuid primary key default gen_random_uuid(),
  entrega_id uuid not null,
  pedido_id uuid not null,
  pedido_item_id uuid not null,
  quantidade numeric(14,3) not null check (quantidade > 0),
  unique (entrega_id, pedido_item_id),
  foreign key (entrega_id, pedido_id) references crm.entrega (id, pedido_id),
  foreign key (pedido_item_id, pedido_id) references crm.pedido_item (id, pedido_id)
);
create index on crm.entrega_item (pedido_item_id);
create index on crm.entrega_item (pedido_id);
create table crm.entrega_item_lote (
  entrega_item_id uuid not null references crm.entrega_item(id),
  lote_id uuid not null references crm.lote(id),
  quantidade numeric(14,3) not null check (quantidade > 0),
  primary key (entrega_item_id, lote_id)
);
create index on crm.entrega_item_lote (lote_id);

create table crm.pedido_ajuste (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references crm.pedido(id),
  tipo text not null check (tipo in ('quantidade','valor','nota','lote','outro')),
  descricao text not null check (length(descricao) between 3 and 500),
  valor numeric(16,2),
  motivo text not null check (length(motivo) between 3 and 500),
  autor_id uuid not null default crm.uid() references crm.usuario(id),
  criado_em timestamptz not null default now()
);
create index on crm.pedido_ajuste (pedido_id);

create function crm.entrega_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare ped crm.pedido;
begin
  select * into ped from crm.pedido where id = new.pedido_id;
  if ped.situacao not in ('confirmado','em_preparacao','entregue_parcial') and not (ped.origem = 'importacao' and ped.situacao = 'rascunho') then
    raise exception 'Só pedido confirmado recebe entrega.';
  end if;
  if new.data > current_date then raise exception 'A data da entrega não pode ser futura.'; end if;
  if new.data < ped.data then raise exception 'A entrega não pode ser anterior ao pedido.'; end if;
  return new;
end $$;
create trigger entrega_guarda before insert on crm.entrega for each row execute function crm.entrega_guarda();

create function crm.entrega_item_confere() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare pedida numeric; entregue numeric; tol numeric; lotes numeric; exige boolean; importado boolean;
begin
  select i.quantidade, a.exige_lote, p.origem = 'importacao' into pedida, exige, importado
    from crm.pedido_item i join crm.artigo a on a.id = i.artigo_id join crm.pedido p on p.id = i.pedido_id where i.id = new.pedido_item_id;
  select sum(quantidade) into entregue from crm.entrega_item where pedido_item_id = new.pedido_item_id;
  select tolerancia_entrega_pct into tol from crm.configuracao;
  if entregue > pedida * (1 + tol / 100) then
    raise exception 'A entrega passa da quantidade pedida.';
  end if;
  select coalesce(sum(quantidade), 0) into lotes from crm.entrega_item_lote where entrega_item_id = new.id;
  if (exige and not importado or lotes > 0) and lotes <> new.quantidade then
    raise exception 'A soma dos lotes precisa ser igual à quantidade entregue.';
  end if;
  return null;
end $$;
create constraint trigger entrega_item_confere after insert on crm.entrega_item deferrable initially deferred
  for each row execute function crm.entrega_item_confere();

create function crm.entrega_item_lote_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from crm.entrega_item e join crm.pedido_item i on i.id = e.pedido_item_id
                 join crm.lote l on l.artigo_id = i.artigo_id and l.cor_id = i.cor_id where e.id = new.entrega_item_id and l.id = new.lote_id) then
    raise exception 'O lote é de outro artigo ou cor.';
  end if;
  if (select e.criado_em from crm.entrega e join crm.entrega_item i on i.entrega_id = e.id where i.id = new.entrega_item_id) <> now() then
    raise exception 'Os lotes são informados junto com a entrega.';
  end if;
  return new;
end $$;
create trigger entrega_item_lote_guarda before insert on crm.entrega_item_lote for each row execute function crm.entrega_item_lote_guarda();

-- Localiza ou cria o lote. O representante não enxerga lotes de outras carteiras, então a busca é feita aqui.
create function crm.lote_obter(p_artigo uuid, p_cor uuid, p_codigo text) returns uuid language plpgsql volatile security definer set search_path = pg_catalog as $$
declare r uuid;
begin
  if crm.perfil_atual() is null or crm.perfil_atual() not in ('representante','gerente','diretora','administrador') then
    raise exception 'Seu perfil não registra lote.' using errcode = '42501';
  end if;
  insert into crm.lote (codigo, artigo_id, cor_id) values (p_codigo, p_artigo, p_cor) on conflict (codigo, artigo_id, cor_id) do nothing;
  select id into r from crm.lote where codigo = p_codigo and artigo_id = p_artigo and cor_id = p_cor;
  return r;
end $$;

-- Pedido só fecha como entregue com tudo entregue, ou com o motivo do saldo encerrado.
create function crm.pedido_entregue_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.situacao in ('entregue','entregue_parcial') and old.situacao <> new.situacao
     and not exists (select 1 from crm.entrega where pedido_id = new.id) then
    raise exception 'Registre a entrega antes de mudar a etapa.';
  end if;
  if new.situacao = 'entregue' and old.situacao <> 'entregue' and nullif(current_setting('app.motivo', true), '') is null and exists (
     select 1 from crm.pedido_item i where i.pedido_id = new.id
       and coalesce((select sum(e.quantidade) from crm.entrega_item e where e.pedido_item_id = i.id), 0) < i.quantidade) then
    raise exception 'Ainda há saldo a entregar. Encerre o saldo com um motivo.';
  end if;
  return new;
end $$;
create trigger pedido_guarda_entregue before update on crm.pedido for each row execute function crm.pedido_entregue_guarda();

alter table crm.lote enable row level security;
alter table crm.entrega enable row level security;
alter table crm.entrega_item enable row level security;
alter table crm.entrega_item_lote enable row level security;
alter table crm.pedido_ajuste enable row level security;

create policy ler on crm.entrega for select using (exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy incluir on crm.entrega for insert with check (
  autor_id = (select crm.uid()) and (select crm.perfil_atual()) in ('representante','gerente','diretora','administrador')
  and exists (select 1 from crm.pedido p where p.id = pedido_id and ((select crm.perfil_atual()) <> 'administrador' or p.origem = 'importacao')));
create policy ler on crm.entrega_item for select using (exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy incluir on crm.entrega_item for insert with check (
  exists (select 1 from crm.entrega e where e.id = entrega_id and e.autor_id = (select crm.uid()) and e.criado_em = now()));
create policy ler on crm.entrega_item_lote for select using (exists (select 1 from crm.entrega_item i where i.id = entrega_item_id));
create policy incluir on crm.entrega_item_lote for insert with check (exists (select 1 from crm.entrega_item i where i.id = entrega_item_id));
create policy ler on crm.lote for select using (
  (select crm.perfil_atual()) in ('diretora','administrador','atendimento','qualidade')
  or exists (select 1 from crm.entrega_item_lote l where l.lote_id = id));
create policy ler on crm.pedido_ajuste for select using (exists (select 1 from crm.pedido p where p.id = pedido_id));
create policy incluir on crm.pedido_ajuste for insert with check (
  autor_id = (select crm.uid()) and (select crm.perfil_atual()) in ('gerente','diretora')
  and exists (select 1 from crm.pedido p where p.id = pedido_id and p.situacao = 'entregue'));

grant select, insert on crm.entrega, crm.entrega_item, crm.entrega_item_lote, crm.pedido_ajuste to crm_app;
grant select on crm.lote to crm_app;

create trigger auditar after insert on crm.lote for each row execute function crm.auditar();
create trigger auditar after insert on crm.entrega for each row execute function crm.auditar();
create trigger auditar after insert on crm.pedido_ajuste for each row execute function crm.auditar();

revoke execute on all functions in schema crm from public;
grant execute on all functions in schema crm to crm_app;
