# Mappa delle funzioni

Per chi (persona o agente) deve toccare l'app: dove sta ogni funzione nello schermo e nel codice.
Prima di cambiare qualcosa, trova qui la riga giusta; dopo, fai girare i controlli (vedi in fondo).
Se aggiungi una funzione, aggiungi una riga qui nella stessa PR.

## Schermate (barra in basso, `[data-tab]` in `index.html`)

| Schermata | Come ci arrivi | Codice | Cosa contiene |
|---|---|---|---|
| Oggi | `[data-tab="oggi"]` | `app.js` → `renderToday` | Pasti di oggi (`.meal[data-meal="AAAA-MM-GG\|dinner"]`), asporto, bimba a casa |
| Settimana | `[data-tab="settimana"]` | `app.js` → `renderWeek`, `weekBody`, `planningHtml` | Presenze ai pranzi, genera menù (`#gen`), settimane (`[data-week]`), Equilibrio |
| Settimana → Tabellone | interruttore Elenco/Tabellone (`viewSwitch`) | `tabellone.js` (disegno), `app.js` → `boardHtml`, `bindBoard` | Griglia giorni × pranzo/cena/merenda; usato anche da `stampa.html` e da Mark |
| Spesa | `[data-tab="spesa"]` | `app.js` → `renderShopping`, `buildShoppingList`, `listMealsHtml` | Lista per reparto, pasti sopra la lista (`#list-meals`), offerte (`#offers`) |
| Ricette | `[data-tab="ricette"]` | `app.js` → `renderRecipes`, `openRecipe`, `openImport` | Ricerca (`#rq`), ricettari (`[data-book]`), "Metti nel menù" (`#place`) |
| Impostazioni / Famiglia | `[data-tab="impostazioni"]` | `app.js` → `renderSettings`, `saveSettings` | Famiglia, scuole, supermercato, dispensa |

## Fogli e finestre

| Funzione | Come ci arrivi | Codice |
|---|---|---|
| Scheda del piatto, porzioni + e − | tocco su `.meal` → `#sheet-body`, `[data-serv]` | `app.js` → `openMeal`, `servingsStepper`, `bindServings` |
| Scegli tra le tue ricette | scheda piatto → `[data-act="pick"]` → `#pick-list`, `#pick-q` | `app.js` → `pickRecipe`, `usableRecipes` |
| Cucina passo passo + timer | scheda piatto → `[data-act="cook"]`, oppure Ricette → `#cook-btn` | `cucina.js` (logica), `app.js` → `openCook`, `renderCook`, `renderPill` (`#cook-pill`) |
| Scorri e scegli | Settimana senza menù → `#swipe` → `.swipe-top`, `[data-w="y\|n\|close"]` | `app.js` → `openSwipe`, `swipeVote` |
| Condividi da iPhone | `index.html?ricetta=<link>` | `app.js` → `openImport` |
| Voti 👍/👎, preferiti | scheda piatto | `app.js` → `vote`, `toggleFavorite` |

## Regole e servizi

| Cosa | Dove |
|---|---|
| Regole nutrizionali CREA, conti di Equilibrio | `nutrition.js` |
| Offerte Eurospin (lettura pagina pubblica) | `supabase/functions/genera-menu/eurospin.js`, `offerte.js` |
| AI del menù (modalità school, offers, week, fix, swap, ideas, reserve, import) | `supabase/functions/genera-menu/index.ts` |
| Mark (Telegram, voce, avvisi, WhatsApp, pannello) | `supabase/functions/mark/`, `server-mark/`, `mark/` |
| Alexa | `supabase/functions/mark-alexa/` |
| Dati e accessi | `supabase/migrations/` |

## Controlli (girano da soli su ogni PR: `.github/workflows/controlli.yml`)

- `node --test tests/*.test.mjs` (tranne `alexa.test.mjs`, che va con Deno: `deno test -A tests/alexa.test.mjs`)
- `python3 -m pytest -q tests/` (server di Mark)
- `node tests/e2e/run.mjs` — prova completa dell'app in un iPhone finto, Supabase e AI simulati, nessuna rete

Se la PR rompe una di queste cose, il controllo diventa rosso e la PR non va unita.
Quando correggi a mano lo stesso errore due volte, aggiungi un controllo che lo blocchi.
