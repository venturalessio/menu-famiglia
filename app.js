import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import * as N from "./nutrition.js";
import * as T from "./tabellone.js";
import * as C from "./cucina.js";
import * as O from "./offerte.js";
import * as P from "./prezzi.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- Costanti ----------
const AISLES = [
  "Frutta e verdura", "Carne", "Pesce", "Latticini e uova", "Pane e forno",
  "Pasta, riso e cereali", "Scatolame e conserve", "Surgelati", "Condimenti e spezie",
  "Colazione", "Casa e igiene", "Altro",
];
const WEEKDAYS = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const LUNCH_MODES = [
  { id: "casa", label: "Casa" },
  { id: "porta", label: "Porta" },
  { id: "fuori", label: "Fuori" },
];
const DEFAULT_SETTINGS = {
  adults: ["Alessio", "Elena"],
  kids: ["Rebecca", "Margherita"],
  pantry: [
    "sale", "pepe", "olio extravergine", "aceto", "zucchero", "farina", "pasta", "riso",
    "passata di pomodoro", "tonno in scatola", "legumi in scatola", "dado", "parmigiano",
    "aglio", "cipolla", "uova",
  ],
  breakfast: ["latte", "biscotti", "fette biscottate", "marmellata", "cereali", "yogurt", "caffè", "frutta"],
  reserve: [],
  notes: "",
  // età delle bambine: servono per le porzioni (CREA/SINU)
  kidAges: { Rebecca: 10, Margherita: 4 },
  // scuola servita dalla mensa Ribò (nome come sul sito riboscuola.it)
  schools: { Rebecca: "Fiorini", Margherita: "Casa del Bosco" },
  // sere particolari, per giorno della settimana (1 = lunedì … 0 = domenica)
  schedule: {
    1: "Rebecca a nuoto dopo la scuola: si cena più tardi",
    2: "Rebecca a nuoto; Alessio a basket la sera: cena veloce o pronta prima",
    3: "Rebecca a nuoto dopo la scuola: si cena più tardi",
    4: "Rebecca a nuoto dopo la scuola: si cena più tardi",
    5: "Rebecca a nuoto dopo la scuola: si cena più tardi",
  },
  leftovers: [],
  // supermercato di fiducia: "" oppure "eurospin" (offerte della settimana nel menù e in Spesa)
  store: "",
  // budget della spesa settimanale in euro (0 = nessun budget) e prezzi unitari stimati o corretti (prezzi.js)
  budget: 0,
  prices: {},
};

// ---------- Stato ----------
const S = {
  session: null,
  household: null,
  tab: "oggi",
  weekStart: mondayOf(new Date()),
  week: null,
  recipes: [],
  items: [],
  busy: null,
  channel: null,
  // Settimana come elenco di schede o come tabellone (si ricorda sul telefono)
  weekView: localStorage.getItem("vistaSettimana") === "tabellone" ? "tabellone" : "elenco",
};

// ---------- Utilità ----------
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
// Numeri (minuti, porzioni) mostrati solo come numeri: un valore scritto a mano nel database non diventa HTML
function num(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
}
function iso(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function parseIso(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7;
  return iso(addDays(x, -wd));
}
function weekDates(start) {
  const s = parseIso(start);
  return Array.from({ length: 7 }, (_, i) => iso(addDays(s, i)));
}
function isWeekend(dateStr) {
  const wd = parseIso(dateStr).getDay();
  return wd === 0 || wd === 6;
}
function dayLabel(dateStr) {
  const d = parseIso(dateStr);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}
function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}
function inPantry(name, pantry) {
  const n = norm(name);
  return pantry.some((p) => {
    const q = norm(p);
    return q && (n === q || n.startsWith(q + " ") || q.startsWith(n + " ") || n === q.replace(/e$|i$|a$|o$/, "") );
  });
}
function fmtQty(qty, unit) {
  if (unit === "q.b.") return "q.b.";
  if (!qty) return "";
  if (unit === "g" && qty >= 1000) return `${String(+(qty / 1000).toFixed(2)).replace(".", ",")} kg`;
  if (unit === "ml" && qty >= 1000) return `${String(+(qty / 1000).toFixed(2)).replace(".", ",")} l`;
  const n = Number.isInteger(qty) ? qty : +qty.toFixed(1);
  return `${String(n).replace(".", ",")} ${unit === "pz" ? "pz" : unit}`;
}
function toast(msg, ms = 2600) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add("hidden"), ms);
}
function settings() {
  return { ...DEFAULT_SETTINGS, ...(S.household?.settings || {}) };
}
const app = () => document.getElementById("app");

// ---------- Sheet (pannello dal basso) ----------
// Entra ed esce dal basso lungo la stessa strada; si chiude anche trascinando la maniglia.
const sheetEl = document.getElementById("sheet");
const sheetPanel = sheetEl.querySelector(".sheet-panel");
let sheetHideTimer;
function openSheet(html, bind) {
  clearTimeout(sheetHideTimer);
  document.getElementById("sheet-body").innerHTML = html;
  document.getElementById("sheet-body").scrollTop = 0;
  if (sheetEl.classList.contains("hidden")) {
    sheetEl.classList.remove("hidden");
    sheetPanel.getBoundingClientRect(); // fa partire l'animazione da sotto lo schermo
  }
  sheetPanel.style.transform = "";
  sheetEl.querySelector(".sheet-backdrop").style.opacity = "";
  sheetEl.classList.add("open");
  bind?.(document.getElementById("sheet-body"));
}
function closeSheet() {
  if (!sheetEl.classList.contains("open")) return;
  sheetEl.classList.remove("open", "dragging");
  sheetPanel.style.transform = "";
  sheetEl.querySelector(".sheet-backdrop").style.opacity = "";
  clearTimeout(sheetHideTimer);
  sheetHideTimer = setTimeout(() => sheetEl.classList.add("hidden"), 460);
}
sheetEl.addEventListener("click", (e) => {
  if (e.target.matches("[data-close]")) closeSheet();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSheet();
});
(function sheetDrag() {
  const handle = sheetEl.querySelector(".sheet-handle");
  const backdrop = sheetEl.querySelector(".sheet-backdrop");
  let startY = 0, dy = 0, samples = [];
  handle.addEventListener("pointerdown", (e) => {
    if (!sheetEl.classList.contains("open")) return;
    handle.setPointerCapture(e.pointerId);
    startY = e.clientY; dy = 0; samples = [{ y: e.clientY, t: e.timeStamp }];
    sheetEl.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (e) => {
    if (!sheetEl.classList.contains("dragging")) return;
    const raw = e.clientY - startY;
    // verso l'alto resiste (elastico), verso il basso segue il dito 1:1
    dy = raw >= 0 ? raw : -((-raw * 0.55 * 60) / (60 + 0.55 * -raw));
    sheetPanel.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - Math.max(0, dy) / sheetPanel.offsetHeight));
    samples.push({ y: e.clientY, t: e.timeStamp });
    if (samples.length > 5) samples.shift();
  });
  const end = () => {
    if (!sheetEl.classList.contains("dragging")) return;
    const a = samples[0], b = samples[samples.length - 1];
    const v = b && a && b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0; // px/s
    // proietta dove andrebbe con lo slancio, come fa iOS
    const projected = dy + (v / 1000) * 0.998 / (1 - 0.998);
    sheetEl.classList.remove("dragging");
    if (projected > sheetPanel.offsetHeight * 0.4) closeSheet();
    else { sheetPanel.style.transform = ""; backdrop.style.opacity = ""; }
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
})();

// ---------- Avvio ----------
document.getElementById("tabbar").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b) return;
  S.tab = b.dataset.tab;
  render();
});

sb.auth.onAuthStateChange((ev, session) => {
  const changed = (session?.user?.id || null) !== (S.session?.user?.id || null);
  S.session = session;
  // Supabase sconsiglia chiamate al database dentro questo callback: le rimandiamo
  if (ev === "INITIAL_SESSION" || changed) setTimeout(boot, 0);
});

async function boot() {
  if (!S.session) {
    S.household = null;
    renderAuth();
    return;
  }
  const { data: mem, error } = await sb.from("household_members").select("household_id").limit(1);
  if (error) return renderError(error);
  if (!mem.length) return renderOnboarding();
  await loadHousehold(mem[0].household_id);
  subscribe();
  render();
  // Arrivo dal foglio Condividi (Comando iOS): ?ricetta=<link>
  const shared = new URLSearchParams(location.search).get("ricetta");
  if (shared) {
    history.replaceState(null, "", location.pathname);
    S.tab = "ricette";
    render();
    openImport(shared.match(/https?:\/\/\S+/)?.[0] || shared);
  }
}

async function loadHousehold(id) {
  const [h, r, i] = await Promise.all([
    sb.from("households").select("*").eq("id", id).single(),
    sb.from("recipes").select("*").eq("household_id", id).order("last_used", { ascending: false, nullsFirst: false }),
    sb.from("shopping_items").select("*").eq("household_id", id).order("created_at"),
  ]);
  if (h.error) throw h.error;
  S.household = h.data;
  S.recipes = r.data || [];
  S.items = i.data || [];
  await loadWeek();
}

async function loadWeek() {
  const { data } = await sb.from("weeks").select("*")
    .eq("household_id", S.household.id).eq("week_start", S.weekStart).maybeSingle();
  S.week = data || { household_id: S.household.id, week_start: S.weekStart, attendance: {}, plan: null };
}

function subscribe() {
  if (S.channel) sb.removeChannel(S.channel);
  const hid = S.household.id;
  S.channel = sb.channel(`famiglia-${hid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items", filter: `household_id=eq.${hid}` }, (p) => {
      if (p.eventType === "DELETE") S.items = S.items.filter((x) => x.id !== p.old.id);
      else {
        const i = S.items.findIndex((x) => x.id === p.new.id);
        if (i >= 0) S.items[i] = p.new; else S.items.push(p.new);
      }
      if (S.tab === "spesa") render();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "weeks", filter: `household_id=eq.${hid}` }, (p) => {
      if (p.new?.week_start === S.weekStart) {
        S.week = p.new;
        if (["oggi", "settimana"].includes(S.tab) && !S.busy) render();
      }
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "households", filter: `id=eq.${hid}` }, (p) => {
      S.household = p.new;
    })
    .subscribe();
}

// Quando l'app torna in primo piano ricarica i dati (iPhone sospende le connessioni)
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && S.household) {
    await loadHousehold(S.household.id);
    render();
  }
});

// ---------- Accesso ----------
function renderAuth(mode = "login") {
  document.getElementById("tabbar").classList.add("hidden");
  document.getElementById("title").textContent = "Menù di famiglia";
  app().innerHTML = `
    <div class="card">
      <h3>${mode === "login" ? "Accedi" : "Crea il tuo account"}</h3>
      <p class="muted small">${mode === "login" ? "Usa la tua email e la password." : "Dopo la registrazione ti arriva una mail per confermare l'indirizzo."}</p>
      <form id="auth-form">
        <label>Email</label>
        <input type="email" name="email" autocomplete="email" required>
        <label>Password</label>
        <input type="password" name="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" minlength="6" required>
        <div class="actions"><button class="block" type="submit">${mode === "login" ? "Accedi" : "Registrati"}</button></div>
      </form>
      <div class="actions">
        <button class="ghost" id="switch">${mode === "login" ? "Non hai un account? Registrati" : "Hai già un account? Accedi"}</button>
      </div>
    </div>`;
  document.getElementById("switch").onclick = () => renderAuth(mode === "login" ? "signup" : "login");
  document.getElementById("auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const email = f.get("email").trim(), password = f.get("password");
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    const { data, error } = mode === "login"
      ? await sb.auth.signInWithPassword({ email, password })
      : await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    btn.disabled = false;
    if (error) return toast(traduciErrore(error.message));
    if (mode === "signup" && !data.session) {
      app().innerHTML = `<div class="card"><h3>Controlla la mail</h3><p>Ti ho mandato un link a <b>${esc(email)}</b>. Aprilo, poi torna qui e accedi.</p><button class="block" id="back">Vai all'accesso</button></div>`;
      document.getElementById("back").onclick = () => renderAuth("login");
    }
  };
}

function traduciErrore(m) {
  if (/Invalid login/i.test(m)) return "Email o password non corretti.";
  if (/Email not confirmed/i.test(m)) return "Conferma prima l'email con il link che ti è arrivato.";
  if (/already registered/i.test(m)) return "Questa email ha già un account: accedi.";
  if (/Password should/i.test(m)) return "La password deve avere almeno 6 caratteri.";
  return m;
}

function renderOnboarding() {
  document.getElementById("tabbar").classList.add("hidden");
  app().innerHTML = `
    <div class="card">
      <h3>Nuova famiglia</h3>
      <p class="muted small">Se sei il primo a usare l'app, crea la famiglia. Poi condividi il codice con l'altra persona.</p>
      <button class="block" id="create">Crea la famiglia</button>
    </div>
    <div class="card">
      <h3>Hai un codice?</h3>
      <p class="muted small">Se la famiglia esiste già, inserisci il codice di 6 caratteri.</p>
      <input id="code" placeholder="Es. A1B2C3" autocapitalize="characters" maxlength="6">
      <div class="actions"><button class="secondary block" id="join">Entra nella famiglia</button></div>
    </div>
    <div class="actions"><button class="ghost" id="logout">Esci</button></div>`;
  document.getElementById("create").onclick = async () => {
    const { error } = await sb.rpc("create_household", { p_name: "Famiglia Ventura" });
    if (error) return toast(error.message);
    const { data } = await sb.from("household_members").select("household_id").limit(1);
    await sb.from("households").update({ settings: DEFAULT_SETTINGS }).eq("id", data[0].household_id);
    boot();
  };
  document.getElementById("join").onclick = async () => {
    const code = document.getElementById("code").value.trim();
    if (!code) return;
    const { error } = await sb.rpc("join_household", { p_code: code });
    if (error) return toast(/codice/.test(error.message) ? "Codice non valido." : error.message);
    boot();
  };
  document.getElementById("logout").onclick = () => sb.auth.signOut();
}

function renderError(err) {
  app().innerHTML = `<div class="card"><h3>Qualcosa non va</h3><p class="muted">${esc(err.message || err)}</p><button class="block" onclick="location.reload()">Riprova</button></div>`;
}

// ---------- Render principale ----------
function render() {
  if (!S.household) return;
  document.getElementById("tabbar").classList.remove("hidden");
  document.querySelectorAll("#tabbar button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === S.tab);
    if (b.dataset.tab === S.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  const titles = { oggi: "Oggi", settimana: "Settimana", spesa: "Spesa", ricette: "Ricette", impostazioni: "Famiglia" };
  document.getElementById("title").textContent = titles[S.tab];
  app().classList.remove("wide");
  if (S.busy) return renderBusy();
  ({ oggi: renderToday, settimana: renderWeek, spesa: renderShopping, ricette: renderRecipes, impostazioni: renderSettings })[S.tab]();
}

function renderBusy() {
  app().innerHTML = `<div class="loading-box"><span class="spinner"></span><p>${esc(S.busy)}</p><p class="muted small">Può volerci fino a un minuto.</p></div>`;
}

// ---------- Settimana: dati ----------
function attendanceFor(date) {
  const a = S.week.attendance?.[date] || {};
  const st = settings();
  const lunch = {};
  st.adults.forEach((_, i) => { lunch[i] = a.lunch?.[i] || (isWeekend(date) ? "casa" : "fuori"); });
  return { lunch, dinnerOut: !!a.dinnerOut };
}

function lunchSummary(date) {
  const st = settings();
  const att = attendanceFor(date);
  if (isWeekend(date)) return { eaters: st.adults.length + st.kids.length, note: "tutta la famiglia a casa" };
  const casa = st.adults.filter((_, i) => att.lunch[i] === "casa");
  const porta = st.adults.filter((_, i) => att.lunch[i] === "porta");
  const parts = [];
  if (casa.length) parts.push(`a casa: ${casa.join(", ")}`);
  if (porta.length) parts.push(`da portare: ${porta.join(", ")} (preparato la sera prima)`);
  return { eaters: casa.length + porta.length, note: parts.join("; ") };
}

async function saveWeek(patch) {
  Object.assign(S.week, patch, { updated_at: new Date().toISOString() });
  const { error } = await sb.from("weeks").upsert({
    household_id: S.household.id,
    week_start: S.weekStart,
    attendance: S.week.attendance || {},
    plan: S.week.plan,
    updated_at: S.week.updated_at,
  });
  if (error) toast("Salvataggio non riuscito: " + error.message);
}

async function callAI(payload) {
  const { data, error } = await sb.functions.invoke("genera-menu", { body: payload });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context.json();
      if (j?.error) msg = j.error;
    } catch { /* nessun dettaglio */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data.result;
}

function kidsInfo() {
  const st = settings();
  return st.kids.map((name) => ({ name, age: st.kidAges?.[name] ?? 8 }));
}

function aiContext() {
  const st = settings();
  const since = iso(addDays(parseIso(S.weekStart), -14));
  const votes = N.votesSummary(S.recipes);
  return {
    pantry: st.pantry,
    favorites: S.recipes.filter((r) => r.favorite).map((r) => r.title).slice(0, 30),
    liked: votes.liked.slice(0, 30),
    disliked: votes.disliked.slice(0, 40),
    recent: S.recipes.filter((r) => r.last_used && r.last_used >= since && r.last_used < S.weekStart).map((r) => r.title).slice(0, 30),
    portions: N.portionsText(st.adults.length, kidsInfo()),
    seasonVeg: N.seasonVeg(parseIso(S.weekStart).getMonth() + 1),
    leftovers: st.leftovers || [],
    notes: st.notes,
    ...(st.store ? { offers: O.offersForAI(currentOffers()), storeName: STORES[st.store] || st.store } : {}),
    ...(st.budget > 0 ? { budget: st.budget } : {}),
  };
}

// ---------- Supermercato di fiducia: offerte della settimana ----------
const STORES = { eurospin: "Eurospin" };
function offersCache() {
  try { return JSON.parse(localStorage.getItem("offerte") || "null"); } catch { return null; }
}
function currentOffers() {
  const st = settings(), c = offersCache();
  return st.store && c?.store === st.store ? c.offers || [] : [];
}
// Le offerte si leggono al massimo ogni 2 giorni (niente AI: solo la pagina pubblica del supermercato)
let offersLoading = null;
async function loadOffers(force = false) {
  const st = settings();
  if (!st.store) return [];
  const c = offersCache();
  const fresh = c?.store === st.store && Date.now() - Date.parse(c.read_at) < 2 * 86400e3;
  if (fresh && !force) return c.offers;
  offersLoading ||= callAI({ mode: "offers", store: st.store })
    .then((res) => { localStorage.setItem("offerte", JSON.stringify(res)); return res.offers; })
    .catch((e) => { if (force) toast(e.message, 4000); return c?.offers || []; })
    .finally(() => { offersLoading = null; });
  return offersLoading;
}

// ---------- Prezzi e budget (stime: prezzi.js) ----------
const pantryTest = () => { const p = settings().pantry; return (n) => inPantry(n, p); };
// La lista della spesa è una sola per la famiglia: totale e "ce l'ho già" seguono la settimana da cui è stata creata
const LW = { start: null, week: null, loading: null };
function listWeekStart() { return settings().listWeek || S.weekStart; }
function listPlan() {
  const lw = listWeekStart();
  if (lw === S.weekStart) return S.week?.plan || null;
  if (LW.start === lw) return LW.week?.plan || null;
  LW.loading ||= sb.from("weeks").select("*").eq("household_id", S.household.id).eq("week_start", lw).maybeSingle()
    .then(({ data }) => { LW.start = lw; LW.week = data || null; if (S.tab === "spesa" && !S.busy) render(); })
    .finally(() => { LW.loading = null; });
  return null;
}
async function saveListPlan(plan) {
  const lw = listWeekStart();
  if (lw === S.weekStart) return saveWeek({ plan });
  const { error } = await sb.from("weeks").update({ plan, updated_at: new Date().toISOString() }).eq("household_id", S.household.id).eq("week_start", lw);
  if (error) toast("Salvataggio non riuscito: " + error.message);
}
// I pasti che finiscono nella spesa, più la frutta di stagione come "pasto" a parte (stesso conto della lista)
function costMeals(plan) {
  if (!plan) return [];
  const st = settings();
  const meals = plan.days.flatMap((d) => [d.lunch, d.dinner]).filter((m) => m && !m.takeaway && m.ingredients);
  const names = new Set(meals.flatMap((m) => m.ingredients.map((i) => norm(i.name))));
  const fruit = N.fruitPlan(parseIso(plan.days[0]?.date || S.weekStart).getMonth() + 1, st.adults.length, st.kids.length).items
    .filter((f) => !names.has(norm(f.name)));
  if (fruit.length) meals.push({ servings: 1, fruit: true, ingredients: fruit.map((f) => ({ name: f.name, qty: f.portions * P.FRUIT_PORTION_G, unit: "g" })) });
  return meals;
}
// Prezzi da usare: quelli salvati, con sopra il prezzo dell'offerta della settimana quando c'è (mai sopra un prezzo tuo)
function effectivePrices(meals) {
  const base = settings().prices || {};
  const offers = currentOffers();
  if (!offers.length) return base;
  const out = { ...base };
  for (const m of meals) for (const ing of m.ingredients || []) {
    const b = P.baseOf(ing.qty, ing.unit);
    if (!b) continue;
    const k = P.priceKey(ing.name, b.per);
    if (out[k]?.src === "tu" || out[k]?.src === "offerta") continue;
    const o = O.matchOffer(ing.name, offers), u = o && P.unitFromOffer(o);
    if (u && u.per === b.per && P.offerFits(ing.name, o, u, base[k])) out[k] = { ...u, offer: o.name };
  }
  return out;
}
function weekCost(plan = listPlan()) {
  const meals = costMeals(plan);
  const prices = effectivePrices(meals);
  const { per } = P.listCosts(meals, prices, { inPantry: pantryTest() });
  const sum = P.listTotal(per, plan?.have || []);
  return { ...sum, per, prices, budget: P.budgetState(sum.total, settings().budget) };
}
function mealCostOf(m) {
  return P.mealCost(m, effectivePrices([m]), pantryTest());
}
// Chiede all'AI le stime che mancano (una volta per ingrediente) e le salva per la famiglia
let pricing = null;
const priceTried = new Set();
async function ensurePrices(plan = listPlan()) {
  // una richiesta alla volta: se ce n'è una in corso si aspetta, poi si controlla cosa manca ancora
  let before = false;
  while (pricing) before = (await pricing) || before;
  const meals = costMeals(plan);
  const missing = P.missingNames(meals, effectivePrices(meals), pantryTest()).filter((x) => !priceTried.has(P.priceKey(x.name, x.unit)));
  if (!missing.length) return before;
  const batch = missing.slice(0, 80);
  batch.forEach((x) => priceTried.add(P.priceKey(x.name, x.unit)));
  const asked = new Map(batch.map((x) => [P.priceKey(x.name, x.unit), x]));
  const st = settings();
  pricing = callAI({ mode: "prices", names: batch, ...(st.store ? { storeName: STORES[st.store] || st.store } : {}) })
    .then(async (res) => {
      const add = {};
      (res?.prices || []).forEach((p, i) => {
        // il nome torna come l'abbiamo chiesto (al massimo con "(kg)" in fondo); se no, vale la posizione
        const want = asked.get(P.priceKey(P.fold(p.name).replace(/\s*\((kg|l|pz)\)$/, ""), p.per)) || (res.prices.length === batch.length ? batch[i] : null);
        if (want && p.per === want.unit && Number(p.eur) > 0) add[P.priceKey(want.name, want.unit)] = { eur: Number(p.eur), per: p.per, src: "stima" };
      });
      if (!Object.keys(add).length) throw new Error("nessun prezzo");
      await patchSettings({ prices: add });
      return true;
    })
    .catch(() => { batch.forEach((x) => priceTried.delete(P.priceKey(x.name, x.unit))); return false; })
    .finally(() => { pricing = null; });
  return pricing;
}
// Salva solo alcune impostazioni rileggendo prima quelle della famiglia: un salvataggio automatico
// (prezzi, settimana della lista) non deve cancellare quello che l'altro telefono ha cambiato nel frattempo.
// I prezzi si uniscono (prezzi.js decide chi vince), le altre chiavi si sostituiscono.
async function patchSettings(patch) {
  const { data, error: e1 } = await sb.from("households").select("settings").eq("id", S.household.id).maybeSingle();
  if (e1) throw e1;
  const fresh = data?.settings || S.household.settings || {};
  const next = { ...fresh, ...patch };
  if (patch.prices) next.prices = P.mergePrices(fresh.prices, patch.prices);
  const { error } = await sb.from("households").update({ settings: next }).eq("id", S.household.id);
  if (error) throw error;
  S.household.settings = next;
}
// Ridisegna la schermata quando arrivano prezzi nuovi
function pricesThenRender(tab, plan) {
  ensurePrices(plan).then((changed) => { if (changed && S.tab === tab && !S.busy && !document.querySelector(".sheet.open")) render(); });
}
function costTag(m) {
  if (!m || m.takeaway) return "";
  const c = mealCostOf(m);
  if (!c || c.missing || !c.total) return "";
  return `<span class="cost" title="Stima: ${esc(P.eur(c.total))} in tutto, dispensa base esclusa">${esc(P.eur(c.perPerson))}<small>/pers.</small></span>`;
}
function ringSvg(pct, over) {
  const r = 22, c = 2 * Math.PI * r;
  return `<svg class="ring ${over ? "over" : ""}" viewBox="0 0 52 52" aria-hidden="true">
    <circle cx="26" cy="26" r="${r}" class="track"/>
    <circle cx="26" cy="26" r="${r}" class="fill" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(1)}"/></svg>`;
}
// Riquadro in cima alla Settimana: spesa stimata, budget, lista
function budgetCardHtml() {
  const w = weekCost(S.week.plan);
  if (!w.priced) return "";
  const b = w.budget;
  const sameList = listWeekStart() === S.weekStart;
  const menuItems = sameList ? S.items.filter((i) => i.source === "menu") : [];
  const ticked = menuItems.filter((i) => i.checked).length;
  return `<div class="budget-row">
    <div class="card budget-card ${b?.over ? "over" : ""}">
      ${b ? ringSvg(b.pct, b.over) : `<span class="budget-ico" aria-hidden="true">🛒</span>`}
      <div class="grow">
        <div class="eyebrow">${b ? "Budget" : "Spesa stimata"}</div>
        <div class="big">${w.unpriced ? "≈ " : ""}${esc(P.eur(w.total, { cents: false }))}</div>
        <div class="muted small">${b ? `di ${esc(P.eur(b.budget, { cents: false }))}` : `<a href="#" data-goto="impostazioni">metti un budget</a>`}${w.unpriced ? ` · ${w.unpriced} senza prezzo` : ""}</div>
      </div>
    </div>
    <button class="card list-card" data-goto="spesa">
      <div class="eyebrow">La spesa</div>
      <div class="big">${menuItems.length ? `${ticked}<small>/${menuItems.length}</small>` : "–"}</div>
      <div class="muted small">${menuItems.length ? "spuntate" : sameList ? "lista da fare" : "lista di un'altra settimana"}</div>
    </button>
  </div>
  ${b?.over ? `<div class="card warn-box"><b>Sopra il budget di ${esc(P.eur(-b.left))}</b>
    <p class="small">Cambio i piatti più cari con altri più economici, con la stessa proteina.</p>
    <button class="secondary block" id="cheaper">Rendi la settimana più economica</button></div>` : ""}`;
}
function bindBudgetCard(root = app()) {
  root.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    S.tab = b.dataset.goto;
    if (S.tab === "spesa" && !S.items.some((i) => i.source === "menu") && S.week?.plan) return buildShoppingList();
    if (S.tab === "spesa" && listWeekStart() !== S.weekStart) toast("La lista in Spesa è quella di un'altra settimana.");
    render();
  }));
  const c = root.querySelector("#cheaper");
  if (c) c.onclick = () => makeCheaper();
}
// Come Pimzi: si cambiano i piatti più cari finché la settimana sta nel budget (al massimo 3 cambi)
async function makeCheaper({ auto = false } = {}) {
  const plan = S.week.plan;
  const b = weekCost(plan).budget;
  if (!b?.over) return;
  const entries = plan.days.flatMap((d) => ["dinner", "lunch"].map((slot) => ({ d, slot, m: d[slot] })))
    .filter((e) => e.m && !e.m.takeaway).map((e) => ({ ...e, cost: mealCostOf(e.m) }));
  let gap = -b.left, changed = 0;
  for (const e of P.priciest(entries, 3)) {
    if (gap <= 0) break;
    S.busy = `Cerco un piatto più economico di "${e.m.title}"…`;
    render();
    const target = Math.max(0.8, P.round2(e.cost.perPerson - gap / Math.max(1, Number(e.m.servings) || 1)));
    try {
      const m = await swapCall(e.d.date, e.slot, e.m, `Più economico: deve costare al massimo ${P.eur(Math.min(target, e.cost.perPerson * 0.75))} a persona (ora circa ${P.eur(e.cost.perPerson)}).`);
      e.d[e.slot] = m;
      changed++;
      await ensurePrices(plan);
      gap = -weekCost(plan).budget.left;
    } catch { /* si prova con il prossimo */ }
  }
  S.busy = null;
  if (changed) {
    await saveWeek({ plan });
    await rememberRecipes(plan);
    if (S.items.some((i) => i.source === "menu")) await buildShoppingList({ quiet: true });
  }
  const wc = weekCost(plan), after = wc.budget;
  if (changed && !after.over && wc.unpriced) {
    toast(`Cambiati ${changed} piatti: ${P.eur(after.total, { cents: false })} stimati, ma ${wc.unpriced === 1 ? "1 voce è" : `${wc.unpriced} voci sono`} ancora senza prezzo: il totale vero può essere più alto.`, 5000);
    return render();
  }
  toast(!changed ? "Non ho trovato piatti più economici, riprova." :
    after.over ? `Cambiati ${changed} piatti: ora ${P.eur(after.total, { cents: false })}, ancora sopra di ${P.eur(-after.left, { cents: false })}.` :
    `${auto ? "Menù nel budget" : "Fatto"}: ${changed === 1 ? "1 piatto cambiato" : `${changed} piatti cambiati`}, spesa stimata ${P.eur(after.total, { cents: false })}.`, 5000);
  render();
}
// "Ce l'ho già": la voce resta in lista ma non conta nel totale (condiviso: sta nel piano della settimana)
async function toggleHave(name) {
  const plan = listPlan();
  if (!plan) return;
  const k = P.fold(name);
  const have = new Set(plan.have || []);
  if (have.has(k)) have.delete(k); else have.add(k);
  plan.have = [...have];
  render();
  await saveListPlan(plan);
}
// Tocchi un prezzo e lo correggi: vale da qui in avanti per tutta la famiglia
async function fixPrice(name, per) {
  const cur = P.priceOf(name, per, settings().prices);
  const v = prompt(`Quanto costa "${name}" ${P.PER_LABEL[per]}? (in euro)`, cur ? String(cur.eur).replace(".", ",") : "");
  if (v === null) return;
  const eur = Number(String(v).replace(",", ".").replace(/[^\d.]/g, ""));
  if (!(eur > 0)) return toast("Scrivi un prezzo, es. 2,49.");
  try {
    await patchSettings({ prices: { [P.priceKey(name, per)]: { eur, per, src: "tu" } } });
  } catch (e) { return toast(e.message); }
  toast(`Prezzo salvato: ${P.eur(eur)} ${P.PER_LABEL[per]}.`);
  render();
}

// ---------- Mensa ----------
// attendance[date].school = { Rebecca: [{course, name, ingredients}], Margherita: [...] }
function schoolOf(date) {
  return S.week?.attendance?.[date]?.school || null;
}
function schoolProteins(date) {
  const sc = schoolOf(date);
  if (!sc) return [];
  return [...new Set(Object.values(sc).flatMap((courses) => N.classifySchoolDay({ courses })))];
}
function schoolMap() {
  const out = {};
  for (const date of weekDates(S.weekStart)) if (!isWeekend(date) && schoolOf(date)) out[date] = schoolProteins(date);
  return out;
}
// "Rebecca e Margherita: gramigna al ragù di soia, tortino di zucchine" (solo primo, secondo e contorno)
function schoolText(date) {
  const sc = schoolOf(date);
  if (!sc) return "";
  const pick = (courses) => courses.filter((c) => /prim|second|contorn|unico/i.test(c.course)).map((c) => c.name.toLowerCase()).join(", ");
  const byMenu = new Map();
  for (const [kid, courses] of Object.entries(sc)) {
    const t = pick(courses || []);
    if (!t) continue;
    byMenu.set(t, [...(byMenu.get(t) || []), kid]);
  }
  return [...byMenu.entries()].map(([t, kids]) => `${kids.join(" e ")}: ${t}`).join("; ");
}

async function loadSchool(force = false) {
  const st = settings();
  const schools = Object.entries(st.schools || {}).filter(([, v]) => v).map(([name, school]) => ({ name, school }));
  const dates = weekDates(S.weekStart).filter((d) => !isWeekend(d));
  if (!schools.length) return;
  if (!force && dates.every((d) => schoolOf(d) || S.week.attendance?.[d]?.schoolNone)) return;
  const key = `${S.household.id}|${S.weekStart}`;
  if (!force && loadSchool.tried?.has(key)) return;
  (loadSchool.tried ||= new Set()).add(key);
  try {
    const res = await callAI({ mode: "school", schools, dates });
    const att = structuredClone(S.week.attendance || {});
    let found = 0;
    for (const date of dates) {
      const day = {};
      for (const { name } of schools) {
        const courses = res.schools?.[name]?.[date];
        if (courses?.length) day[name] = courses;
      }
      att[date] = { ...(att[date] || {}) };
      if (Object.keys(day).length) { att[date].school = day; delete att[date].schoolNone; found++; }
      else att[date].schoolNone = true; // festa o menù non ancora pubblicato
    }
    await saveWeek({ attendance: att });
    if (res.errors?.length) toast(res.errors.join(" · "), 5000);
    else if (force) toast(found ? `Menù della mensa letto per ${found} giorni.` : "Ribò non ha ancora il menù di questa settimana.");
  } catch (e) {
    if (force) toast("Mensa: " + e.message, 5000);
  }
}

// ---------- Equilibrio ----------
function balanceOf(plan) {
  const st = settings();
  return N.weekBalance(plan, {
    school: schoolMap(),
    isWeekend,
    adultsLunch: (date) => {
      const att = attendanceFor(date);
      return st.adults.filter((_, i) => ["casa", "porta"].includes(att.lunch[i])).length;
    },
  });
}

function currentMeals(plan) {
  const out = [];
  for (const d of plan.days) {
    for (const slot of ["lunch", "dinner"]) {
      const m = d[slot];
      if (!m || m.takeaway) continue;
      out.push({ date: d.date, slot, title: m.title, protein: m.tags?.protein || "?", verdura: !!m.tags?.verdura, school: slot === "dinner" ? schoolText(d.date) : "" });
    }
  }
  return out;
}

// Chiede al modello di correggere solo i pasti che sbilanciano la settimana.
async function fixBalance(plan, bal) {
  const res = await callAI({ mode: "fix", current: currentMeals(plan), problems: N.problemsText(bal.problems), ...aiContext() });
  let n = 0;
  for (const c of (res.changes || []).slice(0, 3)) {
    const d = plan.days.find((x) => x.date === c.date);
    if (!d || !c.meal || !d[c.slot] || d[c.slot].takeaway) continue;
    d[c.slot] = c.meal;
    n++;
  }
  return n;
}

function balanceHtml(plan) {
  const bal = balanceOf(plan);
  const pill = (r) => {
    const lim = r.min === r.max ? `${r.min}` : r.min > 0 && r.max < 9 ? `${r.min}-${r.max}` : r.min > 0 ? `≥${r.min}` : `≤${r.max}`;
    return `<span class="pill ${r.status}" title="${esc(N.keyLabel(r.key))}: ${r.n} (consigliato ${lim})">${esc(N.keyLabel(r.key))} <b>${r.n}</b><span class="lim">/${lim}</span></span>`;
  };
  const kids = bal.rows.filter((r) => r.who === "bambine");
  const adults = bal.rows.filter((r) => r.who === "adulti");
  const ok = !bal.problems.length;
  const vegOk = bal.withVeg >= bal.meals - bal.untagged;
  return `<details class="card balance ${ok ? "ok" : "warn"}" ${S.balanceOpen ?? !ok ? "open" : ""} id="balance">
    <summary><b>${ok ? "Settimana equilibrata" : `Da sistemare: ${bal.problems.length}`}</b>
      <span class="muted small">Linee guida CREA</span></summary>
    ${bal.untagged ? `<p class="muted small">${bal.untagged} piatti sono di un menù vecchio, senza etichette: non li conto.</p>` : ""}
    <div class="muted small">Bambine, mensa compresa${bal.hasSchool ? "" : " (menù della mensa non ancora letto)"}</div>
    <div class="pills">${kids.map(pill).join("")}</div>
    <div class="muted small">Adulti</div>
    <div class="pills">${adults.map(pill).join("")}</div>
    <div class="pills">
      <span class="pill ${vegOk ? "ok" : "poco"}">Verdura <b>${bal.withVeg}</b><span class="lim">/${bal.meals - bal.untagged} pasti</span></span>
      <span class="pill ${bal.wholegrain >= 3 ? "ok" : "poco"}">Integrali <b>${bal.wholegrain}</b><span class="lim">/≥3</span></span>
    </div>
    ${ok ? "" : `<div class="actions"><button class="secondary block" id="fixbal">Sistema l'equilibrio</button></div>`}
  </details>`;
}

function bindBalance() {
  const d = document.getElementById("balance");
  if (d) d.ontoggle = () => { S.balanceOpen = d.open; };
  document.getElementById("fixbal")?.addEventListener("click", async () => {
    const plan = S.week.plan;
    S.busy = "Sistemo l'equilibrio della settimana…";
    render();
    try {
      const n = await fixBalance(plan, balanceOf(plan));
      S.busy = null;
      await saveWeek({ plan });
      await rememberRecipes(plan);
      toast(n ? `Cambiati ${n} piatti. Ricordati di aggiornare la spesa.` : "Nessun cambio proposto.");
    } catch (e) {
      S.busy = null;
      toast(e.message, 5000);
    }
    render();
  });
}

async function generateWeek() {
  const st = settings();
  S.busy = "Leggo il menù della mensa…";
  render();
  await loadSchool();
  const days = weekDates(S.weekStart).map((date) => {
    const l = lunchSummary(date);
    const wd = parseIso(date).getDay();
    return {
      date,
      weekday: WEEKDAYS[wd],
      lunchEaters: l.eaters,
      lunchNote: l.note,
      dinnerSkip: attendanceFor(date).dinnerOut,
      school: isWeekend(date) ? "" : schoolText(date),
      schedule: st.schedule?.[wd] || "",
    };
  });
  if (st.store) {
    S.busy = `Guardo le offerte ${STORES[st.store] || ""}…`;
    render();
    await loadOffers();
  }
  const chosen = st.picks?.week === S.weekStart ? C.pickResults(st.picks) : { yes: [], no: [] };
  S.busy = "Sto preparando il menù della settimana…";
  render();
  try {
    const res = await callAI({ mode: "week", days, ...aiContext(), picks: chosen.yes.slice(0, 9), skip: chosen.no });
    const plan = {
      days: weekDates(S.weekStart).map((date, i) => {
        const d = res.days.find((x) => x.date === date) || res.days[i] || {};
        const out = attendanceFor(date).dinnerOut;
        return {
          date,
          lunch: lunchSummary(date).eaters > 0 ? d.lunch || null : null,
          dinner: out ? { takeaway: true, title: "Cena fuori o asporto" } : d.dinner,
          spare: out && d.dinner ? d.dinner : null,
        };
      }),
      leftover: [],
      generated_at: new Date().toISOString(),
    };
    // Le cene "fuori" segnate in anticipo: il piatto proposto finisce tra i piatti avanzati
    plan.days.forEach((d) => { if (d.spare) plan.leftover.push(d.spare); delete d.spare; });
    // Controllo del nutrizionista: se la settimana non torna, una correzione automatica
    const bal = balanceOf(plan);
    if (bal.problems.length) {
      S.busy = "Controllo l'equilibrio e sistemo qualche piatto…";
      render();
      try { await fixBalance(plan, bal); } catch { /* resta il menù di prima, con il riquadro arancione */ }
    }
    // Avanzi usati: escono dalla lista
    const used = new Set((res.leftovers_used || []).map(norm));
    if (used.size) await saveSettings({ leftovers: (st.leftovers || []).filter((x) => !used.has(norm(x))) });
    S.busy = null;
    await saveWeek({ plan });
    await rememberRecipes(plan);
    // Prezzi stimati del menù nuovo; se sfora il budget, si cambiano da soli i piatti più cari
    if (settings().budget > 0) {
      S.busy = "Faccio i conti della spesa…";
      render();
      await ensurePrices(plan);
      S.busy = null;
      if (weekCost(plan).budget?.over) return makeCheaper({ auto: true });
    }
    const after = balanceOf(plan);
    toast(after.problems.length ? "Menù pronto. Guarda il riquadro Equilibrio: c'è qualcosa da sistemare." : "Menù pronto ed equilibrato. Ora puoi creare la lista della spesa.", 4000);
  } catch (e) {
    S.busy = null;
    toast(e.message, 5000);
  }
  render();
}

async function rememberRecipes(plan) {
  const rows = [];
  for (const d of plan.days) {
    for (const slot of ["lunch", "dinner"]) {
      const m = d[slot];
      if (m && !m.takeaway && m.title) {
        const old = S.recipes.find((r) => r.title === m.title);
        rows.push({ household_id: S.household.id, title: m.title, data: { ...m, votes: old?.data?.votes }, last_used: d.date });
      }
    }
  }
  const unique = Object.values(Object.fromEntries(rows.map((r) => [r.title, r])));
  if (!unique.length) return;
  // Mantiene il "preferito" se il piatto esiste già
  const { data } = await sb.from("recipes").upsert(unique, { onConflict: "household_id,title", ignoreDuplicates: false }).select();
  if (data) {
    const map = new Map(S.recipes.map((r) => [r.title, r]));
    data.forEach((r) => map.set(r.title, r));
    S.recipes = [...map.values()].sort((a, b) => String(b.last_used).localeCompare(String(a.last_used)));
  }
}

// ---------- Schermata Settimana ----------
function weekNav() {
  const cur = mondayOf(new Date());
  const next = iso(addDays(parseIso(cur), 7));
  const s = parseIso(S.weekStart), e = addDays(s, 6);
  return `
    <div class="row between">
      <div class="seg">
        <button data-week="${cur}" class="${S.weekStart === cur ? "on" : ""}">Questa</button>
        <button data-week="${next}" class="${S.weekStart === next ? "on" : ""}">Prossima</button>
      </div>
      <span class="muted small">${s.getDate()}/${s.getMonth() + 1} – ${e.getDate()}/${e.getMonth() + 1}</span>
    </div>`;
}
function bindWeekNav(root) {
  root.querySelectorAll("[data-week]").forEach((b) => (b.onclick = async () => {
    S.weekStart = b.dataset.week;
    await loadWeek();
    render();
  }));
}

function weekBody() {
  const plan = S.week.plan;
  const board = plan && S.weekView === "tabellone";
  app().classList.toggle("wide", !!board);
  if (!plan) return weekNav() + planningHtml();
  return weekNav() + viewSwitch() + (board ? boardHtml() : weekPlanHtml());
}
function bindWeekBody() {
  bindWeekNav(app());
  if (!S.week.plan) return bindPlanning();
  bindViewSwitch();
  if (S.weekView === "tabellone") bindBoard(); else bindWeekPlan();
}
function renderWeek() {
  const plan = S.week.plan;
  app().innerHTML = weekBody();
  bindWeekBody();
  // il menù della mensa si legge da solo, una volta per settimana
  const week = S.weekStart;
  if (!plan && !S.busy) loadSchool().then(() => { if (S.tab === "settimana" && S.weekStart === week && !S.busy) renderWeekSoft(); });
}
// ridisegna senza ripartire con la lettura della mensa
function renderWeekSoft() {
  app().innerHTML = weekBody();
  bindWeekBody();
}
function schoolLine(date) {
  if (isWeekend(date)) return "";
  const t = schoolText(date);
  if (t) return `<div class="school small"><span class="muted">A scuola</span> ${esc(t)}</div>`;
  if (S.week.attendance?.[date]?.schoolNone) return `<div class="school small muted">A scuola: menù non disponibile</div>`;
  return "";
}

function planningHtml() {
  const st = settings();
  const dates = weekDates(S.weekStart);
  return `
    <p class="muted small">Segna dove pranzate. Le bambine mangiano a scuola dal lunedì al venerdì; nel weekend si pranza tutti a casa.</p>
    ${dates.map((date) => {
      const att = attendanceFor(date);
      return `<div class="card">
        <div class="row between"><h3>${dayLabel(date)}</h3>
          <button class="chip ${att.dinnerOut ? "on" : ""}" data-dout="${esc(date)}">${att.dinnerOut ? "Cena fuori ✓" : "Cena fuori?"}</button>
        </div>
        ${schoolLine(date)}
        ${st.schedule?.[parseIso(date).getDay()] ? `<div class="muted small">🌙 ${esc(st.schedule[parseIso(date).getDay()])}</div>` : ""}
        ${isWeekend(date) ? `<p class="muted small">Pranzo per tutti e ${st.adults.length + st.kids.length}.</p>` :
          st.adults.map((name, i) => `
            <div class="row between" style="margin-top:8px">
              <span>${esc(name)}</span>
              <div class="seg">${LUNCH_MODES.map((m) => `<button data-att="${esc(date)}|${esc(i)}|${esc(m.id)}" class="${att.lunch[i] === m.id ? "on" : ""}">${m.label}</button>`).join("")}</div>
            </div>`).join("")}
      </div>`;
    }).join("")}
    ${chipEditor("leftovers", "Avanzi in frigo", "Cosa è rimasto (es. mezza zucca, ceci aperti): il menù lo usa nei primi giorni.")}
    ${swipeSummaryHtml()}
    <div class="actions"><button class="block" id="gen">Genera il menù</button>
      <button class="ghost" id="school">Rileggi il menù della mensa</button></div>
    <p class="muted small center">Casa = pranzo a casa · Porta = pranzo da portare · Fuori = mensa o ristorante</p>`;
}

function bindPlanning() {
  app().querySelectorAll("[data-att]").forEach((b) => (b.onclick = () => {
    const [date, i, mode] = b.dataset.att.split("|");
    const att = structuredClone(S.week.attendance || {});
    att[date] = att[date] || {};
    att[date].lunch = { ...attendanceFor(date).lunch, ...(att[date].lunch || {}), [i]: mode };
    saveWeek({ attendance: att });
    renderWeek();
  }));
  app().querySelectorAll("[data-dout]").forEach((b) => (b.onclick = () => {
    const date = b.dataset.dout;
    const att = structuredClone(S.week.attendance || {});
    att[date] = { ...(att[date] || {}), dinnerOut: !attendanceFor(date).dinnerOut };
    saveWeek({ attendance: att });
    renderWeek();
  }));
  document.getElementById("gen").onclick = generateWeek;
  document.getElementById("swipe").onclick = openSwipe;
  document.getElementById("school").onclick = async () => {
    S.busy = "Leggo il menù della mensa…";
    render();
    await loadSchool(true);
    S.busy = null;
    renderWeekSoft();
  };
  bindChipEditor(() => renderWeekSoft());
}

function mealRow(date, slot, m, extra = "") {
  if (!m) return "";
  const label = slot === "lunch" ? "Pranzo" : slot === "sick" ? "Pranzo di riserva" : "Cena";
  if (m.takeaway) {
    return `<div class="meal" data-meal="${esc(date)}|${esc(slot)}">
      <div class="label">${label}</div>
      <div class="title">🍕 ${esc(m.title)}</div>${extra}</div>`;
  }
  // riquadro grande con l'icona del piatto (stessa icona del Tabellone), colore per fonte proteica
  const protein = m.tags?.protein;
  return `<div class="meal with-tile" data-meal="${esc(date)}|${esc(slot)}">
    <div class="dish-tile ${protein ? `tone-${esc(protein)}` : ""}" aria-hidden="true">${T.dishIcon(m.title, protein)}</div>
    <div class="grow meal-body">
      <div class="label">${label} · ${num(m.minutes)} min · ${num(m.servings)} porz.${m.tags ? ` · ${esc(N.PROTEIN_LABEL[m.tags.protein] || "")}${m.tags.verdura ? "" : " · senza verdura"}` : ""}</div>
      <div class="title row between"><span>${esc(m.title)}</span>${costTag(m)}</div>
      ${m.note ? `<div class="note">${esc(m.note)}</div>` : ""}${extra}
    </div>
  </div>`;
}

function dayCardHtml(d, withSick = false) {
  const l = lunchSummary(d.date);
  const sickBtn = withSick && !d.sick && !isWeekend(d.date) && d.date >= iso(new Date())
    ? `<button class="chip" data-sick="${esc(d.date)}">🤒 Bimba a casa</button>` : "";
  return `<div class="card">
    <div class="row between"><h3>${dayLabel(d.date)}</h3>
      ${d.sick ? `<span class="badge warn">Bimba a casa</span>` : sickBtn}</div>
    ${d.lunch ? mealRow(d.date, "lunch", d.lunch, `<div class="muted small">${esc(l.note)}</div>`) :
      (!isWeekend(d.date) && !d.sick ? `<div class="meal muted small">Pranzo: tutti fuori</div>` : "")}
    ${d.sick ? mealRow(d.date, "sick", d.sick.meal) : ""}
    ${mealRow(d.date, "dinner", d.dinner)}
    ${snackRow(d.date)}
    ${schoolLine(d.date)}
  </div>`;
}

function weekPlanHtml() {
  const plan = S.week.plan;
  return `
    ${budgetCardHtml()}
    ${balanceHtml(plan)}
    ${plan.days.map((d) => dayCardHtml(d, true)).join("")}
    ${plan.leftover?.length ? `<h2>Piatti rimasti</h2><p class="muted small">Cene spostate fuori dalla settimana per pizza o asporto: gli ingredienti potrebbero essere già in casa.</p>
      <div class="card">${plan.leftover.map((m) => `<div class="meal"><div class="title">${esc(m.title)}</div></div>`).join("")}</div>` : ""}
    <div class="actions">
      <button class="secondary block" id="tolist">Crea la lista della spesa</button>
      <button class="ghost" id="replan">Ripianifica la settimana</button>
    </div>`;
}

function bindWeekPlan() {
  app().querySelectorAll("[data-meal]").forEach((el) => (el.onclick = () => {
    const [date, slot] = el.dataset.meal.split("|");
    openMeal(date, slot);
  }));
  app().querySelectorAll("[data-sick]").forEach((b) => (b.onclick = () => sickDay(b.dataset.sick)));
  bindSnacks(app(), renderWeekSoft);
  document.getElementById("tolist").onclick = buildShoppingList;
  bindBalance();
  bindBudgetCard();
  pricesThenRender("settimana", S.week.plan);
  document.getElementById("replan").onclick = () => {
    if (!confirm("Ripianificare? Il menù attuale verrà sostituito.")) return;
    saveWeek({ plan: null });
    renderWeek();
  };
}

function findDay(date) {
  return S.week.plan?.days.find((d) => d.date === date);
}

// ---------- Dettaglio piatto ----------
function openMeal(date, slot) {
  const day = findDay(date);
  if (!day) return;
  const m = slot === "sick" ? day.sick?.meal : day[slot];
  if (!m) return;
  const recipe = S.recipes.find((r) => r.title === m.title);
  const weekday = !isWeekend(date);
  const today = iso(new Date());
  const actions = [];
  if (slot === "dinner") {
    if (m.takeaway) actions.push(`<button class="secondary block" data-act="undo-takeaway">Annulla: stasera si cucina</button>`);
    else actions.push(`<button class="secondary block" data-act="takeaway">🍕 Stasera pizza o asporto</button>`);
  }
  if (!m.takeaway) {
    actions.unshift(`<button class="block" data-act="cook">👩‍🍳 Cucina passo passo</button>`);
    actions.push(`<button class="secondary block" data-act="swap">Proponimi un'altra cosa</button>`);
    if (mealCostOf(m)?.perPerson) actions.push(`<button class="secondary block" data-act="cheaper">Qualcosa di più economico</button>`);
    actions.push(`<button class="secondary block" data-act="pick">Scegli tra le tue ricette</button>`);
    actions.push(`<button class="ghost" data-act="fav">${recipe?.favorite ? "★ Togli dai preferiti" : "☆ Salva tra i preferiti"}</button>`);
  }
  if (slot === "sick") actions.push(`<button class="danger" data-act="unsick">Togli il pranzo di riserva</button>`);
  openSheet(`
    <p class="muted small">${dayLabel(date)}${date === today ? " · oggi" : ""}</p>
    <h2 style="margin-top:0">${esc(m.title)}</h2>
    ${m.takeaway ? `<p>Serata libera. Il piatto previsto è stato spostato al giorno dopo.</p>` : `
      <p class="muted">${num(m.minutes)} minuti${m.tags ? ` · ${esc(N.PROTEIN_LABEL[m.tags.protein] || "")}${m.tags.verdura ? " · con verdura" : " · senza verdura"}${m.tags.integrale ? " · integrale" : ""}` : ""}</p>
      ${m.note ? `<p class="badge warn">${esc(m.note)}</p>` : ""}
      ${costLine(m)}
      ${slot === "dinner" && schoolText(date) ? `<p class="muted small">A pranzo a scuola: ${esc(schoolText(date))}</p>` : ""}
      ${date <= today ? `<div class="vote"><span class="small">Alle bimbe è piaciuto?</span>
        <button class="chip ${S.voted?.[date + slot] === "up" ? "on" : ""}" data-vote="up">👍 Sì</button>
        <button class="chip ${S.voted?.[date + slot] === "down" ? "on" : ""}" data-vote="down">👎 No</button></div>` : ""}
      <div class="row between"><h3>Ingredienti</h3>${servingsStepper(m.servings)}</div>
      <ul id="ingr">${ingredientsHtml(m.ingredients)}</ul>
      <h3>Come si fa</h3>
      <ol>${(m.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`}
    <div class="actions">${actions.join("")}
      <button class="ghost" data-close>Chiudi</button></div>`, (root) => {
    root.querySelectorAll("[data-act]").forEach((b) => (b.onclick = async () => {
      const act = b.dataset.act;
      if (act === "takeaway") await takeaway(date);
      if (act === "undo-takeaway") await undoTakeaway(date);
      if (act === "swap") return swapMeal(date, slot, weekday);
      if (act === "cheaper") return swapMeal(date, slot, weekday, { cheaper: true });
      if (act === "pick") return pickRecipe(date, slot);
      if (act === "cook") return openCook(slot === "sick" ? day.sick.meal : day[slot]);
      if (act === "fav") await toggleFavorite(m);
      if (act === "unsick") { delete day.sick; await saveWeek({ plan: S.week.plan }); }
      closeSheet();
      render();
    }));
    bindServings(root, () => (slot === "sick" ? day.sick.meal : day[slot]), (next) => {
      if (slot === "sick") day.sick.meal = next; else day[slot] = next;
      root.querySelector("#ingr").innerHTML = ingredientsHtml(next.ingredients);
      const cl = root.querySelector("#cost-line");
      if (cl) cl.outerHTML = costLine(next);
      saveServingsSoon();
    });
    root.querySelectorAll("[data-vote]").forEach((b) => (b.onclick = async () => {
      await vote(m, b.dataset.vote, date + slot);
      root.querySelectorAll("[data-vote]").forEach((x) => x.classList.toggle("on", x === b));
    }));
  });
}

// Pollice su/giù: due "no" (e più no che sì) e il piatto non torna più
async function vote(m, dir, key) {
  S.voted ||= {};
  const prev = S.voted[key];
  if (prev === dir) return;
  const r = S.recipes.find((x) => x.title === m.title);
  const votes = { up: 0, down: 0, ...(r?.data?.votes || {}) };
  if (prev) votes[prev] = Math.max(0, votes[prev] - 1);
  votes[dir]++;
  const { data, error } = await sb.from("recipes").upsert(
    { household_id: S.household.id, title: m.title, data: { ...(r?.data || m), votes }, favorite: !!r?.favorite, last_used: r?.last_used || null },
    { onConflict: "household_id,title" },
  ).select().single();
  if (error) return toast(error.message);
  S.voted[key] = dir;
  S.recipes = [data, ...S.recipes.filter((x) => x.title !== m.title)];
  toast(dir === "up" ? "Segnato: tornerà più spesso." : votes.down >= 2 && votes.down > votes.up ? "Bocciato: non lo propongo più." : "Segnato. Al secondo no non lo propongo più.");
}

async function toggleFavorite(m) {
  const r = S.recipes.find((x) => x.title === m.title);
  const favorite = !r?.favorite;
  const { data, error } = await sb.from("recipes").upsert(
    { household_id: S.household.id, title: m.title, data: { ...m, votes: r?.data?.votes }, favorite, last_used: r?.last_used || null },
    { onConflict: "household_id,title" },
  ).select().single();
  if (error) return toast(error.message);
  S.recipes = [data, ...S.recipes.filter((x) => x.title !== m.title)];
  toast(favorite ? "Salvato tra i preferiti." : "Tolto dai preferiti.");
}

// ---------- Scorri e scegli: i piatti della settimana con un sì o un no ----------
function me() { return S.session?.user?.email || "io"; }
function swipeSummaryHtml() {
  const p = settings().picks;
  const mine = p?.week === S.weekStart;
  const r = mine ? C.pickResults(p) : { yes: [], no: [] };
  const who = mine ? Object.keys(p.votes || {}).length : 0;
  const todo = mine ? C.cardsToVote(p, me()).length : 0;
  return `<div class="card swipe-card-entry">
    <b>Scegliete i piatti</b>
    <p class="muted small">${mine && r.yes.length
      ? `${r.yes.length} piatti scelti${who > 1 ? " in due" : ""}: entrano nel menù. ${todo ? `Ti mancano ${todo} piatti da guardare.` : ""}`
      : "Scorri le proposte: a destra sì, a sinistra no. Anche Elena può farlo dal suo telefono; i sì entrano nel menù, i no restano fuori."}</p>
    <button type="button" class="secondary block" id="swipe">${mine && !todo ? "Rivedi le scelte" : "👆 Scorri e scegli"}</button>
  </div>`;
}
const W = { cards: [], i: 0, votes: {}, saveTimer: null };
async function openSwipe() {
  let p = settings().picks;
  if (p?.week !== S.weekStart || !p.cards?.length) {
    S.busy = "Preparo le proposte da scorrere…";
    render();
    try {
      await loadOffers();
      const st = settings();
      const since = iso(addDays(parseIso(S.weekStart), -14));
      const favs = S.recipes.filter((r) => r.favorite && !(r.last_used && r.last_used >= since)).map((r) => C.cardOf({ ...r.data, title: r.title }, true));
      const res = await callAI({ mode: "ideas", count: 12, servings: st.adults.length + st.kids.length, ...aiContext(), weekTitles: favs.map((c) => c.title) });
      p = { week: S.weekStart, cards: C.mixCards((res.meals || []).map((m) => C.cardOf(m)), favs), votes: {} };
      await saveSettings({ picks: p });
    } catch (e) {
      S.busy = null;
      render();
      return toast(e.message, 5000);
    }
    S.busy = null;
    render();
  }
  W.cards = C.cardsToVote(p, me());
  if (!W.cards.length) W.cards = p.cards; // tutto votato: si possono rivedere
  W.i = 0;
  W.votes = { ...(p.votes?.[me()] || {}) };
  const el = swipeEl();
  el.classList.remove("hidden");
  el.getBoundingClientRect();
  el.classList.add("open");
  document.body.classList.add("cooking");
  renderSwipe();
}
function swipeEl() {
  let el = document.getElementById("swipe-view");
  if (el) return el;
  el = document.createElement("div");
  el.id = "swipe-view";
  el.className = "cook swipe hidden";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Scorri e scegli");
  document.body.appendChild(el);
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-w]");
    if (!b) return;
    if (b.dataset.w === "close") closeSwipe();
    else if (b.dataset.w === "undo") swipeUndo();
    else swipeVote(b.dataset.w === "y" ? "y" : "n");
  });
  // trascina la carta: oltre 100 px (o con uno slancio) vale come voto
  let x0 = null, t0 = 0, dx = 0;
  el.addEventListener("pointerdown", (e) => {
    const card = e.target.closest(".swipe-top");
    if (!card) return;
    card.setPointerCapture(e.pointerId);
    x0 = e.clientX; t0 = e.timeStamp; dx = 0;
    card.classList.add("dragging");
  });
  el.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    dx = e.clientX - x0;
    const card = el.querySelector(".swipe-top");
    card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    card.dataset.hint = dx > 40 ? "y" : dx < -40 ? "n" : "";
  });
  const end = (e) => {
    if (x0 === null) return;
    const v = dx / Math.max(1, e.timeStamp - t0); // px/ms
    x0 = null;
    const card = el.querySelector(".swipe-top");
    card?.classList.remove("dragging");
    if (Math.abs(dx) > 100 || Math.abs(v) > 0.6 && Math.abs(dx) > 30) swipeVote(dx > 0 ? "y" : "n");
    else if (card) { card.style.transform = ""; card.dataset.hint = ""; }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  return el;
}
function swipeCardHtml(c, top) {
  return `<article class="swipe-item ${top ? "swipe-top" : "swipe-next"}" aria-label="${esc(c.title)}">
    <div class="swipe-icon" aria-hidden="true">${T.dishIcon(c.title, c.protein)}</div>
    <h2>${esc(c.title)}</h2>
    <p class="muted">${c.minutes ? `${num(c.minutes)} minuti` : ""}${c.protein ? ` · ${esc(N.PROTEIN_LABEL[c.protein] || "")}` : ""}${c.fav ? " · ★ preferito" : ""}</p>
    ${c.ingredients?.length ? `<p class="small muted">${c.ingredients.map(esc).join(", ")}</p>` : ""}
    <span class="swipe-stamp yes" aria-hidden="true">Sì</span><span class="swipe-stamp no" aria-hidden="true">No</span>
  </article>`;
}
function renderSwipe() {
  const el = swipeEl();
  const c = W.cards[W.i], next = W.cards[W.i + 1];
  const yes = Object.values(W.votes).filter((v) => v === "y").length;
  el.innerHTML = `
    <div class="cook-top">
      <button type="button" class="ghost" data-w="close">Fine</button>
      <div class="cook-title">Scorri e scegli</div>
      <span class="muted small cook-count">${c ? `${W.i + 1} di ${W.cards.length}` : ""}</span>
    </div>
    <p class="muted small center">A destra sì, a sinistra no · ${yes} sì finora</p>
    <div class="swipe-stack">
      ${c ? `${next ? swipeCardHtml(next, false) : ""}${swipeCardHtml(c, true)}` : `<div class="swipe-done">
        <h2>Fatto!</h2><p>${yes} piatti scelti. Entrano nel menù quando tocchi <b>Genera il menù</b>.</p></div>`}
    </div>
    <div class="swipe-actions">
      ${c ? `<button type="button" class="swipe-btn no" data-w="n" aria-label="No">✕</button>
      <button type="button" class="ghost" data-w="undo" ${W.i ? "" : "disabled"}>Indietro</button>
      <button type="button" class="swipe-btn yes" data-w="y" aria-label="Sì">♥</button>`
      : `<button type="button" class="block" data-w="close">Torna alla settimana</button>`}
    </div>`;
}
function swipeVote(v) {
  const c = W.cards[W.i];
  if (!c) return;
  W.votes[c.title] = v;
  const card = swipeEl().querySelector(".swipe-top");
  if (card) {
    card.classList.add("gone");
    card.style.transform = `translateX(${v === "y" ? 120 : -120}vw) rotate(${v === "y" ? 18 : -18}deg)`;
  }
  W.i++;
  setTimeout(renderSwipe, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220);
  saveSwipeSoon();
}
function swipeUndo() {
  if (!W.i) return;
  W.i--;
  delete W.votes[W.cards[W.i].title];
  renderSwipe();
  saveSwipeSoon();
}
// Si salvano i voti di questa persona, senza toccare quelli dell'altra
function saveSwipeSoon() {
  clearTimeout(W.saveTimer);
  W.saveTimer = setTimeout(() => {
    const p = settings().picks || {};
    saveSettings({ picks: { ...p, votes: { ...(p.votes || {}), [me()]: { ...W.votes } } } });
  }, 500);
}
function closeSwipe() {
  clearTimeout(W.saveTimer);
  const p = settings().picks || {};
  if (p.week === S.weekStart) saveSettings({ picks: { ...p, votes: { ...(p.votes || {}), [me()]: { ...W.votes } } } });
  const el = swipeEl();
  el.classList.remove("open");
  document.body.classList.remove("cooking");
  setTimeout(() => { if (!el.classList.contains("open")) el.classList.add("hidden"); }, 420);
  render();
}

// ---------- Porzioni per piatto ----------
function costLine(m) {
  const c = mealCostOf(m);
  if (!c?.total) return "";
  return `<p class="muted small" id="cost-line">💶 Costo stimato <b>${esc(P.eur(c.total))}</b> · ${esc(P.eur(c.perPerson))} a persona${c.missing ? ` · ${c.missing === 1 ? "1 ingrediente" : `${c.missing} ingredienti`} senza prezzo` : ""} · dispensa base esclusa</p>`;
}
function ingredientsHtml(list) {
  return (list || []).map((i) => `<li>${esc(i.name)} <span class="muted">${esc(fmtQty(i.qty, i.unit))}</span></li>`).join("");
}
function servingsStepper(n) {
  return `<div class="stepper" role="group" aria-label="Porzioni">
    <button type="button" class="ghost" data-serv="-1" aria-label="Una porzione in meno">−</button>
    <span><b data-serv-n>${num(n)}</b> porz.</span>
    <button type="button" class="ghost" data-serv="1" aria-label="Una porzione in più">+</button></div>`;
}
// get: il piatto attuale; set: riceve il piatto con le nuove porzioni (ingredienti ricalcolati)
function bindServings(root, get, set) {
  root.querySelectorAll("[data-serv]").forEach((b) => (b.onclick = () => {
    const cur = get();
    const next = C.withServings(cur, Number(cur.servings || 1) + Number(b.dataset.serv));
    if (next.servings === Number(cur.servings)) return;
    set(next);
    b.closest(".stepper").querySelector("[data-serv-n]").textContent = next.servings;
  }));
}
// Salva poco dopo l'ultimo tocco e, se la lista viene dal menù, la ricalcola
let servTimer;
function saveServingsSoon() {
  clearTimeout(servTimer);
  servTimer = setTimeout(async () => {
    await saveWeek({ plan: S.week.plan });
    if (S.items.some((i) => i.source === "menu")) await buildShoppingList({ quiet: true });
    else if (S.tab !== "spesa") render();
  }, 700);
}

// ---------- Scegli tra le tue ricette ----------
function usableRecipes() {
  return S.recipes.filter((r) => {
    const v = r.data?.votes || {};
    const rejected = (v.down || 0) >= 2 && (v.down || 0) > (v.up || 0);
    return !rejected && (r.data?.ingredients?.length || r.data?.steps?.length);
  }).sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0));
}
function recipePickRows(list) {
  if (!list.length) return `<p class="muted small">Nessuna ricetta trovata.</p>`;
  return list.slice(0, 60).map((r) => `<button type="button" class="pick-row" data-pick="${esc(r.id)}">
    <b>${r.favorite ? "★ " : ""}${esc(r.title)}</b>
    <span class="muted small">${r.data?.minutes ? `${num(r.data.minutes)} min` : ""}${voteText(r)}</span></button>`).join("");
}
function pickRecipe(date, slot) {
  const day = findDay(date);
  const cur = slot === "sick" ? day.sick.meal : day[slot];
  const all = usableRecipes().filter((r) => r.title !== cur?.title);
  openSheet(`
    <h2 style="margin-top:0">Scegli tra le tue ricette</h2>
    <p class="muted small">${esc(dayLabel(date))} · ${slot === "dinner" ? "cena" : "pranzo"}. Le porzioni restano ${num(cur?.servings)}.</p>
    <input id="pick-q" type="search" placeholder="Cerca per nome o ingrediente" autocomplete="off" enterkeyhint="search">
    <div class="pick-list" id="pick-list">${recipePickRows(all)}</div>
    <div class="actions"><button class="ghost" data-close>Annulla</button></div>`, (root) => {
    const bindRows = () => root.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = async () => {
      const r = S.recipes.find((x) => x.id === b.dataset.pick);
      const m = C.recipeAsMeal(r, cur);
      if (slot === "sick") day.sick.meal = m; else day[slot] = m;
      await saveWeek({ plan: S.week.plan });
      await rememberRecipes({ days: [{ date, lunch: slot === "lunch" ? m : null, dinner: slot === "dinner" ? m : null }] });
      closeSheet();
      render();
      toast(`"${r.title}" nel menù. Ricordati di aggiornare la lista della spesa.`);
    }));
    root.querySelector("#pick-q").oninput = (e) => {
      root.querySelector("#pick-list").innerHTML = recipePickRows(C.searchRecipes(all, e.target.value));
      bindRows();
    };
    bindRows();
  });
}

// Da Ricette: metti una ricetta in un giorno della settimana che si sta guardando
function placeRecipe(r) {
  const days = S.week?.plan?.days;
  if (!days?.length) return toast("Prima crea il menù della settimana, poi puoi metterci le tue ricette.", 4000);
  const today = iso(new Date());
  const btn = (d, slot) => {
    const m = d[slot];
    return `<button type="button" class="pick-row" data-place="${esc(d.date)}|${slot}">
      <b>${slot === "lunch" ? "Pranzo" : "Cena"}</b><span class="muted small">${m ? `al posto di ${esc(m.title)}` : "libero"}</span></button>`;
  };
  openSheet(`
    <h2 style="margin-top:0">Metti nel menù</h2>
    <p class="muted small">${esc(r.title)}: scegli il giorno.</p>
    ${days.filter((d) => d.date >= today || S.weekStart > today).map((d) => `
      <div class="card"><div class="muted small">${esc(dayLabel(d.date))}</div>${btn(d, "lunch")}${btn(d, "dinner")}</div>`).join("")
      || `<p class="muted">Questa settimana è finita: passa alla prossima dalla Settimana.</p>`}
    <div class="actions"><button class="ghost" data-close>Annulla</button></div>`, (root) => {
    root.querySelectorAll("[data-place]").forEach((b) => (b.onclick = async () => {
      const [date, slot] = b.dataset.place.split("|");
      const day = findDay(date);
      const m = C.recipeAsMeal(r, day[slot] || { servings: settings().adults.length + settings().kids.length });
      day[slot] = m;
      await saveWeek({ plan: S.week.plan });
      await rememberRecipes({ days: [{ date, lunch: slot === "lunch" ? m : null, dinner: slot === "dinner" ? m : null }] });
      closeSheet();
      render();
      toast(`"${r.title}": ${dayLabel(date).toLowerCase()}, ${slot === "lunch" ? "pranzo" : "cena"}.`);
    }));
  });
}

// ---------- Ai fornelli: un passaggio alla volta, timer, schermo acceso ----------
const K = { meal: null, step: 0, ticked: new Set(), timers: [], wake: null, audio: null, tick: null, seq: 0 };
function cookEl() {
  let el = document.getElementById("cook-view");
  if (el) return el;
  el = document.createElement("div");
  el.id = "cook-view";
  el.className = "cook hidden";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Cucina passo passo");
  document.body.appendChild(el);
  el.addEventListener("click", onCookClick);
  // scorri a sinistra / destra per cambiare passaggio
  let x0 = null, y0 = 0;
  el.addEventListener("pointerdown", (e) => { if (e.target.closest(".cook-body")) { x0 = e.clientX; y0 = e.clientY; } });
  el.addEventListener("pointerup", (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) cookGo(dx < 0 ? 1 : -1);
  });
  return el;
}
function openCook(m) {
  if (!m) return;
  closeSheet();
  if (K.meal?.title !== m.title) { K.step = 0; K.ticked = new Set(); }
  K.meal = m;
  const el = cookEl();
  el.classList.remove("hidden");
  el.getBoundingClientRect();
  el.classList.add("open");
  document.body.classList.add("cooking");
  keepAwake(true);
  renderCook();
  startTick();
}
function closeCook() {
  const el = cookEl();
  el.classList.remove("open");
  document.body.classList.remove("cooking");
  keepAwake(false);
  setTimeout(() => { if (!el.classList.contains("open")) el.classList.add("hidden"); }, 420);
  renderPill();
}
function cookSteps() { return K.meal?.steps || []; }
function cookGo(d) {
  const n = cookSteps().length;
  const next = Math.max(0, Math.min(n, K.step + d));
  if (next === K.step) return;
  K.step = next;
  renderCook(d);
}
function timersHtml() {
  const now = Date.now();
  return K.timers.map((t) => {
    const left = (t.end - now) / 1000;
    return `<span class="chip timer ${left <= 0 ? "ring" : ""}" data-timer="${t.id}">
      <button type="button" class="t-go" data-k="goto" data-step="${t.step}">⏱ <b data-left>${left <= 0 ? "Tempo!" : C.clock(left)}</b> · passo ${t.step}</button>
      <button type="button" class="t-x" data-k="stop" data-id="${t.id}" aria-label="Ferma il timer del passo ${t.step}">×</button></span>`;
  }).join("");
}
function renderCook(dir = 0) {
  const el = cookEl();
  const m = K.meal, steps = cookSteps(), n = steps.length, p = K.step;
  const t = p > 0 ? C.stepTimer(steps[p - 1]) : null;
  const running = t && K.timers.some((x) => x.step === p);
  el.innerHTML = `
    <div class="cook-top">
      <button type="button" class="ghost" data-k="close">Chiudi</button>
      <div class="cook-title">${esc(m.title)}</div>
      <span class="muted small cook-count">${p === 0 ? "Prepara" : `${p} di ${n}`}</span>
    </div>
    <div class="cook-progress" aria-hidden="true"><span style="width:${n ? (p / n) * 100 : 100}%"></span></div>
    <div class="cook-timers" id="cook-timers">${timersHtml()}</div>
    <div class="cook-body ${dir > 0 ? "from-right" : dir < 0 ? "from-left" : ""}" aria-live="polite">
      ${p === 0 ? `
        <h2>Prepara gli ingredienti</h2>
        <p class="muted small">${num(m.servings)} porzioni${m.minutes ? ` · circa ${num(m.minutes)} minuti` : ""}. Tocca quelli che hai già sul piano.</p>
        <ul class="cook-ingr">${(m.ingredients || []).map((i, k) => `
          <li><button type="button" data-k="tick" data-i="${k}" class="${K.ticked.has(k) ? "on" : ""}" aria-pressed="${K.ticked.has(k)}">
            <span class="dot" aria-hidden="true"></span><span class="grow">${esc(i.name)}</span><span class="muted">${esc(fmtQty(i.qty, i.unit))}</span></button></li>`).join("")}</ul>
        ${n ? "" : `<p class="muted">Questa ricetta non ha passaggi scritti.</p>`}`
      : `<p class="cook-step-n">Passo ${p}</p><p class="cook-step">${esc(steps[p - 1])}</p>`}
    </div>
    <div class="cook-actions">
      ${t ? `<button type="button" class="secondary block" data-k="timer" ${running ? "disabled" : ""}>⏱ ${running ? "Timer avviato" : `Avvia timer · ${esc(t.label)}`}</button>` : ""}
      <div class="row">
        <button type="button" class="secondary grow" data-k="prev" ${p === 0 ? "disabled" : ""}>Indietro</button>
        <button type="button" class="grow" data-k="next">${p === n ? "Fatto" : p === 0 ? "Inizia" : "Avanti"}</button>
      </div>
    </div>`;
}
function onCookClick(e) {
  const b = e.target.closest("[data-k]");
  if (!b) return;
  const k = b.dataset.k;
  if (k === "close") return closeCook();
  if (k === "prev") return cookGo(-1);
  if (k === "next") {
    if (K.step >= cookSteps().length) { closeCook(); return toast("Buon appetito!"); }
    return cookGo(1);
  }
  if (k === "tick") {
    const i = Number(b.dataset.i);
    if (K.ticked.has(i)) K.ticked.delete(i); else K.ticked.add(i);
    b.classList.toggle("on");
    b.setAttribute("aria-pressed", String(K.ticked.has(i)));
    return;
  }
  if (k === "timer") {
    const t = C.stepTimer(cookSteps()[K.step - 1]);
    if (!t) return;
    unlockAudio();
    K.timers.push({ id: ++K.seq, step: K.step, end: Date.now() + t.seconds * 1000, text: cookSteps()[K.step - 1] });
    renderCook();
    return startTick();
  }
  if (k === "goto") { K.step = Number(b.dataset.step); return renderCook(); }
  if (k === "stop") {
    K.timers = K.timers.filter((t) => t.id !== Number(b.dataset.id));
    renderCook();
    return renderPill();
  }
}
// Un solo orologio per tutti i timer: aggiorna i numeri, suona alla fine
function startTick() {
  if (K.tick) return;
  K.tick = setInterval(() => {
    const now = Date.now();
    for (const t of K.timers) {
      if (!t.rang && t.end <= now) { t.rang = true; ring(t); }
    }
    const box = document.getElementById("cook-timers");
    if (box && document.body.classList.contains("cooking")) {
      if (box.children.length !== K.timers.length) box.innerHTML = timersHtml();
      K.timers.forEach((t, i) => {
        const chip = box.children[i];
        const left = (t.end - now) / 1000;
        chip.querySelector("[data-left]").textContent = left <= 0 ? "Tempo!" : C.clock(left);
        chip.classList.toggle("ring", left <= 0);
      });
    }
    renderPill();
    if (!K.timers.length && !document.body.classList.contains("cooking")) { clearInterval(K.tick); K.tick = null; }
  }, 250);
}
function unlockAudio() {
  try {
    K.audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (K.audio.state === "suspended") K.audio.resume();
  } catch { /* nessun suono: resta l'avviso a schermo */ }
}
function ring(t) {
  try {
    const a = K.audio;
    if (a) {
      for (let i = 0; i < 3; i++) {
        const o = a.createOscillator(), g = a.createGain();
        o.frequency.value = 880;
        const at = a.currentTime + i * 0.45;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        o.connect(g).connect(a.destination);
        o.start(at); o.stop(at + 0.32);
      }
    }
  } catch { /* niente */ }
  navigator.vibrate?.([300, 120, 300]);
  toast(`⏱ Tempo! Passo ${t.step}: ${t.text.slice(0, 60)}${t.text.length > 60 ? "…" : ""}`, 6000);
}
// Fuori dalla cucina, i timer accesi restano in una pillola sopra la barra
function renderPill() {
  let pill = document.getElementById("cook-pill");
  const show = K.timers.length && !document.body.classList.contains("cooking");
  if (!show) { pill?.remove(); return; }
  if (!pill) {
    pill = document.createElement("button");
    pill.id = "cook-pill";
    pill.type = "button";
    pill.className = "cook-pill";
    pill.onclick = () => openCook(K.meal);
    document.body.appendChild(pill);
  }
  const t = [...K.timers].sort((a, b) => a.end - b.end)[0];
  const left = (t.end - Date.now()) / 1000;
  pill.classList.toggle("ring", left <= 0);
  pill.textContent = `⏱ ${left <= 0 ? "Tempo!" : C.clock(left)} · torna ai fornelli`;
}
// Schermo sempre acceso mentre si cucina (dove il telefono lo permette)
async function keepAwake(on) {
  try {
    if (on && !K.wake && navigator.wakeLock) {
      K.wake = await navigator.wakeLock.request("screen");
      K.wake.addEventListener("release", () => { K.wake = null; });
    } else if (!on && K.wake) {
      await K.wake.release();
      K.wake = null;
    }
  } catch { K.wake = null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && document.body.classList.contains("cooking")) keepAwake(true);
});
document.addEventListener("keydown", (e) => {
  if (!document.body.classList.contains("cooking")) return;
  if (e.key === "ArrowRight") cookGo(1);
  if (e.key === "ArrowLeft") cookGo(-1);
  if (e.key === "Escape") closeCook();
});

// Chiede all'AI un piatto al posto di "cur" (non salva niente)
async function swapCall(date, slot, cur, hint = "") {
  const weekTitles = S.week.plan.days.flatMap((d) => [d.lunch?.title, d.dinner?.title]).filter(Boolean);
  const res = await callAI({
    mode: "swap", slot: slot === "dinner" ? "dinner" : "lunch", date, servings: cur.servings,
    current: cur.title, protein: cur.tags?.protein, school: slot === "dinner" ? schoolText(date) : "",
    weekTitles, quick: !isWeekend(date), ...aiContext(), ...(hint ? { hint } : {}),
  });
  const m = res.meals?.[0];
  if (!m) throw new Error("Nessuna proposta, riprova.");
  return m;
}
async function swapMeal(date, slot, weekday, { cheaper = false } = {}) {
  const day = findDay(date);
  const cur = slot === "sick" ? day.sick.meal : day[slot];
  openSheet(`<div class="loading-box"><span class="spinner"></span><p>${cheaper ? "Cerco qualcosa di più economico…" : "Cerco un'alternativa…"}</p></div>`);
  try {
    const c = cheaper ? mealCostOf(cur) : null;
    const m = await swapCall(date, slot, cur, c?.perPerson ? `Più economico: al massimo ${P.eur(P.round2(c.perPerson * 0.7))} a persona (ora circa ${P.eur(c.perPerson)}).` : "");
    if (slot === "sick") day.sick.meal = m; else day[slot] = m;
    await saveWeek({ plan: S.week.plan });
    await rememberRecipes({ days: [{ date, lunch: slot === "lunch" ? m : null, dinner: slot === "dinner" ? m : null }] });
    closeSheet();
    render();
    toast("Piatto cambiato. Ricordati di aggiornare la lista della spesa.", 3000);
    ensurePrices(S.week.plan).then(() => {
      if (!S.busy && !document.querySelector(".sheet.open")) render();
      const after = mealCostOf(m);
      if (cheaper && after && !after.missing && c?.perPerson) toast(`Nuovo piatto: circa ${P.eur(after.perPerson)} a persona invece di ${P.eur(c.perPerson)}. Ricordati di aggiornare la lista.`, 4500);
    });
  } catch (e) {
    closeSheet();
    toast(e.message, 5000);
  }
}

// ---------- Fase 4: asporto e pranzo di riserva ----------
async function takeaway(date) {
  const days = S.week.plan.days;
  const idx = days.findIndex((d) => d.date === date);
  // Le cene da qui in avanti scalano di un giorno; l'ultima finisce tra i piatti rimasti
  let carry = days[idx].dinner;
  days[idx].dinner = { takeaway: true, title: "Pizza o asporto" };
  for (let i = idx + 1; i < days.length && carry; i++) {
    if (days[i].dinner?.takeaway) continue;
    const next = days[i].dinner;
    days[i].dinner = carry;
    carry = next;
  }
  if (carry && !carry.takeaway) {
    S.week.plan.leftover = [...(S.week.plan.leftover || []), carry];
  }
  await saveWeek({ plan: S.week.plan });
  toast(carry ? `"${carry.title}" va tra i piatti rimasti.` : "Cene spostate di un giorno.");
}

async function undoTakeaway(date) {
  const days = S.week.plan.days;
  const idx = days.findIndex((d) => d.date === date);
  const slots = [];
  for (let i = idx; i < days.length; i++) if (i === idx || !days[i].dinner?.takeaway) slots.push(i);
  // Riporta indietro di un giorno le cene successive
  for (let k = 0; k < slots.length - 1; k++) days[slots[k]].dinner = days[slots[k + 1]].dinner;
  const back = (S.week.plan.leftover || []).pop();
  days[slots[slots.length - 1]].dinner = back || { takeaway: true, title: "Da decidere" };
  await saveWeek({ plan: S.week.plan });
}

async function ensureReserve() {
  const st = settings();
  if (st.reserve?.length) return st.reserve;
  const res = await callAI({ mode: "reserve", ...aiContext() });
  const reserve = res.meals || [];
  await saveSettings({ reserve });
  return reserve;
}

async function sickDay(date) {
  openSheet(`<div class="loading-box"><span class="spinner"></span><p>Preparo i pranzi di riserva…</p></div>`);
  try {
    const reserve = await ensureReserve();
    openSheet(`
      <h2 style="margin-top:0">Bimba a casa · ${dayLabel(date)}</h2>
      <p class="muted small">Pranzi veloci con quello che tenete sempre in dispensa.</p>
      ${reserve.map((m, i) => `<div class="card tap" data-pick="${i}"><h3>${esc(m.title)}</h3>
        <div class="muted small">${num(m.minutes)} min · ${(m.ingredients || []).map((x) => esc(x.name)).join(", ")}</div></div>`).join("")}
      <div class="actions"><button class="ghost" data-close>Annulla</button></div>`, (root) => {
      root.querySelectorAll("[data-pick]").forEach((el) => (el.onclick = async () => {
        const m = reserve[+el.dataset.pick];
        const day = findDay(date);
        day.sick = { meal: m };
        await saveWeek({ plan: S.week.plan });
        closeSheet();
        render();
        toast("Pranzo di riserva aggiunto. Se finisce una scorta, segnala in Spesa.");
      }));
    });
  } catch (e) {
    closeSheet();
    toast(e.message, 5000);
  }
}

// ---------- Schermata Oggi ----------
function renderToday() {
  const today = iso(new Date());
  const cur = mondayOf(new Date());
  if (S.weekStart !== cur) {
    S.weekStart = cur;
    loadWeek().then(render);
    return;
  }
  const plan = S.week.plan;
  const day = plan?.days.find((d) => d.date === today);
  const tomorrow = iso(addDays(new Date(), 1));
  const tDay = plan?.days.find((d) => d.date === tomorrow);
  if (!plan || !day) {
    app().innerHTML = `<div class="card"><h3>Nessun menù per questa settimana</h3>
      <p class="muted">Pianifica la settimana: ci vogliono 2 minuti.</p>
      <button class="block" id="go">Pianifica ora</button></div>`;
    document.getElementById("go").onclick = () => { S.tab = "settimana"; render(); };
    return;
  }
  const tAtt = tDay && !isWeekend(tomorrow) ? attendanceFor(tomorrow) : null;
  const porta = tAtt ? settings().adults.filter((_, i) => tAtt.lunch[i] === "porta") : [];
  app().innerHTML = `
    ${dayCardHtml(day)}
    <div class="actions">
      ${day.dinner?.takeaway ? "" : `<button class="secondary block" id="tk">🍕 Stasera pizza o asporto</button>`}
      ${!isWeekend(today) && !day.sick ? `<button class="secondary block" id="sick">🤒 Bimba a casa oggi</button>` : ""}
    </div>
    ${tDay ? `<h2>Domani</h2>
      ${porta.length ? `<div class="card"><b>Pranzo da portare per ${esc(porta.join(", "))}</b>
        <p class="muted small">Preparalo stasera insieme alla cena.</p></div>` : ""}
      ${dayCardHtml(tDay)}` : ""}`;
  app().querySelectorAll("[data-meal]").forEach((el) => (el.onclick = () => {
    const [date, slot] = el.dataset.meal.split("|");
    openMeal(date, slot);
  }));
  bindSnacks(app(), render);
  document.getElementById("tk")?.addEventListener("click", async () => { await takeaway(today); render(); });
  document.getElementById("sick")?.addEventListener("click", () => sickDay(today));
}

// ---------- Tabellone della settimana ----------
// Griglia giorni × Pranzo / Cena / Merenda, da guardare d'un colpo o stampare per il frigo.
function viewSwitch() {
  const b = (id, label) => `<button data-view="${id}" class="${S.weekView === id ? "on" : ""}" aria-pressed="${S.weekView === id}">${label}</button>`;
  return `<div class="seg view-switch no-print">${b("elenco", "Elenco")}${b("tabellone", "Tabellone")}</div>`;
}
function bindViewSwitch() {
  app().querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => {
    if (S.weekView === b.dataset.view) return;
    S.weekView = b.dataset.view;
    localStorage.setItem("vistaSettimana", S.weekView);
    renderWeekSoft();
    window.scrollTo({ top: 0 });
  }));
}

function weekSnacks() {
  return T.planSnacks(S.weekStart, S.week.plan);
}
function snackOf(date) {
  return weekSnacks().find((s) => s.date === date);
}
// Tocco sulla merenda: passa alla successiva e la salva nel piano (niente tabelle nuove)
function bindSnacks(root, after) {
  root.querySelectorAll("[data-snack]").forEach((el) => (el.onclick = () => {
    const plan = S.week.plan;
    const date = el.dataset.snack;
    plan.snacks = { ...(plan.snacks || {}), [date]: T.nextSnack(snackOf(date).id) };
    saveWeek({ plan });
    after();
  }));
}
function snackRow(date) {
  const s = snackOf(date);
  if (!s) return "";
  return `<button class="meal snack" data-snack="${esc(date)}" aria-label="Merenda: ${esc(s.text)}. Tocca per cambiarla">
    <div class="label">Merenda · tocca per cambiare</div>
    <div class="title">${esc(s.text)}</div></button>`;
}

// Il disegno del tabellone sta in tabellone.js: lo usa anche la pagina di stampa di Mark
function boardHtml() {
  return T.boardHtml({
    weekStart: S.weekStart,
    plan: S.week.plan,
    attendance: S.week.attendance || {},
    items: S.items,
    settings: settings(),
    today: iso(new Date()),
  });
}

function bindBoard() {
  app().querySelectorAll("[data-meal]").forEach((el) => (el.onclick = () => {
    const [date, slot] = el.dataset.meal.split("|");
    openMeal(date, slot);
  }));
  bindSnacks(app(), renderWeekSoft);
  app().querySelectorAll("[data-bcheck]").forEach((c) => (c.onchange = async () => {
    const it = S.items.find((i) => i.id === c.dataset.bcheck);
    if (!it) return;
    it.checked = c.checked;
    c.closest("li").classList.toggle("done", c.checked);
    const { error } = await sb.from("shopping_items").update({ checked: c.checked }).eq("id", it.id);
    if (error) toast("Non salvato: controlla la connessione.");
  }));
  document.getElementById("b-makelist")?.addEventListener("click", buildShoppingList);
  document.getElementById("b-allist")?.addEventListener("click", () => { S.tab = "spesa"; render(); });
  document.getElementById("b-print").onclick = () => window.print();
}

// ---------- Fase 3: lista della spesa ----------
async function buildShoppingList({ quiet = false } = {}) {
  const plan = S.week.plan;
  const st = settings();
  const acc = new Map();
  for (const d of plan.days) {
    for (const m of [d.lunch, d.dinner]) {
      if (!m || m.takeaway) continue;
      for (const ing of m.ingredients || []) {
        if (inPantry(ing.name, st.pantry)) continue;
        const key = `${norm(ing.name)}|${ing.unit}`;
        const cur = acc.get(key) || { name: ing.name, unit: ing.unit, qty: 0, aisle: ing.aisle };
        cur.qty += ing.unit === "q.b." ? 0 : Number(ing.qty) || 0;
        acc.set(key, cur);
      }
    }
  }
  // Unisce le stesse voci con unità diverse in un'unica riga
  const byName = new Map();
  for (const v of acc.values()) {
    const k = norm(v.name);
    const prev = byName.get(k);
    const q = fmtQty(v.qty, v.unit);
    if (prev) prev.qty = [prev.qty, q].filter(Boolean).join(" + ");
    else byName.set(k, { name: v.name, qty: q, aisle: v.aisle });
  }
  const checkedNames = new Set(S.items.filter((i) => i.checked && i.source === "menu").map((i) => norm(i.name)));
  const old = S.items.filter((i) => i.source === "menu").map((i) => i.id);
  if (old.length) await sb.from("shopping_items").delete().in("id", old);
  // Frutta di stagione: 2-3 porzioni al giorno a testa (CREA), anche se non è in nessuna ricetta
  const fruit = N.fruitPlan(parseIso(S.weekStart).getMonth() + 1, st.adults.length, st.kids.length);
  for (const f of fruit.items) {
    if (byName.has(norm(f.name))) continue;
    byName.set(norm(f.name), { name: f.name, qty: `${f.portions} porzioni`, aisle: "Frutta e verdura" });
  }
  const rows = [...byName.values()].map((v) => ({
    household_id: S.household.id, name: v.name, qty: v.qty, aisle: v.aisle, source: "menu",
    checked: checkedNames.has(norm(v.name)),
  }));
  const { data, error } = rows.length ? await sb.from("shopping_items").insert(rows).select() : { data: [] };
  if (error) return toast(error.message);
  S.items = [...S.items.filter((i) => i.source !== "menu"), ...data];
  if (settings().listWeek !== S.weekStart) await patchSettings({ listWeek: S.weekStart }).catch(() => {});
  LW.start = null;
  if (!quiet) S.tab = "spesa";
  render();
  toast(quiet ? "Porzioni salvate: lista della spesa ricalcolata." : `Lista pronta: ${rows.length} voci, frutta di stagione compresa (circa ${fruit.kg} kg).`, quiet ? 2600 : 4000);
}

// Sopra la lista: i pasti della settimana con le porzioni, cambiabili con un tocco
function listMeals() {
  const today = iso(new Date());
  const days = (S.week?.plan?.days || []).filter((d) => d.date >= today);
  const out = [];
  for (const d of days) for (const slot of ["lunch", "dinner"]) {
    const m = d[slot];
    if (m && !m.takeaway) out.push({ d, slot, m });
  }
  return out;
}
function listMealsHtml() {
  const meals = listMeals();
  if (!meals.length || !S.items.some((i) => i.source === "menu")) return "";
  return `<details class="card" id="list-meals" ${S.mealsOpen ? "open" : ""}>
    <summary><b>I pasti di questa lista</b> <span class="muted small">${meals.length === 1 ? "1 pasto" : `${meals.length} pasti`}</span></summary>
    <p class="muted small">Ospiti o qualcuno fuori? Cambia le porzioni: la lista si ricalcola.</p>
    ${meals.map(({ d, slot, m }) => `<div class="row between list-meal" data-lm="${esc(d.date)}|${slot}">
      <div class="grow"><div class="muted small">${esc(dayLabel(d.date))} · ${slot === "lunch" ? "pranzo" : "cena"}</div><div>${esc(m.title)}</div></div>
      ${servingsStepper(m.servings)}</div>`).join("")}
  </details>`;
}
function bindListMeals() {
  const box = document.getElementById("list-meals");
  if (!box) return;
  box.ontoggle = (e) => { S.mealsOpen = e.target.open; };
  box.querySelectorAll("[data-lm]").forEach((row) => {
    const [date, slot] = row.dataset.lm.split("|");
    const day = findDay(date);
    bindServings(row, () => day[slot], (next) => { day[slot] = next; saveServingsSoon(); });
  });
}

function offersCardHtml(offers) {
  const st = settings();
  if (!st.store) return "";
  const name = STORES[st.store] || st.store;
  const c = offersCache();
  const food = offers.map((o, i) => ({ o, i })).filter(({ o }) => O.offersForAI([o]).length).slice(0, 40);
  return `<details class="card" id="offers" ${S.offersOpen ? "open" : ""}>
    <summary><b>Offerte ${esc(name)}</b> <span class="muted small">${offers.length ? `${food.length} da cucinare` : "le leggo…"}</span></summary>
    ${offers.length ? `<p class="muted small">Le più scontate prima. Tocca + per metterle in lista. Il menù nuovo le usa quando ci stanno bene.</p>
      ${food.map(({ o, i }) => `<div class="row between offer-row">
        <div class="grow"><div>${esc(o.name)} <span class="muted small">${esc(o.size || "")}</span></div>
          <div class="small"><b>${esc(O.priceText({ price: o.price }))}</b>${o.fullPrice ? ` <s class="muted">${esc(O.priceText({ price: o.fullPrice }))}</s>` : ""}${o.until ? ` <span class="muted">· fino al ${esc(o.until.slice(0, 5))}</span>` : ""}</div></div>
        <button type="button" class="ghost" data-offer="${i}" aria-label="Metti in lista ${esc(o.name)}">＋</button></div>`).join("")}
      <p class="muted small">Prezzi dal sito ${esc(name)}${c?.read_at ? `, letti il ${esc(new Date(c.read_at).toLocaleDateString("it-IT"))}` : ""}: possono cambiare da negozio a negozio.</p>
      <button type="button" class="ghost" id="offers-refresh">Aggiorna le offerte</button>` : ""}
  </details>`;
}

async function addItem(name, aisle, source, qty = null) {
  if (S.items.some((i) => !i.checked && norm(i.name) === norm(name))) return toast(`"${name}" è già in lista.`);
  const { data, error } = await sb.from("shopping_items")
    .insert({ household_id: S.household.id, name, aisle, source, qty }).select().single();
  if (error) return toast(error.message);
  if (!S.items.some((i) => i.id === data.id)) S.items.push(data);
  render();
}

// In cima alla Spesa: totale stimato, barra del budget, da dove vengono i prezzi
function totalCardHtml(w, st) {
  const b = w.budget;
  const store = st.store ? STORES[st.store] || st.store : "";
  const n = S.items.filter((i) => i.source === "menu").length;
  return `<div class="card total-card">
    <div class="row between"><span class="muted">Totale stimato</span>
      <span><b class="big">${esc(P.eur(w.total))}</b>${b ? ` <span class="muted">/ ${esc(P.eur(b.budget, { cents: false }))}</span>` : ""}</span></div>
    ${b ? `<div class="bar ${b.over ? "over" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${b.budget}" aria-valuenow="${w.total}"><span style="width:${(b.pct * 100).toFixed(1)}%"></span></div>
      <div class="${b.over ? "warn-text" : "ok-text"} small"><b>${b.over ? `${esc(P.eur(-b.left))} sopra il budget` : w.unpriced ? `circa ${esc(P.eur(b.left))} sotto il budget, senza le voci non prezzate` : `${esc(P.eur(b.left))} sotto il budget 🎉`}</b></div>` :
      `<div class="muted small"><a href="#" data-goto="impostazioni">Metti un budget settimanale</a> e il menù ci sta dentro.</div>`}
    <p class="muted small">${n} voci${w.unpriced ? `, ${w.unpriced} senza prezzo` : ""}. Prezzi stimati${store ? ` per ${esc(store)}` : ""}, 🏷️ = offerta della settimana: tocca un prezzo per correggerlo. "Ce l'ho già" lo toglie dal totale.</p>
  </div>`;
}

function renderShopping() {
  const st = settings();
  const groups = AISLES.map((a) => ({ a, items: S.items.filter((i) => (AISLES.includes(i.aisle) ? i.aisle : "Altro") === a) }))
    .filter((g) => g.items.length);
  const todo = S.items.filter((i) => !i.checked).length;
  const offers = currentOffers();
  if (st.store && !offers.length) loadOffers().then((o) => { if (o.length && S.tab === "spesa") render(); });
  const badge = (name) => {
    const o = offers.length ? O.matchOffer(name, offers) : null;
    return o ? ` <span class="offer" title="${esc(`${o.name} ${o.size}: ${O.priceText(o)}`)}">🏷️ ${esc(O.priceText({ price: o.price }))}</span>` : "";
  };
  const lplan = S.items.some((i) => i.source === "menu") ? listPlan() : null;
  const hasMenu = !!lplan;
  const w = hasMenu ? weekCost(lplan) : null;
  const have = new Set(lplan?.have || []);
  // unità di prezzo di ogni voce (kg, l o pz), dagli ingredienti del menù
  const perOf = new Map();
  if (hasMenu) for (const m of costMeals(lplan)) for (const ing of m.ingredients) {
    const b = P.baseOf(ing.qty, ing.unit);
    if (b && !perOf.has(P.fold(ing.name))) perOf.set(P.fold(ing.name), b.per);
  }
  if (hasMenu) pricesThenRender("spesa", lplan);
  app().innerHTML = `
    <form id="add" class="row">
      <input name="name" class="grow" placeholder="Aggiungi qualcosa…" autocomplete="off">
      <button type="submit">+</button>
    </form>
    ${w?.priced ? totalCardHtml(w, st) : ""}
    ${listMealsHtml()}
    <h2>Lista ${todo ? `<span class="badge">${todo} da prendere</span>` : ""}</h2>
    ${groups.length ? groups.map((g) => `
      <div class="card"><div class="muted small">${esc(g.a)}</div>
        ${g.items.sort((x, y) => x.checked - y.checked || x.name.localeCompare(y.name)).map((i) => {
          const k = P.fold(i.name), own = have.has(k) && i.source === "menu";
          const cost = i.source === "menu" ? w?.per.get(k) : undefined, per = perOf.get(k);
          return `<div class="list-item ${i.checked ? "done" : ""} ${own ? "have" : ""}">
            <label class="grow row">
              <input type="checkbox" data-check="${i.id}" ${i.checked ? "checked" : ""}>
              <span class="grow"><span class="name">${esc(i.name)}${i.checked || own ? "" : badge(i.name)}</span>
                <span class="qty">${esc(i.qty || "")}</span></span>
            </label>
            ${cost !== undefined && per ? `<button type="button" class="price ${cost === null ? "none" : ""}" data-price="${esc(i.name)}|${per}" aria-label="Correggi il prezzo di ${esc(i.name)}">${cost === null ? "€ ?" : esc(P.eur(cost))}</button>` : ""}
            ${i.source === "menu" && !i.checked ? `<button type="button" class="have-btn ${own ? "on" : ""}" data-have="${esc(i.name)}" aria-pressed="${own}">${own ? "Ce l'ho ✓" : "Ce l'ho già"}</button>` : ""}
          </div>`;
        }).join("")}
      </div>`).join("") : `<div class="card muted">La lista è vuota. Dalla Settimana tocca "Crea la lista della spesa".</div>`}
    ${S.items.some((i) => i.checked) ? `<div class="actions"><button class="secondary block" id="clear">Togli le voci spuntate</button></div>` : ""}
    ${offersCardHtml(offers)}
    <details class="card" ${S.lowOpen ? "open" : ""} id="low">
      <summary><b>Sta finendo qualcosa?</b> <span class="muted small">Colazione e dispensa</span></summary>
      <p class="muted small">Tocca cosa manca a casa: entra in lista.</p>
      <div class="chips">
        ${st.breakfast.map((b) => `<button class="chip" data-low="${esc(b)}|Colazione">☕ ${esc(b)}</button>`).join("")}
        ${st.pantry.map((p) => `<button class="chip" data-low="${esc(p)}|Altro">${esc(p)}</button>`).join("")}
      </div>
    </details>`;

  document.getElementById("low").ontoggle = (e) => { S.lowOpen = e.target.open; };
  bindListMeals();
  app().querySelectorAll("[data-have]").forEach((b) => (b.onclick = () => toggleHave(b.dataset.have)));
  app().querySelectorAll("[data-price]").forEach((b) => (b.onclick = () => {
    const [name, per] = b.dataset.price.split("|");
    fixPrice(name, per);
  }));
  bindBudgetCard();
  app().querySelectorAll("[data-offer]").forEach((b) => (b.onclick = () => {
    const o = offers[Number(b.dataset.offer)];
    addItem(o.name, "Altro", "offerta", o.size || null);
  }));
  document.getElementById("offers-refresh")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    await loadOffers(true);
    render();
  });
  document.getElementById("add").onsubmit = (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) return;
    e.target.reset();
    addItem(name, "Altro", "manuale");
  };
  app().querySelectorAll("[data-low]").forEach((b) => (b.onclick = () => {
    const [name, aisle] = b.dataset.low.split("|");
    addItem(name, aisle, aisle === "Colazione" ? "colazione" : "dispensa");
  }));
  app().querySelectorAll("[data-check]").forEach((c) => (c.onchange = async () => {
    const it = S.items.find((i) => i.id === c.dataset.check);
    it.checked = c.checked;
    render();
    const { error } = await sb.from("shopping_items").update({ checked: c.checked }).eq("id", it.id);
    if (error) toast("Non salvato: controlla la connessione.");
  }));
  document.getElementById("clear")?.addEventListener("click", async () => {
    const ids = S.items.filter((i) => i.checked).map((i) => i.id);
    await sb.from("shopping_items").delete().in("id", ids);
    S.items = S.items.filter((i) => !ids.includes(i.id));
    render();
  });
}

// ---------- Ricette ----------
function voteText(r) {
  const v = r.data?.votes;
  if (!v || (!v.up && !v.down)) return "";
  return ` · 👍 ${v.up || 0} 👎 ${v.down || 0}`;
}

// Ricetta da un sito (o testo incollato): la funzione la adatta alla famiglia e finisce tra i preferiti
function openImport(prefill = "") {
  openSheet(`
    <h2 style="margin-top:0">Aggiungi una ricetta</h2>
    <p class="muted small">Incolla il link di un sito di ricette, oppure il testo (da Instagram copia la descrizione). La adatto alle vostre porzioni e la metto tra i preferiti.</p>
    <form id="imp">
      <label>Link</label>
      <div class="row"><input name="url" class="grow" type="url" inputmode="url" placeholder="https://…" autocomplete="off" value="${esc(prefill)}">
        ${navigator.clipboard?.readText ? `<button type="button" class="secondary" id="paste">Incolla</button>` : ""}</div>
      <label>Oppure il testo</label>
      <textarea name="text" placeholder="Ingredienti e procedimento…"></textarea>
      <div class="actions"><button class="block" type="submit">Aggiungi</button>
        <button class="ghost" type="button" data-close>Annulla</button></div>
    </form>`, (root) => {
    root.querySelector("#paste")?.addEventListener("click", async () => {
      try {
        const t = (await navigator.clipboard.readText()).trim();
        const url = t.match(/https?:\/\/\S+/)?.[0];
        if (url) root.querySelector("[name=url]").value = url;
        else if (t) root.querySelector("[name=text]").value = t;
        else toast("Negli appunti non c'è niente.");
      } catch { toast("Non posso leggere gli appunti: tieni premuto nel campo e scegli Incolla."); }
    });
    root.querySelector("#imp").onsubmit = async (e) => {
      e.preventDefault();
      const url = e.target.url.value.trim(), text = e.target.text.value.trim();
      if (!url && !text) return toast("Incolla un link o un testo.");
      openSheet(`<div class="loading-box"><span class="spinner"></span><p>Leggo la ricetta…</p></div>`);
      try {
        const res = await callAI({ mode: "import", url: url || undefined, text: text || undefined, ...aiContext() });
        const m = res.meals?.[0];
        if (!m) throw new Error("Non ho trovato una ricetta.");
        const { data, error } = await sb.from("recipes").upsert(
          { household_id: S.household.id, title: m.title, data: { ...m, source: url || "testo" }, favorite: true },
          { onConflict: "household_id,title" },
        ).select().single();
        if (error) throw error;
        S.recipes = [data, ...S.recipes.filter((x) => x.title !== m.title)];
        closeSheet();
        render();
        toast(`"${m.title}" aggiunta ai preferiti.`);
      } catch (err) {
        closeSheet();
        toast(err.message, 5000);
      }
    };
  });
}

function renderRecipes() {
  const q = S.recipeQuery || "";
  const books = C.allBooks(S.recipes);
  if (S.book && !books.includes(S.book)) S.book = null;
  const inBook = (list) => (S.book ? list.filter((r) => r.data?.books?.includes(S.book)) : list);
  const found = inBook(C.searchRecipes(S.recipes, q));
  const fav = found.filter((r) => r.favorite);
  const others = found.filter((r) => !r.favorite).slice(0, q ? 60 : 40);
  const row = (r) => `<div class="card tap" data-recipe="${esc(r.id)}">
    <div class="row between"><b class="grow">${esc(r.title)}</b>${r.favorite ? "★" : ""}</div>
    <div class="muted small">${r.data?.minutes ? `${num(r.data.minutes)} min · ` : ""}${r.last_used ? `ultima volta ${esc(r.last_used.split("-").reverse().join("/"))}` : ""}${voteText(r)}</div></div>`;
  app().innerHTML = `
    <div class="actions"><button class="secondary block" id="import">＋ Aggiungi una ricetta da un link o da un testo</button></div>
    <input id="rq" type="search" placeholder="Cerca per nome o ingrediente" value="${esc(q)}" autocomplete="off" enterkeyhint="search" style="margin-top:12px">
    ${books.length ? `<div class="chips books" role="group" aria-label="Ricettari">
      <button type="button" class="chip ${S.book ? "" : "on"}" data-book="">Tutte</button>
      ${books.map((b) => `<button type="button" class="chip ${S.book === b ? "on" : ""}" data-book="${esc(b)}">📒 ${esc(b)}</button>`).join("")}</div>` : ""}
    <div id="rlist">${recipeListHtml(fav, others, q, row)}</div>`;
  const bindList = () => app().querySelectorAll("[data-recipe]").forEach((el) => (el.onclick = () => openRecipe(S.recipes.find((x) => x.id === el.dataset.recipe))));
  document.getElementById("rq").oninput = (e) => {
    S.recipeQuery = e.target.value;
    const f = inBook(C.searchRecipes(S.recipes, S.recipeQuery));
    document.getElementById("rlist").innerHTML = recipeListHtml(f.filter((r) => r.favorite), f.filter((r) => !r.favorite).slice(0, 60), S.recipeQuery, row);
    bindList();
  };
  document.getElementById("import").onclick = () => openImport();
  app().querySelectorAll("[data-book]").forEach((b) => (b.onclick = () => { S.book = b.dataset.book || null; renderRecipes(); }));
  bindList();
}

function recipeListHtml(fav, others, q, row) {
  if (q && !fav.length && !others.length) return `<p class="muted small">Nessuna ricetta con "${esc(q)}".</p>`;
  return `
    <h2>Preferiti</h2>
    ${fav.length ? fav.map(row).join("") : `<p class="muted small">Ancora nessuno. Apri un piatto del menù e tocca "Salva tra i preferiti": l'app lo riproporrà più spesso.</p>`}
    <h2>Fatti di recente</h2>
    ${others.length ? others.map(row).join("") : `<p class="muted small">Qui compaiono i piatti dei menù generati.</p>`}`;
}

function booksChips(r) {
  const all = [...new Set([...C.allBooks(S.recipes), ...(r.data?.books || [])])];
  if (!all.length) return `<span class="muted small">Nessun ricettario ancora: creane uno qui sotto.</span>`;
  return all.map((b) => `<button type="button" class="chip ${r.data?.books?.includes(b) ? "on" : ""}" data-rbook="${esc(b)}" aria-pressed="${!!r.data?.books?.includes(b)}">📒 ${esc(b)}</button>`).join("");
}
async function setBooks(r, books) {
  const { data, error } = await sb.from("recipes").upsert(
    { household_id: S.household.id, title: r.title, data: { ...(r.data || {}), books }, favorite: !!r.favorite, last_used: r.last_used || null },
    { onConflict: "household_id,title" },
  ).select().single();
  if (error) { toast(error.message); return r; }
  S.recipes = S.recipes.map((x) => (x.title === r.title ? data : x));
  if (S.tab === "ricette") renderRecipes(); // i ricettari nuovi compaiono tra i filtri
  return data;
}

function openRecipe(r) {
    const m = r.data || {};
    openSheet(`
      <h2 style="margin-top:0">${esc(r.title)}</h2>
      ${m.minutes ? `<p class="muted">${num(m.minutes)} minuti · ${num(m.servings)} porzioni</p>` : ""}
      <h3>Ingredienti</h3><ul>${(m.ingredients || []).map((i) => `<li>${esc(i.name)} <span class="muted">${esc(fmtQty(i.qty, i.unit))}</span></li>`).join("")}</ul>
      <h3>Come si fa</h3><ol>${(m.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      <h3>Ricettari</h3>
      <div class="chips" id="rbooks">${booksChips(r)}</div>
      <form id="newbook" class="row" style="margin-top:8px">
        <input name="b" class="grow" placeholder="Nuovo ricettario (es. Veloci, Natale)" autocomplete="off" maxlength="40">
        <button type="submit" class="secondary">Aggiungi</button></form>
      <div class="actions">
      ${m.steps?.length ? `<button class="block" id="cook-btn">👩‍🍳 Cucina passo passo</button>` : ""}
      <button class="secondary block" id="place">Metti nel menù</button>
      <button class="secondary block" id="fav">${r.favorite ? "Togli dai preferiti" : "Salva tra i preferiti"}</button>
      <button class="ghost" data-close>Chiudi</button></div>`, (root) => {
      root.querySelector("#fav").onclick = async () => {
        await toggleFavorite({ ...m, title: r.title });
        closeSheet();
        render();
      };
      root.querySelector("#place").onclick = () => placeRecipe(r);
      const bindBooks = () => root.querySelectorAll("[data-rbook]").forEach((b) => (b.onclick = async () => {
        r = await setBooks(r, C.toggleBook(r.data?.books, b.dataset.rbook));
        root.querySelector("#rbooks").innerHTML = booksChips(r);
        bindBooks();
      }));
      bindBooks();
      root.querySelector("#newbook").onsubmit = async (e) => {
        e.preventDefault();
        const name = e.target.b.value.trim();
        if (!name) return;
        e.target.reset();
        if (!r.data?.books?.includes(name)) r = await setBooks(r, C.toggleBook(r.data?.books, name));
        root.querySelector("#rbooks").innerHTML = booksChips(r);
        bindBooks();
        toast(`"${r.title}" nel ricettario ${name}.`);
      };
      root.querySelector("#cook-btn")?.addEventListener("click", () => openCook({ ...m, title: r.title }));
    });
}

// ---------- Fase 1: impostazioni famiglia ----------
async function saveSettings(patch) {
  const next = { ...settings(), ...patch };
  const { error } = await sb.from("households").update({ settings: next }).eq("id", S.household.id);
  if (error) return toast(error.message);
  S.household.settings = next;
}

function chipEditor(key, title, hint) {
  const list = settings()[key] || [];
  return `<h2>${title}</h2><p class="muted small">${hint}</p>
    <div class="chips">${list.map((x, i) => `<button class="chip" data-del="${key}|${i}">${esc(x)}<span class="x">✕</span></button>`).join("")}</div>
    <form class="row" data-addto="${key}" style="margin-top:8px">
      <input name="v" class="grow" placeholder="Aggiungi…" autocomplete="off"><button type="submit">+</button></form>`;
}

function bindChipEditor(after) {
  app().querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    const [key, i] = b.dataset.del.split("|");
    const list = [...(settings()[key] || [])];
    list.splice(+i, 1);
    await saveSettings({ [key]: list });
    after();
  }));
  app().querySelectorAll("[data-addto]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const v = f.v.value.trim().toLowerCase();
    if (!v) return;
    const key = f.dataset.addto;
    await saveSettings({ [key]: [...(settings()[key] || []), v] });
    after();
  }));
}

function renderSettings() {
  const st = settings();
  app().innerHTML = `
    <div class="card">
      <h3>${esc(S.household.name)}</h3>
      <p class="muted small">Codice per far entrare l'altra persona: <b style="font-size:18px;letter-spacing:2px">${esc(S.household.invite_code)}</b></p>
      <p class="muted small">Accesso come ${esc(S.session.user.email)}</p>
    </div>
    <h2>Chi pranza fuori</h2>
    <p class="muted small">Gli adulti di cui segnare il pranzo ogni settimana.</p>
    ${st.adults.map((n, i) => `<input data-adult="${i}" value="${esc(n)}" style="margin-bottom:8px">`).join("")}
    <h2>Bambine</h2>
    <p class="muted small">Pranzano a scuola dal lunedì al venerdì.</p>
    <input id="kids" value="${esc(st.kids.join(", "))}">
    <p class="muted small">Età e scuola: servono per le porzioni e per leggere il menù della mensa Ribò (nome della scuola come su riboscuola.it).</p>
    ${st.kids.map((k) => `<div class="row" style="margin-bottom:8px">
      <span class="grow">${esc(k)}</span>
      <input data-age="${esc(k)}" type="number" min="1" max="18" inputmode="numeric" value="${esc(st.kidAges?.[k] ?? "")}" style="width:70px" aria-label="Età di ${esc(k)}">
      <input data-school="${esc(k)}" value="${esc(st.schools?.[k] ?? "")}" placeholder="Scuola" style="width:150px" aria-label="Scuola di ${esc(k)}">
    </div>`).join("")}
    <p class="muted small">${esc(N.portionsText(st.adults.length, kidsInfo()))}.</p>
    <h2>Le vostre sere</h2>
    <p class="muted small">Sport, impegni, cene tardi: il menù ne tiene conto (piatti più veloci o pronti prima).</p>
    ${[1, 2, 3, 4, 5, 6, 0].map((wd) => `<label>${WEEKDAYS[wd]}</label>
      <input data-sched="${wd}" value="${esc(st.schedule?.[wd] || "")}" placeholder="Niente di particolare">`).join("")}
    <h2>Supermercato di fiducia</h2>
    <p class="muted small">Leggo le offerte della settimana dal sito: il menù le usa quando ci stanno bene e in Spesa vedi cosa è in offerta.</p>
    <div class="seg" role="group" aria-label="Supermercato di fiducia">${[["", "Nessuno"], ["eurospin", "Eurospin"]].map(([v, l]) => `<button type="button" data-store="${v}" class="${(st.store || "") === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <h2>Budget della spesa</h2>
    <p class="muted small">Quanto volete spendere a settimana per il menù (dispensa base esclusa). Il menù nuovo ci sta dentro: se sfora, cambio da solo i piatti più cari. 0 = nessun budget.</p>
    <div class="row"><input id="budget" type="number" min="0" max="2000" step="5" inputmode="numeric" value="${esc(st.budget || "")}" placeholder="es. 90" style="width:120px" aria-label="Budget settimanale in euro"><span class="muted">€ a settimana</span></div>
    ${Object.values(st.prices || {}).some((p) => p.src === "tu") ? `<p class="muted small">Prezzi corretti da voi: ${Object.values(st.prices).filter((p) => p.src === "tu").length}. Valgono al posto delle stime.</p>` : ""}
    ${chipEditor("pantry", "Dispensa base", "Sempre in casa: non entrano nella lista del menù. Quando finiscono, segnale in Spesa.")}
    ${chipEditor("breakfast", "Colazione", "Sempre gli stessi prodotti: li aggiungi alla spesa quando finiscono.")}
    <h2>Pranzi di riserva</h2>
    <p class="muted small">Per quando una bambina resta a casa malata.</p>
    ${st.reserve?.length ? st.reserve.map((m) => `<div class="card"><b>${esc(m.title)}</b><div class="muted small">${(m.ingredients || []).map((x) => esc(x.name)).join(", ")}</div></div>`).join("") :
      `<p class="muted small">Li preparo la prima volta che servono.</p>`}
    <div class="actions">
      ${st.reserve?.length ? `<button class="secondary block" id="stock">Metti in lista le scorte per i pranzi di riserva</button>
        <button class="ghost" id="newres">Proponi altri pranzi di riserva</button>` : `<button class="secondary block" id="newres">Prepara i pranzi di riserva</button>`}
    </div>
    <h2>Note per i menù</h2>
    <p class="muted small">Gusti e richieste, es. "Margherita non ama il pesce", "più verdure".</p>
    <textarea id="notes">${esc(st.notes)}</textarea>
    <div class="actions"><button class="block" id="save">Salva</button>
      <button class="ghost" id="logout">Esci</button></div>`;

  bindChipEditor(renderSettings);
  app().querySelectorAll("[data-store]").forEach((b) => (b.onclick = async () => {
    await saveSettings({ store: b.dataset.store });
    renderSettings();
    if (b.dataset.store) {
      const o = await loadOffers(true);
      if (o.length) toast(`Offerte ${STORES[b.dataset.store]}: ${o.length} prodotti alimentari in offerta questa settimana.`, 4000);
    }
  }));
  document.getElementById("save").onclick = async () => {
    const adults = [...app().querySelectorAll("[data-adult]")].map((i) => i.value.trim()).filter(Boolean);
    const kids = document.getElementById("kids").value.split(",").map((s) => s.trim()).filter(Boolean);
    const kidAges = { ...(settings().kidAges || {}) }, schools = { ...(settings().schools || {}) }, schedule = {};
    app().querySelectorAll("[data-age]").forEach((i) => { if (i.value) kidAges[i.dataset.age] = Number(i.value); });
    app().querySelectorAll("[data-school]").forEach((i) => { schools[i.dataset.school] = i.value.trim(); });
    app().querySelectorAll("[data-sched]").forEach((i) => { if (i.value.trim()) schedule[i.dataset.sched] = i.value.trim(); });
    const budget = Math.max(0, Math.min(2000, Math.round(Number(document.getElementById("budget").value) || 0)));
    await saveSettings({ adults, kids, kidAges, schools, schedule, budget, notes: document.getElementById("notes").value.trim() });
    toast("Salvato.");
  };
  document.getElementById("newres").onclick = async () => {
    await saveSettings({ reserve: [] });
    S.busy = "Preparo i pranzi di riserva…";
    render();
    try { await ensureReserve(); } catch (e) { toast(e.message, 5000); }
    S.busy = null;
    render();
  };
  document.getElementById("stock")?.addEventListener("click", async () => {
    const names = new Map();
    for (const m of settings().reserve) for (const i of m.ingredients || []) names.set(norm(i.name), i);
    for (const i of names.values()) {
      if (!S.items.some((x) => !x.checked && norm(x.name) === norm(i.name))) {
        await sb.from("shopping_items").insert({ household_id: S.household.id, name: i.name, aisle: i.aisle || "Altro", source: "scorta" });
      }
    }
    const { data } = await sb.from("shopping_items").select("*").eq("household_id", S.household.id).order("created_at");
    S.items = data || S.items;
    toast("Scorte aggiunte alla spesa.");
  });
  document.getElementById("logout").onclick = async () => {
    if (S.channel) sb.removeChannel(S.channel);
    await sb.auth.signOut();
  };
}
