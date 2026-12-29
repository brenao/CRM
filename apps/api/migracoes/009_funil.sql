-- Sprint 9: lead, conversão, oportunidade e entrada de leads pelo site.
create table crm.lead (
  id uuid primary key default gen_random_uuid(),
  empresa text not null check (length(empresa) between 2 and 200), cnpj text check (crm.cnpj_valido(cnpj)),
  contato text not null check (length(contato) between 2 and 120), email text check (length(email) <= 200), telefone text check (length(telefone) <= 30),
  cidade text check (length(cidade) <= 120), uf crm.uf not null,
  origem text not null check (origem in ('site','feira','indicacao','representante','telefone')),
  segmento text check (segmento in ('praia','intima','esportiva','outro')), volume_estimado numeric(14,2) check (volume_estimado >= 0), tecido text check (length(tecido) <= 200),
  mensagem text check (length(mensagem) <= 2000),
  situacao text not null default 'novo' check (situacao in ('novo','em_contato','qualificado','convertido','desqualificado')),
  motivo text check (motivo in ('sem_volume','sem_retorno','fora_do_perfil','ja_atendido')),
  representante_id uuid references crm.usuario(id), regiao_id uuid references crm.regiao(id),
  conta_id uuid references crm.conta(id), convertido_em timestamptz, primeiro_contato_em timestamptz,
  chave text unique, versao int not null default 1, criado_por uuid references crm.usuario(id), criado_em timestamptz not null default now(),
  check ((situacao = 'desqualificado') = (motivo is not null)), check ((situacao = 'convertido') = (convertido_em is not null)), check (situacao <> 'convertido' or conta_id is not null),
  check (email is not null or telefone is not null)
);
create index on crm.lead (situacao, criado_em desc);
create index on crm.lead (representante_id);
create unique index lead_cnpj_aberto on crm.lead (cnpj) where cnpj is not null and situacao in ('novo','em_contato','qualificado');
create table crm.lead_evento (id bigint generated always as identity primary key, lead_id uuid not null references crm.lead(id), para text, texto text check (length(texto) <= 1000), autor_id uuid references crm.usuario(id), em timestamptz not null default clock_timestamp());
create index on crm.lead_evento (lead_id, id);

create sequence crm.oportunidade_numero start 501;
create table crm.oportunidade (
  id uuid primary key default gen_random_uuid(), numero bigint not null unique default nextval('crm.oportunidade_numero'),
  titulo text not null check (length(titulo) between 3 and 140),
  conta_id uuid not null references crm.conta(id), contato_id uuid references crm.contato(id), lead_id uuid unique references crm.lead(id),
  representante_id uuid not null references crm.usuario(id), regiao_id uuid not null references crm.regiao(id),
  etapa text not null default 'necessidade' check (etapa in ('necessidade','amostra','proposta','negociacao','ganha','perdida')),
  valor numeric(14,2) not null check (valor >= 0), previsao date not null, colecao text check (length(colecao) <= 80), concorrente text check (length(concorrente) <= 120),
  motivo text check (motivo in ('preco','prazo','qualidade','estoque','credito','concorrente','colecao_cancelada','reclamacao')), motivo_detalhe text check (length(motivo_detalhe) <= 500),
  caso_id uuid references crm.caso(id), proposta_id uuid unique references crm.proposta(id),
  encerrada_em timestamptz, versao int not null default 1, criado_por uuid not null default crm.uid() references crm.usuario(id), criado_em timestamptz not null default now(),
  check ((etapa = 'perdida') = (motivo is not null)), check ((etapa in ('ganha','perdida')) = (encerrada_em is not null))
);
create index on crm.oportunidade (conta_id);
create index on crm.oportunidade (representante_id, etapa);
create table crm.oportunidade_evento (id bigint generated always as identity primary key, oportunidade_id uuid not null references crm.oportunidade(id), de text, para text not null, texto text, autor_id uuid references crm.usuario(id), em timestamptz not null default clock_timestamp());
create index on crm.oportunidade_evento (oportunidade_id, id);

-- Quem atende o estado, com menos leads abertos na mão. Empate: ordem do nome.
create function crm.sugerir_representante(p_uf text) returns uuid language sql stable security definer set search_path = pg_catalog as $$
  select u.id from crm.usuario u join crm.representante_uf x on x.representante_id = u.id and x.uf = p_uf join crm.representante_regiao rr on rr.representante_id = u.id
  where u.ativo and u.perfil = 'representante' order by (select count(*) from crm.lead l where l.representante_id = u.id and l.situacao in ('novo','em_contato','qualificado')), u.nome limit 1 $$;
create function crm.regiao_do_estado(p_uf text) returns uuid language sql stable security definer set search_path = pg_catalog
  as $$ select r.id from crm.regiao r join crm.regiao_uf x on x.regiao_id = r.id where x.uf = p_uf and r.ativa order by r.nome limit 1 $$;
create function crm.regiao_para(p_rep uuid, p_uf text) returns uuid language sql stable security definer set search_path = pg_catalog as $$
  select rr.regiao_id from crm.representante_regiao rr left join crm.regiao_uf u on u.regiao_id = rr.regiao_id and u.uf = p_uf where rr.representante_id = p_rep order by (u.uf is not null) desc, rr.principal desc limit 1 $$;

create function crm.lead_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare p crm.perfil := crm.perfil_atual();
begin
  if tg_op = 'INSERT' then
    if new.situacao <> 'novo' then raise exception 'Todo lead começa como novo.'; end if;
  else
    new.versao := old.versao + 1;
    if old.situacao = 'convertido' and (new.representante_id, new.regiao_id) is not distinct from (old.representante_id, old.regiao_id) then raise exception 'Lead convertido não muda. Continue pela oportunidade.'; end if;
    if p = 'representante' and new.representante_id is distinct from old.representante_id then raise exception 'Só a gerência distribui leads.'; end if;
    if new.situacao <> old.situacao then
      if not (old.situacao, new.situacao) in (('novo','em_contato'),('novo','desqualificado'),('em_contato','qualificado'),('em_contato','desqualificado'),('qualificado','convertido'),('qualificado','desqualificado'),('desqualificado','em_contato')) then raise exception 'O lead não pode ir desta etapa para a escolhida.'; end if;
      if new.representante_id is null and new.situacao in ('em_contato','qualificado','convertido') then raise exception 'Distribua o lead para um representante antes.'; end if;
      if new.situacao = 'qualificado' and (new.segmento is null or new.volume_estimado is null) then raise exception 'Informe segmento e volume estimado para qualificar.'; end if;
      if new.situacao = 'em_contato' and new.primeiro_contato_em is null then new.primeiro_contato_em := now(); end if;
      insert into crm.lead_evento (lead_id, para, texto, autor_id) values (new.id, new.situacao, nullif(current_setting('app.motivo', true), ''), crm.uid());
    end if;
  end if;
  if new.representante_id is not null then
    if (tg_op = 'INSERT' or new.representante_id is distinct from old.representante_id) and not exists (select 1 from crm.usuario where id = new.representante_id and perfil = 'representante' and ativo) then raise exception 'Escolha um representante ativo.'; end if;
    new.regiao_id := crm.regiao_para(new.representante_id, new.uf);
  else new.regiao_id := crm.regiao_do_estado(new.uf); end if;
  return new;
end $$;
create trigger lead_guarda before insert or update on crm.lead for each row execute function crm.lead_guarda();
create function crm.lead_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    insert into crm.lead_evento (lead_id, para, autor_id) values (new.id, 'novo', crm.uid());
    if new.representante_id is null then perform crm.avisar(coalesce(nullif(array[crm.gerente_da_regiao(new.regiao_id)], array[null::uuid]), crm.do_perfil('diretora')), 'lead', format('Novo lead para distribuir: %s, %s', new.empresa, new.uf), '/leads/' || new.id, 'lead:' || new.id); end if;
  end if;
  if new.representante_id is not null and (tg_op = 'INSERT' or new.representante_id is distinct from old.representante_id) and new.situacao <> 'convertido' then
    perform crm.avisar(array[new.representante_id], 'lead', format('Novo lead para você: %s, %s', new.empresa, new.uf), '/leads/' || new.id, 'leadrep:' || new.id || ':' || new.representante_id);
  end if;
  return null;
end $$;
create trigger lead_depois after insert or update on crm.lead for each row execute function crm.lead_depois();

create function crm.oportunidade_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'UPDATE' then
    new.versao := old.versao + 1;
    if (new.numero, new.conta_id, new.lead_id, new.criado_por, new.criado_em) is distinct from (old.numero, old.conta_id, old.lead_id, old.criado_por, old.criado_em) then raise exception 'Cliente e origem da oportunidade não mudam.'; end if;
    if old.etapa in ('ganha','perdida') and new.etapa = old.etapa and (new.valor, new.motivo, new.previsao, new.proposta_id) is distinct from (old.valor, old.motivo, old.previsao, old.proposta_id) then raise exception 'Oportunidade encerrada não muda. Reabra antes.'; end if;
    if old.etapa = 'ganha' and new.etapa <> 'ganha' then raise exception 'Oportunidade ganha não volta. Abra outra.'; end if;
    if old.etapa = 'perdida' and new.etapa not in ('perdida','negociacao') then raise exception 'Oportunidade perdida reabre em negociação.'; end if;
  elsif new.etapa in ('ganha','perdida') then raise exception 'A oportunidade começa aberta.'; end if;
  if tg_op = 'INSERT' or new.etapa in ('necessidade','amostra','proposta','negociacao') and pg_trigger_depth() = 1 then
    select representante_id, regiao_id into new.representante_id, new.regiao_id from crm.conta where id = new.conta_id;
  end if;
  if new.contato_id is not null and not exists (select 1 from crm.contato where id = new.contato_id and conta_id = new.conta_id) then raise exception 'O contato é de outro cliente.'; end if;
  if new.caso_id is not null and not exists (select 1 from crm.caso where id = new.caso_id and conta_id = new.conta_id) then raise exception 'A reclamação é de outro cliente.'; end if;
  if new.proposta_id is not null and not exists (select 1 from crm.proposta where id = new.proposta_id and conta_id = new.conta_id) then raise exception 'A proposta é de outro cliente.'; end if;
  if new.etapa = 'perdida' and new.motivo is null then raise exception 'Informe o motivo da perda.'; end if;
  if new.etapa <> 'perdida' then new.motivo := null; new.motivo_detalhe := null; end if;
  if new.etapa in ('ganha','perdida') then new.encerrada_em := coalesce(new.encerrada_em, now()); else new.encerrada_em := null; end if;
  return new;
end $$;
create trigger oportunidade_guarda before insert or update on crm.oportunidade for each row execute function crm.oportunidade_guarda();
create function crm.oportunidade_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' or new.etapa <> old.etapa then
    insert into crm.oportunidade_evento (oportunidade_id, de, para, texto, autor_id) values (new.id, case when tg_op = 'UPDATE' then old.etapa end, new.etapa, coalesce(new.motivo_detalhe, nullif(current_setting('app.motivo', true), '')), crm.uid());
  end if;
  return null;
end $$;
create trigger oportunidade_depois after insert or update on crm.oportunidade for each row execute function crm.oportunidade_depois();

-- Proposta aceita ganha a oportunidade ligada a ela.
create function crm.proposta_ganha_oportunidade() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.situacao = 'aceita' and old.situacao <> 'aceita' then update crm.oportunidade set etapa = 'ganha', valor = new.total where proposta_id = new.id and etapa not in ('ganha','perdida'); end if;
  return null;
end $$;
create trigger proposta_ganha_oportunidade after update on crm.proposta for each row execute function crm.proposta_ganha_oportunidade();
create function crm.conta_leva_oportunidades() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (new.representante_id, new.regiao_id) is distinct from (old.representante_id, old.regiao_id) then
    update crm.oportunidade set representante_id = new.representante_id, regiao_id = new.regiao_id where conta_id = new.id and etapa not in ('ganha','perdida');
  end if;
  return null;
end $$;
create trigger conta_leva_oportunidades after update on crm.conta for each row execute function crm.conta_leva_oportunidades();
create function crm.usuario_guarda_leads() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if ((old.ativo and not new.ativo) or new.perfil <> old.perfil) and exists (select 1 from crm.lead where representante_id = old.id and situacao in ('novo','em_contato','qualificado')) then
    raise exception 'Distribua para outra pessoa os leads abertos deste representante.';
  end if;
  return new;
end $$;
create trigger usuario_guarda_leads before update on crm.usuario for each row execute function crm.usuario_guarda_leads();

-- O CNPJ já é cliente? Diz de quem é só para quem pode ver a conta; para os outros, só que existe.
create function crm.cnpj_ja_cliente(p text) returns boolean language sql stable security definer set search_path = pg_catalog
  as $$ select crm.perfil_atual() in ('representante','gerente','diretora') and exists (select 1 from crm.conta where cnpj = p) $$;

-- ---------- Entrada pelo site ----------
create table crm.chave_site (id uuid primary key default gen_random_uuid(), nome text not null check (length(nome) between 2 and 80), chave_hash text not null unique, ativa boolean not null default true, usada_em timestamptz, criado_por uuid not null default crm.uid() references crm.usuario(id), criado_em timestamptz not null default now());
create function crm.lead_do_site(p_hash text, p jsonb) returns text language plpgsql volatile security definer set search_path = pg_catalog as $$
declare k uuid; doc text := p->>'cnpj'; ch text := p->>'chave';
begin
  update crm.chave_site set usada_em = now() where chave_hash = p_hash and ativa returning id into k;
  if k is null then return 'recusada'; end if;
  if (select count(*) from crm.lead where origem = 'site' and criado_em > now() - interval '1 hour') >= 200 then return 'excesso'; end if;
  if ch is not null and exists (select 1 from crm.lead where chave = 'site:' || ch) then return 'ok'; end if;
  -- Mesma empresa mandando de novo soma ao lead aberto, sem duplicar.
  if doc is not null and exists (select 1 from crm.lead where cnpj = doc and situacao in ('novo','em_contato','qualificado')) then
    insert into crm.lead_evento (lead_id, texto) select id, left('Escreveu de novo pelo site: ' || coalesce(p->>'mensagem', 'sem mensagem'), 1000) from crm.lead where cnpj = doc and situacao in ('novo','em_contato','qualificado');
    return 'ok';
  end if;
  insert into crm.lead (empresa, cnpj, contato, email, telefone, cidade, uf, origem, segmento, tecido, mensagem, chave)
    values (p->>'empresa', doc, p->>'contato', p->>'email', p->>'telefone', p->>'cidade', p->>'uf', 'site', p->>'segmento', p->>'tecido', p->>'mensagem', 'site:' || ch);
  return 'ok';
end $$;

-- ---------- Políticas ----------
do $$ declare t text; begin
  foreach t in array array['lead','lead_evento','oportunidade','oportunidade_evento','chave_site'] loop execute format('alter table crm.%I enable row level security', t); end loop;
end $$;
create policy ler on crm.lead for select using ((select crm.perfil_atual()) = 'diretora' or ((select crm.perfil_atual()) = 'gerente' and regiao_id = any((select crm.minhas_regioes())::uuid[])) or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid())));
create policy incluir on crm.lead for insert with check (criado_por = (select crm.uid()) and origem <> 'site' and ((select crm.perfil_atual()) in ('gerente','diretora') or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid()))));
create policy alterar on crm.lead for update using ((select crm.perfil_atual()) = 'diretora' or ((select crm.perfil_atual()) = 'gerente' and regiao_id = any((select crm.minhas_regioes())::uuid[])) or ((select crm.perfil_atual()) = 'representante' and representante_id = (select crm.uid())));
create policy ler on crm.lead_evento for select using (exists (select 1 from crm.lead l where l.id = lead_id));
create policy incluir on crm.lead_evento for insert with check (autor_id = (select crm.uid()) and para is null and exists (select 1 from crm.lead l where l.id = lead_id));
create policy ler on crm.oportunidade for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy incluir on crm.oportunidade for insert with check ((select crm.perfil_atual()) in ('representante','gerente','diretora') and criado_por = (select crm.uid()) and conta_id in (select id from crm.conta));
create policy alterar on crm.oportunidade for update using ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy ler on crm.oportunidade_evento for select using (exists (select 1 from crm.oportunidade o where o.id = oportunidade_id));
create policy admin on crm.chave_site for all using ((select crm.perfil_atual()) = 'administrador');
grant select, insert, update on crm.lead, crm.oportunidade, crm.chave_site to crm_app;
grant select, insert on crm.lead_evento to crm_app;
grant select on crm.oportunidade_evento to crm_app;
grant usage on sequence crm.oportunidade_numero to crm_app;
create trigger auditar after insert or update or delete on crm.lead for each row execute function crm.auditar('{contato,email,telefone,mensagem}');
create trigger auditar after insert or update or delete on crm.oportunidade for each row execute function crm.auditar();
create trigger auditar after insert or update on crm.chave_site for each row execute function crm.auditar('{chave_hash}');

revoke execute on all functions in schema crm from public;
grant execute on function crm.sugerir_representante(text), crm.cnpj_ja_cliente(text), crm.lead_do_site(text, jsonb) to crm_app;
