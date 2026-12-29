-- Sprint 6: Reclame Aqui, publicação sem repetição e lista de clientes do lote.
create table crm.integracao_mensagem (
  id bigint generated always as identity primary key,
  origem text not null check (origem = 'reclame_aqui'),
  externo_id text not null check (length(externo_id) between 1 and 80),
  resumo text not null, corpo jsonb not null,
  recebido_em timestamptz not null default now(), processado_em timestamptz, erro text,
  unique (origem, externo_id, resumo)
);
create index on crm.integracao_mensagem (id) where processado_em is null;
create table crm.integracao_chamada (id bigint generated always as identity primary key, origem text not null, em timestamptz not null default clock_timestamp());
create index on crm.integracao_chamada (origem, em);
create table crm.integracao_cursor (origem text primary key, ate timestamptz not null);
-- Cada mensagem do consumidor entra uma vez, mesmo que a integração repita.
create table crm.mensagem_externa (caso_id uuid not null references crm.caso(id), externo_id text not null, primary key (caso_id, externo_id));

create table crm.publicacao (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references crm.caso(id),
  texto text not null check (length(texto) between 10 and 5000),
  situacao text not null default 'na_fila' check (situacao in ('na_fila','publicada','falhou')),
  tentativas int not null default 0, erro text,
  confirmado_por uuid not null default crm.uid() references crm.usuario(id), confirmado_em timestamptz not null default now(),
  publicada_em timestamptz
);
create unique index publicacao_uma_por_vez on crm.publicacao (caso_id) where situacao <> 'publicada';
create unique index publicacao_sem_repeticao on crm.publicacao (caso_id, md5(texto));
do $$ declare t text; begin
  foreach t in array array['integracao_mensagem','integracao_chamada','integracao_cursor','mensagem_externa','publicacao'] loop execute format('alter table crm.%I enable row level security', t); end loop;
end $$;
create policy ler on crm.publicacao for select using (exists (select 1 from crm.caso c where c.id = caso_id));
grant select on crm.publicacao to crm_app;
create trigger auditar after insert or update on crm.publicacao for each row execute function crm.auditar();

-- O atendente confirma o texto; o banco garante que o mesmo texto não entra duas vezes na fila.
create function crm.publicar_resposta(p_caso uuid, p_texto text) returns uuid language plpgsql volatile security definer set search_path = pg_catalog as $$
declare c crm.caso; r uuid;
begin
  if crm.perfil_atual() is null or crm.perfil_atual() not in ('atendimento','diretora') then raise exception 'Só o atendimento publica resposta.' using errcode = '42501'; end if;
  select * into c from crm.caso where id = p_caso for update;
  if c.id is null or c.canal <> 'reclame_aqui' or c.protocolo_externo is null then raise exception 'Este caso não veio do Reclame Aqui.'; end if;
  if c.situacao in ('novo','encerrado','unido','cancelado') then raise exception 'Assuma o caso antes de publicar.'; end if;
  if c.aprovacao = 'pendente' then raise exception 'A solução ainda aguarda aprovação.'; end if;
  if not crm.integracao_ligada('reclame_aqui') then raise exception 'A integração com o Reclame Aqui está desligada. Publique no site e registre a resposta aqui.'; end if;
  if exists (select 1 from crm.publicacao where caso_id = p_caso and situacao = 'na_fila') then raise exception 'Já há uma resposta sendo publicada neste caso.'; end if;
  if exists (select 1 from crm.publicacao where caso_id = p_caso and situacao = 'publicada' and md5(texto) = md5(p_texto)) then raise exception 'Esta mesma resposta já foi publicada.'; end if;
  -- Depois de uma falha, a pessoa pode tentar de novo ou trocar o texto.
  update crm.publicacao set texto = p_texto, situacao = 'na_fila', tentativas = case when texto = p_texto then tentativas else 0 end, erro = null, confirmado_por = crm.uid(), confirmado_em = now() where caso_id = p_caso and situacao = 'falhou' returning id into r;
  if r is null then insert into crm.publicacao (caso_id, texto) values (p_caso, p_texto) returning id into r; end if;
  insert into crm.fila (tipo, chave, dados) values ('ra_publicar', 'ra:' || r || ':' || extract(epoch from clock_timestamp()), jsonb_build_object('publicacao_id', r));
  return r;
end $$;
create function crm.publicacao_ler(p uuid) returns table (id uuid, externo_id text, texto text, situacao text, tentativas int) language sql volatile security definer set search_path = pg_catalog as $$
  update crm.publicacao p set tentativas = p.tentativas + 1 from crm.caso c where p.id = $1 and c.id = p.caso_id returning p.id, c.protocolo_externo, p.texto, p.situacao, p.tentativas $$;
create function crm.publicacao_feita(p uuid) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare x crm.publicacao;
begin
  update crm.publicacao set situacao = 'publicada', publicada_em = now(), erro = null where id = p and situacao <> 'publicada' returning * into x;
  if x.id is not null then insert into crm.caso_evento (caso_id, tipo, texto, publico, autor_id) values (x.caso_id, 'resposta', x.texto, true, x.confirmado_por); end if;
end $$;
create function crm.publicacao_falhou(p uuid, p_erro text, p_desistiu boolean) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare x crm.publicacao; c crm.caso;
begin
  update crm.publicacao set erro = left(p_erro, 300), situacao = case when p_desistiu then 'falhou' else situacao end where id = p and situacao <> 'publicada' returning * into x;
  if x.id is not null and p_desistiu then
    select * into c from crm.caso where id = x.caso_id;
    perform crm.avisar(crm.do_perfil('atendimento') || c.responsavel_id, 'vencido', format('A resposta do caso %s não foi publicada no Reclame Aqui', c.protocolo), '/casos/' || c.id, 'rafalha:' || x.id || ':' || x.tentativas);
  end if;
end $$;
-- Enquanto a resposta não sai, o caso continua aberto.
create function crm.caso_espera_publicacao() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.situacao in ('encerrado','unido') and old.situacao not in ('encerrado','unido') and exists (select 1 from crm.publicacao where caso_id = new.id and situacao <> 'publicada') then
    raise exception 'A resposta ainda não foi publicada no Reclame Aqui.';
  end if;
  return new;
end $$;
create trigger caso_espera_publicacao before update of situacao on crm.caso for each row execute function crm.caso_espera_publicacao();

-- Limite do Reclame Aqui: 10 chamadas por minuto, somando todos os processos. Devolve quantos segundos esperar (0 = pode).
create function crm.integracao_vez(p_origem text, p_por_minuto int) returns int language plpgsql volatile security definer set search_path = pg_catalog as $$
declare n int; primeira timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('vez:' || p_origem, 0));
  delete from crm.integracao_chamada where em < clock_timestamp() - interval '1 hour';
  select count(*), min(em) into n, primeira from crm.integracao_chamada where origem = p_origem and em > clock_timestamp() - interval '61 seconds';
  if n >= p_por_minuto then return greatest(1, ceil(extract(epoch from primeira + interval '61 seconds' - clock_timestamp())))::int; end if;
  insert into crm.integracao_chamada (origem) values (p_origem);
  return 0;
end $$;
create function crm.integracao_desde(p_origem text) returns timestamptz language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce((select ate - interval '10 minutes' from crm.integracao_cursor where origem = p_origem), now() - interval '7 days') $$;
create function crm.integracao_avancar(p_origem text, p_ate timestamptz) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ insert into crm.integracao_cursor values (p_origem, p_ate) on conflict (origem) do update set ate = greatest(excluded.ate, integracao_cursor.ate) $$;
-- Guarda a mensagem como chegou, antes de tratar. A mesma mensagem não entra duas vezes.
create function crm.integracao_guardar(p_origem text, p_externo text, p_resumo text, p_corpo jsonb) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ insert into crm.integracao_mensagem (origem, externo_id, resumo, corpo) values (p_origem, p_externo, p_resumo, p_corpo) on conflict do nothing $$;
create function crm.integracao_pendentes(p_limite int) returns table (id bigint, externo_id text, corpo jsonb) language sql stable security definer set search_path = pg_catalog
  as $$ select id, externo_id, corpo from crm.integracao_mensagem where processado_em is null and erro is null order by id limit p_limite $$;
create function crm.integracao_erro(p_id bigint, p_erro text) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
begin
  update crm.integracao_mensagem set erro = left(p_erro, 300) where id = p_id;
  perform crm.avisar(crm.do_perfil('administrador'), 'sistema', 'Uma reclamação do Reclame Aqui não pôde ser lida', '/integracoes', 'raerro:' || p_id);
end $$;

-- p: {titulo, descricao, consumidor:{nome,email,telefone,cidade,uf}, mensagens:[{id,texto}], situacao, nota}
create function crm.ra_processar(p_id bigint, p jsonb) returns uuid language plpgsql volatile security definer set search_path = pg_catalog as $$
declare m crm.integracao_mensagem; c crm.caso; k uuid; x jsonb; novo boolean := false; alvo uuid; s text;
begin
  select * into m from crm.integracao_mensagem where id = p_id for update;
  if m.processado_em is not null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('ra:' || m.externo_id, 0));
  select * into c from crm.caso where canal = 'reclame_aqui' and protocolo_externo = m.externo_id;
  if c.id is null then
    insert into crm.consumidor (nome, email, telefone, cidade, uf) values (crm.ao_menos(left(coalesce(nullif(trim(p->'consumidor'->>'nome'), ''), 'Consumidor'), 120), 2), left(lower(p->'consumidor'->>'email'), 200), left(p->'consumidor'->>'telefone', 30), left(p->'consumidor'->>'cidade', 120),
      case when p->'consumidor'->>'uf' = any(array['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']) then p->'consumidor'->>'uf' end) returning id into k;
    insert into crm.caso (canal, protocolo_externo, consumidor_id, titulo, descricao, prazo_resposta, prazo_solucao)
      values ('reclame_aqui', m.externo_id, k, left(crm.ao_menos(coalesce(p->>'titulo', ''), 3), 140), left(crm.ao_menos(coalesce(p->>'descricao', ''), 3), 5000), now(), now()) returning * into c;
    novo := true;
  end if;
  alvo := coalesce(c.unido_a, c.id);
  for x in select * from jsonb_array_elements(coalesce(p->'mensagens', '[]')) loop
    insert into crm.mensagem_externa values (c.id, x->>'id') on conflict do nothing;
    if found and length(trim(coalesce(x->>'texto', ''))) > 0 then insert into crm.caso_evento (caso_id, tipo, texto, publico) values (alvo, 'cliente', left(x->>'texto', 5000), true); end if;
  end loop;
  -- Mudança de situação e nota no site viram linhas do histórico, uma vez cada.
  s := nullif(concat_ws('. ', case when p->>'situacao' is not null then 'No Reclame Aqui: ' || left(p->>'situacao', 80) end, case when p->>'nota' is not null then 'Nota do consumidor: ' || left(p->>'nota', 10) end), '');
  if s is not null then
    insert into crm.mensagem_externa values (c.id, 'estado:' || md5(s)) on conflict do nothing;
    if found and not novo then insert into crm.caso_evento (caso_id, tipo, texto) values (alvo, 'sistema', s); end if;
  end if;
  update crm.integracao_mensagem set processado_em = now() where id = p_id;
  return c.id;
end $$;

-- Mensagem bruta e e-mail têm dado pessoal: somem depois de 90 dias. A fila feita, depois de 30.
create function crm.rotina_limpeza() returns void language sql volatile security definer set search_path = pg_catalog as $$
  delete from crm.integracao_mensagem where recebido_em < now() - interval '90 days' and processado_em is not null;
  delete from crm.fila where situacao = 'feita' and feita_em < now() - interval '30 days';
  delete from crm.notificacao where lida_em < now() - interval '180 days';
$$;

revoke execute on all functions in schema crm from public;
grant execute on function crm.publicar_resposta(uuid, text) to crm_app;
grant execute on function crm.publicacao_ler(uuid), crm.publicacao_feita(uuid), crm.publicacao_falhou(uuid, text, boolean), crm.integracao_vez(text, int), crm.integracao_desde(text), crm.integracao_avancar(text, timestamptz),
  crm.integracao_guardar(text, text, text, jsonb), crm.integracao_pendentes(int), crm.integracao_erro(bigint, text), crm.ra_processar(bigint, jsonb), crm.rotina_limpeza() to crm_tarefas;
