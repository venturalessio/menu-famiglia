// Quanto costa la settimana: prezzi stimati degli ingredienti, costo dei piatti, totale della spesa e budget.
// Modulo puro (niente DOM, niente rete): lo usa l'app e lo provano i test.
//
// Un prezzo è sempre "unitario": { eur, per: "kg" | "l" | "pz", src: "stima" | "offerta" | "tu" }.
//  - stima:   prezzo medio a scaffale chiesto all'AI per il supermercato scelto (è una stima, e lo diciamo)
//  - offerta: prezzo dell'offerta della settimana letto dal sito del supermercato
//  - tu:      prezzo corretto a mano; vince sempre e non si sovrascrive

export const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const RANK = { tu: 3, offerta: 2, stima: 1 };

// "g" → kg, "ml" → l, "pz" → pz. "q.b." e unità sconosciute non hanno costo.
export function baseOf(qty, unit) {
  const q = Number(qty);
  if (!Number.isFinite(q) || q <= 0) return null;
  const u = String(unit || "").toLowerCase();
  if (u === "g") return { amount: q / 1000, per: "kg" };
  if (u === "kg") return { amount: q, per: "kg" };
  if (u === "ml") return { amount: q / 1000, per: "l" };
  if (u === "l") return { amount: q, per: "l" };
  if (u === "pz") return { amount: q, per: "pz" };
  return null;
}

// Il formato di una confezione: "500 g", "1,5 kg", "6 pz", "750 ml", "2 x 125 g" → { amount, per }
export function parseSize(s) {
  const t = fold(s).replace(",", ".");
  let m = t.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l)\b/);
  if (m) return baseOf(Number(m[1]) * Number(m[2]) * (m[3] === "cl" ? 10 : 1), m[3] === "cl" ? "ml" : m[3]);
  m = t.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l|pz|pezzi|uova)\b/);
  if (!m) return null;
  const unit = m[2] === "cl" ? "ml" : /pz|pezzi|uova/.test(m[2]) ? "pz" : m[2];
  return baseOf(Number(m[1]) * (m[2] === "cl" ? 10 : 1), unit);
}

// Prezzo unitario da un'offerta (prezzo della confezione ÷ formato). null se il formato non si legge.
export function unitFromOffer(o) {
  const size = parseSize(o?.size || o?.name);
  if (!size || !(o?.price > 0)) return null;
  return { eur: round2(o.price / size.amount), per: size.per, src: "offerta" };
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

export function priceOf(name, prices) {
  return prices?.[fold(name)] || null;
}

// Unisce prezzi nuovi a quelli che ci sono: non scende mai di "affidabilità" (tu > offerta > stima)
export function mergePrices(old, add) {
  const out = { ...(old || {}) };
  for (const [k, p] of Object.entries(add || {})) {
    if (!p || !(p.eur >= 0) || !["kg", "l", "pz"].includes(p.per)) continue;
    const cur = out[k];
    if (cur && (RANK[cur.src] || 0) > (RANK[p.src] || 0)) continue;
    out[k] = { eur: round2(p.eur), per: p.per, src: p.src || "stima" };
  }
  return out;
}

// Costo di un ingrediente: null se manca il prezzo o se le unità non tornano (es. prezzo al kg, ricetta "2 pz")
export function ingredientCost(ing, prices) {
  const b = baseOf(ing?.qty, ing?.unit);
  if (!b) return 0; // q.b.: costo trascurabile
  const p = priceOf(ing.name, prices);
  if (!p || p.per !== b.per) return null;
  return b.amount * p.eur;
}

// Gli ingredienti di cui serve ancora un prezzo (stesso filtro della dispensa della lista)
export function missingNames(meals, prices, inPantry = () => false) {
  const seen = new Map();
  for (const m of meals) for (const ing of m?.ingredients || []) {
    if (!baseOf(ing.qty, ing.unit) || inPantry(ing.name)) continue;
    const k = fold(ing.name);
    if (seen.has(k)) continue;
    const p = prices?.[k];
    const b = baseOf(ing.qty, ing.unit);
    if (!p || p.per !== b.per) seen.set(k, { name: ing.name, unit: b.per });
  }
  return [...seen.values()];
}

// Costo di un piatto: totale, a persona, e quanti ingredienti non hanno prezzo
export function mealCost(m, prices, inPantry = () => false) {
  if (!m || m.takeaway) return null;
  let total = 0, missing = 0;
  for (const ing of m.ingredients || []) {
    if (inPantry(ing.name)) continue;
    const c = ingredientCost(ing, prices);
    if (c === null) missing++;
    else total += c;
  }
  const n = Math.max(1, Number(m.servings) || 1);
  return { total: round2(total), perPerson: round2(total / n), missing };
}

// La spesa della settimana: costo per voce (nome normalizzato) sommando gli ingredienti dei pasti.
// null = voce senza prezzo (o con unità che non tornano).
export const FRUIT_PORTION_G = 150;
export function listCosts(meals, prices, { inPantry = () => false } = {}) {
  const per = new Map();
  let missing = 0;
  for (const m of meals) {
    if (!m || m.takeaway) continue;
    for (const ing of m.ingredients || []) {
      if (inPantry(ing.name)) continue;
      const c = ingredientCost(ing, prices);
      const k = fold(ing.name);
      if (c === null) { missing++; per.set(k, null); continue; }
      if (per.get(k) !== null) per.set(k, (per.get(k) || 0) + c);
    }
  }
  for (const [k, v] of per) if (v !== null) per.set(k, round2(v));
  return { per, missing };
}

// Totale stimato della lista: le voci "ce l'ho già" non contano
export function listTotal(per, have = []) {
  const skip = new Set(have.map(fold));
  let total = 0, priced = 0, unpriced = 0;
  for (const [k, v] of per) {
    if (skip.has(k)) continue;
    if (v === null) unpriced++;
    else { total += v; priced++; }
  }
  return { total: round2(total), priced, unpriced };
}

// Come sta la settimana rispetto al budget
export function budgetState(total, budget) {
  const b = Number(budget);
  if (!(b > 0)) return null;
  const pct = Math.min(1, total / b);
  return { budget: b, total, pct, left: round2(b - total), over: total > b };
}

// I piatti più cari, da cambiare per primi quando si sfora il budget (solo quelli con un costo vero)
export function priciest(entries, n = 3) {
  return entries.filter((e) => e.cost && e.cost.total > 0).sort((a, b) => b.cost.perPerson - a.cost.perPerson).slice(0, n);
}

export function eur(n, { cents = true } = {}) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "";
  return Number(n).toLocaleString("it-IT", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }) + " €";
}

export const PER_LABEL = { kg: "al kg", l: "al litro", pz: "al pezzo" };
