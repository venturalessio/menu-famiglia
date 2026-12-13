# Menù di famiglia

Web-app per iPhone che pianifica colazioni, pranzi e cene della settimana e prepara la lista della spesa condivisa.

## Cosa fa
- **Famiglia condivisa:** due account, una sola famiglia (si entra con un codice di 6 caratteri).
- **Settimana:** per ogni giorno feriale si segna se gli adulti pranzano a casa, portano il pranzo o mangiano fuori; l'AI propone tutti i pasti (cene feriali entro 30 minuti, weekend più elaborato).
- **Piatti:** ingredienti, passaggi, "proponimi un'altra cosa", preferiti che vengono riproposti più spesso.
- **Spesa:** lista generata dal menù, raggruppata per reparto, senza i prodotti della dispensa base; si spunta in tempo reale da due telefoni.
- **Imprevisti:** "Stasera pizza o asporto" sposta le cene in avanti di un giorno; "Bimba a casa" aggiunge un pranzo di riserva fatto con ingredienti a lunga conservazione.

## Ai fornelli (dicembre 2026)
- **Cucina passo passo** (`cucina.js`): un passaggio alla volta a caratteri grandi, si scorre col dito, schermo sempre acceso (Wake Lock), ingredienti da spuntare. Se il passaggio dice un tempo ("10-12 minuti", "mezz'ora") c'è il pulsante del timer; i timer restano accesi anche fuori dalla cucina, in una pillola sopra la barra.
- **Porzioni per piatto:** + e − nel piatto o sopra la lista della spesa; gli ingredienti si ricalcolano dall'originale e la lista si aggiorna.
- **Le tue ricette nel menù:** "Scegli tra le tue ricette" al posto di un piatto (i bocciati non compaiono), "Metti nel menù" da Ricette, ricerca per nome o ingrediente.

- **Scorri e scegli:** prima di generare il menù, proposte da scorrere (a destra sì, a sinistra no), anche dai due telefoni; i sì entrano nel menù, i no restano fuori (`settings.picks`, modalità `ideas` della funzione).
- **Ricettari:** raccolte di ricette (`recipes.data.books`) da filtrare in Ricette.
- **Supermercato di fiducia (Eurospin):** la funzione legge la pagina pubblica dei prodotti in offerta (`genera-menu/eurospin.js`, modalità `offers`, al massimo ogni 2 giorni per telefono). Il menù preferisce i prodotti in offerta quando ci stanno bene; in Spesa le voci in offerta hanno il prezzo e c'è l'elenco delle offerte da aggiungere.
- **Condividi da iPhone:** `?ricetta=<link>` apre "Aggiungi una ricetta" già compilato (per un Comando iOS); nel foglio c'è anche Incolla.

## Il nutrizionista (novembre 2026)
- **Regole CREA 2018 nel codice** (`nutrition.js`): frequenze settimanali di pesce, legumi, uova, carne, salumi e formaggi per adulti e bambine, verdura a ogni pasto, integrali almeno 3 volte.
- **Mensa Ribò:** la funzione legge da riboscuola.it il menù delle scuole scelte in Famiglia (Fiorini, Casa del Bosco) e lo salva nella settimana (`attendance[data].school`). Per le bambine il conto vale su mensa + casa.
- **Controllo dopo ogni menù:** ogni piatto ha le etichette `tags` (proteina, verdura, integrale). Se la settimana non torna, l'app chiede una correzione di al massimo 3 piatti (modalità `fix`). Il riquadro Equilibrio mostra i conti.
- **Porzioni per età** (Margherita ½, Rebecca 0,8), verdura di stagione, frutta di stagione in lista (2-3 porzioni al giorno a testa), avanzi in frigo da usare, sere di nuoto e basket.
- **Voti:** 👍/👎 dopo cena; due "no" e il piatto non torna più. **Ricette da link o testo** in Ricette.
- **Mark** ha lo strumento `menu` ("cosa si mangia stasera?"); **Filo** mette la cena nel buongiorno delle 7:30 e cosa preparare per domani alle 18:30.

## Come è fatta
- HTML, CSS e JavaScript senza build: `index.html`, `style.css`, `app.js`, `nutrition.js`, `config.js`.
- Dati e accessi: Supabase (progetto `menu-famiglia`), con regole di accesso per famiglia (`supabase/migrations`).
- AI: funzione Supabase `genera-menu` (`supabase/functions/genera-menu`) che chiama Claude Sonnet 5.5. La chiave Anthropic è un secret di Supabase e non è mai nell'app.
- Pubblicazione: GitHub Pages.
- Dove sta ogni funzione (schermata, elementi da toccare, file): [MAPPA-FUNZIONI.md](MAPPA-FUNZIONI.md).
- Controlli automatici su ogni PR (test, server di Mark, prova completa dell'app in un iPhone finto): `.github/workflows/controlli.yml`.

## Configurazione (una volta sola)
1. **Chiave Anthropic:** crea una chiave su console.anthropic.com e imposta un tetto di spesa mensile. In Supabase: *Edge Functions → Secrets* → aggiungi `ANTHROPIC_API_KEY`.
2. **Indirizzo dell'app per le mail di conferma:** in Supabase: *Authentication → URL Configuration* → *Site URL* = indirizzo GitHub Pages dell'app.
3. **Su iPhone:** apri l'indirizzo in Safari → Condividi → *Aggiungi alla schermata Home*.
4. Il primo che entra tocca *Crea la famiglia*; l'altra persona si registra e usa il codice mostrato in *Famiglia*.

## Mark (cartella `mark/`)
Web-app per iPhone che fa da faccia al sistema di agenti "Mark": mostra Bacheca, Diario e pagine del quartier generale in Notion, e permette di parlare con Mark a voce o per iscritto.
- Indirizzo: `https://venturalessio.github.io/menu-famiglia/mark/`
- Funzione Supabase `mark` (`supabase/functions/mark`): legge Notion, risponde con Claude Sonnet 5.5 e scrive le richieste in Bacheca.
- Secret in Supabase (*Edge Functions → Secrets*): `ANTHROPIC_API_KEY` (già presente), `NOTION_TOKEN` (integrazione interna Notion collegata alla pagina "Mark – quartier generale"), `MARK_ACCESS_KEY` (chiave personale chiesta dall'app al primo accesso).

### Casa (Shelly e Alexa)

La chat di Mark comanda la casa se su Supabase ci sono i secret facoltativi:
`SHELLY_AUTH_KEY` e `SHELLY_SERVER` (app Shelly → Impostazioni utente → Chiave cloud di autorizzazione)
e `VOICEMONKEY_TOKEN` (console Voice Monkey → API Tokens). Shelly: luci, prese, relè e tapparelle.
Alexa: routine create con Voice Monkey (per esempio Tado) e annunci sugli Echo.
Serrature, allarmi e cancelli chiedono sempre conferma. L'azione `casa` verifica i collegamenti senza comandare nulla.

### Siri

Azione `siri` della funzione: riceve `{ action: "siri", testo }` e risponde `{ risposta, continua }`.
La conversazione resta 15 minuti nella tabella `mark_siri` (solo service role, RLS senza policy).
I comandi alla casa da Siri partono solo se l'ultimo messaggio è una conferma ("sì", "ok", "confermo"...).
Il comando dell'app Comandi è descritto in `/mnt/project-files/mark/siri-comando.md` (cartella del progetto Claude).

### Prezzi e Pensatore

Per i prezzi Mark cerca online (Amazon.it più almeno un altro negozio) e, se Alessio vuole comprare, salva il link in Bacheca con `manda_link`. Mark non compra mai e non chiede dati di pagamento.
Le domande difficili (account di Alessio, più fonti, ragionamenti in più passi) passano con `chiedi_al_pensatore` all'attività Claude Code "Mark – Pensatore", avviata dall'API delle attività programmate. L'attività va creata dal sito claude.ai/code/routines: quelle create da un progetto Claude rifiutano l'avvio via API (403 "this project is paused"). Se l'avvio non riesce, la domanda resta in Bacheca (A = Pensatore). Il Pensatore usa i connettori del progetto, le skill e più agenti, poi risponde in Bacheca e nella pagina Notion "Risposte del Pensatore".
Secret facoltativi: `PENSATORE_ID` (l'ID `trig_...` dell'attività) e `PENSATORE_TOKEN` (il suo token API). Limiti: 30 avvii all'ora per l'attività.

### Link, fonti e diario (1/11/2026)

- Mark apre le pagine web con `web_fetch` (i link che Alessio gli dà, o la pagina giusta trovata con `web_search` su un sito).
- Fonte principale: la pagina Notion "Stato di oggi", riscritta ogni giorno da Capo-squadra e Chiusura serale e aggiornata dal Pensatore. Vale più delle note vecchie in Bacheca.
- Orari degli agenti: letti dal database Agenti (campo Quando), non più scritti nel codice.
- Velocità: la parte fissa del prompt è in cache da Anthropic (`cache_control`); su Siri il contesto è corto (Stato di oggi, messaggi aperti, agenti).
- "Ricordati che…": strumento `ricorda`, salva i fatti detti da Alessio nello Stato di oggi o in Chi è Alessio.
- Bacheca: stato `Letto`, pulsante "Letto" in Oggi (azione `letto`).
- Diario delle conversazioni: tabella `mark_log` (solo service role, RLS senza policy) con domanda, risposta, strumenti, tempo, errori e voto 👍/👎 (azione `voto`). L'Architetto la legge ogni sera.

### Promemoria, calendario e posta (1/11/2026)

- **Promemoria e cose da fare**: "ricordami alle 18 di…" crea una riga in `mark_promemoria`. Il job `mark-promemoria` di pg_cron controlla ogni minuto e, solo se c'è qualcosa di scaduto, chiama la funzione con `action: "scadenze"`, che manda l'avviso sul telefono (Web Push), su Alexa (annuncio sul primo Echo di Voice Monkey) o su entrambi. Ripetizioni: giorno, feriali, settimana, mese. Nella web-app la lista è in Oggi, con il bottone Fatto.
- **Notifiche sul telefono**: servono i secret `MARK_VAPID_PUBLIC` e `MARK_VAPID_PRIVATE`. Si generano nella web-app (Oggi → Genera le chiavi, nel browser) e si incollano su Supabase. Poi sull'iPhone, con Mark aperto dalla schermata Home: Oggi → Attiva notifiche. Le iscrizioni stanno in `mark_push`.
- **Calendario**: lo strumento `calendario` legge in diretta i calendari iCloud. I link privati restano nella scheda Notion del Capo-squadra e la funzione li legge da lì.
- **Posta**: `posta_cerca` e `posta_leggi` leggono Gmail in sola lettura via IMAP. Servono i secret `GMAIL_INDIRIZZO` e `GMAIL_PASSWORD_APP` (password per le app di Google).
- **Controllo**: `action: "salute"` (senza chiave personale) dice solo se calendario, Gmail, notifiche e promemoria funzionano, senza mostrare dati.
