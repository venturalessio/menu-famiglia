// node --test tests/cucina.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../cucina.js";

test("tempi letti dai passaggi", () => {
  assert.equal(C.stepTimer("Cuoci la pasta per 10 minuti").seconds, 600);
  assert.equal(C.stepTimer("Lascia in forno 10-12 minuti").seconds, 600);
  assert.equal(C.stepTimer("Fai sobbollire mezz'ora").seconds, 1800);
  assert.equal(C.stepTimer("Cuoci un'ora e mezza a fuoco basso").seconds, 5400);
  assert.equal(C.stepTimer("Rosola 2 min per lato").seconds, 120);
  assert.equal(C.stepTimer("Frulla per 30 secondi").seconds, 30);
  assert.equal(C.stepTimer("Cuoci per cinque minuti").seconds, 300);
  assert.equal(C.stepTimer("Forno a 180 gradi"), null, "i gradi non sono un tempo");
  assert.equal(C.stepTimer("Taglia 2 zucchine"), null);
  assert.equal(C.stepTimer(""), null);
});

test("orologio del timer", () => {
  assert.equal(C.clock(600), "10:00");
  assert.equal(C.clock(59.2), "1:00");
  assert.equal(C.clock(3725), "1:02:05");
  assert.equal(C.clock(-3), "0:00");
});

test("porzioni: ricalcolo e ritorno all'originale senza errori", () => {
  const m = { title: "Pasta e ceci", servings: 4, ingredients: [
    { name: "pasta", qty: 320, unit: "g" }, { name: "ceci", qty: 1, unit: "scatola" },
    { name: "rosmarino", qty: null, unit: "q.b." },
  ] };
  const six = C.withServings(m, 6);
  assert.equal(six.servings, 6);
  assert.equal(six.ingredients[0].qty, 480);
  assert.equal(six.ingredients[1].qty, 1.5);
  assert.equal(six.ingredients[2].qty, null);
  assert.equal(six.base.servings, 4);
  const back = C.withServings(C.withServings(six, 3), 4);
  assert.deepEqual(back.ingredients, m.ingredients);
  assert.equal(back.base, undefined);
  assert.equal(C.withServings(m, 0).servings, 1, "mai sotto 1 porzione");
});

test("ricerca: accenti, ingredienti, titolo prima dei preferiti", () => {
  const R = [
    { title: "Polpette al sugo", favorite: true, data: { ingredients: [{ name: "macinato" }, { name: "passata" }] } },
    { title: "Torta di mele", favorite: false, data: { ingredients: [{ name: "mele" }] } },
    { title: "Sugo di pomodoro", favorite: false, data: { ingredients: [{ name: "passata" }] } },
  ];
  assert.deepEqual(C.searchRecipes(R, "MELE").map((r) => r.title), ["Torta di mele"]);
  assert.deepEqual(C.searchRecipes(R, "sugo").map((r) => r.title), ["Polpette al sugo", "Sugo di pomodoro"]);
  assert.deepEqual(C.searchRecipes(R, "passata").map((r) => r.title), ["Polpette al sugo", "Sugo di pomodoro"]);
  assert.equal(C.searchRecipes(R, "  ").length, 3);
});

test("ricetta salvata nel menù con le porzioni del piatto che sostituisce", () => {
  const r = { title: "Frittata", data: { servings: 2, minutes: 15, steps: ["Sbatti"], ingredients: [{ name: "uova", qty: 4, unit: "pz" }], tags: { protein: "uova" } } };
  const m = C.recipeAsMeal(r, { servings: 4 });
  assert.equal(m.title, "Frittata");
  assert.equal(m.servings, 4);
  assert.equal(m.ingredients[0].qty, 8);
  assert.equal(m.tags.protein, "uova");
});

test("scorri e scegli: sì di uno, no di chiunque", () => {
  const picks = { cards: [{ title: "A" }, { title: "B" }, { title: "C" }, { title: "D" }],
    votes: { alessio: { A: "y", B: "y", C: "n" }, elena: { B: "n", D: "y" } } };
  assert.deepEqual(C.pickResults(picks), { yes: ["A", "D"], no: ["B", "C"] });
  assert.deepEqual(C.cardsToVote(picks, "elena").map((c) => c.title), ["A", "C"]);
  assert.deepEqual(C.cardsToVote(picks, "nuovo").length, 4);
  assert.deepEqual(C.pickResults(null), { yes: [], no: [] });
});

test("carte: proposte e preferiti alternati, senza doppioni", () => {
  const ideas = ["a", "b", "c", "d", "e", "f"].map((t) => ({ title: t }));
  const fav = [{ title: "F1" }, { title: "c" }, { title: "F3" }];
  assert.deepEqual(C.mixCards(ideas, fav).map((c) => c.title), ["a", "b", "c", "F1", "d", "e", "f", "F3"]);
  const card = C.cardOf({ title: "X", minutes: 20, tags: { protein: "pesce" }, ingredients: [{ name: "a" }] }, true);
  assert.deepEqual(card, { title: "X", minutes: 20, protein: "pesce", ingredients: ["a"], fav: true });
});

test("ricettari", () => {
  const R = [{ data: { books: ["Veloci", "Natale"] } }, { data: { books: ["Veloci"] } }, { data: {} }];
  assert.deepEqual(C.allBooks(R), ["Natale", "Veloci"]);
  assert.deepEqual(C.toggleBook(["Veloci"], "Natale"), ["Veloci", "Natale"]);
  assert.deepEqual(C.toggleBook(["Veloci"], "Veloci"), []);
  assert.deepEqual(C.toggleBook(undefined, "  "), []);
});
