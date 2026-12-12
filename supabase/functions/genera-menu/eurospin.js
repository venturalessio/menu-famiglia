// Offerte Eurospin: lettura della pagina pubblica "Prodotti" filtrata per offerte e reparti alimentari.
// Modulo puro per il parsing (provato dai test con una pagina salvata) + funzione di lettura.

export const EUROSPIN_BASE = "https://www.eurospin.com/it-it/prodotti/";
// Reparti alimentari (niente casa, igiene, animali, bevande, mondo bimbi)
export const FOOD_CATEGORIES = {
  "/0000": "Specialità", "/0001": "Frutta e verdura", "/0002": "Carne e pesce", "/0003": "Gastronomia, salumi e formaggi",
  "/0004": "Pane e pasticceria", "/0005": "Latticini e uova", "/0006": "Dispensa", "/0008": "Surgelati e gelati",
};

function decode(s) {
  return String(s || "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
const price = (s) => {
  const m = String(s || "").match(/(\d+(?:[.,]\d+)?)\s*€/);
  return m ? Number(m[1].replace(",", ".")) : null;
};
const pick = (card, cls) => decode(card.match(new RegExp(`class="[^"]*${cls}[^"]*"[^>]*>([\\s\\S]*?)</(?:p|span|h3)>`))?.[1]);

export function pageUrl(page = 1) {
  const p = new URLSearchParams();
  for (const t of ["offerta", "family", "ribassati"]) p.append("by_typeOffer", t);
  for (const c of Object.keys(FOOD_CATEGORIES)) p.append("by_category", c);
  if (page > 1) p.set("page", String(page));
  return `${EUROSPIN_BASE}?${p}`;
}

// HTML di una pagina -> { products: [...], totalPages }
export function parseProducts(html) {
  const h = String(html || "");
  const totalPages = Number(h.match(/data-ssr-total-pages="(\d+)"/)?.[1] || 1);
  const products = [];
  for (const card of h.split(/<li class="product-card[\s"]/).slice(1)) {
    const name = pick(card, "product-card__title");
    if (!name) continue;
    const current = price(pick(card, "product-card__price-current"));
    const full = price(pick(card, "product-card__price-full"));
    products.push({
      name,
      brand: pick(card, "product-card__brand"),
      size: pick(card, "product-card__meta m-0"),
      perKg: pick(card, "product-card__meta-price-to-(?:kg|lt)"),
      price: current ?? full,
      fullPrice: full && current && full > current ? full : null,
      type: card.match(/data-promotion-type="([^"]+)"/)?.[1] || "",
      until: card.match(/badge-date-value">([^<]+)</)?.[1]?.trim() || "",
    });
  }
  return { products, totalPages };
}

// Sconto in percentuale, per mettere prima le offerte migliori
export function discount(p) {
  return p.fullPrice && p.price ? Math.round((1 - p.price / p.fullPrice) * 100) : 0;
}

// Legge fino a maxPages pagine (12 prodotti l'una). fetchText(url) -> testo HTML.
export async function eurospinOffers(fetchText, maxPages = 8) {
  const first = parseProducts(await fetchText(pageUrl(1)));
  const all = [...first.products];
  const pages = Math.min(first.totalPages, maxPages);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => fetchText(pageUrl(i + 2)).then(parseProducts).catch(() => ({ products: [] }))));
  for (const r of rest) all.push(...r.products);
  const seen = new Set();
  return all.filter((p) => !seen.has(p.name + p.size) && seen.add(p.name + p.size))
    .sort((a, b) => discount(b) - discount(a));
}
