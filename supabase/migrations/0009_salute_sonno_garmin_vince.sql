-- 29/12/2026 (Architetto, ok di Alessio del 28/12 con 👍 dalla web-app): il sonno di Garmin non viene piu' sostituito
-- da un dato piu' lungo che somma il riposo del pomeriggio (26/12 12,5 h, 27/12 9,5 h, 28/12 8,6 h arrivati da Health Auto Export).
-- Regola per salute_giorni (solo le colonne del sonno; passi, battito e HRV non cambiano):
-- 1) un invio senza sonno non tocca il sonno gia' salvato;
-- 2) se il giorno non ha ancora sonno, si salva;
-- 3) la fonte Garmin (solo invii del programma garmin-sonno sul server, header automation-name = garmin-server) vince sempre, e una volta salvata non viene sostituita da altre fonti;
-- 4) tra altre fonti, un sonno che finisce dopo le 12 (ora di Roma) non sostituisce una notte gia' salvata che finisce entro le 12;
--    e al contrario una notte di almeno 3 ore che finisce entro le 12 sostituisce un sonno salvato che finisce dopo le 12 (notte + riposo di giorno);
-- 5) altrimenti resta la regola della 0008: vince il piu' lungo.

create or replace function public.salute_sonno_vince(
  nuovo_ore numeric, nuovo_fine timestamptz, nuova_fonte text,
  vecchio_ore numeric, vecchio_fine timestamptz, vecchia_fonte text)
returns boolean
language sql
stable
set search_path = public
as $$
  select case
    when nuovo_ore is null then false
    when vecchio_ore is null then true
    when coalesce(nuova_fonte, '') = 'Garmin' then true
    when coalesce(vecchia_fonte, '') = 'Garmin' then false
    when nuovo_fine is not null and vecchio_fine is not null
      and (nuovo_fine at time zone 'Europe/Rome')::time > time '12:00'
      and (vecchio_fine at time zone 'Europe/Rome')::time <= time '12:00' then false
    when nuovo_fine is not null and vecchio_fine is not null
      and nuovo_ore >= 3
      and (nuovo_fine at time zone 'Europe/Rome')::time <= time '12:00'
      and (vecchio_fine at time zone 'Europe/Rome')::time > time '12:00' then true
    else nuovo_ore >= vecchio_ore
  end
$$;

revoke all on function public.salute_sonno_vince(numeric, timestamptz, text, numeric, timestamptz, text) from public, anon, authenticated;
grant execute on function public.salute_sonno_vince(numeric, timestamptz, text, numeric, timestamptz, text) to service_role;

-- salute_ricevi: uguale alla 0008, cambia solo la condizione delle colonne del sonno. I permessi restano quelli della 0007.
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
  -- Garmin vince solo se l'invio viene davvero dal server (header automation-name), non per il testo "source" del dato
  da_garmin boolean := coalesce(intestazioni ->> 'automation-name', '') = 'garmin-server';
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
      ri.v, va.v, pa.v,
      case when da_garmin then 'Garmin' when so.fonte = 'Garmin' then 'Garmin (iPhone)' else so.fonte end, now()
    from tutti t
    left join sonno so on so.g = t.g
    left join riposo ri on ri.g = t.g
    left join variab va on va.g = t.g
    left join passi pa on pa.g = t.g
    on conflict (giorno) do update set
      sonno_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.sonno_ore else s.sonno_ore end,
      profondo_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.profondo_ore else s.profondo_ore end,
      rem_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.rem_ore else s.rem_ore end,
      core_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.core_ore else s.core_ore end,
      sveglio_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.sveglio_ore else s.sveglio_ore end,
      a_letto_ore = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.a_letto_ore else s.a_letto_ore end,
      sonno_inizio = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.sonno_inizio else s.sonno_inizio end,
      sonno_fine = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.sonno_fine else s.sonno_fine end,
      battito_riposo = coalesce(excluded.battito_riposo, s.battito_riposo),
      hrv = coalesce(excluded.hrv, s.hrv),
      passi = coalesce(excluded.passi, s.passi),
      fonte_sonno = case when public.salute_sonno_vince(excluded.sonno_ore, excluded.sonno_fine, excluded.fonte_sonno, s.sonno_ore, s.sonno_fine, s.fonte_sonno) then excluded.fonte_sonno else s.fonte_sonno end,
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
