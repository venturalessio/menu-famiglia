// Tabellone della settimana: merende e icone dei piatti.
// Modulo puro (niente DOM, niente rete): lo usa l'app e lo provano i test.
//
// Merende (CREA 2018, SINU): spuntino del pomeriggio leggero, circa il 10% della
// giornata; frutta fresca quasi ogni giorno, yogurt o latte, pane; il dolce fatto
// in casa resta occasionale (al massimo una volta a settimana).
import * as N from "./nutrition.js";

// Ogni merenda: id stabile (si salva nel piano), testo con {f} = frutto di stagione,
// e se conta come frutta o come dolce.
export const SNACKS = [
  { id: "frutta", text: "{F} a pezzi", icon: "🍎", fruit: true },
  { id: "yogurt-frutta", text: "Yogurt bianco con {f}", icon: "🥣", fruit: true },
  { id: "pane-olio", text: "Pane integrale e olio", icon: "🍞" },
  { id: "frutta-noci", text: "{F} e noci tritate", icon: "🌰", fruit: true },
  { id: "latte-cereali", text: "Latte e cereali integrali", icon: "🥛" },
  { id: "pane-pomodoro", text: "Pane e pomodoro", icon: "🍅" },
  { id: "frullato", text: "Frullato di {f} e latte", icon: "🥤", fruit: true },
  { id: "macedonia", text: "Macedonia di frutta di stagione", icon: "🍇", fruit: true },
  { id: "dolce", text: "Torta allo yogurt fatta in casa", icon: "🍰", sweet: true },
];
const BY_ID = Object.fromEntries(SNACKS.map((s) => [s.id, s]));

// Settimana tipo: 5 giorni su 7 con frutta, dolce solo il sabato.
const DEFAULT_ROTATION = ["frutta", "yogurt-frutta", "pane-olio", "frutta-noci", "frullato", "dolce", "macedonia"];

// "2026-12-08" -> numero stabile, per far girare i frutti da una settimana all'altra
function seed(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

// dates: 7 date ISO da lunedì; fruits: frutti di stagione; chosen: { date: id } scelte salvate
export function weekSnacks(dates, fruits, chosen = {}) {
  const list = fruits?.length ? fruits : ["mele"];
  const s = seed(dates[0] || "");
  let k = 0;
  return dates.map((date, i) => {
    const id = BY_ID[chosen[date]] ? chosen[date] : DEFAULT_ROTATION[i % DEFAULT_ROTATION.length];
    const snack = BY_ID[id];
    let fruit = null;
    if (/\{f\}/i.test(snack.text)) fruit = list[(s + k++) % list.length];
    return { date, id, icon: snack.icon, text: fill(snack.text, fruit), fruit: !!snack.fruit, sweet: !!snack.sweet };
  });
}

// mele -> "mela", arance -> "arancia" ...: nel testo serve il singolare o la forma "a pezzi"
const SINGULAR = {
  mele: "mela", pere: "pera", arance: "arancia", mandarini: "mandarino", kiwi: "kiwi", cachi: "caco",
  fragole: "fragole", ciliegie: "ciliegie", nespole: "nespole", albicocche: "albicocche", pesche: "pesca",
  meloni: "melone", anguria: "anguria", susine: "susine", fichi: "fichi", uva: "uva", limoni: "limone",
};
function fill(text, fruit) {
  if (!fruit) return text;
  const f = SINGULAR[fruit] || fruit;
  return text.replace("{F}", f.charAt(0).toUpperCase() + f.slice(1)).replace("{f}", f);
}

// Merenda successiva quando si tocca la casella
export function nextSnack(id) {
  const i = SNACKS.findIndex((s) => s.id === id);
  return SNACKS[(i + 1) % SNACKS.length].id;
}

// Riassunto per le note: giorni con frutta e dolci
export function snackStats(snacks) {
  return { fruitDays: snacks.filter((s) => s.fruit).length, sweets: snacks.filter((s) => s.sweet).length };
}

// ---------- Icone dei piatti ----------
// Prima il titolo (è più preciso), poi la proteina principale.
const ICONS = [
  [/pizza|focaccia|piadina|crescentin/, "🍕"],
  [/lasagn|pasticci/, "🥘"],
  [/risott|riso|orzo|farro|paella|cous/, "🍚"],
  [/zupp|minestr|vellutat|crema di|passato|brodo/, "🥣"],
  [/burger|hamburger/, "🍔"],
  [/polpett|crocchett|burger di legumi|falafel/, "🧆"],
  [/frittat|omelet|uov|tortino/, "🍳"],
  [/gnocch|tortellin|ravioli|cappellett|pasta|spaghett|penne|fusill|farfall|maccheron|tagliatell|trofie|orecchiett|gramign|linguin|rigaton|paccheri|bucatin|lasagn/, "🍝"],
  [/salmon|merluzz|nasell|orata|branzin|spigol|platess|sgombr|tonno|pesce|filett|alici|acciugh|baccal/, "🐟"],
  [/gamber|calamar|seppi|cozz|vongol/, "🦐"],
  [/pollo|tacchino|coniglio/, "🍗"],
  [/manzo|vitell|maiale|arrost|spezzatin|bistecc|tagliata|salsicc/, "🥩"],
  [/prosciutt|bresaola|salum/, "🥓"],
  [/ceci|lenticch|fagiol(?!ini)|piselli|legum|hummus/, "🫘"],
  [/mozzarell|caprese|formagg|ricott|stracchin|crescenz/, "🧀"],
  [/gratin|parmigiana|sformat|teglia/, "🥘"],
  [/insalat|verdur|ortaggi|grigliat|minestrone/, "🥗"],
  [/toast|tramezz|panin|sandwich/, "🥪"],
  [/tacos|piadin|wrap|burrit/, "🌯"],
];
const BY_PROTEIN = {
  pesce: "🐟", legumi: "🫘", uova: "🍳", carne_bianca: "🍗", carne_rossa: "🥩",
  salumi: "🥓", formaggio: "🧀", nessuna: "🥗",
};
export function dishIcon(title, protein) {
  const t = String(title || "").toLowerCase();
  for (const [re, icon] of ICONS) if (re.test(t)) return icon;
  return BY_PROTEIN[protein] || "🍽️";
}

// ---------- Disegno del tabellone ----------
// HTML puro a partire dai dati della settimana: lo usano l'app (scheda Settimana) e la pagina
// stampa.html, da cui il server di Mark fa il PDF della domenica sera.
// ctx = { weekStart, plan, attendance, items, settings, today }
const WEEKDAYS = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const AISLES = [
  "Frutta e verdura", "Carne", "Pesce", "Latticini e uova", "Pane e forno",
  "Pasta, riso e cereali", "Scatolame e conserve", "Surgelati", "Condimenti e spezie",
  "Colazione", "Casa e igiene", "Altro",
];
const DAY_TONES = ["rosa", "giallo", "verde", "azzurro", "lilla", "pesca", "menta"];
const COL_ICONS = {
  pranzo: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v7a2 2 0 0 0 4 0V3M9 10v11M17 21V3c-2 1.5-3 4-3 7s1 4 3 4"/></svg>`,
  cena: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>`,
  merenda: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8c-1.8-1.4-5.2-1.5-6.8.8-1.9 2.6-1 7 1.3 9.9 1.5 1.9 3.3 2.6 5.5 1.7 2.2.9 4 .2 5.5-1.7 2.3-2.9 3.2-7.3 1.3-9.9C17.2 6.5 13.8 6.6 12 8z"/><path d="M12 8c0-2.2.6-3.6 1.8-4.8"/><path d="M13.2 5.2c1.6-1.6 3.6-1.6 4.6-1-.4 1.6-2.4 2.8-4.6 2.4"/></svg>`,
};
const CHECK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`;

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function parseIso(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function weekDatesFrom(start) {
  const s = parseIso(start);
  return Array.from({ length: 7 }, (_, i) => isoOf(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i)));
}
function isWeekend(date) {
  const wd = parseIso(date).getDay();
  return wd === 0 || wd === 6;
}
function capital(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

// Merende della settimana di un piano (scelte salvate in plan.snacks)
export function planSnacks(weekStart, plan) {
  const fruits = N.seasonFruit(parseIso(weekStart).getMonth() + 1);
  return weekSnacks(weekDatesFrom(weekStart), fruits, plan?.snacks || {});
}

// "7 – 13 dicembre", "28 dicembre – 3 gennaio"
export function weekRange(weekStart) {
  const s = parseIso(weekStart), e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
  return s.getMonth() === e.getMonth()
    ? `${s.getDate()} – ${e.getDate()} ${MONTHS[e.getMonth()]}`
    : `${s.getDate()} ${MONTHS[s.getMonth()]} – ${e.getDate()} ${MONTHS[e.getMonth()]}`;
}

function schoolProteins(sc) {
  return [...new Set(Object.values(sc || {}).flatMap((courses) => N.classifySchoolDay({ courses })))];
}
// Mensa in breve: il primo, più il secondo se è uguale per tutte e due
function schoolBoard(sc) {
  const menus = Object.values(sc || {}).filter((c) => c?.length);
  if (!menus.length) return null;
  const name = (courses, re) => courses.find((c) => re.test(c.course))?.name?.toLowerCase() || "";
  const firsts = [...new Set(menus.map((c) => name(c, /prim|unico/i)))].filter(Boolean);
  const seconds = [...new Set(menus.map((c) => name(c, /second/i)))].filter(Boolean);
  const first = firsts.join(" / ");
  const text = seconds.length === 1 ? [first, seconds[0]].filter(Boolean).join(", ") : first || seconds.join(" / ");
  return { text, icon: dishIcon(first || text, schoolProteins(sc)[0]) };
}

function cell(date, slot, m, sub = "") {
  if (!m) return `<div class="b-cell empty" role="cell"><span class="b-txt"><span class="b-title">${esc(sub || "—")}</span></span></div>`;
  const icon = m.takeaway ? "🍕" : dishIcon(m.title, m.tags?.protein);
  return `<button class="b-cell" role="cell" data-meal="${esc(date)}|${esc(slot)}">
    <span class="b-ico" aria-hidden="true">${icon}</span>
    <span class="b-txt"><span class="b-title">${esc(m.title)}</span>${sub ? `<span class="b-sub">${esc(sub)}</span>` : ""}</span>
  </button>`;
}
function lunchCell(d, attendance) {
  if (d.sick) return cell(d.date, "sick", d.sick.meal, "Bimba a casa");
  if (isWeekend(d.date)) return cell(d.date, "lunch", d.lunch);
  const school = schoolBoard(attendance?.[d.date]?.school);
  const home = d.lunch ? `A casa: ${d.lunch.title}` : "";
  if (!school) {
    if (d.lunch) return cell(d.date, "lunch", d.lunch, "Bimbe a mensa");
    return cell(d.date, "lunch", null, "Mensa e fuori casa");
  }
  const inner = `<span class="b-ico" aria-hidden="true">${school.icon}</span>
    <span class="b-txt"><span class="b-tag">Mensa</span><span class="b-title">${esc(capital(school.text))}</span>${home ? `<span class="b-sub">${esc(home)}</span>` : ""}</span>`;
  return d.lunch
    ? `<button class="b-cell" role="cell" data-meal="${esc(d.date)}|lunch">${inner}</button>`
    : `<div class="b-cell" role="cell">${inner}</div>`;
}

// Bilancio della settimana come lo calcola l'app (mensa compresa per le bimbe)
export function boardBalance({ plan, attendance = {}, settings = {} }) {
  const adults = settings.adults || [];
  const school = {};
  for (const d of plan?.days || []) {
    const sc = attendance?.[d.date]?.school;
    if (!isWeekend(d.date) && sc) school[d.date] = schoolProteins(sc);
  }
  return N.weekBalance(plan, {
    school,
    isWeekend,
    adultsLunch: (date) => {
      const l = attendance?.[date]?.lunch || {};
      return adults.filter((_, i) => ["casa", "porta"].includes(l[i] || "fuori")).length;
    },
  });
}

export function boardNotes(ctx, snacks) {
  const bal = boardBalance(ctx);
  const n = (k) => bal.rows.find((r) => r.who === "bambine" && r.key === k)?.n || 0;
  const times = (x) => `${x} ${x === 1 ? "volta" : "volte"}`;
  const st = snackStats(snacks);
  const notes = [];
  notes.push(`Proteine delle bimbe${bal.hasSchool ? ", mensa compresa" : ""}: pesce ${times(n("pesce"))}, legumi ${n("legumi")}, uova ${n("uova")}, carne ${n("carne")}.`);
  notes.push(bal.problems.length
    ? `Da sistemare ${bal.problems.length === 1 ? "un punto" : `${bal.problems.length} punti`} secondo le linee guida CREA: li trovi nell'Elenco.`
    : "Settimana equilibrata secondo le linee guida CREA.");
  if (bal.meals) notes.push(`Verdura in ${bal.withVeg} pasti su ${bal.meals - bal.untagged}, cereali integrali ${times(bal.wholegrain)}.`);
  notes.push(`Merenda con frutta ${st.fruitDays} giorni su 7${st.sweets ? `, dolce fatto in casa ${times(st.sweets)}` : ""}.`);
  const out = (ctx.plan?.days || []).filter((d) => d.dinner?.takeaway).length;
  if (out) notes.push(`${out === 1 ? "Una sera" : `${out} sere`} di pizza o asporto.`);
  return notes;
}

function shoppingHtml(items) {
  const all = items || [];
  const todo = all.filter((i) => !i.checked)
    .sort((a, b) => AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle) || a.name.localeCompare(b.name));
  if (!all.length) {
    return `<p class="b-empty">La lista è ancora vuota.</p>
      <button class="secondary block no-print" id="b-makelist">Crea la lista della spesa</button>`;
  }
  if (!todo.length) return `<p class="b-empty">Tutto preso. Brava famiglia!</p>`;
  const max = 10;
  return `<ul class="b-list">${todo.slice(0, max).map((i) => `
      <li><label><input type="checkbox" data-bcheck="${esc(i.id)}"><span>${esc(i.name)}</span>${i.qty ? `<span class="b-qty">${esc(i.qty)}</span>` : ""}</label></li>`).join("")}
    </ul>
    ${todo.length > max ? `<button class="ghost no-print" id="b-allist">Altre ${todo.length - max} voci nella Spesa</button>
      <p class="b-more print-only">…e altre ${todo.length - max} voci</p>` : ""}`;
}

export function boardHtml(ctx) {
  const { weekStart, plan, attendance = {}, items = [], settings = {}, today = "" } = ctx;
  const snacks = planSnacks(weekStart, plan);
  const kids = settings.kids?.length ? ` · per ${settings.kids.join(" e ")}` : "";
  const days = (plan?.days || []).map((d, i) => {
    const sn = snacks.find((x) => x.date === d.date) || snacks[i];
    const wd = parseIso(d.date);
    return `<div class="b-row tone-${DAY_TONES[i % 7]}${d.date === today ? " today" : ""}" role="row">
      <div class="b-day" role="rowheader"><span class="b-wd">${WEEKDAYS[wd.getDay()].slice(0, 3)}</span><span class="b-num">${wd.getDate()}</span><span class="b-wdl">${WEEKDAYS[wd.getDay()]}</span></div>
      ${lunchCell(d, attendance)}
      ${d.dinner ? cell(d.date, "dinner", d.dinner) : cell(d.date, "dinner", null, "Cena fuori")}
      <button class="b-cell b-snack" role="cell" data-snack="${esc(d.date)}" aria-label="Merenda: ${esc(sn.text)}. Tocca per cambiarla">
        <span class="b-ico" aria-hidden="true">${sn.icon}</span>
        <span class="b-txt"><span class="b-title">${esc(sn.text)}</span></span>
      </button>
    </div>`;
  }).join("");
  return `<section class="board" aria-label="Tabellone della settimana">
    <header class="b-head">
      <h2>Menù della settimana</h2>
      <p>${esc(weekRange(weekStart))}${esc(kids)}</p>
    </header>
    <div class="b-grid" role="table" aria-label="Pasti della settimana">
      <div class="b-row b-cols" role="row">
        <span class="b-corner" role="columnheader"><span class="sr-only">Giorno</span></span>
        <span class="b-col pranzo" role="columnheader">${COL_ICONS.pranzo}Pranzo</span>
        <span class="b-col cena" role="columnheader">${COL_ICONS.cena}Cena</span>
        <span class="b-col merenda" role="columnheader">${COL_ICONS.merenda}Merenda</span>
      </div>
      ${days}
    </div>
    <div class="b-bottom">
      <section class="b-box b-spesa" aria-labelledby="b-spesa-t">
        <h3 id="b-spesa-t">Lista della spesa</h3>
        ${shoppingHtml(items)}
      </section>
      <section class="b-box b-note" aria-labelledby="b-note-t">
        <h3 id="b-note-t">Note della settimana</h3>
        <ul>${boardNotes(ctx, snacks).map((t) => `<li>${CHECK_ICON}<span>${esc(t)}</span></li>`).join("")}</ul>
        <p class="b-hint no-print">Tocca un piatto per la ricetta, una merenda per cambiarla.</p>
      </section>
    </div>
  </section>
  <div class="actions no-print">
    <button class="secondary block" id="b-print">Stampa o salva in PDF</button>
  </div>`;
}
