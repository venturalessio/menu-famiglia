// node --test tests/tabellone.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../tabellone.js";

const DATES = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];

test("merende della settimana: frutta 5 giorni su 7, un solo dolce", () => {
  const s = T.weekSnacks(DATES, ["mandarini", "arance", "kiwi"]);
  assert.equal(s.length, 7);
  const st = T.snackStats(s);
  assert.equal(st.fruitDays, 5);
  assert.equal(st.sweets, 1);
  assert.equal(s[5].id, "dolce", "il dolce cade di sabato");
  assert.ok(s.every((x) => !/\{f\}/i.test(x.text)), "nessun segnaposto rimasto");
});

test("frutti al singolare e scelte salvate rispettate", () => {
  const s = T.weekSnacks(DATES, ["mele"], { "2026-12-08": "pane-pomodoro", "2026-12-09": "inventata" });
  assert.equal(s[0].text, "Mela a pezzi");
  assert.equal(s[1].id, "pane-pomodoro");
  assert.equal(s[2].id, "pane-olio", "un id sconosciuto torna alla rotazione");
});

test("la merenda gira al tocco e torna all'inizio", () => {
  const ids = T.SNACKS.map((x) => x.id);
  assert.equal(T.nextSnack(ids[0]), ids[1]);
  assert.equal(T.nextSnack(ids.at(-1)), ids[0]);
});

test("icone: prima il titolo, poi la proteina", () => {
  assert.equal(T.dishIcon("Risotto alla zucca", "formaggio"), "🍚");
  assert.equal(T.dishIcon("Pasta e ceci", "legumi"), "🍝");
  assert.equal(T.dishIcon("Vellutata di zucca con crostini", "nessuna"), "🥣");
  assert.equal(T.dishIcon("Merluzzo al forno con patate", "pesce"), "🐟");
  assert.equal(T.dishIcon("Hamburger di tacchino", "carne_bianca"), "🍔");
  assert.equal(T.dishIcon("Piatto misterioso", "uova"), "🍳");
  assert.equal(T.dishIcon("", undefined), "🍽️");
});
