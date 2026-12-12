// node --test tests/offerte.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as O from "../offerte.js";
import * as E from "../supabase/functions/genera-menu/eurospin.js";

const html = fs.readFileSync(new URL("./fixtures-eurospin/prodotti-offerte.html", import.meta.url), "utf8");

test("pagina Eurospin: prodotti, prezzi, pagine", () => {
  const r = E.parseProducts(html);
  assert.equal(r.totalPages, 19);
  assert.equal(r.products.length, 12);
  const l = r.products.find((p) => p.name === "Lenticchie mignon rosse");
  assert.equal(l.price, 0.85);
  assert.equal(l.fullPrice, 1.09);
  assert.equal(l.size, "500g");
  assert.equal(l.until, "24/12/2026");
  assert.equal(E.discount(l), 22);
});

test("indirizzo con offerte e soli reparti alimentari", () => {
  const u = new URL(E.pageUrl(3));
  assert.deepEqual(u.searchParams.getAll("by_typeOffer"), ["offerta", "family", "ribassati"]);
  assert.ok(!u.searchParams.getAll("by_category").includes("/0011"), "niente reparto casa");
  assert.equal(u.searchParams.get("page"), "3");
});

test("lettura di più pagine, senza doppioni, prima le più scontate", async () => {
  const offers = await E.eurospinOffers(async () => html, 3);
  assert.equal(offers.length, 12);
  for (let i = 1; i < offers.length; i++) assert.ok(E.discount(offers[i - 1]) >= E.discount(offers[i]));
});

test("ingredienti in offerta", () => {
  const offers = E.parseProducts(html).products;
  assert.equal(O.matchOffer("lenticchia rossa", offers)?.name, "Lenticchie mignon rosse");
  assert.equal(O.matchOffer("mela", offers)?.name.startsWith("Mele"), true);
  assert.equal(O.matchOffer("funghi champignon", offers)?.name, "Funghi champignon");
  assert.equal(O.matchOffer("pane", offers), null);
  assert.equal(O.matchOffer("farina 00", offers), null, "la farina di castagne non è la farina 00");
  assert.equal(O.priceText({ price: 0.85, fullPrice: 1.09 }), "0,85 € invece di 1,09 €");
});

test("all'AI solo cibo da cucinare", () => {
  const list = O.offersForAI(E.parseProducts(html).products);
  assert.ok(list.some((x) => x.startsWith("Lenticchie")));
  assert.ok(!list.some((x) => /Arachidi|Snack/.test(x)));
});
