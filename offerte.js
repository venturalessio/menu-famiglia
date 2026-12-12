// Offerte del supermercato di fiducia: quali ingredienti della lista sono in offerta.
// Modulo puro (niente DOM, niente rete): lo usa l'app e lo provano i test.

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const STOP = new Set(["di", "da", "del", "della", "dei", "delle", "al", "alla", "allo", "con", "in", "e", "bio", "biologico", "biologica", "fresco", "fresca", "freschi", "fresche", "italiano", "italiana", "italiani", "italiane", "surgelato", "surgelata", "surgelati", "surgelate", "extra", "gr", "g", "kg"]);
// "zucchine" e "zucchina" -> "zucchin"; "mele" e "mela" -> "mel"
function stem(w) {
  return w.length >= 4 ? w.replace(/[aeio]$/, "") : w;
}
export function words(s) {
  return fold(s).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
}

// L'offerta che corrisponde a un ingrediente: la prima parola dell'ingrediente deve comparire
// tra le parole del prodotto (e viceversa per i nomi di una parola sola). Prima le offerte più scontate.
// "Farina di castagne", "Sugo agli scampi": la parola dopo "di/al/agli…" dice che prodotto è
function qualifier(name) {
  const m = fold(name).match(/\b(?:di|al|alla|allo|agli|ai|alle|con)\s+([a-z]{3,})/);
  return m ? stem(m[1]) : null;
}
export function matchOffer(name, offers) {
  const w = words(name);
  if (!w.length) return null;
  for (const o of offers || []) {
    const ow = words(o.name);
    if (!ow.length) continue;
    const q = qualifier(o.name);
    if (q && !w.includes(q)) continue;
    if (ow[0] === w[0] || (w.length === 1 && ow.includes(w[0])) || (ow.length === 1 && w.includes(ow[0]))) return o;
  }
  return null;
}

export function priceText(o) {
  if (!o?.price) return "";
  const eur = (n) => n.toFixed(2).replace(".", ",") + " €";
  return `${eur(o.price)}${o.fullPrice ? ` invece di ${eur(o.fullPrice)}` : ""}`;
}

// Le offerte da dare all'AI: solo cibo da cucinare, le più scontate, al massimo n
export function offersForAI(offers, n = 40) {
  const skip = /snack|arachid|patatin|caramell|cioccolat|biscott|merendin|gelat|torron|panetton|pandor|wafer|chips|bevand|birra|vino/i;
  return (offers || []).filter((o) => !skip.test(o.name)).slice(0, n).map((o) => `${o.name}${o.size ? ` ${o.size}` : ""}`);
}
