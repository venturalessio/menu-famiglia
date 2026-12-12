// Ai fornelli: tempi dei passaggi, porzioni e ricerca nelle ricette.
// Modulo puro (niente DOM, niente rete): lo usa l'app e lo provano i test.

const WORD_NUM = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, quindici: 15, venti: 20, trenta: 30 };

function toNum(s) {
  const t = String(s).toLowerCase().replace(",", ".").replace(/['’]$/, "");
  return WORD_NUM[t] ?? Number(t);
}

// Tempo scritto in un passaggio -> secondi (il primo che si trova).
// "cuoci 10-12 minuti" -> 600 (il minimo: meglio assaggiare prima che bruciare)
// "un'ora e mezza" -> 5400, "mezz'ora" -> 1800, "30 secondi" -> 30. Nessun tempo -> null.
export function stepTimer(step) {
  const s = String(step || "").toLowerCase();
  if (/mezz['’ ]?ora/.test(s)) return { seconds: 1800, label: "30 min" };
  const NUM = "(\\d+(?:[.,]\\d+)?|un['’]?|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|quindici|venti|trenta)";
  const re = new RegExp(`${NUM}(?:\\s*(?:-|–|o|a)\\s*${NUM})?\\s*(ore|ora|h|minuti|minuto|min|secondi|secondo|sec)\\b(\\s+e\\s+mezz[ao])?`, "i");
  const m = s.match(re);
  if (!m) return null;
  const n = toNum(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[3];
  let sec = /^(ore|ora|h)$/.test(unit) ? n * 3600 : /^(min|minuti|minuto)$/.test(unit) ? n * 60 : n;
  if (m[4]) sec += /^(ore|ora|h)$/.test(unit) ? 1800 : 30;
  sec = Math.round(sec);
  if (sec > 6 * 3600) return null;
  return { seconds: sec, label: fmtDuration(sec) };
}

export function fmtDuration(sec) {
  if (sec < 60) return `${sec} s`;
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

// mm:ss per il conto alla rovescia
export function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0"), ss = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Arrotonda una quantità scalata in modo che si possa leggere e comprare
function roundQty(q, unit) {
  const u = String(unit || "").toLowerCase();
  if (/^(g|gr|grammi|ml)$/.test(u)) return q >= 100 ? Math.round(q / 10) * 10 : Math.max(5, Math.round(q / 5) * 5);
  if (/^(kg|l|litri?)$/.test(u)) return Math.round(q * 10) / 10;
  return Math.max(0.5, Math.round(q * 2) / 2); // pezzi, cucchiai, spicchi: a mezzi
}

// Ingredienti per `to` porzioni partendo da quelli per `from`. "q.b." e quantità vuote restano come sono.
export function scaleIngredients(ingredients, from, to) {
  const f = Number(from) || 0, t = Number(to) || 0;
  if (!f || !t || f === t) return (ingredients || []).map((i) => ({ ...i }));
  return (ingredients || []).map((i) => {
    const q = Number(i.qty);
    if (i.unit === "q.b." || !Number.isFinite(q) || q <= 0) return { ...i };
    return { ...i, qty: roundQty((q * t) / f, i.unit) };
  });
}

// Il piatto con un altro numero di porzioni. Gli ingredienti si ricalcolano sempre
// dall'originale (m.base), così andare su e giù non accumula arrotondamenti.
export function withServings(meal, servings) {
  const n = Math.max(1, Math.min(20, Math.round(Number(servings) || 1)));
  const base = meal.base || { servings: Number(meal.servings) || n, ingredients: meal.ingredients || [] };
  const out = { ...meal, servings: n, ingredients: scaleIngredients(base.ingredients, base.servings, n) };
  if (n === base.servings) delete out.base;
  else out.base = base;
  return out;
}

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Ricerca nelle ricette salvate: titolo o ingredienti, senza badare ad accenti e maiuscole.
// Prima chi ha la parola nel titolo, poi i preferiti.
export function searchRecipes(recipes, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const list = recipes || [];
  if (!words.length) return list;
  const scored = [];
  for (const r of list) {
    const title = fold(r.title);
    const ingr = fold((r.data?.ingredients || []).map((i) => i.name).join(" "));
    if (!words.every((w) => title.includes(w) || ingr.includes(w))) continue;
    const score = words.filter((w) => title.includes(w)).length * 2 + (r.favorite ? 1 : 0);
    scored.push({ r, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.r);
}

// Una ricetta salvata pronta per entrare nel menù al posto di `current`, con le sue porzioni.
export function recipeAsMeal(recipe, current) {
  const d = recipe.data || {};
  const meal = {
    title: recipe.title,
    minutes: d.minutes, servings: Number(d.servings) || Number(current?.servings) || 4,
    ingredients: d.ingredients || [], steps: d.steps || [], tags: d.tags,
  };
  if (d.note) meal.note = d.note;
  return current?.servings ? withServings(meal, current.servings) : meal;
}

// ---------- Scorri e scegli ----------
// picks = { week, cards: [{ title, … }], votes: { persona: { titolo: "y" | "n" } } }
// Un piatto entra se qualcuno ha detto sì e nessuno no; esce se qualcuno ha detto no.
export function pickResults(picks) {
  const votes = Object.values(picks?.votes || {});
  const yes = [], no = [];
  for (const c of picks?.cards || []) {
    const v = votes.map((x) => x[c.title]).filter(Boolean);
    if (v.includes("n")) no.push(c.title);
    else if (v.includes("y")) yes.push(c.title);
  }
  return { yes, no };
}
// Le carte che questa persona non ha ancora votato
export function cardsToVote(picks, who) {
  const mine = picks?.votes?.[who] || {};
  return (picks?.cards || []).filter((c) => !mine[c.title]);
}
// Carta leggera da un piatto (proposta AI o ricetta salvata)
export function cardOf(m, fav = false) {
  return {
    title: m.title, minutes: m.minutes || null, protein: m.tags?.protein || "",
    ingredients: (m.ingredients || []).map((i) => i.name).slice(0, 6), fav,
  };
}
// Mescola le proposte nuove con qualche preferito, alternandoli
export function mixCards(ideas, favorites, maxFav = 4) {
  const out = [], f = favorites.slice(0, maxFav);
  ideas.forEach((c, i) => { out.push(c); if (i % 3 === 2 && f.length) out.push(f.shift()); });
  out.push(...f);
  const seen = new Set();
  return out.filter((c) => !seen.has(c.title) && seen.add(c.title));
}

// ---------- Ricettari ----------
export function allBooks(recipes) {
  const s = new Set();
  for (const r of recipes || []) for (const b of r.data?.books || []) if (b) s.add(b);
  return [...s].sort((a, b) => a.localeCompare(b, "it"));
}
export function toggleBook(books, name) {
  const n = String(name || "").trim().slice(0, 40);
  if (!n) return books || [];
  const list = books || [];
  return list.includes(n) ? list.filter((x) => x !== n) : [...list, n];
}
