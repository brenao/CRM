-- Sprint 4: caso, etapas, categorias, prazos em horas úteis e avisos.
alter table crm.configuracao
  add expediente_inicio time not null default '08:00',
  add expediente_fim time not null default '18:00',
  add aviso_antes_horas int not null default 4 check (aviso_antes_horas between 0 and 40),
  add limite_solucao_atendimento numeric(14,2) not null default 1000 check (limite_solucao_atendimento >= 0),
  add limite_solucao_gerente numeric(14,2) not null default 10000 check (limite_solucao_gerente >= 0),
  add casos_por_lote int not null default 3 check (casos_por_lote between 2 and 20),
  add lider_atendimento_id uuid references crm.usuario(id),
  add constraint expediente_ordem check (expediente_fim > expediente_inicio),
  add constraint limites_solucao_ordem check (limite_solucao_atendimento <= limite_solucao_gerente);

-- O cliente usa um portal separado: para as regras internas, é como se ele não existisse.
create or replace function crm.perfil_atual() returns crm.perfil language sql stable security definer set search_path = pg_catalog
  as $$ select u.perfil from crm.usuario u where u.id = crm.uid() and u.ativo and u.perfil <> 'cliente' $$;

-- ---------- Horas úteis ----------
create table crm.feriado (dia date primary key, nome text not null check (length(nome) between 2 and 80));
insert into crm.feriado (dia, nome)
  select make_date(a, m, d), n from generate_series(2026, 2030) a, (values (1,1,'Confraternização Universal'),(4,21,'Tiradentes'),(5,1,'Dia do Trabalho'),(9,7,'Independência'),
    (10,12,'Nossa Senhora Aparecida'),(11,2,'Finados'),(11,15,'Proclamação da República'),(11,20,'Consciência Negra'),(12,25,'Natal')) f(m,d,n);
insert into crm.feriado values ('2026-04-03','Sexta-feira Santa'),('2027-03-26','Sexta-feira Santa'),('2028-04-14','Sexta-feira Santa'),('2029-03-30','Sexta-feira Santa'),('2030-04-19','Sexta-feira Santa');

create function crm.dia_util(p date) returns boolean language sql stable security definer set search_path = pg_catalog
  as $$ select extract(isodow from p) < 6 and not exists (select 1 from crm.feriado f where f.dia = p) $$;
create function crm.jornada() returns int language sql stable security definer set search_path = pg_catalog
  as $$ select (extract(epoch from expediente_fim - expediente_inicio) / 60)::int from crm.configuracao $$;

create function crm.somar_uteis(p_de timestamptz, p_minutos int) returns timestamptz language plpgsql stable security definer set search_path = pg_catalog as $$
declare t timestamp := p_de at time zone 'America/Sao_Paulo'; ini time; fim time; falta numeric := p_minutos; livre numeric;
begin
  select expediente_inicio, expediente_fim into ini, fim from crm.configuracao;
  for i in 1..3000 loop
    if not crm.dia_util(t::date) or t::time >= fim then t := (t::date + 1) + time '00:00'; continue; end if;
    if t::time < ini then t := t::date + ini; end if;
    livre := extract(epoch from (t::date + fim) - t) / 60;
    if falta <= livre then return (t + make_interval(secs => falta * 60)) at time zone 'America/Sao_Paulo'; end if;
    falta := falta - livre;
    t := (t::date + 1) + time '00:00';
  end loop;
  raise exception 'Prazo longo demais.';
end $$;

create function crm.minutos_uteis(p_de timestamptz, p_ate timestamptz) returns int language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(sum(greatest(0, extract(epoch from least(b, d::date + c.expediente_fim) - greatest(a, d::date + c.expediente_inicio)) / 60)), 0)::int
  from crm.configuracao c, (select p_de at time zone 'America/Sao_Paulo' as a, p_ate at time zone 'America/Sao_Paulo' as b) x,
       generate_series(x.a::date, x.b::date, interval '1 day') d
  where crm.dia_util(d::date) $$;

-- ---------- Listas configuráveis ----------
create table crm.categoria (
  id text primary key check (id in ('qualidade','entrega','comercial','financeiro','atendimento')),
  nome text not null, ordem int not null, setor text not null,
  dias_resposta int not null check (dias_resposta between 1 and 60),
  dias_solucao int not null check (dias_solucao between 1 and 120),
  check (dias_resposta <= dias_solucao)
);
insert into crm.categoria values
  ('qualidade','Qualidade do produto',1,'qualidade',1,10), ('entrega','Entrega',2,'logistica',1,3), ('comercial','Comercial',3,'comercial',1,3),
  ('financeiro','Financeiro',4,'financeiro',1,5), ('atendimento','Atendimento',5,'atendimento',1,2);
create table crm.subcategoria (
  id uuid primary key default gen_random_uuid(),
  categoria_id text not null references crm.categoria(id),
  nome text not null check (length(nome) between 2 and 80),
  exige_laudo boolean not null default false,
  ativa boolean not null default true,
  unique (categoria_id, nome), unique (id, categoria_id)
);
insert into crm.subcategoria (categoria_id, nome, exige_laudo) values
  ('qualidade','Tonalidade',true),('qualidade','Encolhimento',true),('qualidade','Furo',true),('qualidade','Gramatura',true),('qualidade','Outro defeito',true),
  ('entrega','Atraso',false),('entrega','Extravio',false),('entrega','Quantidade errada',false),('entrega','Embalagem danificada',false),
  ('comercial','Preço',false),('comercial','Condição de pagamento',false),('comercial','Pedido errado',false),
  ('financeiro','Cobrança',false),('financeiro','Nota fiscal',false),('financeiro','Crédito não lançado',false),
  ('atendimento','Falta de retorno',false),('atendimento','Informação errada',false);
create table crm.causa_raiz (id uuid primary key default gen_random_uuid(), nome text not null unique check (length(nome) between 2 and 80), ativa boolean not null default true);
insert into crm.causa_raiz (nome) values ('Tingimento'),('Malharia'),('Acabamento'),('Matéria-prima'),('Armazenagem'),('Transporte'),('Separação do pedido'),('Cadastro ou digitação'),('Comunicação com o cliente'),('Uso pelo cliente'),('Sem defeito constatado');

-- ---------- Consumidor: separado das contas, com cada consulta registrada ----------
create table crm.consumidor (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 2 and 120),
  email text check (length(email) <= 200), telefone text check (length(telefone) <= 30),
  cidade text check (length(cidade) <= 120), uf crm.uf,
  anonimizado_em timestamptz, criado_em timestamptz not null default now()
);

create sequence crm.caso_numero start 1;
create type crm.situacao_caso as enum ('novo','triagem','analise','aguardando_cliente','solucao_proposta','encerrado','unido','cancelado');
create table crm.caso (
  id uuid primary key default gen_random_uuid(),
  protocolo text not null unique default 'RC-' || to_char(now(), 'YY') || '-' || lpad(nextval('crm.caso_numero')::text, 6, '0'),
  -- Vai no endereço de resposta do e-mail. Aleatório, para ninguém escrever em um caso adivinhando o número.
  codigo_email text not null unique default replace(gen_random_uuid()::text, '-', ''),
  canal text not null check (canal in ('portal','representante','email','telefone','reclame_aqui','consumidor_gov','procon','interno')),
  protocolo_externo text check (length(protocolo_externo) between 1 and 80),
  conta_id uuid references crm.conta(id),
  consumidor_id uuid references crm.consumidor(id),
  contato_id uuid references crm.contato(id),
  representante_id uuid references crm.usuario(id),
  regiao_id uuid references crm.regiao(id),
  pedido_id uuid references crm.pedido(id),
  pedido_item_id uuid,
  lote_id uuid references crm.lote(id),
  categoria_id text references crm.categoria(id),
  subcategoria_id uuid,
  gravidade text check (gravidade in ('baixa','media','critica')),
  titulo text not null check (length(titulo) between 3 and 140),
  descricao text not null check (length(descricao) between 3 and 5000),
  quantidade_afetada numeric(14,3) check (quantidade_afetada > 0),
  situacao crm.situacao_caso not null default 'novo',
  setor text check (setor in ('qualidade','logistica','comercial','financeiro','atendimento')),
  responsavel_id uuid references crm.usuario(id),
  laudo text check (length(laudo) between 10 and 5000), laudo_por uuid references crm.usuario(id), laudo_em timestamptz,
  causa_raiz_id uuid references crm.causa_raiz(id),
  solucao text check (solucao in ('troca','credito','reposicao','explicacao')),
  resposta text check (length(resposta) between 10 and 5000),
  custo_estimado numeric(14,2) check (custo_estimado >= 0),
  custo numeric(14,2) check (custo >= 0),
  aprovacao text check (aprovacao in ('pendente','aprovada','recusada')),
  aprovacao_nivel text check (aprovacao_nivel in ('gerente','diretora')),
  aprovado_por uuid references crm.usuario(id), aprovado_em timestamptz, aprovacao_comentario text check (length(aprovacao_comentario) <= 500),
  cliente_aceitou boolean,
  prazo_resposta timestamptz not null, respondido_em timestamptz,
  prazo_solucao timestamptz not null, pausado_em timestamptz, encerrado_em timestamptz,
  reaberturas int not null default 0,
  eh_principal boolean not null default false,
  principal_id uuid references crm.caso(id),
  unido_a uuid references crm.caso(id),
  motivo_fim text check (length(motivo_fim) <= 500),
  aberto_por uuid references crm.usuario(id),
  chave uuid unique,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  unique (canal, protocolo_externo),
  foreign key (pedido_item_id, pedido_id) references crm.pedido_item (id, pedido_id),
  foreign key (subcategoria_id, categoria_id) references crm.subcategoria (id, categoria_id),
  check (not (conta_id is not null and consumidor_id is not null)),
  check (not eh_principal or principal_id is null),
  check (principal_id <> id), check (unido_a <> id),
  check ((situacao = 'unido') = (unido_a is not null)),
  check ((situacao = 'aguardando_cliente') = (pausado_em is not null))
);
create index on crm.caso (conta_id, criado_em desc);
create index on crm.caso (lote_id) where lote_id is not null;
create index on crm.caso (situacao, prazo_solucao);
create index on crm.caso (pedido_id) where pedido_id is not null;
create index on crm.caso (principal_id) where principal_id is not null;
create index on crm.caso (unido_a) where unido_a is not null;
create unique index on crm.caso (lote_id) where eh_principal and situacao not in ('encerrado','cancelado','unido');

create table crm.caso_evento (
  id bigint generated always as identity primary key,
  caso_id uuid not null references crm.caso(id),
  tipo text not null check (tipo in ('abertura','etapa','comentario','resposta','cliente','sistema')),
  de crm.situacao_caso, para crm.situacao_caso,
  texto text check (length(texto) <= 5000),
  -- O que o cliente também vê no portal.
  publico boolean not null default false,
  autor_id uuid references crm.usuario(id),
  em timestamptz not null default clock_timestamp()
);
create index on crm.caso_evento (caso_id, id);

create table crm.notificacao (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references crm.usuario(id),
  tipo text not null, titulo text not null check (length(titulo) <= 300), link text not null check (link like '/%'),
  chave text not null, lida_em timestamptz, criado_em timestamptz not null default now(),
  unique (usuario_id, chave)
);
create index on crm.notificacao (usuario_id, id desc);

-- A chave impede aviso repetido.
create function crm.avisar(p_para uuid[], p_tipo text, p_titulo text, p_link text, p_chave text) returns void language sql volatile security definer set search_path = pg_catalog as $$
  insert into crm.notificacao (usuario_id, tipo, titulo, link, chave)
  select distinct u.id, p_tipo, left(p_titulo, 300), p_link, p_chave from crm.usuario u where u.id = any(p_para) and u.ativo and u.perfil <> 'cliente' and u.id is distinct from crm.uid()
  on conflict do nothing $$;
create function crm.do_perfil(p crm.perfil) returns uuid[] language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce(array_agg(id), '{}') from crm.usuario where perfil = p and ativo $$;
create function crm.gerente_da_regiao(p uuid) returns uuid language sql stable security definer set search_path = pg_catalog
  as $$ select gerente_id from crm.regiao where id = p $$;
create function crm.nome_do_caso(c crm.caso) returns text language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce((select nome_fantasia from crm.conta where id = c.conta_id), case when c.consumidor_id is not null then 'Consumidor' else 'Sem identificação' end) $$;

-- ---------- Regras do caso ----------
create function crm.caso_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare p crm.perfil := crm.perfil_atual(); cat crm.categoria; sub crm.subcategoria; livres text[]; cfg crm.configuracao; j int := crm.jornada(); tem_lote boolean;
begin
  if tg_op = 'UPDATE' then
    if (new.protocolo, new.codigo_email, new.criado_em, new.aberto_por, new.eh_principal, new.chave, new.prazo_resposta) is distinct from (old.protocolo, old.codigo_email, old.criado_em, old.aberto_por, old.eh_principal, old.chave, old.prazo_resposta) then
      raise exception 'Protocolo e origem do caso não mudam.';
    end if;
    -- Qualidade só escreve laudo e causa raiz. Gerente só decide a solução que passou da alçada.
    livres := case p when 'qualidade' then array['laudo','laudo_por','laudo_em','causa_raiz_id'] when 'gerente' then array['aprovacao','aprovado_por','aprovado_em','aprovacao_comentario','situacao'] end;
    if livres is not null and pg_trigger_depth() = 1 and to_jsonb(new) - livres is distinct from to_jsonb(old) - livres then
      raise exception 'Seu perfil não altera este campo do caso.';
    end if;
    if p = 'gerente' and new.situacao <> old.situacao and new.aprovacao is distinct from 'recusada' then raise exception 'Só o atendimento muda a etapa do caso.'; end if;
    new.versao := old.versao + 1;
    if old.situacao in ('unido','cancelado') then raise exception 'Este caso já foi %.', case old.situacao when 'unido' then 'unido a outro' else 'cancelado' end; end if;
    if old.situacao = 'encerrado' and new.situacao = 'encerrado' and to_jsonb(new) - array['cliente_aceitou','versao','representante_id','regiao_id','principal_id'] is distinct from to_jsonb(old) - array['cliente_aceitou','versao','representante_id','regiao_id','principal_id'] then
      raise exception 'Caso encerrado não muda. Reabra o caso antes.';
    end if;
  else
    new.versao := 1;
    if new.situacao <> 'novo' then raise exception 'Todo caso começa como novo.'; end if;
  end if;

  if tg_op = 'INSERT' or (new.conta_id, new.pedido_id, new.pedido_item_id, new.lote_id) is distinct from (old.conta_id, old.pedido_id, old.pedido_item_id, old.lote_id) then
    if new.conta_id is not null then
      select representante_id, regiao_id into new.representante_id, new.regiao_id from crm.conta where id = new.conta_id;
    else new.representante_id := null; new.regiao_id := null; new.contato_id := null;
    end if;
    if new.contato_id is not null and not exists (select 1 from crm.contato where id = new.contato_id and conta_id = new.conta_id) then raise exception 'O contato é de outro cliente.'; end if;
    if new.pedido_id is not null and not exists (select 1 from crm.pedido where id = new.pedido_id and conta_id = new.conta_id) then raise exception 'O pedido é de outro cliente.'; end if;
    -- O lote vem do que foi entregue neste item. Com um só lote, entra sozinho.
    if new.pedido_item_id is not null and not new.eh_principal then
      if new.lote_id is null then
        select min(l.lote_id::text)::uuid into new.lote_id from crm.entrega_item e join crm.entrega_item_lote l on l.entrega_item_id = e.id where e.pedido_item_id = new.pedido_item_id having count(distinct l.lote_id) = 1;
      elsif not exists (select 1 from crm.entrega_item e join crm.entrega_item_lote l on l.entrega_item_id = e.id where e.pedido_item_id = new.pedido_item_id and l.lote_id = new.lote_id) then
        raise exception 'Este lote não foi entregue neste item do pedido.';
      end if;
    elsif new.conta_id is not null and new.lote_id is not null and not new.eh_principal then
      raise exception 'Escolha o item do pedido para informar o lote.';
    end if;
  end if;

  if new.subcategoria_id is null and new.situacao not in ('novo','triagem','unido','cancelado') and not new.eh_principal then raise exception 'Informe categoria e subcategoria na triagem.'; end if;
  select * into cat from crm.categoria where id = new.categoria_id;
  select * into sub from crm.subcategoria where id = new.subcategoria_id;
  if tg_op = 'INSERT' then
    new.prazo_resposta := crm.somar_uteis(now(), coalesce(cat.dias_resposta, 1) * j);
    new.prazo_solucao := crm.somar_uteis(now(), coalesce(cat.dias_solucao, (select min(dias_solucao) from crm.categoria)) * j);
    return new;
  end if;
  if new.categoria_id is distinct from old.categoria_id then
    if old.situacao not in ('novo','triagem','analise') then raise exception 'A categoria só muda até a análise.'; end if;
    new.prazo_solucao := crm.somar_uteis(crm.somar_uteis(old.criado_em, cat.dias_solucao * j),
      greatest(0, crm.minutos_uteis(crm.somar_uteis(old.criado_em, coalesce((select dias_solucao from crm.categoria where id = old.categoria_id), (select min(dias_solucao) from crm.categoria)) * j), old.prazo_solucao)));
  end if;

  if new.situacao <> old.situacao then
    if not (old.situacao, new.situacao) in (('novo','triagem'), ('triagem','analise'), ('triagem','unido'), ('triagem','cancelado'), ('analise','aguardando_cliente'), ('aguardando_cliente','analise'),
      ('analise','solucao_proposta'), ('solucao_proposta','analise'), ('solucao_proposta','encerrado'), ('encerrado','analise')) then
      raise exception 'O caso não pode ir desta etapa para a escolhida.';
    end if;
    if new.situacao in ('unido','cancelado') and new.eh_principal then raise exception 'O caso principal do lote não pode ser unido nem cancelado.'; end if;
    if new.situacao = 'cancelado' and coalesce(new.motivo_fim, '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
    if new.situacao = 'unido' and not exists (select 1 from crm.caso d where d.id = new.unido_a and d.situacao not in ('unido','cancelado','encerrado') and not d.eh_principal
         and d.conta_id is not distinct from new.conta_id and d.consumidor_id is not distinct from new.consumidor_id and (d.conta_id is not null or d.consumidor_id is not null)) then
      raise exception 'Só é possível unir a um caso aberto do mesmo cliente.';
    end if;
    if old.situacao = 'triagem' and new.situacao = 'analise' then
      if new.gravidade is null then raise exception 'Informe a gravidade na triagem.'; end if;
      if not new.eh_principal then
        if new.conta_id is null and new.consumidor_id is null then raise exception 'Identifique o cliente ou o consumidor antes de seguir.'; end if;
        if new.conta_id is not null and new.categoria_id in ('qualidade','entrega') and new.pedido_item_id is null then raise exception 'Informe o pedido e o item reclamados.'; end if;
        if new.conta_id is not null and new.categoria_id = 'qualidade' then
          select exists (select 1 from crm.entrega_item e join crm.entrega_item_lote l on l.entrega_item_id = e.id where e.pedido_item_id = new.pedido_item_id) into tem_lote;
          if tem_lote and new.lote_id is null then raise exception 'Este item foi entregue em mais de um lote. Escolha o lote reclamado.'; end if;
          if new.quantidade_afetada is null then raise exception 'Informe a quantidade afetada.'; end if;
        end if;
      end if;
      new.setor := coalesce(new.setor, cat.setor);
    end if;
    if old.situacao = 'solucao_proposta' and new.situacao = 'analise' and new.aprovacao = 'pendente' then new.aprovacao := null; new.aprovacao_nivel := null; end if;
    if new.situacao = 'aguardando_cliente' then new.pausado_em := now(); end if;
    if old.situacao = 'aguardando_cliente' then
      -- A espera pelo cliente não conta no prazo da solução. O prazo da primeira resposta não para.
      if old.pausado_em < old.prazo_solucao then new.prazo_solucao := crm.somar_uteis(old.prazo_solucao, crm.minutos_uteis(old.pausado_em, now())); end if;
      new.pausado_em := null;
    end if;
    if new.situacao = 'solucao_proposta' then
      if new.solucao is null or new.resposta is null or new.custo_estimado is null then raise exception 'Informe solução, resposta ao cliente e custo estimado.'; end if;
      if (sub.exige_laudo or new.eh_principal) and new.laudo is null then raise exception 'Este defeito precisa do laudo da qualidade antes da solução.'; end if;
      select * into cfg from crm.configuracao;
      new.aprovado_por := null; new.aprovado_em := null; new.aprovacao_comentario := null;
      new.aprovacao_nivel := case when new.custo_estimado <= cfg.limite_solucao_atendimento then null when new.custo_estimado <= cfg.limite_solucao_gerente and new.regiao_id is not null then 'gerente' else 'diretora' end;
      if p = 'diretora' then new.aprovacao_nivel := null; end if;
      new.aprovacao := case when new.aprovacao_nivel is null then null else 'pendente' end;
    end if;
    if new.situacao = 'encerrado' then
      if old.aprovacao = 'pendente' then raise exception 'A solução ainda aguarda aprovação.'; end if;
      if new.causa_raiz_id is null or new.custo is null then raise exception 'Informe a causa raiz e o custo final para encerrar.'; end if;
      if new.respondido_em is null and not new.eh_principal then raise exception 'Responda ao cliente antes de encerrar.'; end if;
      select * into cfg from crm.configuracao;
      if new.custo > greatest(new.custo_estimado, cfg.limite_solucao_atendimento) and p is distinct from 'diretora' then raise exception 'O custo final passou do valor aprovado. Proponha a solução de novo com o valor certo.'; end if;
      new.encerrado_em := now(); new.cliente_aceitou := null;
    end if;
    if old.situacao = 'encerrado' then
      new.reaberturas := old.reaberturas + 1; new.encerrado_em := null; new.aprovacao := null; new.aprovacao_nivel := null;
      new.prazo_solucao := crm.somar_uteis(now(), coalesce(cat.dias_solucao, 1) * j);
    end if;
    insert into crm.caso_evento (caso_id, tipo, de, para, texto, publico, autor_id)
    values (new.id, 'etapa', old.situacao, new.situacao, nullif(current_setting('app.motivo', true), ''), true, crm.uid());
  elsif new.situacao = 'solucao_proposta' and (new.solucao, new.custo_estimado, new.resposta) is distinct from (old.solucao, old.custo_estimado, old.resposta) then
    raise exception 'A solução já foi proposta. Volte o caso para análise para mudar.';
  end if;

  if new.aprovacao is distinct from old.aprovacao and old.aprovacao = 'pendente' and new.situacao in ('solucao_proposta','analise') and new.aprovacao in ('aprovada','recusada') then
    if new.aprovado_por is distinct from crm.uid() or not (p = 'diretora' or (p = 'gerente' and old.aprovacao_nivel = 'gerente')) then raise exception 'Esta solução está acima da sua alçada.'; end if;
  elsif new.aprovacao is distinct from old.aprovacao and new.situacao = old.situacao then
    raise exception 'A aprovação não pode ser alterada desta forma.';
  end if;
  return new;
end $$;
create trigger caso_guarda before insert or update on crm.caso for each row execute function crm.caso_guarda();

create function crm.caso_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare n int; alvo uuid; l record; nome text := crm.nome_do_caso(new); link text := '/casos/' || new.id;
begin
  if tg_op = 'INSERT' then
    insert into crm.caso_evento (caso_id, tipo, para, texto, publico, autor_id) values (new.id, 'abertura', 'novo', null, true, crm.uid());
    if new.eh_principal then return null; end if;
    perform crm.avisar(array[new.representante_id], 'caso', format('Nova reclamação de %s: %s', nome, new.titulo), link, 'caso:' || new.id);
  else
    -- Identificar o cliente só na triagem também precisa avisar o representante.
    if new.representante_id is distinct from old.representante_id then
      perform crm.avisar(array[new.representante_id], 'caso', format('Reclamação de %s: %s', nome, new.titulo), link, 'caso:' || new.id);
    end if;
    if new.responsavel_id is distinct from old.responsavel_id then
      perform crm.avisar(array[new.responsavel_id], 'caso', format('Você responde pelo caso %s, de %s', new.protocolo, nome), link, 'resp:' || new.id || ':' || new.versao);
    end if;
    if new.situacao = 'analise' and old.situacao = 'triagem' and new.setor = 'qualidade' then
      perform crm.avisar(crm.do_perfil('qualidade'), 'caso', format('Caso %s precisa de laudo: %s', new.protocolo, new.titulo), link, 'laudo:' || new.id);
    end if;
    if new.aprovacao = 'pendente' and old.aprovacao is distinct from 'pendente' then
      perform crm.avisar(case new.aprovacao_nivel when 'gerente' then array[crm.gerente_da_regiao(new.regiao_id)] else crm.do_perfil('diretora') end, 'aprovacao', format('Solução do caso %s aguarda sua aprovação', new.protocolo), link, 'aprov:' || new.id || ':' || new.versao);
    end if;
    if new.aprovacao in ('aprovada','recusada') and old.aprovacao = 'pendente' then
      perform crm.avisar(case when new.responsavel_id is null then crm.do_perfil('atendimento') else array[new.responsavel_id] end, 'caso', format('Solução do caso %s foi %s', new.protocolo, new.aprovacao), link, 'decis:' || new.id || ':' || new.versao);
    end if;
    if new.situacao = 'encerrado' and old.situacao <> 'encerrado' then
      perform crm.avisar(array[new.representante_id], 'caso', format('Caso %s, de %s, foi encerrado', new.protocolo, nome), link, 'fim:' || new.id || ':' || new.versao);
    end if;
    if old.situacao = 'encerrado' and new.situacao = 'analise' then
      perform crm.avisar(case when new.responsavel_id is null then crm.do_perfil('atendimento') else array[new.responsavel_id] end || new.representante_id, 'caso', format('Caso %s foi reaberto: o cliente não aceitou a solução', new.protocolo), link, 'reab:' || new.id || ':' || new.versao);
    end if;
  end if;
  if new.gravidade = 'critica' and (tg_op = 'INSERT' or old.gravidade is distinct from 'critica' or old.regiao_id is distinct from new.regiao_id) then
    perform crm.avisar(array[crm.gerente_da_regiao(new.regiao_id)], 'critico', format('Reclamação crítica de %s: %s', nome, new.titulo), link, 'critico:' || new.id);
  end if;

  -- Várias reclamações do mesmo lote viram um caso principal, para a qualidade tratar a origem de uma vez.
  if new.lote_id is not null and not new.eh_principal and new.principal_id is null and new.situacao not in ('unido','cancelado','encerrado') and (tg_op = 'INSERT' or new.lote_id is distinct from old.lote_id) then
    perform pg_advisory_xact_lock(hashtextextended('lote:' || new.lote_id, 0));
    select id into alvo from crm.caso where lote_id = new.lote_id and eh_principal and situacao not in ('encerrado','cancelado','unido');
    if alvo is null then
      select count(*) into n from crm.caso where lote_id = new.lote_id and not eh_principal and situacao not in ('unido','cancelado') and principal_id is null;
      if n >= (select casos_por_lote from crm.configuracao) then
        select lo.codigo, a.nome as artigo, c.nome as cor into l from crm.lote lo join crm.artigo a on a.id = lo.artigo_id join crm.artigo_cor c on c.id = lo.cor_id where lo.id = new.lote_id;
        insert into crm.caso (canal, lote_id, categoria_id, gravidade, titulo, descricao, eh_principal, aberto_por, prazo_resposta, prazo_solucao)
        values ('interno', new.lote_id, 'qualidade', 'critica', left(format('Lote %s: %s reclamações', l.codigo, n), 140), format('Aberto pelo CRM: %s reclamações do lote %s, %s, %s.', n, l.codigo, l.artigo, l.cor), true, crm.uid(), now(), now()) returning id into alvo;
        perform crm.avisar(crm.do_perfil('qualidade') || crm.do_perfil('atendimento'), 'lote', format('Lote %s já tem %s reclamações', l.codigo, n), '/casos/' || alvo, 'lote:' || alvo);
      end if;
    end if;
    if alvo is not null then
      update crm.caso set principal_id = alvo where lote_id = new.lote_id and not eh_principal and principal_id is null and situacao not in ('unido','cancelado','encerrado');
    end if;
  end if;
  return null;
end $$;
create trigger caso_depois after insert or update on crm.caso for each row execute function crm.caso_depois();

-- Primeira resposta ao cliente para o relógio do primeiro prazo.
create function crm.caso_evento_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare c crm.caso;
begin
  if new.tipo = 'resposta' then
    update crm.caso set respondido_em = now() where id = new.caso_id and respondido_em is null and situacao <> 'encerrado';
  elsif new.tipo = 'cliente' then
    select * into c from crm.caso where id = new.caso_id;
    -- O cliente respondeu: o caso sai da espera sozinho.
    if c.situacao = 'aguardando_cliente' then update crm.caso set situacao = 'analise' where id = c.id; end if;
    perform crm.avisar(case when c.responsavel_id is null then crm.do_perfil('atendimento') else array[c.responsavel_id] end || c.representante_id, 'caso', format('O cliente respondeu no caso %s', c.protocolo), '/casos/' || c.id, 'msg:' || new.id);
  end if;
  return null;
end $$;
create trigger caso_evento_depois after insert on crm.caso_evento for each row execute function crm.caso_evento_depois();

-- Conta transferida leva junto os casos abertos.
create function crm.conta_leva_casos() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (new.representante_id, new.regiao_id) is distinct from (old.representante_id, old.regiao_id) then
    update crm.caso set representante_id = new.representante_id, regiao_id = new.regiao_id where conta_id = new.id and situacao not in ('encerrado','unido','cancelado');
  end if;
  return null;
end $$;
create trigger conta_leva_casos after update on crm.conta for each row execute function crm.conta_leva_casos();

-- Lista do lote: quem já foi avisado, quando e por quem.
create table crm.lote_aviso (
  lote_id uuid not null references crm.lote(id), conta_id uuid not null references crm.conta(id),
  forma text not null check (forma in ('email','telefone','whatsapp','visita')), observacao text check (length(observacao) <= 500),
  autor_id uuid not null default crm.uid() references crm.usuario(id), em timestamptz not null default now(),
  primary key (lote_id, conta_id)
);

-- Consumidor só é lido por aqui, e cada leitura fica na auditoria.
create function crm.consumidor_ver(p uuid) returns table (id uuid, nome text, email text, telefone text, cidade text, uf text, anonimizado_em timestamptz) language plpgsql volatile security definer set search_path = pg_catalog as $$
begin
  if crm.perfil_atual() is distinct from 'atendimento' then raise exception 'Só o atendimento consulta dados do consumidor.' using errcode = '42501'; end if;
  insert into crm.auditoria (usuario_id, ip, requisicao, acao, tabela, registro) values (crm.uid(), nullif(current_setting('app.ip', true), ''), nullif(current_setting('app.requisicao', true), ''), 'consultou', 'consumidor', p::text);
  return query select c.id, c.nome, c.email, c.telefone, c.cidade, c.uf::text, c.anonimizado_em from crm.consumidor c where c.id = p;
end $$;
create function crm.consumidor_criar(p_nome text, p_email text, p_telefone text, p_cidade text, p_uf text) returns uuid language plpgsql volatile security definer set search_path = pg_catalog as $$
declare r uuid;
begin
  if crm.perfil_atual() is distinct from 'atendimento' then raise exception 'Só o atendimento registra consumidor.' using errcode = '42501'; end if;
  insert into crm.consumidor (nome, email, telefone, cidade, uf) values (p_nome, lower(p_email), p_telefone, p_cidade, p_uf) returning id into r;
  return r;
end $$;
create function crm.consumidor_anonimizar(p uuid) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
begin
  if crm.perfil_atual() is distinct from 'atendimento' then raise exception 'Só o atendimento anonimiza consumidor.' using errcode = '42501'; end if;
  if exists (select 1 from crm.caso where consumidor_id = p and situacao not in ('encerrado','cancelado','unido')) then raise exception 'Encerre o caso antes de apagar os dados do consumidor.'; end if;
  update crm.consumidor set nome = 'Consumidor removido', email = null, telefone = null, cidade = null, anonimizado_em = now() where id = p and anonimizado_em is null;
end $$;

-- Marketing só sabe se há caso crítico aberto, para tirar a conta das campanhas.
create function crm.tem_critico(p_conta uuid) returns boolean language sql stable security definer set search_path = pg_catalog
  as $$ select crm.perfil_atual() is not null and exists (select 1 from crm.caso where conta_id = p_conta and gravidade = 'critica' and situacao not in ('encerrado','unido','cancelado')) $$;

-- Rotina de prazos: chamada a cada minuto pelo processo de tarefas.
create function crm.rotina_prazos() returns int language plpgsql volatile security definer set search_path = pg_catalog as $$
declare c record; n int := 0; lider uuid; antes int;
begin
  select lider_atendimento_id, aviso_antes_horas * 60 into lider, antes from crm.configuracao;
  for c in select x.*, 'resposta' as qual, x.prazo_resposta as prazo from crm.caso x where respondido_em is null and situacao not in ('encerrado','unido','cancelado')
           union all select x.*, 'solucao', x.prazo_solucao from crm.caso x where situacao not in ('encerrado','unido','cancelado','aguardando_cliente') loop
    if c.eh_principal and c.qual = 'resposta' then continue; end if;
    if c.prazo <= now() then
      perform crm.avisar(case when lider is null then crm.do_perfil('atendimento') else array[lider] end || array[c.responsavel_id, crm.gerente_da_regiao(c.regiao_id)], 'vencido',
        format('Venceu o prazo de %s do caso %s', case c.qual when 'resposta' then 'primeira resposta' else 'solução' end, c.protocolo), '/casos/' || c.id, format('venceu:%s:%s:%s', c.id, c.qual, extract(epoch from c.prazo)::bigint));
      n := n + 1;
    elsif crm.minutos_uteis(now(), c.prazo) <= antes then
      perform crm.avisar(case when c.responsavel_id is null then crm.do_perfil('atendimento') else array[c.responsavel_id] end, 'prazo',
        format('O prazo de %s do caso %s está perto de vencer', case c.qual when 'resposta' then 'primeira resposta' else 'solução' end, c.protocolo), '/casos/' || c.id, format('vence:%s:%s:%s', c.id, c.qual, extract(epoch from c.prazo)::bigint));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Desativar alguém exige passar adiante os casos que estão com a pessoa.
create function crm.usuario_guarda_casos() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if ((old.ativo and not new.ativo) or new.perfil <> old.perfil) and exists (select 1 from crm.caso where responsavel_id = old.id and situacao not in ('encerrado','unido','cancelado')) then
    raise exception 'Passe para outra pessoa os casos abertos que estão com este usuário.';
  end if;
  return new;
end $$;
create trigger usuario_guarda_casos before update on crm.usuario for each row execute function crm.usuario_guarda_casos();

-- Quem pode responder por um caso. Mostra só nome, para quem distribui.
create function crm.equipe_atendimento() returns table (id uuid, nome text, perfil crm.perfil) language sql stable security definer set search_path = pg_catalog
  as $$ select u.id, u.nome, u.perfil from crm.usuario u where u.ativo and u.perfil in ('atendimento','diretora') and crm.perfil_atual() in ('atendimento','diretora','administrador') order by u.nome $$;

-- ---------- Políticas ----------
do $$ declare t text; begin
  foreach t in array array['feriado','categoria','subcategoria','causa_raiz','consumidor','caso','caso_evento','notificacao','lote_aviso'] loop
    execute format('alter table crm.%I enable row level security', t);
  end loop;
  foreach t in array array['feriado','categoria','subcategoria','causa_raiz'] loop
    execute format($f$create policy ler on crm.%I for select using ((select crm.perfil_atual()) is not null)$f$, t);
    execute format($f$create policy escrever on crm.%I for all using ((select crm.perfil_atual()) in ('administrador','diretora'))$f$, t);
    execute format('create trigger auditar after insert or update or delete on crm.%I for each row execute function crm.auditar()', t);
  end loop;
end $$;
create policy ler on crm.caso for select using (
  (select crm.perfil_atual()) in ('diretora','atendimento','qualidade')
  or ((select crm.perfil_atual()) in ('gerente','representante') and conta_id in (select id from crm.conta)));
create policy incluir on crm.caso for insert with check (
  aberto_por = (select crm.uid()) and not eh_principal and (
    (select crm.perfil_atual()) = 'atendimento'
    or ((select crm.perfil_atual()) in ('representante','gerente','diretora') and canal in ('representante','telefone') and exists (select 1 from crm.conta c where c.id = conta_id))));
create policy alterar on crm.caso for update using (
  (select crm.perfil_atual()) in ('diretora','atendimento','qualidade')
  or ((select crm.perfil_atual()) = 'gerente' and conta_id in (select id from crm.conta)));
create policy ler on crm.caso_evento for select using (exists (select 1 from crm.caso c where c.id = caso_id));
create policy incluir on crm.caso_evento for insert with check (
  autor_id = (select crm.uid()) and exists (select 1 from crm.caso c where c.id = caso_id) and (
    (tipo = 'comentario' and not publico) or (tipo in ('resposta','cliente') and publico and (select crm.perfil_atual()) in ('atendimento','diretora'))));
create policy ler on crm.notificacao for select using (usuario_id = (select crm.uid()));
create policy marcar on crm.notificacao for update using (usuario_id = (select crm.uid()));
create policy ler on crm.lote_aviso for select using (exists (select 1 from crm.conta c where c.id = conta_id) and (select crm.perfil_atual()) not in ('marketing','administrador'));
create policy incluir on crm.lote_aviso for insert with check (
  autor_id = (select crm.uid()) and (select crm.perfil_atual()) in ('atendimento','diretora','gerente','representante') and exists (select 1 from crm.conta c where c.id = conta_id));

grant select, insert, update on crm.subcategoria, crm.causa_raiz, crm.caso to crm_app;
grant select, insert, delete on crm.feriado to crm_app;
grant select, update (nome, dias_resposta, dias_solucao) on crm.categoria to crm_app;
grant select, insert on crm.caso_evento, crm.lote_aviso to crm_app;
grant select, update (lida_em) on crm.notificacao to crm_app;
grant usage on sequence crm.caso_numero to crm_app;
create trigger auditar after insert or update or delete on crm.caso for each row execute function crm.auditar('{descricao,resposta,laudo,codigo_email}');
create trigger auditar after insert or update or delete on crm.consumidor for each row execute function crm.auditar('{nome,email,telefone,cidade}');
create trigger auditar after insert on crm.lote_aviso for each row execute function crm.auditar();

-- O processo de tarefas usa um papel próprio. A API só o assume de propósito, nunca por engano.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_tarefas') then create role crm_tarefas nologin; end if;
end $$;
grant crm_tarefas to crm_app with inherit false, set true;
grant usage on schema crm to crm_tarefas;

revoke execute on all functions in schema crm from public;
grant execute on all functions in schema crm to crm_app;
revoke execute on function crm.avisar(uuid[], text, text, text, text), crm.do_perfil(crm.perfil), crm.gerente_da_regiao(uuid), crm.rotina_prazos() from crm_app;
grant execute on function crm.rotina_prazos() to crm_tarefas;
