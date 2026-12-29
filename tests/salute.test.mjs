// node --test tests/salute.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { giorniSalute, percorsiSalute, testoSalute } from "../supabase/functions/mark/salute.ts";

const ORA = new Date("2026-12-28T16:00:00Z");

test("giorni: 7 se mancante, da 1 a 31", () => {
  assert.equal(giorniSalute(undefined), 7);
  assert.equal(giorniSalute(0), 7);
  assert.equal(giorniSalute("abc"), 7);
  assert.equal(giorniSalute(-3), 1);
  assert.equal(giorniSalute(500), 31);
  assert.equal(giorniSalute(3.9), 3);
});

test("percorsi: sola lettura con finestra e limiti", () => {
  const p = percorsiSalute(3, ORA);
  assert.ok(p.giorni.startsWith("salute_giorni?select="));
  assert.ok(p.giorni.includes("giorno=gte.2026-12-25"));
  assert.ok(p.allenamenti.includes(`inizio=gte.${encodeURIComponent("2026-12-25T16:00:00.000Z")}`));
  assert.ok(p.arrivi.startsWith("salute_arrivi?select=ricevuto,automazione,giorni,errore"));
  for (const v of Object.values(p)) assert.match(v, /limit=\d+$/);
});

const NOTTE = {
  giorno: "2026-12-28", sonno_ore: "7.5908333333333324", profondo_ore: 1.25, rem_ore: "1.5", core_ore: 4.5, sveglio_ore: null,
  sonno_inizio: "2026-12-27T20:35:08Z", sonno_fine: "2026-12-28T07:04:36Z", battito_riposo: "52.4", hrv: 41.2, passi: 8123,
  fonte_sonno: "Garmin", aggiornato: "2026-12-28T13:41:45Z",
};

test("testo: ore, fasi, orari di Roma, fonte e valori", () => {
  const t = testoSalute([NOTTE], [], []);
  assert.match(t, /- 2026-12-28: sonno 7 h 35 \(profondo 1 h 15, REM 1 h 30, leggero 4 h 30\), 21:35–08:04, fonte Garmin/);
  assert.match(t, /battito a riposo 52; HRV 41 ms; passi 8\.?123/);
  assert.doesNotMatch(t, /riposo di giorno/);
  assert.match(t, /- Mark Salute: nessun invio negli ultimi 3 giorni — FERMA: iPhone/);
  assert.match(t, /- garmin-server: nessun invio negli ultimi 3 giorni — FERMA: nessuna notte da Garmin/);
});

test("testo: avvisa quando la notte include un riposo di giorno", () => {
  const lunga = { ...NOTTE, giorno: "2026-12-26", sonno_ore: "12.47", sonno_inizio: "2026-12-25T19:28:02Z", sonno_fine: "2026-12-26T14:08:08Z" };
  assert.match(testoSalute([lunga], [], []), /probabilmente include un riposo di giorno/);
  const tardi = { ...NOTTE, sonno_ore: 9.5, sonno_fine: "2026-12-27T13:01:08Z" };
  assert.match(testoSalute([tardi], [], []), /probabilmente include un riposo di giorno/);
});

test("testo: giorno senza sonno e nessun giorno", () => {
  assert.match(testoSalute([{ ...NOTTE, sonno_ore: null }], [], []), /sonno non arrivato/);
  assert.match(testoSalute([], [], []), /Nessun giorno registrato/);
});

test("testo: ultimo invio per fonte con errore, senza doppioni", () => {
  const arrivi = [
    { ricevuto: "2026-12-28T13:41:45Z", automazione: "Mark Salute", giorni: ["2026-12-27", "2026-12-28"], errore: null },
    { ricevuto: "2026-12-28T07:10:09Z", automazione: "garmin-server", giorni: ["2026-12-28"], errore: "login rifiutato" },
    { ricevuto: "2026-12-27T07:30:09Z", automazione: "garmin-server", giorni: ["2026-12-27"], errore: null },
  ];
  const t = testoSalute([], [], arrivi, ORA);
  assert.match(t, /- Mark Salute: .*14:41.*\(giorni 2026-12-27, 2026-12-28\)$/m);
  assert.match(t, /- garmin-server: .*08:10.*errore: login rifiutato/);
  assert.equal(t.match(/garmin-server/g).length, 1);
});

test("percorsi: invii degli ultimi 3 giorni, non gli ultimi 40", () => {
  const p = percorsiSalute(7, ORA);
  assert.ok(p.arrivi.includes(`ricevuto=gte.${encodeURIComponent("2026-12-25T16:00:00.000Z")}`));
  assert.doesNotMatch(p.arrivi, /limit=40$/);
});

test("testo: Garmin non è ferma dopo 30 ore (invio tra le 7 e le 14), lo è dopo 33", () => {
  const iphone = { ricevuto: "2026-12-28T15:00:00Z", automazione: "Mark Salute", giorni: ["2026-12-28"], errore: null };
  const garmin = (ricevuto) => ({ ricevuto, automazione: "garmin-server", giorni: ["2026-12-27"], errore: null });
  assert.doesNotMatch(testoSalute([], [], [iphone, garmin("2026-12-27T10:00:00Z")], ORA), /garmin-server.*FERMA/);
  assert.match(testoSalute([], [], [iphone, garmin("2026-12-27T07:00:00Z")], ORA), /garmin-server.*FERMA/);
  // l'iPhone resta a 26 ore
  assert.match(testoSalute([], [], [{ ...iphone, ricevuto: "2026-12-27T13:00:00Z" }, garmin("2026-12-28T07:00:00Z")], ORA), /Mark Salute.*FERMA/);
});

test("testo: Garmin assente dagli invii recenti viene segnalata come ferma", () => {
  const t = testoSalute([], [], [{ ricevuto: "2026-12-28T15:00:00Z", automazione: "Mark Salute", giorni: [], errore: null }], ORA);
  assert.match(t, /- garmin-server: nessun invio negli ultimi 3 giorni — FERMA/);
  const g = testoSalute([], [], [{ ricevuto: "2026-12-28T08:00:00Z", automazione: "garmin-server", giorni: [], errore: null }], ORA);
  assert.match(g, /- Mark Salute: nessun invio negli ultimi 3 giorni — FERMA/);
  assert.doesNotMatch(g, /garmin-server.*FERMA/);
});

test("testo: allenamenti", () => {
  const t = testoSalute([], [{ tipo: "Corsa", inizio: "2026-12-27T08:00:00Z", durata_min: "42.6", kcal: 400.2, fonte: "Garmin" }], []);
  assert.match(t, /Allenamenti:\n- .*09:00 Corsa, 43 min, 400 kcal/);
});

test("lo strumento è registrato in Mark e non è strict", () => {
  return import("node:fs").then(({ readFileSync }) => {
    const c = readFileSync(new URL("../supabase/functions/mark/index.ts", import.meta.url), "utf8");
    assert.ok(c.includes('name: "sonno_salute"'));
    assert.ok(c.includes('case "sonno_salute"'));
    const def = c.slice(c.indexOf('name: "sonno_salute"'), c.indexOf('name: "sonno_salute"') + 900);
    assert.doesNotMatch(def.split("},\n  },")[0], /strict: true/);
  });
});

test("dati strani: campi nulli, numeri non validi, arrivi senza nome né giorni", () => {
  const strano = { giorno: "2026-03-29", sonno_ore: "8", profondo_ore: "abc", rem_ore: "", core_ore: null, sveglio_ore: undefined,
    sonno_inizio: null, sonno_fine: null, battito_riposo: "NaN", hrv: null, passi: null, fonte_sonno: null, aggiornato: null };
  const t = testoSalute([strano], [], [{ ricevuto: "2026-03-29T01:30:00Z", automazione: null, giorni: null, errore: null }]);
  assert.match(t, /- 2026-03-29: sonno 8 h 00, \?–\?, fonte \?$/m);
  assert.match(t, /- senza nome: .*\(giorni \?\)/);
  assert.doesNotMatch(t, /NaN|undefined|null/);
});

test("fonte ferma da più di 26 ore: dice quale e perché", () => {
  const arrivi = [
    { ricevuto: "2026-12-28T13:41:45Z", automazione: "Mark Salute", giorni: ["2026-12-28"], errore: null },
    { ricevuto: "2026-12-27T07:30:09Z", automazione: "garmin-server", giorni: ["2026-12-27"], errore: null },
  ];
  const t = testoSalute([], [], arrivi, new Date("2026-12-28T09:00:00Z"));
  assert.doesNotMatch(t, /FERMA/, "26 ore non ancora passate");
  const molto = testoSalute([], [], arrivi, new Date("2026-12-29T12:00:00Z"));
  assert.match(molto, /- garmin-server: .*FERMA da più di un giorno: nessuna notte da Garmin.*accesso a Garmin scaduto/);
  assert.doesNotMatch(molto, /- Mark Salute: .*FERMA/);
  assert.match(testoSalute([], [], arrivi, new Date("2026-12-30T12:00:00Z")), /- Mark Salute: .*FERMA .*Health Auto Export/);
});

test("sonno_salute porta testo di altri: è tra le fonti esterne", () => {
  return import("node:fs").then(({ readFileSync }) => {
    const c = readFileSync(new URL("../supabase/functions/mark/index.ts", import.meta.url), "utf8");
    const riga = c.split("\n").find((l) => l.startsWith("const FONTI_ESTERNE"));
    assert.ok(riga.includes('"sonno_salute"'));
  });
});
