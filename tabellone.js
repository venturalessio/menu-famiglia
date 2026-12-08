// Tabellone della settimana: merende e icone dei piatti.
// Modulo puro (niente DOM, niente rete): lo usa l'app e lo provano i test.
//
// Merende (CREA 2018, SINU): spuntino del pomeriggio leggero, circa il 10% della
// giornata; frutta fresca quasi ogni giorno, yogurt o latte, pane; il dolce fatto
// in casa resta occasionale (al massimo una volta a settimana).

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
