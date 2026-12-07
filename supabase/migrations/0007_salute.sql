-- Apple Salute → Mark e Filo.
-- L'app iPhone "Health Auto Export" manda i dati di Salute (sonno, battito a riposo, HRV, passi, allenamenti)
-- direttamente a questo database (PostgREST, /rest/v1/rpc/salute_ricevi), con una chiave solo sua
-- (header x-salute-chiave, di cui qui si tiene solo l'impronta sha256 in mark_sentinella).
-- Da qui: buongiorno del sonno su Telegram (via mark_avvisi_coda), avviso di Filo, confronto della domenica.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.salute_giorni (
  giorno date primary key,            -- per il sonno è il giorno del risveglio
  sonno_ore numeric,
  profondo_ore numeric,
  rem_ore numeric,
  core_ore numeric,
  sveglio_ore numeric,
  a_letto_ore numeric,
  sonno_inizio timestamptz,
  sonno_fine timestamptz,
  battito_riposo numeric,
  hrv numeric,
  passi numeric,
  fonte_sonno text,
  aggiornato timestamptz not null default now()
);

create table if not exists public.salute_allenamenti (
  id text primary key,
  tipo text not null,
  inizio timestamptz not null,
  fine timestamptz,
  durata_min numeric,
  kcal numeric,
  battito_medio numeric,
  distanza numeric,
  distanza_unita text,
  fonte text,
  aggiornato timestamptz not null default now()
);
create index if not exists salute_allenamenti_inizio on public.salute_allenamenti (inizio);

-- Solo il riassunto di ogni invio (mai i dati grezzi): serve a capire se l'iPhone sta mandando
create table if not exists public.salute_arrivi (
  id bigserial primary key,
  ricevuto timestamptz not null default now(),
  automazione text,
  metriche int,
  allenamenti int,
  giorni date[],
  nomi text[],
  errore text
);

alter table public.salute_giorni enable row level security;
alter table public.salute_allenamenti enable row level security;
alter table public.salute_arrivi enable row level security;

-- ---------- ingresso dall'iPhone ----------
-- Un solo parametro jsonb senza nome: PostgREST passa il corpo così com'è ({"data":{"metrics":[...],"workouts":[...]}}).
create or replace function public.salute_ricevi(jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  p jsonb := $1;
  intestazioni json := nullif(current_setting('request.headers', true), '')::json;
  chiave_data text := coalesce(intestazioni ->> 'x-salute-chiave', '');
  impronta text;
  metriche jsonb := coalesce(p -> 'data' -> 'metrics', p -> 'metrics', '[]'::jsonb);
  allenamenti jsonb := coalesce(p -> 'data' -> 'workouts', p -> 'workouts', '[]'::jsonb);
  giorni date[];
  n_all int := 0;
begin
  select ms.valore ->> 'hash' into impronta from mark_sentinella ms where ms.chiave = 'salute_chiave';
  if impronta is null or chiave_data = '' or encode(digest(chiave_data, 'sha256'), 'hex') <> impronta then
    raise exception 'chiave non valida' using errcode = '28000';
  end if;
  if jsonb_typeof(metriche) <> 'array' then metriche := '[]'::jsonb; end if;
  if jsonb_typeof(allenamenti) <> 'array' then allenamenti := '[]'::jsonb; end if;

  with m as (
    select x ->> 'name' as n, coalesce(x -> 'data', '[]'::jsonb) as d
    from jsonb_array_elements(metriche) x
  ), pt as (
    select m.n, y from m, jsonb_array_elements(m.d) y where jsonb_typeof(m.d) = 'array'
  ),
  passi as (
    select left(y ->> 'date', 10)::date g, sum((y ->> 'qty')::numeric) v
    from pt where n = 'step_count' and y ? 'qty' group by 1
  ),
  riposo as (
    select left(y ->> 'date', 10)::date g, avg((y ->> 'qty')::numeric) v
    from pt where n = 'resting_heart_rate' and y ? 'qty' group by 1
  ),
  variab as (
    select left(y ->> 'date', 10)::date g, avg((y ->> 'qty')::numeric) v
    from pt where n = 'heart_rate_variability' and y ? 'qty' group by 1
  ),
  -- Sonno riassunto per giorno (Summarize Data acceso): una riga per giorno, la più lunga se arrivano più fonti
  sonno_r as (
    select distinct on (g) g, tot, prof, rem, core, svegl, letto, ini, fin, fonte from (
      select left(y ->> 'date', 10)::date g,
        (y ->> 'totalSleep')::numeric tot, (y ->> 'deep')::numeric prof, (y ->> 'rem')::numeric rem,
        (y ->> 'core')::numeric core, (y ->> 'awake')::numeric svegl, (y ->> 'inBed')::numeric letto,
        nullif(y ->> 'sleepStart', '')::timestamptz ini, nullif(y ->> 'sleepEnd', '')::timestamptz fin,
        y ->> 'source' fonte
      from pt where n = 'sleep_analysis' and y ? 'totalSleep'
    ) s order by g, tot desc nulls last
  ),
  -- Sonno a segmenti (Summarize Data spento): si somma per giorno del risveglio
  sonno_s as (
    select left(coalesce(y ->> 'endDate', y ->> 'end', y ->> 'date'), 10)::date g,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' in ('Core', 'Deep', 'REM', 'Asleep')) tot,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' = 'Deep') prof,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' = 'REM') rem,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' = 'Core') core,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' = 'Awake') svegl,
      sum((y ->> 'qty')::numeric) filter (where y ->> 'value' = 'In Bed') letto,
      min(coalesce(y ->> 'startDate', y ->> 'start', y ->> 'date')::timestamptz) filter (where y ->> 'value' in ('Core', 'Deep', 'REM', 'Asleep')) ini,
      max(coalesce(y ->> 'endDate', y ->> 'end')::timestamptz) filter (where y ->> 'value' in ('Core', 'Deep', 'REM', 'Asleep')) fin,
      string_agg(distinct y ->> 'source', ', ') fonte
    from pt where n = 'sleep_analysis' and y ? 'value' and not (y ? 'totalSleep') group by 1
  ),
  sonno as (
    select * from sonno_r
    union all
    select * from sonno_s where g not in (select g from sonno_r)
  ),
  tutti as (
    select g from passi union select g from riposo union select g from variab union select g from sonno
  ),
  scritti as (
    insert into salute_giorni as s (giorno, sonno_ore, profondo_ore, rem_ore, core_ore, sveglio_ore, a_letto_ore,
      sonno_inizio, sonno_fine, battito_riposo, hrv, passi, fonte_sonno, aggiornato)
    select t.g, nullif(so.tot, 0), so.prof, so.rem, so.core, so.svegl, so.letto, so.ini, so.fin,
      ri.v, va.v, pa.v, so.fonte, now()
    from tutti t
    left join sonno so on so.g = t.g
    left join riposo ri on ri.g = t.g
    left join variab va on va.g = t.g
    left join passi pa on pa.g = t.g
    on conflict (giorno) do update set
      sonno_ore = coalesce(excluded.sonno_ore, s.sonno_ore),
      profondo_ore = coalesce(excluded.profondo_ore, s.profondo_ore),
      rem_ore = coalesce(excluded.rem_ore, s.rem_ore),
      core_ore = coalesce(excluded.core_ore, s.core_ore),
      sveglio_ore = coalesce(excluded.sveglio_ore, s.sveglio_ore),
      a_letto_ore = coalesce(excluded.a_letto_ore, s.a_letto_ore),
      sonno_inizio = coalesce(excluded.sonno_inizio, s.sonno_inizio),
      sonno_fine = coalesce(excluded.sonno_fine, s.sonno_fine),
      battito_riposo = coalesce(excluded.battito_riposo, s.battito_riposo),
      hrv = coalesce(excluded.hrv, s.hrv),
      passi = coalesce(excluded.passi, s.passi),
      fonte_sonno = coalesce(excluded.fonte_sonno, s.fonte_sonno),
      aggiornato = now()
    returning giorno
  )
  select array_agg(giorno order by giorno) into giorni from scritti;

  with w as (
    select distinct on (coalesce(nullif(x ->> 'id', ''), md5((x ->> 'name') || (x ->> 'start')))) x
    from jsonb_array_elements(allenamenti) x
    where x ? 'start' and coalesce(x ->> 'name', '') <> ''
  ), scritti as (
    insert into salute_allenamenti as a (id, tipo, inizio, fine, durata_min, kcal, battito_medio, distanza, distanza_unita, fonte, aggiornato)
    select
      coalesce(nullif(x ->> 'id', ''), md5((x ->> 'name') || (x ->> 'start'))),
      x ->> 'name',
      (x ->> 'start')::timestamptz,
      nullif(x ->> 'end', '')::timestamptz,
      coalesce(round((x ->> 'duration')::numeric / 60, 1),
               round(extract(epoch from (nullif(x ->> 'end', '')::timestamptz - (x ->> 'start')::timestamptz)) / 60, 1)),
      coalesce((x -> 'activeEnergyBurned' ->> 'qty')::numeric, (x -> 'activeEnergy' ->> 'qty')::numeric),
      coalesce((x -> 'heartRate' -> 'avg' ->> 'qty')::numeric, (x -> 'avgHeartRate' ->> 'qty')::numeric),
      (x -> 'distance' ->> 'qty')::numeric,
      x -> 'distance' ->> 'units',
      case jsonb_typeof(x -> 'source') when 'object' then x -> 'source' ->> 'name' when 'string' then x ->> 'source' end,
      now()
    from w
    on conflict (id) do update set
      tipo = excluded.tipo, inizio = excluded.inizio, fine = excluded.fine, durata_min = excluded.durata_min,
      kcal = excluded.kcal, battito_medio = excluded.battito_medio, distanza = excluded.distanza,
      distanza_unita = excluded.distanza_unita, fonte = excluded.fonte, aggiornato = now()
    returning 1
  )
  select count(*) into n_all from scritti;

  insert into salute_arrivi (automazione, metriche, allenamenti, giorni, nomi)
  values (left(intestazioni ->> 'automation-name', 80), jsonb_array_length(metriche), n_all, giorni,
          (select array_agg(distinct x ->> 'name') from jsonb_array_elements(metriche) x));
  delete from salute_arrivi where ricevuto < now() - interval '60 days';

  return jsonb_build_object('ok', true, 'giorni', coalesce(to_jsonb(giorni), '[]'::jsonb), 'allenamenti', n_all);
end;
$$;

revoke all on function public.salute_ricevi(jsonb) from public;
grant execute on function public.salute_ricevi(jsonb) to anon, authenticated, service_role;

-- ---------- lettura: la stessa per Mark e per Filo ----------
create or replace function public.salute_durata(ore numeric)
returns text language sql immutable as $$
  select case when ore is null then null
    when round(ore * 60) < 60 then round(ore * 60)::int || ' min'
    else floor(round(ore * 60) / 60)::int || ' h' ||
      case when round(ore * 60)::int % 60 = 0 then '' else ' ' || lpad((round(ore * 60)::int % 60)::text, 2, '0') end
  end
$$;

create or replace function public.salute_lettura(p_giorno date default (now() at time zone 'Europe/Rome')::date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o salute_giorni;
  b_sonno numeric; n_sonno int;
  b_battito numeric; n_battito int;
  b_hrv numeric; n_hrv int;
  segnali text[] := '{}';
  notte_corta boolean := false;
  energia text;
  inizio_g timestamptz := (p_giorno::timestamp at time zone 'Europe/Rome');
  n_ev int; ore_ev numeric;
  piena boolean;
  calma boolean;
begin
  select * into o from salute_giorni where giorno = p_giorno;
  select avg(sonno_ore), count(sonno_ore), avg(battito_riposo), count(battito_riposo), avg(hrv), count(hrv)
    into b_sonno, n_sonno, b_battito, n_battito, b_hrv, n_hrv
    from salute_giorni where giorno between p_giorno - 14 and p_giorno - 1;

  -- Agenda di oggi da Filo: piena = almeno 4 impegni o almeno 5 ore occupate
  select count(*), coalesce(sum(extract(epoch from (coalesce(end_at, start_at) - start_at)) / 3600), 0)
    into n_ev, ore_ev
    from events where not cancelled and not all_day and start_at >= inizio_g and start_at < inizio_g + interval '1 day';
  piena := n_ev >= 4 or ore_ev >= 5;

  if o.sonno_ore is not null then
    if o.sonno_ore < 6 or (n_sonno >= 5 and o.sonno_ore < b_sonno - 1) then
      notte_corta := true; segnali := array_append(segnali, 'notte corta');
    end if;
  end if;
  if o.battito_riposo is not null and n_battito >= 5 and o.battito_riposo > b_battito + 5 then
    segnali := array_append(segnali, 'battito a riposo alto');
  end if;
  if o.hrv is not null and n_hrv >= 5 and o.hrv < b_hrv * 0.85 then
    segnali := array_append(segnali, 'HRV bassa');
  end if;

  if o.sonno_ore is null then energia := null;
  elsif o.sonno_ore < 5 or cardinality(segnali) >= 2 then energia := 'bassa';
  elsif cardinality(segnali) = 1 then energia := 'media';
  elsif o.sonno_ore >= 7.5 and (o.hrv is null or n_hrv < 5 or o.hrv >= b_hrv) then energia := 'alta';
  else energia := 'buona';
  end if;
  calma := energia = 'bassa' or (notte_corta and piena);

  return jsonb_build_object(
    'giorno', p_giorno,
    'dati', o.giorno is not null,
    'aggiornato', o.aggiornato,
    'sonno_ore', o.sonno_ore, 'profondo_ore', o.profondo_ore, 'rem_ore', o.rem_ore,
    'sonno_inizio', o.sonno_inizio, 'sonno_fine', o.sonno_fine,
    'battito_riposo', round(o.battito_riposo), 'hrv', round(o.hrv), 'passi_ieri',
      (select round(passi) from salute_giorni where giorno = p_giorno - 1),
    'media_sonno', round(b_sonno, 2), 'notti_in_media', n_sonno,
    'media_battito', round(b_battito), 'media_hrv', round(b_hrv),
    'segnali', to_jsonb(segnali), 'notte_corta', notte_corta, 'energia', energia,
    'impegni', n_ev, 'ore_impegni', round(ore_ev, 1), 'giornata_piena', piena, 'calma', calma
  );
end;
$$;

create or replace function public.salute_testo_buongiorno(l jsonb)
returns text language plpgsql stable set search_path = public as $$
declare
  t text;
  diff numeric;
  ora text;
begin
  if not coalesce((l ->> 'dati')::boolean, false) or l ->> 'sonno_ore' is null then return null; end if;
  t := '🌙 Buongiorno, Alessio. Stanotte hai dormito ' || salute_durata((l ->> 'sonno_ore')::numeric);
  if l ->> 'sonno_inizio' is not null and l ->> 'sonno_fine' is not null then
    t := t || ' (' || to_char((l ->> 'sonno_inizio')::timestamptz at time zone 'Europe/Rome', 'HH24:MI') || ' → '
           || to_char((l ->> 'sonno_fine')::timestamptz at time zone 'Europe/Rome', 'HH24:MI') || ')';
  end if;
  if (l ->> 'notti_in_media')::int >= 5 then
    diff := (l ->> 'sonno_ore')::numeric - (l ->> 'media_sonno')::numeric;
    if abs(diff) < 0.25 then t := t || ', in linea con la tua media';
    elsif diff < 0 then t := t || ', ' || salute_durata(-diff) || ' meno della tua media';
    else t := t || ', ' || salute_durata(diff) || ' più della tua media';
    end if;
    t := t || ' (' || salute_durata((l ->> 'media_sonno')::numeric) || ').';
  else
    t := t || '. Sto ancora imparando la tua media: dalla quinta notte ti dico se sei sopra o sotto.';
  end if;
  if l ->> 'profondo_ore' is not null or l ->> 'rem_ore' is not null then
    t := t || E'\nProfondo ' || coalesce(salute_durata((l ->> 'profondo_ore')::numeric), '—')
           || ', REM ' || coalesce(salute_durata((l ->> 'rem_ore')::numeric), '—') || '.';
  end if;
  if l ->> 'battito_riposo' is not null then
    t := t || E'\nBattito a riposo ' || (l ->> 'battito_riposo')
      || case when (l ->> 'segnali') like '%battito%' then ', più alto del solito (' || (l ->> 'media_battito') || ')'
              when l ->> 'media_battito' is not null and (l ->> 'notti_in_media')::int >= 5 then ' (media ' || (l ->> 'media_battito') || ')' else '' end;
    if l ->> 'hrv' is not null then
      t := t || ', HRV ' || (l ->> 'hrv') || ' ms'
        || case when (l ->> 'segnali') like '%HRV%' then ', sotto la tua media (' || (l ->> 'media_hrv') || ')' else '' end;
    end if;
    t := t || '.';
  elsif l ->> 'hrv' is not null then
    t := t || E'\nHRV ' || (l ->> 'hrv') || ' ms.';
  end if;
  t := t || E'\nEnergia: ' || coalesce(l ->> 'energia', 'non so dirlo') || '.';
  if (l ->> 'impegni')::int > 0 then
    t := t || ' Oggi ' || (l ->> 'impegni') || case when (l ->> 'impegni')::int = 1 then ' impegno' else ' impegni' end
      || ', circa ' || salute_durata((l ->> 'ore_impegni')::numeric) || ' occupate.';
  end if;
  if (l ->> 'calma')::boolean then
    t := t || E'\nGiornata da prendere con calma: tieni solo l''essenziale e sposta il resto.';
  elsif l ->> 'energia' in ('alta', 'buona') and (l ->> 'giornata_piena')::boolean then
    t := t || E'\nSei carico per una giornata piena.';
  end if;
  t := t || E'\n👉 https://filo.ventura-alessio.workers.dev/';
  return t;
end;
$$;

-- Ogni 10 minuti al mattino: appena c'è il sonno di stanotte (arrivato dopo le 6), dalle 7:30 alle 12, una volta sola
create or replace function public.salute_manda_buongiorno()
returns text language plpgsql security definer set search_path = public as $$
declare
  ora timestamp := now() at time zone 'Europe/Rome';
  oggi date := ora::date;
  l jsonb;
  testo text;
begin
  if ora::time < '07:30' or ora::time >= '12:00' then return 'fuori orario'; end if;
  if exists (select 1 from mark_sentinella where chiave = 'salute_buongiorno' and valore ->> 'giorno' = oggi::text) then
    return 'già mandato';
  end if;
  if not exists (select 1 from salute_giorni where giorno = oggi and sonno_ore is not null
                 and aggiornato >= (oggi + time '06:00') at time zone 'Europe/Rome') then
    return 'sonno non ancora arrivato';
  end if;
  l := salute_lettura(oggi);
  testo := salute_testo_buongiorno(l);
  if testo is null then return 'niente da dire'; end if;
  insert into mark_avvisi_coda (fonte, testo) values ('salute', testo);
  insert into mark_sentinella (chiave, valore, aggiornato) values ('salute_buongiorno', jsonb_build_object('giorno', oggi), now())
    on conflict (chiave) do update set valore = excluded.valore, aggiornato = now();
  return 'mandato';
end;
$$;

-- ---------- confronto della domenica: sonno e sport ----------
create or replace function public.salute_nome_sport(tipo text)
returns text language sql immutable as $$
  select case
    when tipo ilike '%basketball%' then 'basket'
    when tipo ilike '%swim%' then 'nuoto'
    when tipo ilike '%run%' then 'corsa'
    when tipo ilike '%walk%' then 'camminata'
    when tipo ilike '%hik%' then 'escursione'
    when tipo ilike '%cycl%' or tipo ilike '%bik%' then 'bici'
    when tipo ilike '%strength%' then 'pesi'
    when tipo ilike '%hiit%' or tipo ilike '%high intensity%' then 'HIIT'
    when tipo ilike '%yoga%' then 'yoga'
    when tipo ilike '%soccer%' then 'calcio'
    when tipo ilike '%ski%' then 'sci'
    else lower(tipo)
  end
$$;

create or replace function public.salute_testo_settimana(p_fine date default (now() at time zone 'Europe/Rome')::date)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  t text;
  media7 numeric; n7 int;
  media28 numeric;
  righe text := '';
  confronto text := '';
begin
  select avg(sonno_ore), count(sonno_ore) into media7, n7 from salute_giorni where giorno between p_fine - 6 and p_fine;
  select avg(sonno_ore) into media28 from salute_giorni where giorno between p_fine - 27 and p_fine;
  if n7 = 0 and not exists (select 1 from salute_allenamenti where inizio >= (p_fine - 6)::timestamp at time zone 'Europe/Rome') then
    return null;
  end if;

  -- Giorno per giorno: lo sport di quel giorno e quanto hai dormito la notte dopo
  for r in
    select d::date g,
      (select string_agg(salute_nome_sport(a.tipo) || ' ' || round(a.durata_min) || ' min', ', ' order by a.inizio)
         from salute_allenamenti a where (a.inizio at time zone 'Europe/Rome')::date = d::date) sport,
      (select sonno_ore from salute_giorni where giorno = d::date + 1) dopo
    from generate_series(p_fine - 6, p_fine - 1, interval '1 day') d
  loop
    righe := righe || E'\n• ' || (array['Lun','Mar','Mer','Gio','Ven','Sab','Dom'])[extract(isodow from r.g)::int] || ' ' || to_char(r.g, 'FMDD') || ': '
      || coalesce(r.sport, 'riposo') || ' → notte ' || coalesce(salute_durata(r.dopo), 'senza dati');
  end loop;

  -- Ultime 4 settimane: per ogni sport, il sonno della notte dopo contro la media
  for r in
    select salute_nome_sport(a.tipo) sport, count(*) volte, avg(s.sonno_ore) dopo
    from salute_allenamenti a
    join salute_giorni s on s.giorno = (a.inizio at time zone 'Europe/Rome')::date + 1 and s.sonno_ore is not null
    where a.inizio >= (p_fine - 27)::timestamp at time zone 'Europe/Rome'
    group by 1 having count(*) >= 2 order by 2 desc
  loop
    confronto := confronto || E'\n• dopo ' || r.sport || ' (' || r.volte || ' volte): ' || salute_durata(r.dopo)
      || case when media28 is null then ''
              when r.dopo < media28 - 0.25 then ', ' || salute_durata(media28 - r.dopo) || ' meno del solito'
              when r.dopo > media28 + 0.25 then ', ' || salute_durata(r.dopo - media28) || ' più del solito'
              else ', come al solito' end;
  end loop;

  t := '📊 La tua settimana, sonno e sport. Media sonno ' || coalesce(salute_durata(media7), 'senza dati')
    || case when n7 > 0 then ' su ' || n7 || ' notti' else '' end
    || case when media28 is not null and media7 is not null then ' (ultime 4 settimane ' || salute_durata(media28) || ').' else '.' end
    || righe;
  if confronto <> '' then
    t := t || E'\nNelle ultime 4 settimane:' || confronto;
  else
    t := t || E'\nPer il confronto tra sport e sonno servono almeno 2 allenamenti dello stesso tipo: arriva nelle prossime settimane.';
  end if;
  return t;
end;
$$;

-- Domenica dalle 19: una volta alla settimana
create or replace function public.salute_manda_settimana()
returns text language plpgsql security definer set search_path = public as $$
declare
  ora timestamp := now() at time zone 'Europe/Rome';
  oggi date := ora::date;
  testo text;
begin
  if extract(isodow from oggi) <> 7 or ora::time < '19:00' or ora::time >= '22:00' then return 'fuori orario'; end if;
  if exists (select 1 from mark_sentinella where chiave = 'salute_settimana' and valore ->> 'giorno' = oggi::text) then
    return 'già mandato';
  end if;
  testo := salute_testo_settimana(oggi);
  insert into mark_sentinella (chiave, valore, aggiornato) values ('salute_settimana', jsonb_build_object('giorno', oggi), now())
    on conflict (chiave) do update set valore = excluded.valore, aggiornato = now();
  if testo is null then return 'niente dati'; end if;
  insert into mark_avvisi_coda (fonte, testo) values ('salute', testo);
  return 'mandato';
end;
$$;

revoke all on function public.salute_lettura(date) from public, anon, authenticated;
revoke all on function public.salute_testo_buongiorno(jsonb) from public, anon, authenticated;
revoke all on function public.salute_manda_buongiorno() from public, anon, authenticated;
revoke all on function public.salute_testo_settimana(date) from public, anon, authenticated;
revoke all on function public.salute_manda_settimana() from public, anon, authenticated;
grant execute on function public.salute_lettura(date) to service_role;
grant execute on function public.salute_testo_buongiorno(jsonb) to service_role;
grant execute on function public.salute_testo_settimana(date) to service_role;

-- Orari in UTC: coprono sia l'ora solare sia l'ora legale, il controllo vero dell'ora è dentro le funzioni
select cron.schedule('salute-buongiorno', '*/10 5-11 * * *', $c$select public.salute_manda_buongiorno()$c$);
select cron.schedule('salute-settimana', '*/15 17-20 * * 0', $c$select public.salute_manda_settimana()$c$);
