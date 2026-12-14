# cb

[![npm](https://img.shields.io/npm/v/claude-code-branching)](https://www.npmjs.com/package/claude-code-branching)
[![downloads](https://img.shields.io/npm/dm/claude-code-branching)](https://www.npmjs.com/package/claude-code-branching)
[![test](https://github.com/sasha-bolea/claude-code-branching/actions/workflows/test.yml/badge.svg)](https://github.com/sasha-bolea/claude-code-branching/actions/workflows/test.yml)
[![license](https://img.shields.io/npm/l/claude-code-branching)](LICENSE)

*[English](README.md)*

Branching per conversazioni Claude Code: albero dei rami, catalogo globale, ripresa da
qualsiasi messaggio — compresi i rami che hai abbandonato con un ripristino.

![Le quattro schermate di cb: l'albero dei rami, il menu del ripristino, la coda dei prompt e le note della cartella](https://cdn.jsdelivr.net/gh/sasha-bolea/claude-code-branching@master/assets/demo.svg)

## Il problema

Claude Code sa biforcare da sé. `/branch` *«crea un ramo della conversazione corrente a
questo punto»*, e il doppio Esc apre un rewind che propone di *«ripristinare e biforcare al
punto prima di…»*. Se ti serve solo provare due strade da dove sei, cb non ti serve.

Quello che il CLI non ti dà è la **forma** di quello che hai già fatto. Il rewind è un elenco
che si scorre — te lo dice da solo: *«altri 3 sopra»* — e un fork scrive un **file di sessione
nuovo** che copia la storia solo fino al punto di biforcazione. I rami che hai lasciato
finiscono così sparsi in file che nessuno guarda insieme, e dalla sessione in cui sei sono
invisibili. Un elenco può mostrarti l'«indietro» di un file solo; non può dirti che qui c'eri
già passato, da un'altra strada, tre giorni fa.

I dati ci sono tutti: i transcript sono **append-only**, ogni record porta il suo
`parentUuid`, e i fork conservano gli stessi uuid e condividono la radice. L'albero esiste già
su disco. Solo, non lo disegnava nessuno.

È a questo che serve cb — più due cose che col branching non c'entrano e sono nate usandolo:
una coda che manda un prompt per turno, e le note che appartengono alla cartella invece che
alla conversazione.

## Prima di usarlo

Progetto non ufficiale, senza alcun rapporto con Anthropic. Si appoggia a dettagli interni
di Claude Code che possono cambiare a ogni aggiornamento:

- **legge e scrive** i transcript in `~/.claude/projects/` (solo in append, mai cancellando,
  più i file delle nuove sessioni che crea);
- **legge l'archivio di copie** con cui Claude Code ripristina i file
  (`~/.claude/file-history/`), che è un dettaglio interno e può cambiare;
- il ripristino dei file **sovrascrive** il lavoro non salvato successivo al punto scelto
  (cb ne tiene una copia in `~/.claude/cb/file-history/`, ma non c'è ancora un comando per
  ripescarla).

Verificato su Claude Code **v2.1.220**, Windows 11, PowerShell 7. Per le altre piattaforme
vedi [Requisiti](#requisiti). Un backup di `~/.claude/projects/` prima di provarlo è tempo
bene speso.

## Requisiti

| | |
|---|---|
| **Node.js** | 18 o più recente |
| **Claude Code** | installato e funzionante (`claude` nel PATH, oppure `CB_CLAUDE_EXE`) |
| **Windows 10/11** | la piattaforma provata; PowerShell 7 per l'hook dei commit, opzionale |
| **macOS, Linux** | best effort — vedi sotto |

Le prove girano verdi su **Windows, macOS e Linux**, con Node 18, 20 e 22. Vale la pena
essere precisi su cosa questo copre: su macOS e Linux vuol dire il parsing dei transcript,
l'albero e i selettori. L'intercettazione dei tasti è provata contro un pty finto, non
contro un terminale vero, e l'hook dei commit è solo PowerShell.

⚠️ **Su Linux `npm install` compila.** `node-pty` pubblica i binari precompilati per
`win32-*` e `darwin-*` ma non per `linux-*`: lì l'installazione ripiega su node-gyp e
servono `python3`, `make` e un compilatore C++ (`build-essential`).

## Installazione

```
npm install -g claude-code-branching
```

Il comando è `cb`. Dai sorgenti invece:

```
git clone https://github.com/sasha-bolea/claude-code-branching.git
cd claude-code-branching
npm install
npm link          # rende `cb` disponibile da qualsiasi cartella
```

## Primo avvio

La prima volta che lanci `cb` ti fa le sue domande, una volta sola:

```
  cb  impostazioni
  si scelgono una volta — cb --impostazioni per tornarci

  ▸ lingua                    italiano
    cartella di lavoro        ~\Documents\REPOSITORY
    scorciatoia               f2
    prompt al cambio profilo  spento

    fatto

  i apre le istruzioni di ogni schermata (f1 dove si scrive testo), barra o non barra

  ↑↓ scegli l'impostazione   ←→ cambia   invio agisce sulla riga   esc tieni queste
```

`↑↓` passano da un'impostazione all'altra, `←→` cambiano il valore, invio agisce sulla riga
dove sei — sulla cartella di lavoro apre l'albero delle cartelle. Esc tiene quello che vedi:
la schermata non torna più da sola, si riapre con `f12` da qualunque schermata di cb, o con
`cb --impostazioni`.

Le impostazioni stanno in `~/.claude/cb/impostazioni.json`. Le variabili d'ambiente
continuano a vincere su di esse, quindi niente di quanto scritto sotto cambia.

## Uso

`cb` si lancia al posto di `claude`. Lavori normalmente; quando premi la scorciatoia
compare l'albero dei rami. Ti muovi con le frecce, premi invio e scegli **cosa riportare
indietro**:

```
cosa riporto indietro?
▸ 1. la conversazione e i file
  2. solo la conversazione (i file restano come sono)
  3. solo i file (la conversazione resta dov'è)

  ←→  il prompt che hai scelto resta inviato, con la risposta che ha avuto
   r  [ ] ricordati questa scelta per le prossime volte
```

`↑↓` scelgono la voce (o le cifre `1-3`), invio conferma. Le prime due ripartono in un ramo
nuovo senza uscire dalla sessione; la terza non riavvia nemmeno Claude, riporta solo i file.
Accanto all'ora del prompt vedi quanto codice quel turno ha cambiato (`+42 -7`).

`←→` decidono una cosa a parte, che vale insieme a tutt'e tre: **dove finisce il prompt che
hai scelto**.

- *resta inviato, con la risposta che ha avuto* — il taglio cade dopo quel turno: riparti da
  lì con la risposta già data. È il modo di sempre.
- *torna nella barra, ancora da inviare* — il taglio cade **prima** del prompt: quel turno
  esce dalla conversazione, i file tornano a com'erano prima che partisse, e il testo ti
  ricompare nella barra di input da correggere e rimandare. È quello che fa il ripristino
  nativo di Claude (Esc Esc). Con «solo i file» vale solo la seconda metà, cioè se le
  modifiche di quel turno restano o se ne vanno.

`r` accende «ricordati questa scelta»: confermando, la preferenza finisce in
`~/.claude/cb/impostazioni.json` (`promptDaRimandare`) e il menu si apre già così le volte
dopo.

Riprendendo una conversazione da fuori (`cb -r`, `cb --scegli`, il tasto `r`) la scelta
sul prompt si fa lo stesso, frecce comprese: sparisce solo la casella. Lì vale per quella
volta, e si riparte **sempre** da «resta inviato» — una preferenza ricordata deciderebbe per
te proprio riaprendo una conversazione di mesi fa, cioè quando non te ne ricordi.

```
cosa riporto indietro?
▸ 1. la conversazione e i file
  2. solo la conversazione (i file restano come sono)
  3. solo i file (la conversazione resta dov'è)

  ←→  il prompt che hai scelto resta inviato, con la risposta che ha avuto
```

⚠️ Il ripristino dei file sovrascrive il lavoro non salvato successivo a quel messaggio.
Con `--senza-file` la voce preselezionata diventa «solo la conversazione».

```
cb                      Claude avvolto: Esc Esc apre l'albero
cb --scegli             prima chiede cartella e conversazione (vedi sotto)
cb --tasto f2           altra scorciatoia ("f2", "esc esc", "ctrl+alt")
cb --senza-file         cambiando ramo NON ripristina i file, solo la conversazione
cb --profilo <nome>     lancia con un profilo di variabili (vedi «Profili»)
cb --tasti              stampa i byte dei tasti premuti (diagnosi)
cb ls [filtro]          elenca le sessioni di tutti i progetti
cb tree <sessione>      albero dei rami di una sessione
cb open <sessione> [n]  riprendi da fuori, opzionalmente dal punto n
cb pick                 catalogo interattivo da fuori
cb prune [--esegui]     toglie ciò che cb lascia dietro: sessioni troncate, copie
                        dei file, commit automatici più vecchi di 7 giorni
                        (--giorni N). Senza --esegui dice solo cosa toglierebbe.
                        cb lo fa anche da solo, una volta al giorno, oltre i 2 mesi
cb --impostazioni       schermata delle impostazioni (la prima volta si apre da sola)
cb --version            numero di versione
```

### Variabili d'ambiente

| Variabile | A cosa serve |
|---|---|
| `CB_TASTO` | la scorciatoia che apre l'albero (`f2`, `esc esc`, `ctrl+alt`) |
| `CB_LINGUA` | lingua dell'interfaccia: `it` o `en`. Senza, decide il locale di sistema |
| `CB_RADICE` | radice dell'albero delle cartelle (default `~/Documents/REPOSITORY`, altrimenti la home) |
| `CB_CLAUDE_EXE` | percorso completo dell'eseguibile di Claude Code, per installazioni non standard |
| `CB_CARTELLA_SCELTA` | file in cui cb scrive la cartella scelta, per la shell chiamante |
| `CB_IMPOSTAZIONI` | percorso del file delle impostazioni, se lo vuoi altrove |
| `CB_GIORNI_PULIZIA` | età in giorni di ciò che la pulizia automatica toglie (default `60`, con `0` si spegne) |
| `CB_TITOLI_AI` | con `1` fa dare un nome alle conversazioni dall'AI (di suo spento) |
| `CB_SQUADRA` | con `0` spegne la squadra sulla cartella senza toccare `settings.json` |
| `CB_LIMITI` | percorso del file in cui la statusline salva i limiti d'uso |

Ordine di precedenza, per tutte: **variabile d'ambiente → file delle impostazioni → predefinito.**

Per fissare la scorciatoia una volta per tutte: `setx CB_TASTO "f2"` su Windows, oppure
`export CB_TASTO=f2` nel `.bashrc` / `.zshrc`.

### Scegliere cartella e conversazione all'avvio

Con `cb --scegli` cb mette due schermate davanti a Claude: l'albero delle cartelle sotto la
home (radice da `CB_RADICE`), dove `r` alterna avvio normale e ripresa, e —
in ripresa — l'elenco delle conversazioni di quella cartella, ognuna con il suo albero in
cima. `↑↓` scorrono le conversazioni, invio entra nell'albero, dove si sceglie il punto da
cui ripartire. Nel menu che compare lì la scelta su dove finisce il prompt c'è, ma parte
sempre da «resta inviato» e non si può far ricordare: vale per quella volta.

Perché non il selettore di `claude -r`: quello elenca i **file** di sessione, e siccome un
fork ne crea uno nuovo, i rami della stessa conversazione compaiono come conversazioni
diverse. Qui le sessioni si raggruppano per uuid di radice, e una conversazione è tutto il
suo albero.

#### Il nome delle conversazioni (spento di suo)

Nell'elenco una conversazione si riconosce dal titolo, e Claude Code ne scrive uno di rado —
misurato sulle sessioni di questo disco: 17 su 272. Per tutte le altre resta l'**ultimo
prompt**, che dice a cosa stavi lavorando ma è una frase a metà: «buonanotte push» non è il
nome di niente.

Acceso l'interruttore `nomi delle chat con ai` in `cb --impostazioni` (oppure
`titoliAi: true` nel file, o `CB_TITOLI_AI=1` per una volta), cb chiede il nome a Claude:
una riga a conversazione — il primo prompt e l'ultimo — e in cambio cinque parole. «buonanotte
push» diventa «Rimuovere pulsanti duplicati».

È **spento di suo** perché spende token tuoi, come gli altri due interruttori. Quanto poco:

- **una chiamata sola** per tutte le conversazioni senza nome, non una per conversazione — di
  `claude -p` il costo è quasi tutto fisso, quindi venti nomi costano quanto uno;
- il modello è **haiku**, e la chiamata parte senza definizioni degli strumenti, senza server
  MCP e senza il tuo `CLAUDE.md`: sono 243 token invece di 38.905, misurati sulla stessa
  domanda. Mezzo millesimo di dollaro invece di otto centesimi;
- il nome si genera **una volta sola** e resta in `~/.claude/cb/titoli.json`: riaprendo
  l'elenco non si spende più niente.

Parte quando l'elenco è già a video e i nomi compaiono quando arrivano (una ventina di secondi):
la schermata non aspetta, e se Claude non risponde restano i prompt di prima.

Le stesse due schermate si riaprono a sessione avviata premendo `r` — dall'albero, o
dall'avviso che compare quando un transcript ancora non c'è. Porta al navigatore delle
cartelle, dove lo stesso `r` alterna la ripresa di una conversazione e l'avvio di una
nuova: è la stessa domanda — da dove riparti — posta un passo più avanti. Così si cambia
conversazione, si cambia progetto o si riparte da zero senza chiudere Claude.

**`+` crea una cartella** dentro quella scelta: si scrive il nome, invio la fa. Il cursore ci
va sopra, ma sceglierla resta un gesto a parte — per quello serve invio. Un nome che non si può
usare (con dentro `\ / : * ? " < > |`, oppure `.` e `..`) non viene rifiutato in silenzio: il
campo resta aperto e dice cosa non va, così lo correggi invece di riscriverlo. Una cartella che
esiste già non è un errore: il cursore ci si sposta e basta. Serve per cominciare un progetto
nuovo senza uscire da Claude per fare un `mkdir`.

Se la variabile `CB_CARTELLA_SCELTA` punta a un file, cb ci scrive la cartella scelta: chi
lancia cb può leggerla all'uscita e spostarcisi (un processo figlio non può cambiare la
cartella corrente di chi lo ha lanciato).

Un tasto singolo (`f2`) scatta subito. Una scorciatoia ripetuta (`esc esc`) costa 300 ms
di ritardo sulla prima pressione, il tempo di capire se ne arriva una seconda. Le due
pressioni contano come scorciatoia se arrivano **entro un secondo**: passato quel tempo il
primo Esc è già stato inoltrato e vale come interruzione. Il rovescio è che due interruzioni
distinte, battute a meno di un secondo l'una dall'altra, aprono l'albero.

**Quale tasto scegliere.** I tasti funzione sono la scelta sicura: Claude Code non li usa,
e non li usa nemmeno l'editing da riga di comando. Evita `f10` e `f11`, che il terminale
intercetta per la barra dei menu e lo schermo intero. Le combinazioni con Ctrl sono quasi
tutte prese: dall'editing (`ctrl+a/e/k/u/w`), dalla cronologia (`ctrl+r`), dai comandi di
Claude Code (fra cui `ctrl+g`), e `ctrl+s`/`ctrl+q` sono il controllo di flusso del
terminale — con quelli lo schermo si blocca.

**I soli modificatori: `ctrl+alt`.** Non c'è nessun tasto da premere insieme, sono loro la
scorciatoia: si premono e si **lasciano senza digitare niente in mezzo**. Quel «senza digitare
niente» è tutto il trucco, ed è ciò che la rende usabile su una tastiera italiana: `AltGr+ò`
fa `@`, e la pressione di AltGr è identica a quella della scorciatoia — a distinguerle è solo
quello che succede dopo. Chi preme e scrive sta scrivendo; chi preme e lascia voleva l'albero.

**Vale anche AltGr**, che Windows manda **come** Ctrl + Alt destro: l'albero si apre con l'uno
come con l'altro. Erano due voci separate, e sceglierne una lasciava muto il tasto vicino senza
spiegare perché. `@` e `#` sono al sicuro in tutt'e due i casi: a proteggerli è la regola del
«dopo non scrivi nulla», non quale Alt hai premuto.

⚠️ Funziona solo dove il terminale manda i modificatori premuti **da soli**, cioè in
win32-input-mode (Windows Terminal). Altrove non arrivano affatto, e resteresti senza
scorciatoia: la schermata delle impostazioni lo dice mentre la scegli.

`<sessione>` accetta id completo, prefisso di id, o percorso del `.jsonl`.

### L'albero dentro la sessione

![L'albero di una conversazione vera, con il menu del ripristino aperto](https://cdn.jsdelivr.net/gh/sasha-bolea/claude-code-branching@master/assets/tree.png)

La conversazione scorre da sinistra a destra, un nodo per prompt; ogni biforcazione fa
scendere un ramo. Sotto l'albero c'è il prompt su cui sta il cursore, e sotto ancora la
storia che quel punto porta con sé fino alla radice.

```
  cb  rami di questa conversazione
  ──────────────────────────────────────────────────────────────────────
  ◯ riparti da qui   ┳ biforcazione   © compattata
  ──────────────────────────────────────────────────────────────────────

  ⬤━━━⬤━━━⬤━━━⬤━┳━⬤━━━⬤━━━⬤━━━⬤
                ┗━⬤━┳━⬤━━━◯
                    ┗━⬤━━━⬤━━━⬤

  ╭────────────────────────────────────────────────────────────────────╮
  │ 24-07 15:51  +42 -7  riparti da qui                                │
  │ l'app è diventata lentissima, il rendering della lista si blocca    │
  ╰────────────────────────────────────────────────────────────────────╯

  precedenti: 3
    24-07 15:40  aggiungi il filtro per data
    24-07 15:12  rimetti l'ordinamento per nome
    24-07 15:10  facciamo la lista dei clienti

  ──────────────────────────────────────────────────────────────────────
  ←→↑↓ wasd scegli il punto   invio riparti   c copia   p coda   n note   esc/canc esci
```

Nell'albero ci sono solo i prompt che hai scritto tu. Le notifiche dei task in background,
i promemoria di sistema, i comandi slash e il loro output non diventano nodi: nel transcript
sono record `user` come gli altri, ma non sono punti da cui abbia senso ripartire. Restano le
compattazioni (`©`), che dicono dove la storia è stata riassunta. Un turno che hai interrotto
non è un nodo a sé: il prompt che l'ha subita porta scritto `⎋ interrotto`, così sai che la
risposta che ti porti dietro è monca.

`←` `→` risalgono e scendono la conversazione, `↑` `↓` passano da un ramo all'altro della
stessa biforcazione. In alternativa `a` `d` e `w` `s`, se la mano preferisce restare sulle
lettere. Il cursore parte da dove sei adesso. Invio fa nascere un ramo nuovo da quel punto:
quello di prima resta dov'è.

**`c` copia il prompt su cui sta il cursore**, e in fondo a destra compare «copiato» per un
attimo. Copia il testo **intero**, a capo compresi: il riquadro ne mostra tre righe, e
selezionarlo col mouse ti darebbe solo quelle. Se la copia non riesce — su Linux serve
`xclip` — lo dice, invece di tacere lasciandoti credere di avere il testo in mano.

In nessuna schermata di cb il mouse è agganciato: il testo si seleziona e si copia come in un
terminale qualunque, senza tenere premuto shift. Il prezzo è che la rotella non scorre
l'albero — lo fanno le frecce.

**Due tasti per uscire, in ogni schermata di cb.** `esc` risale di un passo: dall'elenco delle
conversazioni torni alle cartelle, dal menu del ripristino torni all'albero — sbagliare tasto
non deve costarti l'uscita. `canc` invece esce da tutto e ti riporta dritto a Claude, da
qualunque profondità, senza risalire le schermate una per una.

**`i` apre le istruzioni della schermata in cui sei**: cosa fa, tutti i suoi tasti, e le cose
che una barra su una riga non può dire — perché nella coda si toglie con `ctrl+canc` e non con
`canc`, o perché le note stanno alla cartella e non alla conversazione. Si legge e si torna
dov'eri, senza perdere il punto in cui stavi. Nella coda e nelle note, dove `i` è una lettera
del testo che stai scrivendo, il tasto è `f1` — che funziona comunque in tutte le schermate.
Le barre dei tasti **non lo scrivono**: il posto l'hanno preso le impostazioni, e a dirti che
`i` c'è comunque è la schermata delle impostazioni stessa, che è l'unica in cui si arriva da
tutte le altre.

**`f12` apre le impostazioni da qualunque schermata** — lingua, cartella di lavoro,
scorciatoia, i due prompt automatici — e quando le chiudi torni dov'eri: la conversazione non
si muove e Claude non riparte. Anche `f12` vale ovunque, campi di testo compresi, perché è un
tasto funzione e non contende una lettera. Solo la lingua fa eccezione a metà: cambiata da
dentro una sessione vale dalla volta dopo, perché cb non si rilancia mentre stai lavorando.

I comandi da fuori (`cb tree`, `cb pick`, `cb open`) usano invece l'elenco verticale
numerato, perché `cb open <sessione> 3` ha bisogno di un numero a cui riferirsi:

```
 22  └─ ● 07-24 15:51  l'app è diventata lentissima ⑂3
 23     ├─ ○ 07-24 15:57  molto più fluido, ma ancora troppo scattoso
 24     │  └─ ○ 07-24 17:26  Ultraplan terminated…
 27     ├─ ○ 07-29 10:17  molto più fluido, ma ancora troppo scattoso
 28     └─ ● 07-29 10:18  era diventato molto più fluido ma ho mandato un altro prompt…
```

`●` ramo attivo · `○` ramo in disparte · `⑂n` biforcazione con n rami.

### La coda dei prompt

Un prompt mandato mentre Claude sta ancora rispondendo si accoda da solo, ma **quando** entra
nel contesto lo decide Claude: te ne accorgi perché l'indicatore di caricamento resta sopra
quello che hai appena scritto, e l'unico modo di forzarlo è Esc.

Con `p` dall'albero si apre una coda che tieni tu. Scrivi i prossimi prompt, li vedi in
elenco nell'ordine in cui partiranno, e ne parte **uno per turno**: ognuno vede il lavoro
fatto da quello prima.

```
  cb  coda dei prompt
  partono uno alla volta, quando Claude finisce un turno

  4 prompt in attesa

  ─────────────────────────────────────────────────────────────────────────────────────────
     1. sistemare il test che fallisce
  ─────────────────────────────────────────────────────────────────────────────────────────
     2. aggiornare il README  ⤼ salta
  ─────────────────────────────────────────────────────────────────────────────────────────
  ╭───────────────────────────────────────────────────────────────────────────────────────╮
  │  3. ‖ stop alzare il numero di versione█                                              │
  ╰───────────────────────────────────────────────────────────────────────────────────────╯
  ─────────────────────────────────────────────────────────────────────────────────────────
     4. fare il commit
  ─────────────────────────────────────────────────────────────────────────────────────────
    accoda prompt

  ─────────────────────────────────────────────────────────────────────────────────────────
  invio accoda  ←→ nel testo  ↑↓ scegli e modifica  ctrl+↑↓ sposta  ctrl+canc togli  esc  canc
```

Invio accoda quello che hai scritto e lascia il campo pronto per il prossimo. `↑` `↓` scelgono
un prompt della coda: **il riquadro si sposta su di lui e lo modifichi lì dentro**, come una
nota — accodarlo non è l'ultimo momento per correggerlo, e svuotarlo lo toglie. `←` `→` muovono
il cursore dentro al testo, `shift+invio` va a capo, `ctrl+↑` `ctrl+↓` spostano il prompt su e
giù, `ctrl+canc` lo toglie — backspace resta per correggere una lettera. In fondo c'è sempre il
posto per accodarne uno nuovo, ed è lì che la schermata si apre. Esc torna all'albero, dove
l'avevi lasciato.

Il prompt che partirà per primo è **arancione**: con uno stop o un salta di mezzo non è per
forza il primo dell'elenco, e un colore si vede senza doverlo leggere.

Due interruttori decidono cosa parte davvero, e sono diversi apposta:

- **`ctrl+s` — stop.** È una barriera: quel prompt e **tutti quelli dopo** restano fermi
  finché è acceso. Serve per «da qui in poi aspetta che te lo dica io».
- **`ctrl+x` — salta.** Riguarda un prompt solo, che viene scavalcato finché è acceso; quelli
  dopo continuano a partire. Serve per «questo non ancora».

Si accendono e si spengono con lo stesso tasto, seguono il prompt anche dopo un `/clear` o un
cambio ramo, e un prompt fermo o scavalcato si vede sbiadito nell'elenco: dov'è che la coda si
ferma si legge a colpo d'occhio.

**Dentro cb non serve installare niente.** Il prompt lo scrive cb stesso nella barra di
Claude, seguito da invio: esattamente come lo scriveresti tu, quindi diventa un prompt vero e
un nodo dell'albero da cui puoi ripartire.

Il momento non lo indovina leggendo lo schermo — cb non lo fa mai — ma dal **silenzio
dell'output**: finché Claude lavora l'indicatore si anima e i byte continuano ad arrivare;
quando l'output si ferma per un secondo e mezzo, la risposta è finita e parte il prossimo. Se
Claude è già fermo quando accodi, il prompt parte appena chiudi la schermata.

Finché stai digitando non viene iniettato niente: il testo si mescolerebbe a quello che stai
scrivendo, e l'invio manderebbe il miscuglio.

La coda è legata alla singola sessione, quindi due finestre aperte sulla stessa cartella non
si rubano i prompt. Un `/clear` e i cambi di ramo cambiano l'id di sessione: cb sposta la coda
da sola, e quello che avevi scritto ti segue.

L'hook `hooks/cb-coda.ps1` (più sotto) serve solo a far funzionare la coda **fuori** da cb, in
una sessione Claude lanciata a mano.

#### Quando i token finiscono

Una coda lunga e una finestra di cinque ore non sempre ci stanno insieme. Lasciata andare, la
coda continua a sparare anche dopo che la finestra si è chiusa, e ogni prompt che manda è
semplicemente speso.

Quando la finestra è **finita**, cb sospende la coda. Non prima: la coda si ferma quando i
token sono finiti, non quando stanno per finire — decidere al posto tuo che l'ultimo turno non
vale la pena sarebbe sbagliato, e magari quel turno era corto.

**La sospensione non finisce da sola quando la finestra riparte.** La finestra nuova è tua, e
la coda non se la prende: riparte al **tuo primo invio** dopo che la finestra è tornata. Un
invio prima del reset non riattiva niente — i token sono ancora finiti, e la coda tornerebbe a
sospendersi al controllo dopo.

Ci sono altri due modi in cui la coda riparte: **cambiando account o team**, e a **ogni
processo nuovo** (chiudi e riapri, o cambi ramo). Sono i due modi in cui i token tornano
senza aspettare, e il primo è proprio il motivo per cui si cambia account — i token del
primo sono finiti. Prima la coda restava bloccata dietro a un limite che riguardava
l'account di prima.

Sul cambio account c'è un dettaglio non ovvio: il file dei limiti lo scrive la statusline, che
gira dentro Claude, e dopo il cambio resta quello del vecchio account finché lei non gira di
nuovo. cb non se ne fida: un limite scritto **prima** del cambio vale come non saputo, cioè
come quando la statusline non è agganciata affatto, e la coda va avanti. I limiti del nuovo
account, appena arrivano, contano come sempre — e se sono esauriti davvero, la coda si
sospende di nuovo.

#### Cosa serve alla sospensione

**Una riga nella tua statusline**, perché è l'unico posto in cui Claude Code pubblica questo
dato: il JSON che passa al comando della statusline porta `rate_limits.five_hour`, con
`used_percentage` e `resets_at`. Nel transcript non c'è, e cb non legge mai lo schermo. Quindi
chi scrive la statusline salva quei due numeri dove cb va a cercarli:

```powershell
# Nella tua statusline, dopo aver letto il JSON in $j:
$cbDir = Join-Path $env:USERPROFILE '.claude\cb'
if (-not (Test-Path $cbDir)) { New-Item -ItemType Directory -Force $cbDir | Out-Null }
$dest = Join-Path $cbDir 'limiti.json'; $tmp = "$dest.tmp"
@{
    cinqueOre = @{ usato   = $j.rate_limits.five_hour.used_percentage
                   resetIl = $j.rate_limits.five_hour.resets_at }
} | ConvertTo-Json -Compress | Set-Content $tmp -Encoding UTF8
Move-Item $tmp $dest -Force        # atomica: cb può leggere a metà scrittura
```

Senza quel file la sospensione non succede, e la coda si comporta esattamente come
prima — un errore di lettura che ti fermasse la coda sarebbe peggio del problema che risolve.

Un limite, detto chiaro: se il CLI non arriva mai a segnare 100 esatto, la sospensione non
scatta e la coda spende l'ultimo prompt su un turno che può morire a metà. Quella percentuale è
l'unico segnale che c'è — cb non legge lo schermo, e nel transcript i limiti non compaiono.

### Le note

`n` dall'albero apre le note. Sono legate alla **cartella**, non alla conversazione: le stesse
note si vedono da ogni sessione aperta lì dentro, e restano dopo un `/clear`, un cambio ramo o
una finestra chiusa. È la differenza con la coda, e la ragione per cui esistono — una nota
serve proprio quando la conversazione in cui l'hai scritta è finita.

```
  cb  note
  di C:\Users\tizio\progetti\web — le stesse in ogni sessione qui

  2 note

  ────────────────────────────────────────────────────────────────────────────
    la 4310 e la 4311 sono prese da omniroute
  ────────────────────────────────────────────────────────────────────────────
    ricordati di pubblicare prima di toccare i profili
  ────────────────────────────────────────────────────────────────────────────
  ╭──────────────────────────────────────────────────────────────────────────╮
  │ sto scrivendo qui█                                                       │
  ╰──────────────────────────────────────────────────────────────────────────╯

  ────────────────────────────────────────────────────────────────────────────
  invio salva  shift+invio a capo  ctrl+invio manda  ctrl+f cerca  ↑↓ note  esc  canc
```

Una nota è **un testo e basta**, su quante righe vuoi. Aveva anche un titolo, e non serviva:
le note sono di una riga quasi sempre, e dargliene uno voleva dire scrivere due volte la stessa
cosa. Le note vecchie che il titolo ce lo avevano lo tengono come prima riga: niente si perde.

I tre invii fanno tre cose, e sono tutte azioni frequenti:

- **invio** salva la nota e apre subito la prossima, così ne scrivi una dietro l'altra senza
  toccare altro.
- **shift+invio** va a capo: una nota è un testo, non una riga.
- **ctrl+invio** porta la nota nella barra di input di Claude, **senza inviarla**: torni alla
  conversazione e il testo è lì, pronto da correggere, completare o mandare con un invio. La
  nota se ne va dall'elenco — l'hai usata, e ritrovarsela domani vorrebbe dire non sapere più
  se è ancora da fare. Il testo non si perde: è nella barra, e mandandolo diventa un nodo
  dell'albero.

`↑` `↓` si spostano fra le note, e quella su cui sei è modificabile subito, col cursore in
fondo al testo: la riapri per continuarla, non per riscriverla. `←` `→` muovono il cursore
dentro. Quello che stavi scrivendo viene salvato da solo quando ti muovi. **Per cancellare una
nota si svuota**, così non c'è un tasto in più da imparare.

**`ctrl+f` cerca** fra le note. `↑` `↓` passano fra le trovate, invio smette di cercare
lasciando selezionata quella su cui sei — pronta da modificare — e ctrl+invio la porta nella
barra senza nemmeno uscire dalla ricerca.

Le note stanno in `~/.claude/cb/note/<cartella>.json`, con lo stesso nome che Claude dà alle
cartelle dei transcript.

### La squadra: più istanze di Claude sulla stessa cartella

Due finestre di Claude Code aperte sullo stesso progetto non sanno l'una dell'altra: lavorano
sulla stessa copia di lavoro e si sovrascrivono i file senza accorgersene. Accesa la **squadra**
(`cb --impostazioni`, di suo spenta), cb le fa lavorare insieme.

**Le prese sui file.** Quando un'istanza sta per scrivere un file, quel file diventa suo **fino
alla fine del turno**. Un'altra che provi a scriverlo nello stesso momento viene fermata con un
motivo che dice chi ce l'ha e da quanto:

```
src/wrapper.js lo sta scrivendo l'istanza A (40s fa). Il suo turno non è finito.
Lavora su un altro file e torna a questo dopo.
```

La presa dura il turno e non la sessione: bloccare un file anche nelle ore in cui quell'istanza
sta ferma ad aspettarti vorrebbe dire bloccarlo quasi sempre. Finito il turno, il file torna di
tutti — non c'è niente da rilasciare a mano.

**Il tasto `l`** apre la schermata della squadra: chi c'è, cosa tiene adesso, e — fra un turno
e l'altro, quando non tiene niente — su quali file stava lavorando. Si legge, e c'è un tasto solo
che agisce: `x` libera il file scelto, per quando un rifiuto è sbagliato. Da fuori: `cb lavori`
e `cb lavori --libera <file>`.

**Anche da soli si riceve la regola.** Un'istanza che entra per prima sa comunque che la copia
di lavoro è condivisa e che un file in scrittura resta riservato: è quello che spiega un rifiuto
**prima** che arrivi, invece che dopo. Il testo è corto e si paga una volta per sessione.

**Come si accende.** Si accende l'interruttore `squadra sulla cartella` in `cb --impostazioni`
(f12), e basta: non c'è nessun JSON da modificare a mano e nessun secondo passo.

**L'interruttore è la verità, non un permesso.** cb rimette gli hook d'accordo con lui **a ogni
avvio**: se l'impostazione è accesa e gli hook non ci sono, li installa; se è spenta e ci sono,
li toglie. Serve perché un interruttore acceso una volta non garantisce niente per sempre —
acceso a mano nel file, o acceso da una versione di cb in cui l'installatore non esisteva
ancora, lasciava l'impostazione accesa e gli hook assenti. Cioè una funzione che sembra accesa e
non fa niente, che si scopre solo da due istanze che si sovrascrivono.

Costa una lettura di `settings.json` per avvio, e scrive solo quando serve davvero.

Dalla riga di comando, per chi preferisce o per guardare:

```
cb squadra               dice com'è: interruttore, hook, e se puntano al posto giusto
cb squadra --accendi     accende e installa
cb squadra --spegni      spegne e toglie
```

Gli hook stanno in `~/.claude/settings.json`, ed è così che la squadra vale anche per le istanze
lanciate con `claude` liscio. Tre cose che cb non tradisce quando li scrive:

- **non tocca niente che non sia suo** — le sue voci si riconoscono perché nominano
  `cb-hook.mjs`, tutto il resto si rilegge e si riscrive com'era;
- **un file che non riesce a leggere non lo riscrive** — un JSON rotto ferma l'installazione e
  te lo dice, invece di cancellare la tua configurazione per installare una comodità;
- **copia prima di scrivere**, accanto all'originale, e ti dice dove.

Accendere due volte non duplica niente, e dopo un aggiornamento di cb **corregge** il percorso
invece di aggiungergliene un altro accanto: un hook che nomina un file scomparso non parte, non
si lamenta, e la squadra sembrerebbe rotta senza motivo apparente. `cb squadra` lo dice.

L'hook esce sempre 0, qualunque cosa succeda: è l'unico che può **negare** una scrittura, e una
sua eccezione bloccherebbe ogni `Edit` di ogni sessione della macchina. Il caso peggiore
ammesso è «la squadra non fa niente».

⚠️ **Prezzi dichiarati.**

- **Un avvio di Node per ogni chiamata degli strumenti nel matcher.** Misurato su questa
  macchina, mediana su quindici esecuzioni: `node -e ""` ~110 ms a macchina libera, e l'hook
  ~95 ms in più — quindi **~200 ms per chiamata**. Di quei 95 ms nulla è logica: un evento che
  esce prima di ogni import costa esattamente come `node` nudo, e il resto è il caricamento dei
  moduli. L'avvio di Node non si comprime, e sotto carico tutto sale insieme (~350 ms + ~95).
  Per questo `Read`, `Grep` e `Glob` restano fuori dal matcher: sono i più frequenti e i più
  veloci, dove il rincaro peserebbe di più.
- **Passano dalle prese solo `Edit` e `Write`.** Un comando di shell che scrive un file —
  `sed -i`, una redirezione, uno script di build — non viene fermato. Coprire Bash vorrebbe
  dire indovinare quali file tocca un comando, e indovinare male vuol dire negare scritture
  legittime.
- `CB_SQUADRA=0` la spegne al volo, senza toccare `settings.json`.

Il registro sta in `~/.claude/cb/lavori/<cartella>/`.

## Come funziona

Quattro meccanismi. I tre che toccano i dati sono tutti additivi: niente viene cancellato.

0. **Claude gira dentro uno pseudo-terminale** (`node-pty`). `cb` sta tra la tastiera e
   Claude: inoltra tutto tranne la scorciatoia dell'albero. Non legge né interpreta mai
   ciò che Claude disegna — solo il transcript su disco — così un aggiornamento del CLI
   non lo rompe.

   I tasti vanno decodificati, non confrontati byte a byte: Claude attiva
   **win32-input-mode** (invia `ESC[?9001h`), quindi su Windows ogni tasto arriva come
   `ESC[Vk;Sc;Uc;Kd;Cs;Rc_` — Esc è `ESC[27;1;27;1;32;1_`, e arrivano anche gli eventi di
   rilascio. `src/tasti.js` gestisce le tre codifiche possibili (byte grezzi, kitty
   `ESC[27u`, win32) e normalizza tutto in un descrittore di tasto.

1. **L'albero si legge dai `.jsonl`.** Ogni record ha `parentUuid`: i rami sono già lì.
   Le forche tecniche (retry di tool) vengono filtrate, restano solo i ripristini veri.

2. **Il ramo nuovo è una sessione che cb scrive.** In modalità interattiva il CLI ignora
   `--resume-session-at` (e anche `last-prompt.leafUuid`): ricostruisce la conversazione
   dall'ultimo record messaggio del file, quindi scegliendo un punto intermedio ricomparivano
   sempre i turni successivi. Con `-p` invece taglia — l'help lo dice, *"use with --resume in
   print mode"*.

   `cb` scrive quindi un file di sessione nuovo con solo la catena fino alla **fine del turno
   scelto** (il prompt e la sua risposta), e lo riprende con `--resume`. Il file di partenza
   non viene toccato: i turni successivi restano nell'albero come ramo in disparte.

3. **Cambiando ramo i file tornano allo stato di quel turno**, automaticamente.

   Claude Code non usa git per i suoi checkpoint: salva copie **integrali** dei file in
   `~/.claude/file-history/<sessione>/`, annotandole nel transcript accanto ai messaggi.
   Ogni copia è il contenuto *precedente* alla modifica che l'ha generata, quindi lo stato
   di un file a un dato istante è la **prima copia successiva** a quell'istante.

   cb legge quell'archivio invece di chiamare il ripristino nativo: niente processo da
   lanciare, e soprattutto si guardano le copie di **tutta la famiglia** di sessioni —
   il comando nativo ne conosce una sola, mentre i rami di una conversazione stanno in file
   diversi. Riscontro: ricostruito lo stato all'inizio di una sessione vera, 20 file su 20
   identici byte per byte al commit che era HEAD in quel momento.

   Due limiti da conoscere: l'archivio copre **solo i file che Claude ha toccato**, e ha una
   scadenza di qualche settimana. Per il resto c'è l'hook dei commit (sotto).

4. **L'albero unisce tutta la famiglia di sessioni.** `--fork-session` crea un file nuovo
   che copia la storia **solo fino al punto di fork**: i rami abbandonati restano nel file
   di partenza e, guardando la sola sessione corrente, diventano invisibili. Riscontro su
   dati reali: sessione padre `ciao → come va? → come stai?`, figlia `ciao → buuu`,
   biforcazioni viste dalla figlia: **zero**.

   Il fork però copia i record **mantenendo gli stessi uuid** (87% di sovrapposizione
   misurata), e le sessioni parenti condividono lo stesso uuid di radice. `cb` raggruppa
   quindi i transcript per radice (`sessioniDellaFamiglia`, che legge solo la testa dei
   file) e unisce i nodi per uuid: l'albero completo riemerge. Ogni nodo si porta dietro le
   `origini`, così un ramo del padre viene ripreso dalla sessione giusta e la riattivazione
   viene scritta nel file giusto.

5. **I rami abbandonati vengono riattivati appendendo un `last-prompt`.**
   `--resume-session-at` cerca il messaggio nella catena attiva, che il CLI ricostruisce
   dall'ultimo `last-prompt.leafUuid`. Un nodo su un ramo abbandonato non è in quella
   catena e il CLI risponde `No message found`. Appendendo un `last-prompt` che punta
   alla foglia del ramo voluto, quel ramo torna percorribile. Vedi `src/attiva.js`.

## Agganciarlo al comando `claude`

Per non dover ricordarsi di scrivere `cb`, si può far passare `claude` attraverso di esso.
In PowerShell, dentro `$PROFILE`:

Fare un backup del profilo prima di modificarlo.

```powershell
function claude {
    $cbEntry = "C:/percorso/di/cb/bin/cb.js"
    $claudeShim = "$env:APPDATA/npm/claude.ps1"

    # Senza argomenti (o con -r) apri i selettori di cartella e conversazione.
    $scegli = @()
    if ($args.Count -eq 0 -or $args[0] -in @('-r', '--resume')) { $scegli = @('--scegli') }

    # cb ci scrive la cartella scelta: la shell ci si sposta all'uscita.
    $fileCartella = Join-Path ([IO.Path]::GetTempPath()) "cb-cartella-$PID.txt"
    Remove-Item $fileCartella -ErrorAction SilentlyContinue
    $env:CB_CARTELLA_SCELTA = $fileCartella

    try {
        if ((Test-Path $cbEntry) -and (Get-Command node -ErrorAction SilentlyContinue)) {
            & node $cbEntry @scegli -- @args
            if ($LASTEXITCODE -ne 78) { return }   # 78 = cb non è partito
        }
        & $claudeShim @args                        # ripiego: Claude diretto
    } finally {
        if (Test-Path $fileCartella) {
            $scelta = (Get-Content $fileCartella -Raw).Trim()
            Remove-Item $fileCartella -ErrorAction SilentlyContinue
            if ($scelta -and (Test-Path -LiteralPath $scelta)) { Set-Location -LiteralPath $scelta }
        }
        $env:CB_CARTELLA_SCELTA = $null
    }
}
```

Tre accorgimenti perché non possa peggiorare le cose:

- **Ripiego automatico**: se cb non parte esce con **78**, e la funzione rilancia Claude
  diretto. Un'uscita normale di Claude non usa quel codice, quindi non viene mai rilanciato
  per sbaglio. Se node non è installato cb non viene nemmeno tentato.
- **Usi non interattivi** (`-p`, `--print`, stdin non TTY): niente pseudo-terminale, cb
  esegue Claude direttamente. Altrimenti il pty sporcherebbe l'output negli script.
- **Argomenti**: tutto quello che segue `--` va a Claude, non a cb. Così `-r`, i prompt e
  i flag non collidono coi comandi di cb.

Con `--resume`/`--continue` l'id sessione lo sceglie Claude: cb non impone `--session-id` e
scopre la sessione dal transcript più recente della cartella.

Nota che nello snippet **non** c'è `--tasto`: la scorciatoia viene dalle impostazioni, quindi
per cambiarla basta `cb --impostazioni`. Mettendo `--tasto` qui la scelta fatta nella
schermata verrebbe scavalcata a ogni avvio e sembrerebbe non avere effetto — il flag vince di
proposito, essendo la scelta più esplicita.

Nota: il titolo della tab viene mantenuto (ConPTY lo sovrascriverebbe col percorso di
`claude.exe` a ogni avvio di processo, quindi a ogni cambio ramo).

## Usarlo insieme ad altri strumenti

cb possiede il terminale e legge i file di Claude Code. Che un altro strumento gli conviva
accanto dipende da **dove si mette**:

```
cb            ← sopra: possiede il terminale (pty, tasti, albero, transcript)
  claude      ← il CLI vero, invariato
    un proxy  ← sotto: intercetta le chiamate HTTP e sceglie il provider
```

**Sotto Claude Code** — proxy e router delle API (OmniRoute, claude-code-router, LiteLLM, un
gateway tuo). Funzionano senza cambiare niente. cb non fa nessuna chiamata di rete e passa
l'ambiente intero al pty, quindi `ANTHROPIC_BASE_URL` e il token arrivano al CLI intatti:

```powershell
$env:ANTHROPIC_BASE_URL = "http://localhost:20128/v1"
$env:ANTHROPIC_AUTH_TOKEN = "<il token del gateway>"
cb
```

L'albero, il taglio e il ripristino dei file continuano a funzionare anche se il turno l'ha
risposto un altro modello: il transcript `.jsonl`, i diff in `structuredPatch` e le copie in
`~/.claude/file-history/` li scrive il CLI, non chi ha risposto. Due cose da sapere: un router
con provider gratuiti «keyless» manda i tuoi prompt — e il codice che ci sta dentro — a terzi
che non hai scelto uno per uno; e un proxy che comprime le richieste significa che il contesto
che Claude ha davvero visto può essere meno di quello che l'albero mostra. Se un ramo sembra
smemorato, la causa sta lì, non in cb.

**Sopra Claude Code** — wrapper di terminale, TUI, multiplexer di sessioni. Di solito
confliggono, perché a cb servono tre cose in esclusiva:

1. **Lo stdin e il pty.** cb legge i tasti prima di Claude; due wrapper che vogliono lo stdin
   non convivono.
2. **L'eseguibile nativo.** cb cerca `claude.exe`, mai lo shim npm: node-pty non lancia i
   `.ps1`/`.cmd`. Uno strumento che espone solo uno shim o una funzione di shell non è
   lanciabile da cb.
3. **I transcript veri** in `~/.claude/projects/`. Uno strumento che reimplementa il client, o
   che tiene la conversazione in un formato suo, toglie a cb l'unica cosa che legge.

**Sopra cb** — questo invece è previsto: è così che funziona la funzione `claude` qui sopra.
Il contratto è il codice di uscita. **78** vuol dire che cb non è partito e il chiamante deve
ripiegare su Claude diretto; qualsiasi altro codice è l'uscita di Claude e non va rilanciato.

### Profili: cambiare provider senza perdere la conversazione

Impostare le variabili prima di lanciare cb funziona, ma per cambiarle bisogna uscire. Un
**profilo** è un insieme di variabili con un nome, e cb sa rilanciare Claude con un altro
profilo **senza muovere la conversazione**. È l'unica cosa che dalla shell non si può fare:
le variabili le legge il processo all'avvio, e il processo lo possiede cb.

In `~/.claude/cb/impostazioni.json`:

```json
{
  "profili": {
    "gateway": {
      "ANTHROPIC_BASE_URL": "http://localhost:20128",
      "ANTHROPIC_MODEL": "un-modello-del-gateway"
    },
    "diretto": {
      "ANTHROPIC_BASE_URL": null
    }
  }
}
```

`null` (o `""`) **toglie** la variabile invece di sovrascriverla: serve quando è l'ambiente
di partenza ad avere qualcosa che il profilo deve rimuovere.

Dall'albero, `m` apre l'elenco:

```
con quale profilo?
    Claude, come l'hai lanciato
  ▸ gateway
    diretto

  la conversazione resta dov'è: riparte solo il processo
```

Confermando, cb chiude Claude e lo riapre sulla **stessa** sessione con l'ambiente nuovo.
Nessun taglio, nessun ripristino di file: la conversazione continua dov'era. Per partire già
con un profilo: `cb --profilo gateway`.

Lo si sceglie anche negli altri due punti in cui l'albero non c'è:

- **prima del primo scambio**, dalla schermata che avvisa che il transcript non esiste ancora
  — è anzi il momento migliore, perché non c'è una conversazione da portarsi dietro;
- **nel navigatore delle cartelle**, dove `m` alterna i profili in intestazione come `r`
  alterna ripresa e avvio normale. Lì decidi dove lavorare e con cosa nello stesso passo, e
  Claude parte già configurato.

Ogni processo nasce dalla fotografia dell'ambiente che cb aveva all'avvio, con sopra il
profilo attivo. Per questo tornare a «Claude, come l'hai lanciato» rimette esattamente le
condizioni di partenza, e le variabili aggiunte da un profilo spariscono da sole.

Due cose da sapere:

- **I valori stanno in chiaro in un file di configurazione.** Per i segreti conviene lasciarli
  alla shell e mettere nel profilo solo ciò che non è una credenziale. cb non scrive mai i
  valori nel log: del cambio di profilo registra solo il nome.
- **Cambiare provider a conversazione lunga può fallire subito**, se il nuovo ha una finestra
  di contesto più piccola di quanto è già occupato. cb non può prevederlo, ma se il processo
  rilanciato muore entro pochi secondi te lo dice invece di sparire.

Senza `profili` nel file, `m` non apre niente: chi non li configura non vede la funzione.

Per verificare una configurazione in fretta, `cb ls` e `cb tree <sessione>` leggono solo il
disco: dopo qualche turno ti dicono subito se i transcript sono ancora quelli che cb si
aspetta.

## Commit automatici (opzionale, Windows)

`hooks/cb-commit.ps1` è un hook `Stop`: a ogni fine turno che ha modificato file, salva
**tutto il working tree** su un ref nascosto `refs/cb/<sessione>/auto`.

- Non compare in `git log`, `git branch`, `git tag`, `git status`
- Non tocca il branch su cui lavori né l'area di staging (usa un index temporaneo)
- Recupero a mano: `git show refs/cb/<sessione>/auto~2:percorso/file.js`

Nel corpo del commit finisce l'**uuid dell'ultimo messaggio del turno**: è l'aggancio fra
l'albero e lo storico del codice. Quando la copia nativa di un file è scaduta, cb risale da
quel punto al commit e ripesca il file da lì — un file per volta, non l'albero intero.

Installazione: aggiungi in `~/.claude/settings.json` sotto `hooks.Stop` (in coda agli
hook esistenti, senza sostituirli):

```json
{
  "type": "command",
  "command": "pwsh -NoProfile -ExecutionPolicy Bypass -File \"C:/percorso/di/cb/hooks/cb-commit.ps1\"",
  "timeout": 60
}
```

⚠️ L'hook gira su **ogni** sessione Claude in **ogni** repo git, non solo su questo progetto.
Non metterlo `async`: girando in parallelo potrebbe leggere il working tree mentre un cambio
ramo lo sta riscrivendo.

Non esiste ancora l'equivalente per macOS e Linux.

## Coda dei prompt fuori da cb (opzionale, Windows)

**Non serve se usi cb**: dentro il wrapper la coda parte da sola (vedi *La coda dei prompt*).
`hooks/cb-coda.ps1` è l'hook `Stop` che la fa funzionare in una sessione Claude lanciata a
mano: a fine turno prende il primo prompt in attesa, lo passa a Claude e lo toglie dall'elenco.

L'hook e cb non si pestano i piedi: cb mette `CB_CODA_PTY=1` nell'ambiente di Claude, e l'hook
la eredita e si fa da parte. Senza quella variabile — cioè fuori da cb — consegna lui.

Installazione: aggiungi in `~/.claude/settings.json` sotto `hooks.Stop`, **prima** di
`cb-commit.ps1` se hai anche quello — così il turno che il prompt farà proseguire viene
salvato quando finisce davvero:

```json
{
  "type": "command",
  "command": "pwsh -NoProfile -ExecutionPolicy Bypass -File \"C:/percorso/di/cb/hooks/cb-coda.ps1\"",
  "timeout": 15
}
```

⚠️ L'hook gira su **ogni** sessione Claude: se per quella sessione non c'è una coda, esce
subito senza scrivere niente.

Consegna con `{"decision":"block","reason":"<prompt>"}`, che è l'unico modo che gli hook danno
per far proseguire una conversazione. Il testo arriva quindi come motivo del blocco e **non**
come un prompt digitato: per questa strada nell'albero non diventa un nodo. È la differenza
con la consegna dentro cb, che invece lo scrive nella barra.

Le code stanno in `~/.claude/cb/coda/<sessione>.json`. Non esiste ancora l'equivalente per
macOS e Linux.

## Test

```
npm test
```

## Limiti noti

- Ogni cambio di ramo **riavvia il processo Claude**: non si può ricaricare una
  conversazione in un processo già avviato. Il wrapper lo rende invisibile, non lo evita —
  vedi il tempo di avvio della TUI a ogni salto. Fa eccezione «solo il codice», che non
  tocca la conversazione e quindi non riavvia niente.
- **Il ripristino copre solo i file che Claude ha toccato.** Le modifiche fatte a mano, da un
  altro terminale o da una build non sono nell'archivio: ripristinando un punto ottieni un
  albero misto. I commit automatici coprono tutto, ma oggi servono solo da ripiego per le
  copie scadute.
- **Nessun modo di guardare dentro agli archivi**: niente anteprima di cosa cambierà, niente
  annulla. Il ripristino non è atomico: se una scrittura fallisce a metà, l'albero resta misto.
- Rubare `Esc Esc` costa 300 ms di ritardo su un Esc singolo (l'interruzione), e sostituisce
  il menu di ripristino nativo — che oggi propone di *«ripristinare e biforcare al punto prima
  di…»*, quindi quello a cui rinunci non è più un semplice undo. **Meglio una scorciatoia a
  tasto singolo (`--tasto f2`)**: il ritardo sparisce e restano raggiungibili tutt'e due i
  menu, quello di cb su F2 e il nativo su Esc Esc. Non sono rivali — il nativo è la strada
  breve da dove sei, quello di cb serve a trovare un punto che non vedi più.
- Il salto è possibile solo dopo il primo turno: prima non esiste un transcript da leggere.
- `--resume-session-at` non è documentato: può cambiare a un aggiornamento del CLI.
- La parentela tra sessioni forkate vive nei campi `forkParentSessionId` scritti dal CLI;
  `cb` non li aggrega ancora in una vista cross-sessione.
- L'albero orizzontale fa partire ogni ramo dalla colonna in cui si è diramato: con
  biforcazioni molto avanti nella conversazione il ramo comincia a destra e va a capo
  presto. Si vede da dove nasce, si perde un po' di larghezza.
- I comandi da fuori (`tree`, `pick`, `open`) mostrano ancora l'elenco verticale numerato,
  non l'albero orizzontale.
- `node-pty` richiede il binario nativo di Claude, non lo shim npm. `cb` lo cerca da sé
  (prima i percorsi noti, poi il `PATH`); se l'installazione non è standard, imposta
  `CB_CLAUDE_EXE`.

## Sostenere il progetto

cb è gratuito, MIT, e scritto la sera. Se ti ha restituito una conversazione che davi per
persa, una stella sul repo non costa niente ed è ciò che permette agli altri di trovarlo.

Una segnalazione di bug vale più di una stella, però — soprattutto su macOS e Linux, dove le
prove passano ma nessuno ci ha ancora fatto girare un terminale vero.

## Licenza

MIT — vedi [LICENSE](LICENSE).
