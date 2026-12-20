-- Correzione del 20/12/2026 (Pensatore, ok di Alessio): l'avviso del sonno delle 10:06 diceva 40 min invece di 8 h 50.
-- 1) salute_ricevi: un invio piu' corto non cancella il sonno piu' lungo gia' arrivato per quel giorno.
-- 2) salute_manda_buongiorno: manda solo con dato completo (>= 3 h, fine tra le 3:00 e le 12:00); alle 11:30, se manca, una riga onesta (una volta sola).
-- 3) salute_lettura: la media dei 14 giorni esclude le notti sotto le 3 ore.
-- Le funzioni mantengono i permessi gia' impostati in 0007 (create or replace non li cambia).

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
      sonno_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.sonno_ore else s.sonno_ore end,
      profondo_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.profondo_ore else s.profondo_ore end,
      rem_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.rem_ore else s.rem_ore end,
      core_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.core_ore else s.core_ore end,
      sveglio_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.sveglio_ore else s.sveglio_ore end,
      a_letto_ore = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.a_letto_ore else s.a_letto_ore end,
      sonno_inizio = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.sonno_inizio else s.sonno_inizio end,
      sonno_fine = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.sonno_fine else s.sonno_fine end,
      battito_riposo = coalesce(excluded.battito_riposo, s.battito_riposo),
      hrv = coalesce(excluded.hrv, s.hrv),
      passi = coalesce(excluded.passi, s.passi),
      fonte_sonno = case when excluded.sonno_ore is not null and excluded.sonno_ore >= coalesce(s.sonno_ore, 0) then excluded.fonte_sonno else s.fonte_sonno end,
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
  select avg(sonno_ore) filter (where sonno_ore >= 3), count(sonno_ore) filter (where sonno_ore >= 3), avg(battito_riposo), count(battito_riposo), avg(hrv), count(hrv)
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

create or replace function public.salute_manda_buongiorno()
returns text language plpgsql security definer set search_path = public as $$
declare
  ora timestamp := now() at time zone 'Europe/Rome';
  oggi date := ora::date;
  r salute_giorni;
  l jsonb;
  testo text;
  completo boolean;
begin
  if ora::time < '07:30' or ora::time >= '12:00' then return 'fuori orario'; end if;
  if exists (select 1 from mark_sentinella where chiave = 'salute_buongiorno' and valore ->> 'giorno' = oggi::text) then
    return 'già mandato';
  end if;
  select * into r from salute_giorni where giorno = oggi;
  -- Dato completo: almeno 3 ore, finito tra le 3:00 e le 12:00 di oggi, arrivato dopo le 6:00
  completo := r.giorno is not null and r.sonno_ore is not null and r.sonno_ore >= 3
    and r.sonno_fine >= (oggi + time '03:00') at time zone 'Europe/Rome'
    and r.sonno_fine <= (oggi + time '12:00') at time zone 'Europe/Rome'
    and r.aggiornato >= (oggi + time '06:00') at time zone 'Europe/Rome';
  if not completo then
    -- Dalle 11:30, una sola volta: dillo onestamente invece di mandare un numero sbagliato
    if ora::time >= '11:30'
       and not exists (select 1 from mark_sentinella where chiave = 'salute_buongiorno_incompleto' and valore ->> 'giorno' = oggi::text) then
      insert into mark_avvisi_coda (fonte, testo) values ('salute',
        E'🌙 Buongiorno, Alessio. La notte non è ancora arrivata da Garmin: apri Garmin Connect sul telefono e, se arriva entro mezzogiorno, ti scrivo subito il sonno.');
      insert into mark_sentinella (chiave, valore, aggiornato) values ('salute_buongiorno_incompleto', jsonb_build_object('giorno', oggi), now())
        on conflict (chiave) do update set valore = excluded.valore, aggiornato = now();
      return 'dato incompleto: avviso onesto';
    end if;
    return 'sonno non ancora completo';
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
