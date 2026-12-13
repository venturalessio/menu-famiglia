// Prova completa dell'app in un iPhone finto, senza rete: Supabase e AI sono simulati.
// In locale:  node tests/e2e/run.mjs [cartella-screenshot]
// (se playwright non è installato nel progetto: PLAYWRIGHT_MODULE=/percorso/playwright/index.mjs)
// Esce con codice 1 se un controllo fallisce: la CI blocca la PR.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const { chromium, devices } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = 8765;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const OUT = process.argv[2] || "/tmp/shots";
fs.mkdirSync(OUT, { recursive: true });
const fake = fs.readFileSync(new URL("./fake-supabase.mjs", import.meta.url), "utf8");
const iso = (d) => d.toISOString().slice(0, 10);
const today = new Date(); today.setHours(12);
const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7));
const days = [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return iso(d); });
const meal = (title, extra = {}) => ({ title, minutes: 25, servings: 4, tags: { protein: "legumi", verdura: true, integrale: false },
  ingredients: [{ name: "pasta", qty: 320, unit: "g", aisle: "Pasta, riso e cereali" }, { name: "ceci", qty: 1, unit: "scatola", aisle: "Scatolame e conserve" }, { name: "carote", qty: 2, unit: "pz", aisle: "Frutta e verdura" }, { name: "rosmarino", qty: null, unit: "q.b.", aisle: "Frutta e verdura" }],
  steps: ["Trita carota e cipolla e rosolale nell'olio per 5 minuti.", "Aggiungi i ceci scolati e il brodo, cuoci 10-12 minuti.", "Frulla metà dei ceci per 30 secondi e rimetti tutto in pentola.", "Butta la pasta e cuocila direttamente nel sugo, servi con un filo d'olio."], ...extra });
const DB = {
  household_members: [{ household_id: "h1", user_id: "u1" }],
  households: [{ id: "h1", name: "Casa", code: "ABC123", settings: {} }],
  recipes: [
    { id: "r1", household_id: "h1", title: "Frittata di zucchine", favorite: true, last_used: "2026-11-30", data: { minutes: 20, servings: 2, steps: ["Sbatti le uova", "Cuoci 8 minuti"], ingredients: [{ name: "uova", qty: 4, unit: "pz", aisle: "Latticini e uova" }, { name: "zucchine", qty: 300, unit: "g", aisle: "Frutta e verdura" }], tags: { protein: "uova", verdura: true } } },
    { id: "r2", household_id: "h1", title: "Polpette al sugo", favorite: false, last_used: "2026-11-28", data: { minutes: 35, servings: 4, steps: ["Impasta", "Cuoci nel sugo 20 minuti"], ingredients: [{ name: "macinato", qty: 400, unit: "g" }, { name: "passata", qty: 700, unit: "ml" }], tags: { protein: "carne_rossa", verdura: false } } },
    { id: "r3", household_id: "h1", title: "Merluzzo al forno", favorite: false, last_used: "2026-11-20", data: { minutes: 25, servings: 4, steps: ["Forno a 200 gradi per 15 minuti"], ingredients: [{ name: "merluzzo", qty: 600, unit: "g" }], tags: { protein: "pesce", verdura: false }, votes: { up: 0, down: 2 } } },
  ],
  shopping_items: [],
  weeks: [{ household_id: "h1", week_start: days[0], attendance: {}, plan: { days: days.map((d, i) => ({ date: d, lunch: i >= 5 ? meal("Risotto alla zucca") : null, dinner: meal(i === days.indexOf(iso(today)) ? "Pasta e ceci" : "Minestrone " + i) })) } }],
};
const E = await import(pathToFileURL(path.join(ROOT, "supabase/functions/genera-menu/eurospin.js")).href);
const OFFERS = { store: "eurospin", read_at: new Date().toISOString(), offers: await E.eurospinOffers(async () => fs.readFileSync(path.join(ROOT, "tests/fixtures-eurospin/prodotti-offerte.html"), "utf8"), 1) };
DB.households[0].settings = { store: "eurospin" };
DB.shopping_items.push({ id: "s1", household_id: "h1", name: "lenticchie rosse", aisle: "Altro", source: "manuale", checked: false });
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: Number(process.env.DPR || 1) });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.addInitScript((db) => {
  window.__DB = db;
  window.__AI = (b) => {
    const m = (t, p) => ({ title: t, minutes: 25, servings: 4, tags: { protein: p, verdura: true, integrale: false }, ingredients: [{ name: "lenticchia", qty: 200, unit: "g", aisle: "Scatolame e conserve" }], steps: ["Cuoci 10 minuti"], note: "" });
    if (b.mode === "offers") return window.__OFFERS;
    if (b.mode === "ideas") return { meals: [m("Zuppa di lenticchie", "legumi"), m("Orata al forno", "pesce"), m("Frittata di patate", "uova"), m("Pollo al limone", "carne_bianca")] };
    if (b.mode === "week") { window.__WEEKBODY = b; return { days: [], leftovers_used: [] }; }
    return { meals: [] };
  };
}, DB);
await page.addInitScript((o) => { window.__OFFERS = o; }, OFFERS);
await page.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, (r) => r.fulfill({ contentType: "application/javascript", body: fake }));
await page.goto("http://127.0.0.1:8765/index.html");
const ok = (c, msg) => { if (!c) { console.log("FAIL:", msg); process.exitCode = 1; } else console.log("ok:", msg); };
await page.waitForSelector(".meal");
await page.screenshot({ path: `${OUT}/01-oggi.png` });

// 0. cucina passo passo aperta per prima volta da Ricette (pagina appena aperta)
await page.click('[data-tab="ricette"]');
await page.click('[data-recipe="r1"]');
await page.click("#cook-btn");
await page.waitForTimeout(600);
ok(await page.isVisible(".cook.open .cook-ingr"), "da Ricette la cucina si apre al primo tocco");
await page.click('[data-k="close"]');
await page.waitForTimeout(500);
await page.click('[data-tab="oggi"]');
await page.waitForSelector(".meal");

// 1. porzioni: + due volte, ingredienti ricalcolati, salvataggio
await page.click(`.meal[data-meal="${iso(today)}|dinner"]`);
await page.waitForSelector("#ingr");
await page.click('#sheet-body [data-serv="1"]');
await page.click('#sheet-body [data-serv="1"]');
const ingr = await page.textContent("#ingr");
ok(/pasta\s*480/.test(ingr.replace(/\s+/g, " ")), "6 porzioni: pasta 480 g (" + ingr.replace(/\s+/g, " ").trim().slice(0, 60) + ")");
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/02-piatto-porzioni.png` });
await page.waitForTimeout(900);
const w = await page.evaluate(() => window.__DB.weeks[0].plan.days.find((d) => d.dinner.title === "Pasta e ceci").dinner);
ok(w.servings === 6 && w.base?.servings === 4, "settimana salvata con 6 porzioni e base 4");

// 2. cucina passo passo
await page.click('#sheet-body [data-act="cook"]');
await page.waitForSelector(".cook.open");
await page.waitForTimeout(500);
await page.click('.cook-ingr [data-i="0"]');
await page.screenshot({ path: `${OUT}/03-cucina-ingredienti.png` });
await page.click('[data-k="next"]');
ok((await page.textContent(".cook-step")).includes("rosolale"), "passo 1 mostrato");
ok((await page.textContent('[data-k="timer"]')).includes("5 min"), "timer da 5 minuti proposto");
await page.click('[data-k="timer"]');
await page.waitForTimeout(1300);
ok(/4:5\d/.test(await page.textContent("#cook-timers")), "timer parte e scende");
// scorri a sinistra -> passo 2
const box = await page.locator(".cook-body").boundingBox();
await page.mouse.move(box.x + box.width - 20, box.y + 100); await page.mouse.down(); await page.mouse.move(box.x + 20, box.y + 110, { steps: 5 }); await page.mouse.up();
ok((await page.textContent(".cook-count")).trim() === "2 di 4", "scorrendo si va al passo 2");
ok((await page.textContent('[data-k="timer"]')).includes("10 min"), "passo 2: timer 10 min (da 10-12)");
await page.waitForTimeout(350);
await page.screenshot({ path: `${OUT}/04-cucina-passo-timer.png` });
await page.click('[data-k="close"]');
await page.waitForTimeout(500);
ok(await page.isVisible("#cook-pill"), "pillola del timer fuori dalla cucina");
await page.screenshot({ path: `${OUT}/05-pillola-timer.png` });

// 3. scegli tra le tue ricette (il merluzzo bocciato non c'è)
const d2 = days.find((d) => d !== iso(today));
await page.click('[data-tab="settimana"]');
await page.waitForTimeout(300);
await page.click(`.meal[data-meal="${d2}|dinner"]`);
await page.click('#sheet-body [data-act="pick"]');
await page.waitForSelector("#pick-list");
ok(!(await page.textContent("#pick-list")).includes("Merluzzo"), "piatto bocciato escluso");
await page.fill("#pick-q", "zucch");
await page.waitForTimeout(100);
await page.screenshot({ path: `${OUT}/06-scegli-ricetta.png` });
await page.click('[data-pick="r1"]');
await page.waitForTimeout(400);
const d2meal = await page.evaluate((d) => window.__DB.weeks[0].plan.days.find((x) => x.date === d).dinner, d2);
ok(d2meal.title === "Frittata di zucchine" && d2meal.servings === 4 && d2meal.ingredients[0].qty === 8, "frittata messa a cena con 4 porzioni (8 uova)");

// 4. ricette: cerca e metti nel menù
await page.click('[data-tab="ricette"]');
await page.fill("#rq", "passata");
await page.waitForTimeout(100);
ok((await page.textContent("#rlist")).includes("Polpette") && !(await page.textContent("#rlist")).includes("Frittata"), "ricerca per ingrediente");
await page.click('[data-recipe="r2"]');
await page.click("#place");
await page.waitForSelector("[data-place]");
await page.screenshot({ path: `${OUT}/07-metti-nel-menu.png` });
const target = await page.getAttribute("[data-place]:last-of-type", "data-place");
await page.click(`[data-place="${target}"]`);
await page.waitForTimeout(400);
const placed = await page.evaluate(([d, s]) => window.__DB.weeks[0].plan.days.find((x) => x.date === d)[s].title, target.split("|"));
ok(placed === "Polpette al sugo", "polpette messe nel menù " + target);

// 5. spesa: crea lista dalla settimana, poi pasti sopra la lista
await page.click('[data-tab="settimana"]');
await page.waitForTimeout(300);
const btn = page.getByText(/lista della spesa/i).first();
await btn.click();
await page.waitForSelector(".list-item");
await page.click("#list-meals summary");
await page.screenshot({ path: `${OUT}/08-spesa-pasti.png`, fullPage: false });
const before = await page.evaluate(() => window.__DB.shopping_items.find((i) => i.name === "uova")?.qty);
await page.locator("#list-meals [data-lm] [data-serv=\"1\"]").first().click();
await page.waitForTimeout(1300);
const n = await page.evaluate(() => window.__DB.shopping_items.length);
ok(n > 0, "lista ricalcolata dopo il cambio porzioni (" + n + " voci, uova prima: " + before + ")");
// 6. offerte in spesa
await page.click('[data-tab="spesa"]');
await page.waitForTimeout(500);
ok((await page.textContent("#app")).includes("🏷️ 0,85 €"), "lenticchie in lista segnate in offerta a 0,85 €");
await page.click("#offers summary");
await page.waitForTimeout(200);
ok(!(await page.textContent("#offers")).includes("Arachidi"), "tra le offerte da cucinare niente snack");
await page.locator("#offers").screenshot({ path: `${OUT}/09-offerte.png` });

// 7. scorri e scegli
await page.click('[data-tab="settimana"]');
await page.waitForTimeout(300);
// la prossima settimana non ha ancora il menù: lì si sceglie
await page.locator("[data-week]").nth(1).click();
await page.waitForSelector("#swipe");
await page.click("#swipe");
await page.waitForSelector(".swipe-top");
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/10-scorri.png` });
const card = await page.locator(".swipe-top").boundingBox();
await page.mouse.move(card.x + card.width / 2, card.y + 200); await page.mouse.down();
await page.mouse.move(card.x + card.width / 2 + 160, card.y + 210, { steps: 6 }); await page.mouse.up();
await page.waitForTimeout(400);
await page.click('[data-w="n"]'); await page.waitForTimeout(300);
await page.click('[data-w="y"]'); await page.waitForTimeout(300);
await page.click('[data-w="close"]'); await page.waitForTimeout(800);
const picks = await page.evaluate(() => window.__DB.households[0].settings.picks);
const v = Object.values(picks.votes)[0];
ok(Object.values(v).filter((x) => x === "y").length === 2 && Object.values(v).includes("n"), "voti salvati: 2 sì e 1 no");
await page.click("#gen"); await page.waitForTimeout(800);
const wb = await page.evaluate(() => window.__WEEKBODY);
ok(wb && wb.picks.length === 2 && wb.skip.length === 1 && wb.offers.some((x) => x.startsWith("Lenticchie")), "il menù riceve scelti, esclusi e offerte");

// 8. ricettari
await page.click('[data-tab="ricette"]');
await page.fill("#rq", "");
await page.click('[data-recipe="r1"]');
await page.fill('#newbook [name=b]', "Veloci");
await page.click('#newbook button');
await page.waitForTimeout(400);
ok((await page.evaluate(() => window.__DB.recipes.find((r) => r.id === "r1").data.books)).includes("Veloci"), "ricetta nel ricettario Veloci");
await page.click("#sheet-body [data-close]"); await page.waitForTimeout(500);
await page.click('[data-book="Veloci"]');
ok((await page.locator("#rlist [data-recipe]").count()) === 1, "filtro per ricettario");
await page.screenshot({ path: `${OUT}/11-ricettari.png` });

// 9. condividi: ?ricetta=
await page.goto("http://127.0.0.1:8765/index.html?ricetta=" + encodeURIComponent("Guarda questa https://www.giallozafferano.it/ricetta/x"));
await page.waitForSelector("[name=url]");
ok((await page.inputValue("[name=url]")) === "https://www.giallozafferano.it/ricetta/x", "link condiviso precompilato");
ok(errors.length === 0, "nessun errore in console " + errors.join(" | "));
await browser.close();
server.close();
