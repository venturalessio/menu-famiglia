// Supabase finto in memoria per i test dell'app (nessuna rete)
const DB = window.__DB;
window.__LOG = [];
let uid = 1000;
const match = (row, f) => f.every(([k, op, v]) => op === "eq" ? row[k] === v : op === "in" ? v.includes(row[k]) : true);
class Q {
  constructor(t) { this.t = t; this.f = []; this.op = "select"; this.payload = null; this.one = false; this.maybe = false; this.sel = false; }
  select() { this.sel = true; return this; }
  eq(k, v) { this.f.push([k, "eq", v]); return this; }
  in(k, v) { this.f.push([k, "in", v]); return this; }
  order() { return this; }
  limit() { return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; this.maybe = true; return this; }
  insert(p) { this.op = "insert"; this.payload = p; return this; }
  upsert(p, o) { this.op = "upsert"; this.payload = p; this.conf = (o?.onConflict || (this.t === "weeks" ? "household_id,week_start" : "id")).split(","); return this; }
  update(p) { this.op = "update"; this.payload = p; return this; }
  delete() { this.op = "delete"; return this; }
  run() {
    const T = (DB[this.t] ||= []);
    let out = [];
    window.__LOG.push({ t: this.t, op: this.op, payload: JSON.parse(JSON.stringify(this.payload)) });
    if (this.op === "select") out = T.filter((r) => match(r, this.f));
    if (this.op === "insert") { const rows = [].concat(this.payload).map((r) => ({ id: "i" + uid++, checked: false, ...r })); T.push(...rows); out = rows; }
    if (this.op === "upsert") {
      for (const r of [].concat(this.payload)) {
        const ex = T.find((x) => this.conf.every((k) => x[k] === r[k]));
        if (ex) { Object.assign(ex, r); out.push(ex); } else { const n = { id: "r" + uid++, ...r }; T.push(n); out.push(n); }
      }
    }
    if (this.op === "update") { out = T.filter((r) => match(r, this.f)); out.forEach((r) => Object.assign(r, this.payload)); }
    if (this.op === "delete") { DB[this.t] = T.filter((r) => !match(r, this.f)); }
    out = JSON.parse(JSON.stringify(out));
    if (this.one) return { data: out[0] ?? null, error: out[0] || this.maybe ? null : { message: "not found" } };
    return { data: out, error: null };
  }
  then(res, rej) { return Promise.resolve(this.run()).then(res, rej); }
}
export function createClient() {
  const session = { user: { id: "u1", email: "a@b.c" } };
  return {
    auth: { onAuthStateChange(cb) { setTimeout(() => cb("INITIAL_SESSION", session), 0); return { data: { subscription: { unsubscribe() {} } } }; } },
    from: (t) => new Q(t),
    channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; },
    removeChannel() {},
    functions: { async invoke(name, { body }) { window.__LOG.push({ fn: name, body }); return { data: { result: window.__AI?.(body) || { meals: [] } }, error: null }; } },
  };
}
