# Split your Bills

App web per registrare le spese di un gruppo (fino a **10 persone**) e calcolare in modo corretto chi deve dare e chi deve avere, in stile Splitwise.

Nessuna installazione: apri `index.html` nel browser. I dati restano salvati sul dispositivo (localStorage); usa **Esporta backup** per conservarli o spostarli.

## Funzioni

- **8 lingue**: italiano, inglese, spagnolo, francese, tedesco, portoghese, cinese e giapponese. All'avvio usa la lingua del dispositivo; si cambia con il pulsante della bandiera in alto. Importi e date seguono il formato del paese scelto.

- **Gruppi multipli** (viaggio, casa, cene…), ciascuno con fino a 10 partecipanti.
- **Tipologie di spesa**: Ristorante/Bar, Spesa alimentare, Alloggio, Trasporti, Carburante/Pedaggi, Affitto, Bollette/Utenze, Svago/Eventi, Shopping, Salute, Regali, Altro — più tipologie personalizzate con emoji.
- **Chi ha pagato**: una persona sola o più persone con importi diversi.
- **Come dividere**:
  - in parti uguali tra i partecipanti selezionati
  - importi esatti per persona
  - percentuali
  - quote/pesi (es. 2 quote per una coppia, 1 per un single)
- **Saldi**: saldo netto di ciascuno e lista "chi deve dare a chi":
  - *semplificata* (numero minimo di pagamenti per azzerare tutto il gruppo)
  - oppure *diretta* tra ogni coppia di persone
- **Rimborsi**: registra i pagamenti tra persone (pulsante "Salda" già precompilato).
- **Foto delle ricevute**: fino a 5 per spesa, scattate o scelte dalla galleria. Vengono ridotte automaticamente (max 1600 px, JPEG) e salvate nel browser (IndexedDB); si aprono a tutto schermo con un tocco.
- **Statistiche** per tipologia e per persona; filtri e ricerca nell'elenco spese.
- Esporta/importa backup JSON (comprese le foto) ed esporta le spese in CSV (apribile con Excel).

## Installare come app (PWA)

Split your Bills è una Progressive Web App: messa su un sito **https** (GitHub Pages, Netlify, …) si può installare sul telefono e funziona anche offline.

- **Android / Chrome**: compare la scheda "Installa Split your Bills" con il pulsante **Installa**.
- **iPhone / Safari**: tocca **Condividi** e poi **Aggiungi alla schermata Home** (l'app mostra le istruzioni).

Ad ogni nuova versione aumenta `VERSION` in `sw.js`, così i telefoni scaricano i file aggiornati.
L'installazione e l'uso offline non funzionano aprendo `index.html` come file o dentro un riquadro (ad es. la pagina di claude.ai).

## Correttezza dei calcoli

Tutti gli importi sono gestiti in centesimi interi. Le divisioni usano il metodo dei resti maggiori, così la somma delle quote è sempre esattamente uguale al totale (es. 10 € in 3 = 3,33 + 3,33 + 3,34) e la somma dei saldi del gruppo è sempre zero.

## Struttura

- `index.html`, `styles.css`, `app.js` – interfaccia
- `manifest.webmanifest`, `sw.js`, `icon.svg`, `icons/` – app installabile e icone
- `i18n.js` – traduzioni (stesse chiavi in tutte le lingue, verificate dai test)
- `logic.js` – calcoli (divisione, saldi, semplificazione debiti), senza dipendenze
- `test/` – test (`npm test`, richiede Node 18+)
