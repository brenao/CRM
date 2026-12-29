-- Sprint 7: queda de compras, saúde da conta, evento de queda, tarefas e painéis.
alter table crm.configuracao
  add queda_pct numeric(5,2) not null default 30 check (queda_pct between 5 and 95),
  add queda_dias int not null default 90 check (queda_dias between 30 and 180),
  add crescimento_pct numeric(5,2) not null default 10 check (crescimento_pct between 1 and 100),
  add parada_fator numeric(4,1) not null default 2 check (parada_fator between 1.2 and 10),
  add parada_minimo_dias int not null default 30 check (parada_minimo_dias between 7 and 180),
  add queda_dias_sem_acao int not null default 5 check (queda_dias_sem_acao between 1 and 30),
  add queda_casos_dias int not null default 180 check (queda_casos_dias between 30 and 365);

create index pedido_venda on crm.pedido (conta_id, data) include (total) where situacao not in ('rascunho','em_aprovacao','cancelado');

-- Conta única de queda para o país inteiro. Sem "security definer": cada pessoa calcula só sobre o que pode ver.
create function crm.calcular_contas(p_dia date, p_dias int) returns table (
  conta_id uuid, atual numeric, anterior numeric, compras_12m numeric, ultimo_pedido date, intervalo_dias numeric, situacao text, perdida numeric
) language sql stable as $$
  with cfg as (select * from crm.configuracao),
  v as (
    select p.conta_id, coalesce(sum(p.total) filter (where p.data > p_dia - p_dias and p.data <= p_dia), 0) as atual,
      coalesce(sum(p.total) filter (where p.data > (p_dia - interval '1 year')::date - p_dias and p.data <= (p_dia - interval '1 year')::date), 0) as anterior,
      coalesce(sum(p.total) filter (where p.data > (p_dia - interval '1 year')::date), 0) as doze, max(p.data) as ultimo,
      case when count(distinct p.data) >= 3 then (max(p.data) - min(p.data))::numeric / (count(distinct p.data) - 1) end as intervalo
    from crm.pedido p where p.situacao not in ('rascunho','em_aprovacao','cancelado') and p.data <= p_dia and p.data > (p_dia - interval '2 years')::date group by p.conta_id)
  select c.id, coalesce(v.atual, 0), coalesce(v.anterior, 0), coalesce(v.doze, 0), v.ultimo, round(v.intervalo, 1), s.situacao,
    case when s.situacao in ('queda','parada') then greatest(coalesce(v.anterior, 0) - coalesce(v.atual, 0), 0) else 0 end
  from crm.conta c cross join cfg left join v on v.conta_id = c.id
  cross join lateral (select case
    when v.intervalo is not null and p_dia - v.ultimo > greatest(v.intervalo * cfg.parada_fator, cfg.parada_minimo_dias) then 'parada'
    when v.anterior > 0 and v.atual <= v.anterior * (1 - cfg.queda_pct / 100) then 'queda'
    when v.atual > 0 and v.atual >= v.anterior * (1 + cfg.crescimento_pct / 100) then 'crescendo'
    else 'estavel' end as situacao) s
  where c.ativa $$;

-- Resumo refeito toda noite, para as telas abrirem rápido.
create table crm.conta_indicador (
  conta_id uuid primary key references crm.conta(id), dia date not null,
  atual numeric(16,2) not null, anterior numeric(16,2) not null, compras_12m numeric(16,2) not null, ultimo_pedido date, intervalo_dias numeric(8,1),
  situacao text not null check (situacao in ('crescendo','estavel','queda','parada')), perdida numeric(16,2) not null, calculado_em timestamptz not null default now()
);

create table crm.motivo_queda (id uuid primary key default gen_random_uuid(), nome text not null unique check (length(nome) between 2 and 80), ativo boolean not null default true);
insert into crm.motivo_queda (nome) values ('Preço'),('Prazo de entrega'),('Qualidade'),('Atendimento'),('Falta de estoque'),('Crédito'),('Concorrente'),('Coleção cancelada'),('Sazonalidade'),('Cliente reduziu a produção'),('Cliente encerrou as atividades');

create table crm.queda (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references crm.conta(id), representante_id uuid not null references crm.usuario(id), regiao_id uuid not null references crm.regiao(id),
  regra text not null check (regra in ('queda','parada')),
  situacao text not null default 'detectada' check (situacao in ('detectada','em_contato','em_recuperacao','recuperada','perdida')),
  inicio date not null, valor_base numeric(16,2) not null, valor_no_inicio numeric(16,2) not null, valor_perdido numeric(16,2) not null,
  motivo_id uuid references crm.motivo_queda(id), motivo_detalhe text check (length(motivo_detalhe) <= 500),
  acao_em timestamptz, encerrada_em timestamptz, valor_recuperado numeric(16,2), voltou_em date,
  versao int not null default 1, criado_em timestamptz not null default now(),
  check (situacao <> 'perdida' or motivo_id is not null)
);
create unique index queda_uma_aberta on crm.queda (conta_id) where situacao not in ('recuperada','perdida');
create index on crm.queda (conta_id, criado_em desc);
create table crm.queda_caso (queda_id uuid not null references crm.queda(id), caso_id uuid not null references crm.caso(id), primary key (queda_id, caso_id));
create table crm.queda_evento (
  id bigint generated always as identity primary key, queda_id uuid not null references crm.queda(id),
  tipo text not null check (tipo in ('etapa','motivo','cobranca','nota')), para text, texto text check (length(texto) <= 1000), autor_id uuid references crm.usuario(id), em timestamptz not null default clock_timestamp()
);
create index on crm.queda_evento (queda_id, id);

create table crm.tarefa (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(titulo) between 3 and 200), conta_id uuid references crm.conta(id), queda_id uuid references crm.queda(id), caso_id uuid references crm.caso(id),
  responsavel_id uuid not null references crm.usuario(id), vence_em date not null,
  concluida_em timestamptz, resultado text check (length(resultado) <= 1000), automatica boolean not null default false,
  criado_por uuid references crm.usuario(id), criado_em timestamptz not null default now()
);
create index on crm.tarefa (responsavel_id, vence_em) where concluida_em is null;
create index on crm.tarefa (conta_id);
create index on crm.tarefa (queda_id);

create function crm.mais_dias_uteis(p date, n int) returns date language plpgsql stable security definer set search_path = pg_catalog as $$
declare d date := p; f int := n;
begin while f > 0 loop d := d + 1; if crm.dia_util(d) then f := f - 1; end if; end loop; return d; end $$;

create function crm.queda_guarda() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if pg_trigger_depth() = 1 and crm.uid() is not null and to_jsonb(new) - array['situacao','motivo_id','motivo_detalhe','acao_em','encerrada_em','versao'] is distinct from to_jsonb(old) - array['situacao','motivo_id','motivo_detalhe','acao_em','encerrada_em','versao'] then
    raise exception 'Os valores do aviso de queda são calculados pelo CRM.';
  end if;
  new.versao := old.versao + 1;
  if new.situacao <> old.situacao then
    if old.situacao in ('recuperada','perdida') then raise exception 'Este aviso de queda já foi encerrado.'; end if;
    if new.situacao = 'recuperada' and crm.uid() is not null then raise exception 'A recuperação é registrada pelo CRM quando o cliente volta a comprar.'; end if;
    if new.situacao = 'detectada' then raise exception 'O aviso não volta para o início.'; end if;
    if new.situacao = 'perdida' and new.motivo_id is null then raise exception 'Informe o motivo da perda.'; end if;
    if new.situacao in ('recuperada','perdida') then new.encerrada_em := now(); end if;
    insert into crm.queda_evento (queda_id, tipo, para, texto, autor_id) values (new.id, 'etapa', new.situacao, nullif(current_setting('app.motivo', true), ''), crm.uid());
  end if;
  if crm.uid() is not null and pg_trigger_depth() = 1 then new.acao_em := now(); end if;
  return new;
end $$;
create trigger queda_guarda before update on crm.queda for each row execute function crm.queda_guarda();

-- Recalcula tudo, abre os avisos de queda novos e fecha os recuperados.
create function crm.recalcular_perdas(p_dia date default current_date) returns int language plpgsql volatile security definer set search_path = pg_catalog as $$
declare cfg crm.configuracao; r record; q crm.queda; n int := 0; nova uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('perdas', 0));
  select * into cfg from crm.configuracao;
  delete from crm.conta_indicador;
  insert into crm.conta_indicador (conta_id, dia, atual, anterior, compras_12m, ultimo_pedido, intervalo_dias, situacao, perdida)
    select x.conta_id, p_dia, x.atual, x.anterior, x.compras_12m, x.ultimo_pedido, x.intervalo_dias, x.situacao, x.perdida from crm.calcular_contas(p_dia, cfg.queda_dias) x;
  for r in select i.*, c.representante_id, c.regiao_id, c.nome_fantasia from crm.conta_indicador i join crm.conta c on c.id = i.conta_id loop
    select * into q from crm.queda where conta_id = r.conta_id order by criado_em desc limit 1;
    if r.situacao in ('queda','parada') then
      -- Perda já assumida não gera aviso todo dia: só volta a avisar se o cliente tiver voltado a comprar no meio.
      if q.id is null or q.situacao = 'recuperada' or (q.situacao = 'perdida' and q.voltou_em is not null) then
        insert into crm.queda (conta_id, representante_id, regiao_id, regra, inicio, valor_base, valor_no_inicio, valor_perdido)
          values (r.conta_id, r.representante_id, r.regiao_id, r.situacao, p_dia, r.anterior, r.atual, r.perdida) returning id into nova;
        insert into crm.queda_caso select nova, k.id from crm.caso k where k.conta_id = r.conta_id and k.situacao not in ('unido','cancelado') and k.criado_em > p_dia - cfg.queda_casos_dias;
        insert into crm.queda_evento (queda_id, tipo, para) values (nova, 'etapa', 'detectada');
        insert into crm.tarefa (titulo, conta_id, queda_id, responsavel_id, vence_em, automatica) values (left(case r.situacao when 'parada' then 'Falar com ' || r.nome_fantasia || ': parou de comprar' else 'Falar com ' || r.nome_fantasia || ': compras caíram' end, 200),
          r.conta_id, nova, r.representante_id, crm.mais_dias_uteis(p_dia, cfg.queda_dias_sem_acao), true);
        perform crm.avisar(array[r.representante_id], 'perda', format('%s %s. Diferença de R$ %s, último pedido em %s, %s reclamação(ões) recente(s)', r.nome_fantasia, case r.situacao when 'parada' then 'parou de comprar' else 'está comprando menos' end,
          translate(to_char(r.perdida, 'FM999,999,990.00'), ',.', '.,'), coalesce(to_char(r.ultimo_pedido, 'DD/MM/YYYY'), 'sem data'), (select count(*) from crm.queda_caso where queda_id = nova)), '/clientes/' || r.conta_id || '?aba=perdas', 'queda:' || nova);
        n := n + 1;
      elsif q.situacao not in ('recuperada','perdida') then
        update crm.queda set regra = r.situacao, valor_perdido = r.perdida where id = q.id and (regra, valor_perdido) is distinct from (r.situacao, r.perdida);
      end if;
    elsif q.id is not null and q.situacao not in ('recuperada','perdida') then
      update crm.queda set situacao = 'recuperada', valor_recuperado = greatest(r.atual - q.valor_no_inicio, 0) where id = q.id;
      update crm.tarefa set concluida_em = now(), resultado = 'O cliente voltou ao nível anterior de compras.' where queda_id = q.id and concluida_em is null;
      perform crm.avisar(array[r.representante_id, crm.gerente_da_regiao(r.regiao_id)], 'recuperado', format('%s voltou a comprar', r.nome_fantasia), '/clientes/' || r.conta_id || '?aba=perdas', 'recup:' || q.id);
    elsif q.situacao = 'perdida' and q.voltou_em is null then
      update crm.queda set voltou_em = p_dia where id = q.id;
    end if;
  end loop;
  return n;
end $$;

-- Aviso sem ação: depois de N dias úteis sobe para o gerente; depois de mais N, para a diretora.
create function crm.rotina_quedas(p_dia date default current_date) returns void language plpgsql volatile security definer set search_path = pg_catalog as $$
declare n int; q record;
begin
  select queda_dias_sem_acao into n from crm.configuracao;
  for q in select x.*, c.nome_fantasia from crm.queda x join crm.conta c on c.id = x.conta_id where x.situacao = 'detectada' and x.acao_em is null loop
    if p_dia > crm.mais_dias_uteis(q.inicio, n) then perform crm.avisar(array[crm.gerente_da_regiao(q.regiao_id)], 'perda', format('%s: queda sem ação há mais de %s dias úteis', q.nome_fantasia, n), '/clientes/' || q.conta_id || '?aba=perdas', 'semacao1:' || q.id); end if;
    if p_dia > crm.mais_dias_uteis(q.inicio, 2 * n) then perform crm.avisar(crm.do_perfil('diretora'), 'perda', format('%s: queda sem ação há mais de %s dias úteis', q.nome_fantasia, 2 * n), '/clientes/' || q.conta_id || '?aba=perdas', 'semacao2:' || q.id); end if;
  end loop;
end $$;

-- Rotina da noite: uma vez por dia, a partir das 2h, mesmo com mais de um processo ligado.
create table crm.rotina (nome text primary key, ultimo_dia date, terminou_em timestamptz);
insert into crm.rotina values ('diaria');
create function crm.rotina_diaria() returns boolean language plpgsql volatile security definer set search_path = pg_catalog as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo' - interval '2 hours')::date;
begin
  update crm.rotina set ultimo_dia = hoje, terminou_em = now() where nome = 'diaria' and ultimo_dia is distinct from hoje;
  if not found then return false; end if;
  perform crm.recalcular_perdas(hoje); perform crm.rotina_quedas(hoje); perform crm.rotina_limpeza();
  return true;
end $$;
-- A diretora pode recalcular na hora, depois de importar ou de mudar uma regra.
create function crm.recalcular_agora() returns int language plpgsql volatile security definer set search_path = pg_catalog as $$
begin
  if crm.perfil_atual() is null or crm.perfil_atual() not in ('diretora','administrador') then raise exception 'Seu perfil não recalcula.' using errcode = '42501'; end if;
  -- A partir daqui é o CRM que calcula, e não a pessoa que altera valores.
  perform set_config('app.usuario_id', '', true);
  return crm.recalcular_perdas(current_date);
end $$;

-- Perdas por lote e por categoria de reclamação. Sai só o total: a qualidade não vê a conta nem o valor de cada cliente.
create function crm.perdas_por_origem() returns table (tipo text, id text, nome text, detalhe text, casos int, contas int, contas_queda int, perdida numeric) language sql stable security definer set search_path = pg_catalog as $$
  with k as (select c.id, c.categoria_id, c.lote_id, c.conta_id, i.situacao in ('queda','parada') as caiu, i.perdida from crm.caso c join crm.conta a on a.id = c.conta_id left join crm.conta_indicador i on i.conta_id = c.conta_id
      where c.situacao not in ('unido','cancelado') and c.criado_em > now() - make_interval(days => (select queda_casos_dias from crm.configuracao))
        and (crm.perfil_atual() in ('diretora','qualidade') or (crm.perfil_atual() = 'gerente' and a.regiao_id = any(crm.minhas_regioes())))),
  g as (select 'categoria' as tipo, categoria_id as chave, id, conta_id, caiu, perdida from k where categoria_id is not null union all select 'lote', lote_id::text, id, conta_id, caiu, perdida from k where lote_id is not null),
  -- Uma conta com três casos no mesmo lote conta uma vez.
  u as (select tipo, chave, conta_id, count(*)::int as n, bool_or(coalesce(caiu, false)) as caiu, max(coalesce(perdida, 0)) as perdida from g group by 1, 2, 3)
  select u.tipo, u.chave, coalesce(c.nome, l.codigo), a.nome || ', ' || co.nome, sum(u.n)::int, count(*)::int, count(*) filter (where u.caiu)::int, sum(u.perdida)
  from u left join crm.categoria c on u.tipo = 'categoria' and c.id = u.chave left join crm.lote l on u.tipo = 'lote' and l.id::text = u.chave left join crm.artigo a on a.id = l.artigo_id left join crm.artigo_cor co on co.id = l.cor_id
  group by 1, 2, 3, 4 order by 1, sum(u.perdida) desc, sum(u.n) desc $$;

-- Conta transferida leva o aviso de queda e as tarefas abertas.
create function crm.conta_leva_quedas() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if (new.representante_id, new.regiao_id) is distinct from (old.representante_id, old.regiao_id) then
    update crm.queda set representante_id = new.representante_id, regiao_id = new.regiao_id where conta_id = new.id and situacao not in ('recuperada','perdida');
    update crm.tarefa set responsavel_id = new.representante_id where conta_id = new.id and concluida_em is null and responsavel_id = old.representante_id;
  end if;
  return null;
end $$;
create trigger conta_leva_quedas after update on crm.conta for each row execute function crm.conta_leva_quedas();
create function crm.usuario_guarda_tarefas() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if ((old.ativo and not new.ativo) or new.perfil <> old.perfil) and exists (select 1 from crm.tarefa where responsavel_id = old.id and concluida_em is null) then
    raise exception 'Conclua ou passe para outra pessoa as tarefas abertas deste usuário.';
  end if;
  return new;
end $$;
create trigger usuario_guarda_tarefas before update on crm.usuario for each row execute function crm.usuario_guarda_tarefas();
create function crm.tarefa_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' and not new.automatica then
    perform crm.avisar(array[new.responsavel_id], 'tarefa', format('Nova tarefa: %s', new.titulo), coalesce('/clientes/' || new.conta_id, '/'), 'tarefa:' || new.id);
    if new.queda_id is not null then update crm.queda set acao_em = now() where id = new.queda_id and acao_em is null; end if;
  elsif tg_op = 'UPDATE' and new.concluida_em is not null and old.concluida_em is null and new.queda_id is not null and crm.uid() is not null then
    update crm.queda set acao_em = now(), situacao = case when situacao = 'detectada' then 'em_contato' else situacao end where id = new.queda_id and situacao not in ('recuperada','perdida');
  end if;
  return null;
end $$;
create trigger tarefa_depois after insert or update on crm.tarefa for each row execute function crm.tarefa_depois();
create function crm.cobranca_depois() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.tipo = 'cobranca' then perform crm.avisar(array(select representante_id from crm.queda where id = new.queda_id), 'perda', left('Retorno pedido: ' || new.texto, 300), (select '/clientes/' || conta_id || '?aba=perdas' from crm.queda where id = new.queda_id), 'cobr:' || new.id); end if;
  return null;
end $$;
create trigger cobranca_depois after insert on crm.queda_evento for each row execute function crm.cobranca_depois();

-- ---------- Políticas ----------
do $$ declare t text; begin
  foreach t in array array['conta_indicador','motivo_queda','queda','queda_caso','queda_evento','tarefa','rotina'] loop execute format('alter table crm.%I enable row level security', t); end loop;
end $$;
create policy ler on crm.conta_indicador for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy ler on crm.motivo_queda for select using ((select crm.perfil_atual()) is not null);
create policy escrever on crm.motivo_queda for all using ((select crm.perfil_atual()) in ('administrador','diretora'));
create policy ler on crm.queda for select using ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy alterar on crm.queda for update using ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta));
create policy ler on crm.queda_caso for select using (exists (select 1 from crm.queda q where q.id = queda_id));
create policy ler on crm.queda_evento for select using (exists (select 1 from crm.queda q where q.id = queda_id));
create policy incluir on crm.queda_evento for insert with check (autor_id = (select crm.uid()) and exists (select 1 from crm.queda q where q.id = queda_id)
  and (tipo in ('motivo','nota') or (tipo = 'cobranca' and (select crm.perfil_atual()) in ('gerente','diretora'))));
create policy ler on crm.tarefa for select using (responsavel_id = (select crm.uid()) or ((select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta)));
create policy incluir on crm.tarefa for insert with check (criado_por = (select crm.uid()) and not automatica and (select crm.perfil_atual()) in ('representante','gerente','diretora') and conta_id in (select id from crm.conta)
  and (responsavel_id = (select crm.uid()) or responsavel_id = (select c.representante_id from crm.conta c where c.id = conta_id)));
create policy alterar on crm.tarefa for update using (responsavel_id = (select crm.uid()) or ((select crm.perfil_atual()) in ('gerente','diretora') and conta_id in (select id from crm.conta)));

grant select on crm.conta_indicador, crm.queda_caso to crm_app;
grant select, insert, update on crm.motivo_queda to crm_app;
grant select, update on crm.queda to crm_app;
grant select, insert on crm.queda_evento to crm_app;
grant select, insert, update (concluida_em, resultado, vence_em, responsavel_id) on crm.tarefa to crm_app;
create trigger auditar after insert or update or delete on crm.motivo_queda for each row execute function crm.auditar();
create trigger auditar after update on crm.queda for each row execute function crm.auditar();
create trigger auditar after insert or update on crm.tarefa for each row execute function crm.auditar();

revoke execute on all functions in schema crm from public;
grant execute on function crm.perdas_por_origem(), crm.calcular_contas(date, int), crm.mais_dias_uteis(date, int), crm.recalcular_agora() to crm_app;
grant execute on function crm.rotina_diaria() to crm_tarefas;
