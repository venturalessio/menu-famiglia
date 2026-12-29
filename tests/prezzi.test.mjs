import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../prezzi.js";

const prices = {
  "pasta|kg": { eur: 1.6, per: "kg", src: "stima" },
  "ceci|pz": { eur: 0.9, per: "pz", src: "stima" },
  "carote|kg": { eur: 1.2, per: "kg", src: "stima" },
  "latte|l": { eur: 1.3, per: "l", src: "stima" },
};
const meal = { servings: 4, ingredients: [
  { name: "pasta", qty: 320, unit: "g" }, { name: "ceci", qty: 2, unit: "pz" },
  { name: "carote", qty: 250, unit: "g" }, { name: "rosmarino", qty: null, unit: "q.b." },
] };

test("unità: g→kg, ml→l, pz; q.b. senza costo", () => {
  assert.deepEqual(P.baseOf(250, "g"), { amount: 0.25, per: "kg" });
  assert.deepEqual(P.baseOf(500, "ml"), { amount: 0.5, per: "l" });
  assert.equal(P.baseOf(null, "q.b."), null);
  assert.equal(P.baseOf(0, "g"), null);
});

test("formato delle confezioni", () => {
  assert.deepEqual(P.parseSize("Lenticchie rosse 500 g"), { amount: 0.5, per: "kg" });
  assert.deepEqual(P.parseSize("2 x 125 g"), { amount: 0.25, per: "kg" });
  assert.deepEqual(P.parseSize("1,5 l"), { amount: 1.5, per: "l" });
  assert.deepEqual(P.parseSize("75 cl"), { amount: 0.75, per: "l" });
  assert.deepEqual(P.parseSize("6 uova"), { amount: 6, per: "pz" });
  assert.equal(P.parseSize("confezione famiglia"), null);
});

test("prezzo unitario dall'offerta", () => {
  assert.deepEqual(P.unitFromOffer({ price: 0.85, size: "500 g" }), { eur: 1.7, per: "kg", src: "offerta" });
  assert.equal(P.unitFromOffer({ price: 0.85, size: "" , name: "Ceci" }), null);
});

test("costo del piatto: totale e a persona", () => {
  const c = P.mealCost(meal, prices);
  // 0,32×1,6 + 2×0,9 + 0,25×1,2 = 0,512 + 1,8 + 0,3 = 2,612
  assert.equal(c.total, 2.61);
  assert.equal(c.perPerson, 0.65);
  assert.equal(c.missing, 0);
});

test("ingredienti senza prezzo o con unità diverse non si inventano", () => {
  const c = P.mealCost({ servings: 2, ingredients: [{ name: "zucca", qty: 500, unit: "g" }, { name: "ceci", qty: 400, unit: "g" }] }, prices);
  assert.equal(c.missing, 2);
  assert.equal(c.total, 0);
  assert.deepEqual(P.missingNames([meal, { ingredients: [{ name: "Zucca", qty: 1, unit: "pz" }] }], prices).map((x) => x.name), ["Zucca"]);
});

test("la dispensa non entra nel costo", () => {
  const c = P.mealCost(meal, prices, (n) => n === "pasta");
  assert.equal(c.total, 2.1);
});

test("lista: stesse voci sommate, ce l'ho già escluso dal totale", () => {
  const { per } = P.listCosts([meal, meal], prices);
  assert.equal(per.get("ceci"), 3.6);
  assert.equal(P.listTotal(per).total, 5.22);
  assert.equal(P.listTotal(per, ["Ceci"]).total, 1.62);
  const withMissing = P.listCosts([meal, { ingredients: [{ name: "zucca", qty: 500, unit: "g" }] }], prices);
  assert.equal(withMissing.per.get("zucca"), null);
  assert.equal(P.listTotal(withMissing.per).unpriced, 1);
});

test("budget: sotto, sopra, nessuno", () => {
  assert.equal(P.budgetState(50, 0), null);
  assert.deepEqual(P.budgetState(60, 75), { budget: 75, total: 60, pct: 0.8, left: 15, over: false });
  const o = P.budgetState(90, 75);
  assert.equal(o.over, true);
  assert.equal(o.pct, 1);
  assert.equal(o.left, -15);
});

test("i prezzi corretti a mano non vengono sovrascritti dalle stime", () => {
  const a = P.mergePrices({ "pasta|kg": { eur: 1.1, per: "kg", src: "tu" } }, { "pasta|kg": { eur: 1.9, per: "kg", src: "stima" }, "riso|kg": { eur: 2.456, per: "kg" } });
  assert.equal(a["pasta|kg"].eur, 1.1);
  assert.deepEqual(a["riso|kg"], { eur: 2.46, per: "kg", src: "stima" });
  const b = P.mergePrices(a, { "pasta|kg": { eur: 1.3, per: "kg", src: "tu" }, "x|scatola": { eur: 1, per: "scatola" }, "y|kg": { eur: 1, per: "pz" } });
  assert.equal(b["pasta|kg"].eur, 1.3);
  assert.equal(b["x|scatola"], undefined);
  assert.equal(b["y|kg"], undefined);
});

test("stesso ingrediente in due unità: due prezzi che convivono", () => {
  const pr = P.mergePrices({}, { "uova|pz": { eur: 0.3, per: "pz" }, "uova|kg": { eur: 5, per: "kg" } });
  const c = P.mealCost({ servings: 1, ingredients: [{ name: "uova", qty: 2, unit: "pz" }, { name: "Uova", qty: 100, unit: "g" }] }, pr);
  assert.equal(c.total, 1.1);
  assert.equal(c.missing, 0);
});

test("l'offerta vale solo se è proprio quel prodotto e il prezzo è plausibile", () => {
  const u = (eur) => ({ eur, per: "kg", src: "offerta" });
  assert.equal(P.offerFits("pomodori", { name: "Pomodori secchi sott'olio" }, u(8.9)), false);
  assert.equal(P.offerFits("lenticchie rosse", { name: "Lenticchie rosse decorticate" }, u(1.7)), true);
  assert.equal(P.offerFits("lenticchie rosse", { name: "Lenticchie rosse decorticate" }, u(1.7), { eur: 4, per: "kg" }), true);
  assert.equal(P.offerFits("lenticchie rosse", { name: "Lenticchie rosse decorticate" }, u(9), { eur: 4, per: "kg" }), false);
  assert.equal(P.offerFits("ceci", { name: "Ceci" }, null), false);
});

test("piatti più cari prima", () => {
  const e = [{ id: 1, cost: { total: 8, perPerson: 2 } }, { id: 2, cost: { total: 12, perPerson: 3 } }, { id: 3, cost: { total: 0, perPerson: 0 } }];
  assert.deepEqual(P.priciest(e, 3).map((x) => x.id), [2, 1]);
});

test("euro all'italiana", () => {
  assert.equal(P.eur(3.2), "3,20 €");
  assert.equal(P.eur(74.6, { cents: false }), "75 €");
  assert.equal(P.eur(null), "");
});

test("dati strani: senza ingredienti, quantità mancanti, emoji, nomi lunghissimi", () => {
  assert.deepEqual(P.mealCost({ servings: 0 }, {}), { total: 0, perPerson: 0, missing: 0 });
  assert.equal(P.mealCost(null, {}), null);
  assert.equal(P.mealCost({ takeaway: true }, {}), null);
  const strano = { servings: 2, ingredients: [{ name: "🍅 pomodoro", qty: "abc", unit: "g" }, { name: "x".repeat(500), qty: 100, unit: "g" }, { name: "sale" }] };
  const c = P.mealCost(strano, { ["x".repeat(500) + "|kg"]: { eur: 10, per: "kg" } });
  assert.equal(c.total, 1);
  assert.deepEqual(P.missingNames([strano], {}).length, 1);
  assert.deepEqual(P.listCosts([], {}).per.size, 0);
  assert.equal(P.listTotal(new Map()).total, 0);
  assert.equal(P.budgetState(0, 50).pct, 0);
  assert.deepEqual(P.mergePrices(undefined, { "a|kg": { eur: -1, per: "kg" }, "b|kg": { eur: NaN, per: "kg" } }), {});
});
