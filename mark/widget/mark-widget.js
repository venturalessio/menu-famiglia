// Mark · widget per la schermata Home (app Scriptable, iPhone).
// Mostra la sfera di Mark, il prossimo impegno, la casa e cosa aspetta te.
// Tocchi la sfera: si apre il pannello Jarvis con la voce. Tocchi "Parla": parte il comando "Mark".
// La chiave di accesso resta nel Portachiavi dell'iPhone (Keychain di Scriptable), mai nello script.
// Versione 1 · 29/11/2026

const VERSIONE = "1";
const FN_URL = "https://eameewqpwdanexplsbcp.supabase.co/functions/v1/mark";
const ANON =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVhbWVld3Fwd2RhbmV4cGxzYmNwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE1NTk0NzcsImV4cCI6MjEwNzEzNTQ3N30.B5wT4uL6MkfGnp4ut8ZEt74-rbq_XChg5EOwWs-mPNs";
const PANNELLO = "https://venturalessio.github.io/menu-famiglia/mark/pannello.html";
const WEBAPP = "https://venturalessio.github.io/menu-famiglia/mark/";
// Nomi dei comandi rapidi: se li chiami diversamente, cambia qui
const COMANDO_VOCE = "Mark";
const COMANDO_PULSANTI = "Mark comandi";
const CHIAVE_KC = "mark.key";
const OGNI_MINUTI = 15;

const C = {
  bg: new Color("#04070d"),
  testo: new Color("#e6f6ff"),
  dim: new Color("#7f97a8"),
  cyan: new Color("#5fe1ff"),
  amber: new Color("#ffb547"),
  red: new Color("#ff6b6b"),
  green: new Color("#5cf0a6"),
  linea: new Color("#5fe1ff", 0.18),
};

// ---------- funzioni pure (provate fuori dall'iPhone) ----------

const ROMA = "Europe/Rome";
function oraDi(iso) {
  return new Date(iso).toLocaleTimeString("it-IT", { timeZone: ROMA, hour: "2-digit", minute: "2-digit" });
}

// Dalle voci dell'agenda: quelle non ancora passate (tutto il giorno resta), al massimo n
function prossimi(agenda, adesso, n) {
  const ora = adesso.getTime();
  return (agenda || [])
    .filter((v) => v.ora === "tutto il giorno" || new Date(v.inizio).getTime() >= ora - 15 * 60_000)
    .slice(0, n);
}

function riassuntoCasa(casa) {
  if (!casa || !casa.ok) return { testo: "Casa non raggiungibile", colore: "dim" };
  const d = casa.dispositivi || [];
  const accesi = d.filter((x) => x.acceso === true);
  const offline = d.filter((x) => !x.online).length;
  const parti = [];
  if (accesi.length === 0) parti.push("tutto spento");
  else if (accesi.length === 1) parti.push(`acceso: ${accesi[0].nome}`);
  else parti.push(`${accesi.length} accesi`);
  if (offline) parti.push(`${offline} offline`);
  return { testo: parti.join(" · "), colore: accesi.length ? "amber" : "green" };
}

// Stato della sfera: rosso se Mark non risponde, ambra se c'è qualcosa per te, azzurra se è tutto a posto
function statoSfera(dati, errore) {
  if (errore) return "errore";
  if ((dati.perTe || []).length) return "attenzione";
  return "riposo";
}

function frasePerTe(dati) {
  const n = (dati.perTe || []).length;
  if (!n) return "";
  return n === 1 ? "1 messaggio per te" : `${n} messaggi per te`;
}

function urlComando(nome) {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(nome)}`;
}

// ---------- dati ----------

function chiave() {
  return Keychain.contains(CHIAVE_KC) ? Keychain.get(CHIAVE_KC) : "";
}

async function chiediChiave() {
  const a = new Alert();
  a.title = "Chiave di Mark";
  a.message = "La stessa che usi nella web-app di Mark. Resta solo nel Portachiavi di questo iPhone.";
  a.addSecureTextField("Chiave", "");
  a.addAction("Salva");
  a.addCancelAction("Annulla");
  if ((await a.presentAlert()) === -1) return false;
  const k = a.textFieldValue(0).trim();
  if (!k) return false;
  Keychain.set(CHIAVE_KC, k);
  return true;
}

const fm = FileManager.local();
const CACHE = fm.joinPath(fm.cacheDirectory(), "mark-widget.json");

async function leggiDati() {
  const k = chiave();
  if (!k) return { dati: null, errore: "chiave" };
  try {
    const r = new Request(FN_URL);
    r.method = "POST";
    r.timeoutInterval = 20;
    r.headers = { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${ANON}`, "x-mark-key": k };
    r.body = JSON.stringify({ action: "pannello" });
    const dati = await r.loadJSON();
    const codice = r.response && r.response.statusCode;
    if (codice === 401) return { dati: null, errore: "chiave" };
    if (!codice || codice >= 400 || !dati || !Array.isArray(dati.agenda)) throw new Error(`risposta ${codice}`);
    fm.writeString(CACHE, JSON.stringify(dati));
    return { dati, errore: null };
  } catch (e) {
    // Senza rete mostra l'ultima lettura buona, con la sfera rossa
    if (fm.fileExists(CACHE)) {
      try { return { dati: JSON.parse(fm.readString(CACHE)), errore: "rete" }; } catch (_) { /* cache rovinata */ }
    }
    return { dati: null, errore: "rete" };
  }
}

// ---------- disegno ----------

// La sfera: alone, particelle su un globo e nucleo luminoso, come nel pannello (ma ferma)
function disegnaSfera(stato, lato) {
  const col = stato === "errore" ? [255, 107, 107] : stato === "attenzione" ? [255, 181, 71] : [95, 225, 255];
  const ctx = new DrawContext();
  ctx.size = new Size(lato, lato);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const c = lato / 2;
  const rgba = (a) => new Color(`#${col.map((x) => x.toString(16).padStart(2, "0")).join("")}`, a);
  // alone: cerchi concentrici sempre più tenui
  for (let i = 12; i >= 1; i--) {
    const r = (lato * 0.5 * i) / 12;
    ctx.setFillColor(rgba(0.035));
    ctx.fillEllipse(new Rect(c - r, c - r, r * 2, r * 2));
  }
  // particelle su una sfera (spirale di Fibonacci), più grandi e chiare davanti
  const n = 140, raggio = lato * 0.3;
  const aureo = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const rr = Math.sqrt(1 - y * y);
    const t = aureo * i + 0.6;
    const x = Math.cos(t) * rr, z = Math.sin(t) * rr;
    const prof = (z + 1) / 2;
    const d = 0.8 + prof * 2.2;
    ctx.setFillColor(rgba(0.18 + prof * 0.7));
    ctx.fillEllipse(new Rect(c + x * raggio - d / 2, c + y * raggio - d / 2, d, d));
  }
  // nucleo
  for (let i = 6; i >= 1; i--) {
    const r = lato * 0.04 * i;
    ctx.setFillColor(i <= 2 ? new Color("#ffffff", 0.35) : rgba(0.12));
    ctx.fillEllipse(new Rect(c - r, c - r, r * 2, r * 2));
  }
  return ctx.getImage();
}

function testo(stack, s, size, colore, peso) {
  const t = stack.addText(String(s));
  t.font = peso === "bold" ? Font.boldSystemFont(size) : peso === "medium" ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = C[colore] || colore;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.75;
  return t;
}

function rigaAgenda(stack, v, size) {
  const r = stack.addStack();
  r.centerAlignContent();
  // colonna dell'ora a larghezza fissa: i titoli lunghi non la schiacciano
  const col = r.addStack();
  col.size = new Size(size * 3.4, 0);
  const o = testo(col, v.ora === "tutto il giorno" ? "oggi" : v.ora, size, v.tipo === "promemoria" ? "amber" : "cyan", "medium");
  o.font = Font.mediumMonospacedSystemFont(size);
  col.addSpacer();
  r.addSpacer(4);
  testo(r, v.titolo, size, "testo");
  return r;
}

function pulsante(stack, etichetta, simbolo, url) {
  const b = stack.addStack();
  b.url = url;
  b.backgroundColor = new Color("#5fe1ff", 0.12);
  b.borderColor = C.linea;
  b.borderWidth = 1;
  b.cornerRadius = 10;
  b.setPadding(5, 8, 5, 8);
  b.centerAlignContent();
  const s = SFSymbol.named(simbolo);
  if (s) {
    const img = b.addImage(s.image);
    img.imageSize = new Size(12, 12);
    img.tintColor = C.cyan;
    b.addSpacer(4);
  }
  testo(b, etichetta, 11, "testo", "medium");
  return b;
}

function intestazione(w, stato, adesso) {
  const h = w.addStack();
  h.centerAlignContent();
  testo(h, "MARK", 11, stato === "errore" ? "red" : stato === "attenzione" ? "amber" : "cyan", "bold");
  h.addSpacer();
  testo(h, adesso.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }), 10, "dim");
}

function messaggioErrore(errore) {
  if (errore === "chiave") return "Apri Scriptable e avvia «Mark» per inserire la chiave.";
  return "Mark non risponde: riprovo tra poco.";
}

function widgetPiccolo(w, dati, errore, stato, adesso) {
  w.url = PANNELLO;
  const sopra = w.addStack();
  sopra.addSpacer();
  const img = sopra.addImage(disegnaSfera(stato, 160));
  img.imageSize = new Size(70, 70);
  sopra.addSpacer();
  w.addSpacer(4);
  if (!dati) {
    const t = testo(w, messaggioErrore(errore), 11, "dim");
    t.lineLimit = 3;
    return;
  }
  // nel piccolo conta il prossimo impegno con un orario; "tutto il giorno" solo se non c'è altro
  const lista = prossimi(dati.agenda, adesso, 20);
  const p = lista.find((v) => v.ora !== "tutto il giorno") || lista[0];
  if (p) {
    testo(w, p.ora === "tutto il giorno" ? "oggi" : p.ora, 11, "cyan", "medium");
    const t = testo(w, p.titolo, 12, "testo", "medium");
    t.lineLimit = 2;
  } else {
    testo(w, "Niente in agenda", 12, "testo", "medium");
  }
  const pt = frasePerTe(dati);
  if (pt) testo(w, pt, 10, "amber");
}

function widgetMedio(w, dati, errore, stato, adesso, grande) {
  const corpo = w.addStack();
  // colonna sinistra: sfera (apre il pannello) e pulsanti
  const sx = corpo.addStack();
  sx.layoutVertically();
  sx.centerAlignContent();
  const sf = sx.addStack();
  sf.url = PANNELLO;
  const img = sf.addImage(disegnaSfera(stato, 220));
  img.imageSize = new Size(grande ? 110 : 70, grande ? 110 : 70);
  sx.addSpacer(6);
  pulsante(sx, "Parla", "mic.fill", urlComando(COMANDO_VOCE));
  sx.addSpacer(4);
  pulsante(sx, "Comandi", "bolt.fill", urlComando(COMANDO_PULSANTI));
  corpo.addSpacer(12);
  // colonna destra: agenda, casa, per te
  const dx = corpo.addStack();
  dx.layoutVertically();
  intestazione(dx, stato, adesso);
  dx.addSpacer(4);
  if (!dati) {
    const t = testo(dx, messaggioErrore(errore), 12, "dim");
    t.lineLimit = 3;
    dx.addSpacer();
    return;
  }
  const lista = prossimi(dati.agenda, adesso, grande ? 7 : 3);
  if (!lista.length) testo(dx, "Niente altro in agenda oggi", 12, "dim");
  for (const v of lista) {
    rigaAgenda(dx, v, 12);
    dx.addSpacer(2);
  }
  dx.addSpacer();
  if (grande && dati.piano && dati.piano.titolo) {
    const t = testo(dx, dati.piano.titolo, 11, "dim");
    t.lineLimit = 2;
    dx.addSpacer(4);
  }
  const casa = riassuntoCasa(dati.casa);
  const rc = dx.addStack();
  rc.centerAlignContent();
  const s = SFSymbol.named("house.fill");
  if (s) {
    const i = rc.addImage(s.image);
    i.imageSize = new Size(10, 10);
    i.tintColor = C[casa.colore];
    rc.addSpacer(4);
  }
  testo(rc, casa.testo, 11, "dim");
  const pt = frasePerTe(dati);
  if (pt) {
    dx.addSpacer(2);
    const r = dx.addStack();
    r.url = WEBAPP;
    testo(r, `● ${pt}`, 11, "amber", "medium");
    if (grande) {
      for (const m of dati.perTe.slice(0, 3)) {
        const t = testo(dx, `  ${m.messaggio || ""}`, 10, "dim");
        t.lineLimit = 1;
      }
    }
  }
}

async function creaWidget(famiglia) {
  const adesso = new Date();
  const { dati, errore } = await leggiDati();
  const stato = statoSfera(dati || {}, errore);
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  const g = new LinearGradient();
  g.colors = [new Color("#0a1624"), new Color("#04070d")];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(12, 12, 12, 12);
  w.url = PANNELLO;
  if (famiglia === "small") widgetPiccolo(w, dati, errore, stato, adesso);
  else widgetMedio(w, dati, errore, stato, adesso, famiglia === "large");
  w.refreshAfterDate = new Date(Date.now() + OGNI_MINUTI * 60_000);
  return w;
}

// ---------- avvio ----------

if (config.runsInWidget) {
  Script.setWidget(await creaWidget(config.widgetFamily || "medium"));
} else {
  // Aperto nell'app: chiede la chiave se manca, poi mostra l'anteprima
  if (!chiave()) await chiediChiave();
  const menu = new Alert();
  menu.title = `Mark · widget v${VERSIONE}`;
  menu.addAction("Anteprima media");
  menu.addAction("Anteprima piccola");
  menu.addAction("Anteprima grande");
  menu.addAction("Cambia chiave");
  menu.addCancelAction("Chiudi");
  const scelta = await menu.presentSheet();
  if (scelta === 0) await (await creaWidget("medium")).presentMedium();
  if (scelta === 1) await (await creaWidget("small")).presentSmall();
  if (scelta === 2) await (await creaWidget("large")).presentLarge();
  if (scelta === 3) await chiediChiave();
}
Script.complete();
