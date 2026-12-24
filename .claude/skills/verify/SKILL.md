---
name: verify
description: "Prova una modifica a Menù di famiglia, Mark o Filo facendola girare davvero e cercando di romperla. Usala prima di dire che una modifica al codice è finita e prima di aprire o unire una PR; non serve per modifiche solo a testi o documentazione."
user-invocable: true
---

Tutto si lancia dalla cartella principale del repo. Niente rete verso Supabase o Anthropic: i test usano dati finti.

1. Test (gli stessi della CI, `.github/workflows/controlli.yml`):
   - `node --test $(ls tests/*.test.mjs | grep -v alexa)`
   - `python3 -m pytest -q tests/` (server di Mark su Telegram)
   - `deno test -A tests/alexa.test.mjs` se deno c'è; se manca, dillo: lo fa la CI.
2. Prova completa dell'app in un iPhone finto: `node tests/e2e/run.mjs /tmp/shots`
   (se playwright non è nel progetto: `PLAYWRIGHT_MODULE=$(find / -path '*node_modules/playwright/index.mjs' 2>/dev/null | head -1)`).
   Se hai toccato una schermata, guarda gli screenshot in `/tmp/shots`, non fermarti all'"ok".
3. Cerca di rompere quello che hai cambiato, con un test nuovo in `tests/` se serve:
   - dati vuoti o mancanti (settimana senza menù, nessuna ricetta, famiglia senza impostazioni);
   - dati enormi o strani (nome lunghissimo, emoji, ingredienti senza quantità);
   - la stessa azione due volte di fila, oppure da due telefoni insieme;
   - date di confine: domenica sera, cambio mese, ora legale (Filo l'ha già sbagliata una volta).
   Per Mark: messaggio vuoto, messaggio in risposta a un altro ("Rispondi"), strumento che risponde con errore.
4. Se cambi una funzione Supabase (`supabase/functions/`): con deno, `deno check` sul file `index.ts` toccato. Il merge non la pubblica: la funzione `mark` è un import fissato a un commit, va ripubblicata con il nuovo SHA e poi provata con l'azione `salute`.
5. Di' cosa hai lanciato e cosa ha mostrato, con i numeri (test passati e falliti). Se qualcosa non parte o fallisce, riporta l'errore così com'è. Se hai trovato un errore corretto a mano per la seconda volta, aggiungi un test che lo blocchi (regola di `MAPPA-FUNZIONI.md`).
