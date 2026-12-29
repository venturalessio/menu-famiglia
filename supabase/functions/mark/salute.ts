// Sonno e dati di Salute (tabelle salute_giorni, salute_allenamenti, salute_arrivi di Filo) — solo lettura.
// Serve a Mark per rispondere da solo quando Alessio chiede del sonno o contesta l'avviso del mattino.
// Funzioni pure: le prova tests/salute.test.mjs.

type Giorno = {
  giorno: string; sonno_ore: number | string | null; profondo_ore: number | string | null; rem_ore: number | string | null;
  core_ore: number | string | null; sveglio_ore: number | string | null; sonno_inizio: string | null; sonno_fine: string | null;
  battito_riposo: number | string | null; hrv: number | string | null; passi: number | string | null; fonte_sonno: string | null; aggiornato: string | null;
};
type Allenamento = { tipo: string; inizio: string; durata_min: number | string | null; kcal: number | string | null; fonte: string | null };
type Arrivo = { ricevuto: string; automazione: string | null; giorni: string[] | null; errore: string | null };

// Le due fonti che devono arrivare ogni giorno: l'automazione di Health Auto Export sull'iPhone e il server Garmin
const FONTI_ATTESE = ["Mark Salute", "garmin-server"];

export function giorniSalute(giorni: unknown) {
  return Math.min(Math.max(Math.trunc(Number(giorni)) || 7, 1), 31);
}

// Tre letture: giorni, allenamenti e ultimi invii (per capire se il dato è arrivato e da dove)
export function percorsiSalute(giorni: unknown, ora = new Date()) {
  const g = giorniSalute(giorni);
  const dal = new Date(ora.getTime() - g * 86_400_000).toISOString().slice(0, 10);
  const da = encodeURIComponent(new Date(ora.getTime() - g * 86_400_000).toISOString());
  // Invii degli ultimi 3 giorni, non gli ultimi N: l'iPhone manda molte volte al giorno e non deve
  // spingere fuori la riga di Garmin (una al giorno); una fonte rinominata sparisce dopo 3 giorni.
  const tre = encodeURIComponent(new Date(ora.getTime() - 3 * 86_400_000).toISOString());
  return {
    giorni: `salute_giorni?select=giorno,sonno_ore,profondo_ore,rem_ore,core_ore,sveglio_ore,sonno_inizio,sonno_fine,battito_riposo,hrv,passi,fonte_sonno,aggiornato&giorno=gte.${dal}&order=giorno.desc&limit=31`,
    allenamenti: `salute_allenamenti?select=tipo,inizio,durata_min,kcal,fonte&inizio=gte.${da}&order=inizio.desc&limit=20`,
    arrivi: `salute_arrivi?select=ricevuto,automazione,giorni,errore&ricevuto=gte.${tre}&order=ricevuto.desc&limit=500`,
  };
}

const num = (v: unknown) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
const ore = (v: unknown) => {
  const n = num(v);
  if (n === null) return null;
  const h = Math.floor(n), m = Math.round((n - h) * 60);
  return m === 60 ? `${h + 1} h` : `${h} h ${String(m).padStart(2, "0")}`;
};
const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "?";
const orario = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }) : "?";

export function testoSalute(giorni: Giorno[], allenamenti: Allenamento[], arrivi: Arrivo[], ora = new Date()) {
  const righe: string[] = [
    "Dati di Salute di Alessio (Apple Salute via Health Auto Export, e sonno letto da Garmin dal server). Il sonno è assegnato al giorno del risveglio; orari in ora di Roma.",
  ];
  if (!giorni.length) righe.push("Nessun giorno registrato in questo periodo.");
  for (const d of giorni) {
    const parti: string[] = [];
    const s = ore(d.sonno_ore);
    if (s) {
      const fasi = [["profondo", d.profondo_ore], ["REM", d.rem_ore], ["leggero", d.core_ore], ["sveglio", d.sveglio_ore]]
        .map(([n, v]) => (ore(v) ? `${n} ${ore(v)}` : "")).filter(Boolean).join(", ");
      parti.push(`sonno ${s}${fasi ? ` (${fasi})` : ""}, ${orario(d.sonno_inizio)}–${orario(d.sonno_fine)}, fonte ${d.fonte_sonno ?? "?"}`);
      // Più di 11 ore o una fine dopo le 12: quasi sempre un riposo del giorno sommato alla notte
      const fine = d.sonno_fine ? Number(new Date(d.sonno_fine).toLocaleString("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hour12: false })) : 0;
      if ((num(d.sonno_ore) ?? 0) > 11 || fine >= 12) parti.push("attenzione: probabilmente include un riposo di giorno, non solo la notte");
    } else parti.push("sonno non arrivato");
    if (num(d.battito_riposo) !== null) parti.push(`battito a riposo ${Math.round(num(d.battito_riposo)!)}`);
    if (num(d.hrv) !== null) parti.push(`HRV ${Math.round(num(d.hrv)!)} ms`);
    if (num(d.passi) !== null) parti.push(`passi ${Math.round(num(d.passi)!).toLocaleString("it-IT")}`);
    righe.push(`- ${d.giorno}: ${parti.join("; ")}`);
  }
  if (allenamenti.length) {
    righe.push("Allenamenti:");
    for (const a of allenamenti) {
      const dur = num(a.durata_min), kcal = num(a.kcal);
      righe.push(`- ${quando(a.inizio)} ${a.tipo}${dur !== null ? `, ${Math.round(dur)} min` : ""}${kcal !== null ? `, ${Math.round(kcal)} kcal` : ""}`);
    }
  }
  // Ultimo invio di ogni fonte: una fonte ferma da più di 26 ore dice se il problema è l'iPhone o Garmin.
  // Un invio fallito non lascia righe (il server esce senza scrivere), quindi conta il silenzio, non il campo errore.
  const ultimo = new Map<string, Arrivo>();
  for (const a of arrivi) {
    const k = a.automazione ?? "senza nome";
    if (!ultimo.has(k)) ultimo.set(k, a);
  }
  // garmin-server manda una volta al giorno tra le 7:00 e le 14:00 (fra due invii normali possono passare 31 ore),
  // e solo se Garmin ha una notte: senza orologio al polso non arriva niente anche se il server funziona.
  const perche = (k: string) => k === "garmin-server"
    ? "nessuna notte da Garmin: orologio non indossato o non sincronizzato, oppure server fermo o accesso a Garmin scaduto"
    : "iPhone che non manda (Health Auto Export)";
  righe.push("Ultimi invii per fonte (ultimi 3 giorni):");
  for (const [k, a] of ultimo) {
    const ferma = ora.getTime() - new Date(a.ricevuto).getTime() > (k === "garmin-server" ? 32 : 26) * 3600_000;
    righe.push(`- ${k}: ${quando(a.ricevuto)} (giorni ${(a.giorni ?? []).join(", ") || "?"})${a.errore ? ` — errore: ${a.errore}` : ""}${ferma ? ` — FERMA da più di un giorno: ${perche(k)}` : ""}`);
  }
  for (const k of FONTI_ATTESE) {
    if (!ultimo.has(k)) righe.push(`- ${k}: nessun invio negli ultimi 3 giorni — FERMA: ${perche(k)}`);
  }
  return righe.join("\n");
}
