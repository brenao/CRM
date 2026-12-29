-- Sprint 5: anexos, portal do cliente, fila de tarefas e e-mail.

-- ---------- Anexos: ficam no banco, sob as mesmas regras do caso e dentro da mesma cópia de segurança ----------
create table crm.anexo (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references crm.caso(id),
  nome text not null check (length(nome) between 1 and 160),
  tipo text not null check (tipo in ('image/jpeg','image/png','image/webp','application/pdf','audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/webm')),
  tamanho int not null check (tamanho between 1 and 10485760),
  resumo text not null,
  -- Interno: só a equipe vê. O que o cliente manda ele também vê.
  publico boolean not null default false,
  autor_id uuid references crm.usuario(id),
  criado_em timestamptz not null default clock_timestamp(),
  unique (caso_id, resumo)
);
create table crm.anexo_conteudo (anexo_id uuid primary key references crm.anexo(id), conteudo bytea not null);
alter table crm.anexo_conteudo alter column conteudo set storage external;

create function crm.anexo_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (select count(*) from crm.anexo where caso_id = new.caso_id) >= 40 then raise exception 'Este caso já tem 40 anexos.'; end if;
  if (select situacao from crm.caso where id = new.caso_id) in ('unido','cancelado') then raise exception 'Este caso não recebe mais anexos.'; end if;
  return new;
end $$;
create trigger anexo_guarda before insert on crm.anexo for each row execute function crm.anexo_guarda();
create function crm.anexo_conteudo_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from crm.anexo where id = new.anexo_id and tamanho = octet_length(new.conteudo) and criado_em > now() - interval '1 minute') then raise exception 'O arquivo não confere com o anexo.'; end if;
  return new;
end $$;
create trigger anexo_conteudo_guarda before insert on crm.anexo_conteudo for each row execute function crm.anexo_conteudo_guarda();

alter table crm.anexo enable row level security;
alter table crm.anexo_conteudo enable row level security;
create policy ler on crm.anexo for select using (exists (select 1 from crm.caso c where c.id = caso_id));
create policy incluir on crm.anexo for insert with check (autor_id = (select crm.uid()) and exists (select 1 from crm.caso c where c.id = caso_id));
create policy ler on crm.anexo_conteudo for select using (exists (select 1 from crm.anexo a where a.id = anexo_id));
create policy incluir on crm.anexo_conteudo for insert with check (exists (select 1 from crm.anexo a where a.id = anexo_id and a.autor_id = (select crm.uid())));
grant select, insert on crm.anexo, crm.anexo_conteudo to crm_app;
create trigger auditar after insert on crm.anexo for each row execute function crm.auditar('{nome}');

-- ---------- Fila: a tela nunca espera um sistema externo ----------
create table crm.fila (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('email','ra_publicar')),
  dados jsonb not null,
  chave text not null unique,
  situacao text not null default 'pendente' check (situacao in ('pendente','feita','falhou')),
  tentativas int not null default 0,
  proxima_em timestamptz not null default now(),
  erro text, criado_em timestamptz not null default now(), feita_em timestamptz
);
create index on crm.fila (proxima_em) where situacao = 'pendente';
create table crm.integracao (
  id text primary key check (id in ('email_saida','email_entrada','reclame_aqui','tarefas')),
  ligada boolean not null default false, visto_em timestamptz, ultimo_sucesso timestamptz, ultimo_erro text, erro_em timestamptz
);
insert into crm.integracao (id) values ('email_saida'),('email_entrada'),('reclame_aqui'),('tarefas');
alter table crm.fila enable row level security;
alter table crm.integracao enable row level security;
create policy ler on crm.integracao for select using ((select crm.perfil_atual()) in ('administrador','diretora','atendimento'));
create policy ler on crm.fila for select using ((select crm.perfil_atual()) in ('administrador','diretora'));
grant select on crm.integracao, crm.fila to crm_app;

create function crm.integracao_ligada(p text) returns boolean language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce((select ligada from crm.integracao where id = p), false) $$;
create function crm.enfileirar(p_tipo text, p_chave text, p_dados jsonb) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ insert into crm.fila (tipo, chave, dados) values (p_tipo, p_chave, p_dados) on conflict (chave) do nothing $$;
-- Pega tarefas e as reserva por 3 minutos: se o processo cair no meio, outra execução retoma.
create function crm.fila_pegar(p_tipos text[], p_limite int) returns setof crm.fila language sql volatile security definer set search_path = pg_catalog as $$
  update crm.fila f set tentativas = tentativas + 1, proxima_em = now() + interval '3 minutes'
  where f.id in (select id from crm.fila where situacao = 'pendente' and proxima_em <= now() and tipo = any(p_tipos) order by proxima_em, id limit p_limite for update skip locked) returning f.* $$;
create function crm.fila_feita(p_id bigint) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ update crm.fila set situacao = 'feita', feita_em = now(), erro = null where id = p_id $$;
-- Espera cresce a cada falha: 1, 4, 16, 64 minutos, até 6 horas. Devolve se desistiu.
create function crm.fila_falha(p_id bigint, p_erro text, p_definitiva boolean, p_max int) returns boolean language sql volatile security definer set search_path = pg_catalog as $$
  update crm.fila set erro = left(p_erro, 300), situacao = case when p_definitiva or tentativas >= p_max then 'falhou' else 'pendente' end,
    proxima_em = now() + least(interval '6 hours', make_interval(mins => (4 ^ least(tentativas - 1, 6))::int)) where id = p_id returning situacao = 'falhou' $$;
-- Limite de chamadas não é falha: espera e tenta de novo.
create function crm.fila_adiar(p_id bigint, p_segundos int) returns void language sql volatile security definer set search_path = pg_catalog
  as $$ update crm.fila set tentativas = tentativas - 1, proxima_em = now() + make_interval(secs => least(p_segundos, 3600)) where id = p_id $$;
create function crm.integracao_estado(p_id text, p_ligada boolean, p_erro text) returns void language sql volatile security definer set search_path = pg_catalog as $$
  update crm.integracao set ligada = p_ligada, visto_em = now(), ultimo_sucesso = case when p_erro is null and p_ligada then now() else ultimo_sucesso end,
    ultimo_erro = case when p_erro is null then ultimo_erro else left(p_erro, 300) end, erro_em = case when p_erro is null then erro_em else now() end where id = p_id $$;

-- Completa texto curto demais para o cadastro. (rpad sozinho também corta o que passa do tamanho.)
create function crm.ao_menos(p text, n int) returns text language sql immutable set search_path = pg_catalog as $$ select case when length(p) < n then rpad(p, n, '.') else p end $$;

-- ---------- E-mail ----------
create table crm.email_recebido (
  message_id text primary key, caso_id uuid references crm.caso(id), evento_id bigint references crm.caso_evento(id),
  de text not null, nome text, em timestamptz not null default now()
);
create index on crm.email_recebido (caso_id);
create index on crm.email_recebido (de, em);
alter table crm.email_recebido enable row level security;

create function crm.caso_destinatario(p uuid) returns text language sql stable security definer set search_path = pg_catalog as $$
  select coalesce((select email from crm.contato where id = c.contato_id), (select email from crm.consumidor where id = c.consumidor_id),
    (select u.email from crm.usuario u where u.id = c.aberto_por and u.perfil = 'cliente' and u.ativo), (select r.de from crm.email_recebido r where r.caso_id = c.id order by r.em limit 1))
  from crm.caso c where c.id = p $$;

create function crm.caso_email() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare c crm.caso;
begin
  if not crm.integracao_ligada('email_saida') then return null; end if;
  if tg_table_name = 'caso' then
    if new.eh_principal or new.canal = 'reclame_aqui' then return null; end if;
    if tg_op = 'INSERT' then perform crm.enfileirar('email', 'protocolo:' || new.id, jsonb_build_object('modelo', 'protocolo', 'caso_id', new.id));
    elsif new.situacao = 'encerrado' and old.situacao <> 'encerrado' then perform crm.enfileirar('email', 'encerrado:' || new.id || ':' || new.versao, jsonb_build_object('modelo', 'encerrado', 'caso_id', new.id)); end if;
  elsif new.tipo = 'resposta' then
    select * into c from crm.caso where id = new.caso_id;
    if c.canal <> 'reclame_aqui' then perform crm.enfileirar('email', 'resposta:' || new.id, jsonb_build_object('modelo', 'resposta', 'caso_id', c.id, 'evento_id', new.id)); end if;
  end if;
  return null;
end $$;
create trigger caso_email after insert or update of situacao on crm.caso for each row execute function crm.caso_email();
create trigger caso_evento_email after insert on crm.caso_evento for each row execute function crm.caso_email();

-- Avisos que não podem esperar a pessoa abrir o CRM também vão por e-mail.
create function crm.notificacao_email() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.tipo in ('critico','vencido','aprovacao','lote','perda') or new.chave like 'caso:%' then
    if crm.integracao_ligada('email_saida') then perform crm.enfileirar('email', 'aviso:' || new.id, jsonb_build_object('modelo', 'aviso', 'notificacao_id', new.id)); end if;
  end if;
  return null;
end $$;
create trigger notificacao_email after insert on crm.notificacao for each row execute function crm.notificacao_email();

-- O destinatário só é lido na hora do envio: a fila não guarda dado pessoal.
create function crm.email_montar(p_dados jsonb) returns table (para text, protocolo text, codigo text, titulo text, texto text, link text, do_cliente boolean) language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if p_dados->>'modelo' = 'aviso' then
    return query select u.email, null::text, null::text, n.titulo, null::text, n.link, false from crm.notificacao n join crm.usuario u on u.id = n.usuario_id where n.id = (p_dados->>'notificacao_id')::bigint and u.ativo and n.lida_em is null;
  else
    return query select crm.caso_destinatario(c.id), c.protocolo, c.codigo_email, c.titulo, (select e.texto from crm.caso_evento e where e.id = (p_dados->>'evento_id')::bigint and e.caso_id = c.id and e.publico), '/portal/reclamacoes/' || c.id,
      exists (select 1 from crm.cliente_conta x join crm.usuario u on u.id = x.usuario_id where x.conta_id = c.conta_id and u.ativo and u.email = lower(crm.caso_destinatario(c.id)))
      from crm.caso c where c.id = (p_dados->>'caso_id')::uuid;
  end if;
end $$;

-- E-mail recebido: com o código no endereço, entra no caso; sem ele, abre um caso novo.
create function crm.email_receber(p_message_id text, p_codigo text, p_de text, p_nome text, p_assunto text, p_texto text) returns table (caso_id uuid, situacao text) language plpgsql volatile security definer set search_path = pg_catalog as $$
declare alvo uuid; ev bigint; contas uuid[]; k uuid; de_ text := lower(trim(p_de)); t text := left(coalesce(nullif(trim(p_texto), ''), '(sem texto)'), 5000);
begin
  insert into crm.email_recebido (message_id, de, nome) values (p_message_id, de_, left(p_nome, 120)) on conflict do nothing;
  if not found then return query select null::uuid, 'repetido'; return; end if;
  if p_codigo is not null then select coalesce(c.unido_a, c.id) into alvo from crm.caso c where c.codigo_email = lower(p_codigo); end if;
  if alvo is not null then
    if (select c.situacao from crm.caso c where c.id = alvo) = 'cancelado' then return query select null::uuid, 'cancelado'; return; end if;
    insert into crm.caso_evento (caso_id, tipo, texto, publico) values (alvo, 'cliente',
      case when de_ is distinct from lower(crm.caso_destinatario(alvo)) then left('[Enviado por outro endereço: confira quem é antes de responder]' || E'\n' || t, 5000) else t end, true) returning id into ev;
    update crm.email_recebido r set caso_id = alvo, evento_id = ev where r.message_id = p_message_id;
    return query select alvo, 'resposta'; return;
  end if;
  -- Proteção contra enxurrada: no máximo 5 casos novos por remetente em uma hora.
  if (select count(*) from crm.email_recebido r where r.de = de_ and r.em > now() - interval '1 hour' and r.caso_id is not null and r.evento_id is null) >= 5 then return query select null::uuid, 'excesso'; return; end if;
  select array_agg(distinct x.conta_id) into contas from crm.contato x where lower(x.email) = de_ and x.anonimizado_em is null;
  if cardinality(contas) = 1 then select x.id into k from crm.contato x where x.conta_id = contas[1] and lower(x.email) = de_ and x.anonimizado_em is null limit 1; end if;
  insert into crm.caso (canal, titulo, descricao, conta_id, contato_id, prazo_resposta, prazo_solucao)
    values ('email', left(case when length(trim(coalesce(p_assunto, ''))) >= 3 then trim(p_assunto) else 'Mensagem sem assunto' end, 140), crm.ao_menos(t, 3), case when cardinality(contas) = 1 then contas[1] end, k, now(), now()) returning id into alvo;
  update crm.email_recebido r set caso_id = alvo where r.message_id = p_message_id;
  return query select alvo, 'novo';
end $$;
create function crm.anexo_do_sistema(p_caso uuid, p_nome text, p_tipo text, p_resumo text, p_conteudo bytea) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare a uuid;
begin
  insert into crm.anexo (caso_id, nome, tipo, tamanho, resumo, publico) values (p_caso, p_nome, p_tipo, octet_length(p_conteudo), p_resumo, true) on conflict (caso_id, resumo) do nothing returning id into a;
  if a is not null then insert into crm.anexo_conteudo values (a, p_conteudo); end if;
end $$;
-- Remetente é dado pessoal: só o atendimento vê, com registro.
create function crm.caso_remetente(p uuid) returns table (de text, nome text) language plpgsql volatile security definer set search_path = pg_catalog as $$
begin
  if crm.perfil_atual() is distinct from 'atendimento' then raise exception 'Só o atendimento consulta o remetente.' using errcode = '42501'; end if;
  insert into crm.auditoria (usuario_id, ip, requisicao, acao, tabela, registro) values (crm.uid(), nullif(current_setting('app.ip', true), ''), nullif(current_setting('app.requisicao', true), ''), 'consultou', 'remetente', p::text);
  return query select r.de, r.nome from crm.email_recebido r where r.caso_id = p order by r.em limit 1;
end $$;

-- ---------- Portal do cliente ----------
create table crm.cliente_conta (
  usuario_id uuid not null references crm.usuario(id), conta_id uuid not null references crm.conta(id), contato_id uuid not null references crm.contato(id),
  criado_por uuid references crm.usuario(id), criado_em timestamptz not null default now(),
  primary key (usuario_id, conta_id)
);
create index on crm.cliente_conta (conta_id);
create index on crm.cliente_conta (contato_id);
alter table crm.cliente_conta enable row level security;
create policy ler on crm.cliente_conta for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora','atendimento','administrador') and exists (select 1 from crm.conta c where c.id = conta_id));
grant select on crm.cliente_conta to crm_app;
create trigger auditar after insert or delete on crm.cliente_conta for each row execute function crm.auditar();

-- Diz só se o contato já criou a senha, sem abrir o cadastro de usuários.
create function crm.usuario_portal() returns table (id uuid, auth_id text) language sql stable security definer set search_path = pg_catalog
  as $$ select u.id, u.auth_id from crm.usuario u join crm.cliente_conta x on x.usuario_id = u.id where crm.perfil_atual() is not null and u.perfil = 'cliente' group by u.id $$;
create function crm.cliente_da_sessao(p_auth_id text) returns table (id uuid, nome text, email text) language sql stable security definer set search_path = pg_catalog
  as $$ select u.id, u.nome, u.email from crm.usuario u where u.auth_id = p_auth_id and u.ativo and u.perfil = 'cliente' and exists (select 1 from crm.cliente_conta x where x.usuario_id = u.id) $$;
create function crm.convite_do_portal(p_hash text) returns boolean language sql stable security definer set search_path = pg_catalog
  as $$ select coalesce((select u.perfil = 'cliente' from crm.convite c join crm.usuario u on u.id = c.usuario_id where c.token_hash = p_hash), false) $$;

-- Dá acesso ao portal para um contato. Quem já tem senha só ganha a nova conta: assim ninguém toma o acesso de outro cliente.
create function crm.portal_convidar(p_contato uuid, p_hash text) returns table (usuario_id uuid, com_convite boolean) language plpgsql volatile security definer set search_path = pg_catalog as $$
declare k crm.contato; p crm.perfil := crm.perfil_atual(); us crm.usuario; ct crm.conta;
begin
  select * into k from crm.contato where id = p_contato and anonimizado_em is null;
  select * into ct from crm.conta where id = k.conta_id;
  if k.id is null or not coalesce(p in ('diretora','atendimento') or (p = 'gerente' and ct.regiao_id = any(crm.minhas_regioes())) or (p = 'representante' and ct.representante_id = crm.uid()), false) then
    raise exception 'Contato não encontrado.' using errcode = '42501';
  end if;
  if not ct.ativa then raise exception 'O cliente está inativo.'; end if;
  if k.email is null then raise exception 'Cadastre o e-mail do contato antes de liberar o portal.'; end if;
  select * into us from crm.usuario where email = lower(k.email) for update;
  if us.id is null then insert into crm.usuario (nome, email, perfil) values (k.nome, lower(k.email), 'cliente') returning * into us;
  elsif us.perfil <> 'cliente' then raise exception 'Este e-mail já é de alguém da equipe.';
  elsif not us.ativo then
    if us.auth_id is not null then raise exception 'O acesso deste e-mail foi desativado. Fale com o administrador.'; end if;
    update crm.usuario set ativo = true where id = us.id;
  end if;
  insert into crm.cliente_conta (usuario_id, conta_id, contato_id, criado_por) values (us.id, k.conta_id, k.id, crm.uid()) on conflict on constraint cliente_conta_pkey do update set contato_id = excluded.contato_id;
  -- Senha nova só quando todas as contas da pessoa estão no alcance de quem pede.
  if us.auth_id is not null and p in ('representante','gerente') and exists (select 1 from crm.cliente_conta x join crm.conta c on c.id = x.conta_id where x.usuario_id = us.id
       and not (case p when 'gerente' then c.regiao_id = any(crm.minhas_regioes()) else c.representante_id = crm.uid() end)) then
    return query select us.id, false; return;
  end if;
  update crm.convite c set expira_em = now() where c.usuario_id = us.id and c.usado_em is null and c.expira_em > now();
  insert into crm.convite (usuario_id, token_hash, expira_em, criado_por) values (us.id, p_hash, now() + interval '48 hours', crm.uid());
  return query select us.id, true;
end $$;
-- Tira o acesso do contato a esta conta. Sem nenhuma conta, o usuário é desativado e a API encerra as sessões.
create function crm.portal_retirar(p_contato uuid) returns text language plpgsql volatile security definer set search_path = pg_catalog as $$
declare k crm.contato; p crm.perfil := crm.perfil_atual(); ct crm.conta; us uuid; a text;
begin
  select * into k from crm.contato where id = p_contato; select * into ct from crm.conta where id = k.conta_id;
  if k.id is null or not coalesce(p in ('diretora','atendimento','administrador') or (p = 'gerente' and ct.regiao_id = any(crm.minhas_regioes())) or (p = 'representante' and ct.representante_id = crm.uid()), false) then
    raise exception 'Contato não encontrado.' using errcode = '42501';
  end if;
  delete from crm.cliente_conta where contato_id = p_contato returning usuario_id into us;
  if us is null or exists (select 1 from crm.cliente_conta where usuario_id = us) then return null; end if;
  select auth_id into a from crm.usuario where id = us;
  update crm.convite set expira_em = now() where usuario_id = us and usado_em is null;
  -- O e-mail fica livre e nada pessoal sobra; o histórico dos casos continua ligado ao registro.
  update crm.usuario set ativo = false, auth_id = null, nome = 'Acesso removido', email = 'removido-' || us || '@invalido' where id = us;
  return a;
end $$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_portal') then create role crm_portal nologin; end if;
end $$;
grant crm_portal to crm_app with inherit false, set true;
grant usage on schema crm to crm_portal;

create function crm.cliente_id() returns uuid language sql stable as $$ select nullif(current_setting('app.cliente_id', true), '')::uuid $$;
create function crm.cliente_contas() returns uuid[] language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(array_agg(x.conta_id), '{}') from crm.cliente_conta x join crm.usuario u on u.id = x.usuario_id join crm.conta c on c.id = x.conta_id where x.usuario_id = crm.cliente_id() and u.ativo and u.perfil = 'cliente' and c.ativa $$;
-- Caso que este cliente pode ver, já seguindo a união de casos.
create function crm.portal_caso_id(p uuid) returns uuid language sql stable security definer set search_path = pg_catalog
  as $$ select c.id from crm.caso c where c.id = p and c.conta_id = any(crm.cliente_contas()) $$;

create function crm.portal_eu() returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object('nome', u.nome, 'email', u.email, 'contas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome_fantasia, 'cidade', c.cidade, 'uf', c.uf, 'representante', r.nome) order by c.nome_fantasia), '[]')
    from crm.conta c join crm.usuario r on r.id = c.representante_id where c.id = any(crm.cliente_contas()))) from crm.usuario u where u.id = crm.cliente_id() $$;
create function crm.portal_pedidos() returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(x order by x.data desc, x.numero desc), '[]') from (
    select p.id, p.numero, p.data, p.data_prometida, p.situacao, p.total::text, c.id as conta_id, c.nome_fantasia as cliente, p.situacao in ('confirmado','em_preparacao','entregue_parcial') and p.data_prometida < current_date as atrasado,
      (select jsonb_agg(jsonb_build_object('id', i.id, 'artigo', a.nome, 'cor', co.nome, 'unidade', i.unidade, 'quantidade', i.quantidade::text,
          'entregue', (select coalesce(sum(e.quantidade), 0)::text from crm.entrega_item e where e.pedido_item_id = i.id),
          'lotes', (select coalesce(jsonb_agg(distinct jsonb_build_object('id', l.id, 'codigo', l.codigo)), '[]') from crm.entrega_item e join crm.entrega_item_lote y on y.entrega_item_id = e.id join crm.lote l on l.id = y.lote_id where e.pedido_item_id = i.id)) order by i.ordem)
        from crm.pedido_item i join crm.artigo a on a.id = i.artigo_id join crm.artigo_cor co on co.id = i.cor_id where i.pedido_id = p.id) as itens,
      (select coalesce(jsonb_agg(jsonb_build_object('data', e.data, 'nota', e.nota_fiscal) order by e.sequencia), '[]') from crm.entrega e where e.pedido_id = p.id) as entregas
    from crm.pedido p join crm.conta c on c.id = p.conta_id where p.conta_id = any(crm.cliente_contas()) and p.situacao not in ('rascunho','em_aprovacao') order by p.data desc, p.numero desc limit 60) x $$;
-- Solução que ainda espera aprovação interna aparece para o cliente como análise: pode ser recusada.
create function crm.portal_casos() returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(x order by x.criado_em desc), '[]') from (
    select k.id, k.protocolo, k.titulo, case when k.aprovacao = 'pendente' then 'analise' else k.situacao end as situacao, k.criado_em, c.nome_fantasia as cliente, k.situacao = 'aguardando_cliente' or (k.situacao = 'encerrado' and k.cliente_aceitou is null) as espera_voce
    from crm.caso k join crm.conta c on c.id = k.conta_id where k.conta_id = any(crm.cliente_contas()) and k.situacao <> 'unido' order by k.criado_em desc limit 100) x $$;
-- O cliente vê mensagens públicas e etapas. Laudo, custo, comentários internos e nomes da equipe não saem daqui.
create function crm.portal_caso(p uuid) returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object('id', k.id, 'protocolo', k.protocolo, 'titulo', k.titulo, 'descricao', k.descricao, 'situacao', case when k.aprovacao = 'pendente' then 'analise' else k.situacao end, 'criado_em', k.criado_em, 'cliente', c.nome_fantasia, 'cliente_aceitou', k.cliente_aceitou, 'encerrado_em', k.encerrado_em,
    'pedido', (select numero from crm.pedido where id = k.pedido_id), 'lote', (select codigo from crm.lote where id = k.lote_id), 'unido_a', k.unido_a, 'categoria', (select nome from crm.categoria where id = k.categoria_id),
    'prazo', case when k.situacao in ('encerrado','cancelado','unido') then null when k.respondido_em is null then k.prazo_resposta when k.pausado_em is null then k.prazo_solucao end,
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'tipo', e.tipo, 'para', e.para, 'em', e.em, 'texto', case when e.tipo in ('resposta','cliente') or e.para = 'aguardando_cliente' then e.texto end,
        'de_voces', coalesce(u.perfil = 'cliente', false) or e.tipo = 'cliente') order by e.em, e.id), '[]') from crm.caso_evento e left join crm.usuario u on u.id = e.autor_id where e.publico and e.para is distinct from 'solucao_proposta' and (e.caso_id = k.id or e.caso_id in (select id from crm.caso where unido_a = k.id and canal <> 'reclame_aqui' and e.tipo <> 'etapa'))),
    'anexos', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'tipo', a.tipo, 'tamanho', a.tamanho) order by a.criado_em), '[]') from crm.anexo a where a.caso_id = k.id and a.publico))
  from crm.caso k join crm.conta c on c.id = k.conta_id where k.id = crm.portal_caso_id(p) $$;
create function crm.portal_abrir(p jsonb) returns table (id uuid, protocolo text) language plpgsql volatile security definer set search_path = pg_catalog as $$
declare cid uuid := (p->>'conta_id')::uuid; k uuid; r crm.caso;
begin
  if cid is null or not cid = any(crm.cliente_contas()) then raise exception 'Escolha a empresa.' using errcode = '42501'; end if;
  select * into r from crm.caso x where x.chave = (p->>'chave')::uuid and x.aberto_por = crm.cliente_id();
  if r.id is not null then return query select r.id, r.protocolo; return; end if;
  if (select count(*) from crm.caso x where x.aberto_por = crm.cliente_id() and x.criado_em > now() - interval '1 day') >= 15 then raise exception 'Você já abriu 15 reclamações hoje. Fale com seu representante.'; end if;
  select x.contato_id into k from crm.cliente_conta x where x.usuario_id = crm.cliente_id() and x.conta_id = cid;
  insert into crm.caso (canal, conta_id, contato_id, pedido_id, pedido_item_id, lote_id, categoria_id, titulo, descricao, quantidade_afetada, chave, aberto_por, prazo_resposta, prazo_solucao)
  values ('portal', cid, k, (p->>'pedido_id')::uuid, (p->>'pedido_item_id')::uuid, (p->>'lote_id')::uuid, p->>'categoria_id', p->>'titulo', p->>'descricao', (p->>'quantidade_afetada')::numeric, (p->>'chave')::uuid, crm.cliente_id(), now(), now()) returning * into r;
  return query select r.id, r.protocolo;
end $$;
create function crm.portal_mensagem(p uuid, p_texto text) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare c crm.caso;
begin
  select * into c from crm.caso where id = crm.portal_caso_id(p);
  if c.id is null then raise exception 'Reclamação não encontrada.' using errcode = '42501'; end if;
  if c.situacao in ('encerrado','cancelado','unido') then raise exception 'Esta reclamação já foi encerrada.'; end if;
  if (select count(*) from crm.caso_evento where autor_id = crm.cliente_id() and em > now() - interval '1 hour') >= 40 then raise exception 'Muitas mensagens em pouco tempo. Tente mais tarde.'; end if;
  insert into crm.caso_evento (caso_id, tipo, texto, publico, autor_id) values (c.id, 'cliente', p_texto, true, crm.cliente_id());
end $$;
create function crm.portal_aceite(p uuid, p_aceitou boolean, p_comentario text) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare c crm.caso;
begin
  select * into c from crm.caso where id = crm.portal_caso_id(p) for update;
  if c.id is null then raise exception 'Reclamação não encontrada.' using errcode = '42501'; end if;
  if c.situacao <> 'encerrado' or c.cliente_aceitou is not null then raise exception 'Esta reclamação não espera sua resposta.'; end if;
  if p_aceitou then update crm.caso set cliente_aceitou = true where id = c.id;
  else
    perform set_config('app.motivo', 'O cliente não aceitou a solução', true);
    update crm.caso set cliente_aceitou = false, situacao = 'analise' where id = c.id;
    insert into crm.caso_evento (caso_id, tipo, texto, publico, autor_id) values (c.id, 'cliente', p_comentario, true, crm.cliente_id());
  end if;
end $$;
create function crm.portal_anexar(p uuid, p_nome text, p_tipo text, p_resumo text, p_conteudo bytea) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare c crm.caso; a uuid;
begin
  select * into c from crm.caso where id = crm.portal_caso_id(p);
  if c.id is null then raise exception 'Reclamação não encontrada.' using errcode = '42501'; end if;
  if c.situacao in ('encerrado','cancelado','unido') then raise exception 'Esta reclamação já foi encerrada.'; end if;
  insert into crm.anexo (caso_id, nome, tipo, tamanho, resumo, publico, autor_id) values (c.id, p_nome, p_tipo, octet_length(p_conteudo), p_resumo, true, crm.cliente_id()) on conflict (caso_id, resumo) do nothing returning id into a;
  if a is not null then insert into crm.anexo_conteudo values (a, p_conteudo); end if;
end $$;
create function crm.portal_anexo(p uuid) returns table (nome text, tipo text, conteudo bytea) language sql stable security definer set search_path = pg_catalog
  as $$ select a.nome, a.tipo, x.conteudo from crm.anexo a join crm.anexo_conteudo x on x.anexo_id = a.id where a.id = p and a.publico and crm.portal_caso_id(a.caso_id) is not null $$;

revoke execute on all functions in schema crm from public;
grant execute on function crm.usuario_portal(), crm.cliente_da_sessao(text), crm.convite_do_portal(text), crm.portal_convidar(uuid, text), crm.portal_retirar(uuid), crm.caso_remetente(uuid), crm.integracao_ligada(text) to crm_app;
grant execute on function crm.portal_eu(), crm.portal_pedidos(), crm.portal_casos(), crm.portal_caso(uuid), crm.portal_abrir(jsonb), crm.portal_mensagem(uuid, text), crm.portal_aceite(uuid, boolean, text), crm.portal_anexar(uuid, text, text, text, bytea), crm.portal_anexo(uuid) to crm_portal;
grant execute on function crm.fila_pegar(text[], int), crm.fila_feita(bigint), crm.fila_adiar(bigint, int), crm.fila_falha(bigint, text, boolean, int), crm.integracao_estado(text, boolean, text), crm.email_montar(jsonb), crm.email_receber(text, text, text, text, text, text), crm.anexo_do_sistema(uuid, text, text, text, bytea) to crm_tarefas;
