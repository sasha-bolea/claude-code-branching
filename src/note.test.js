// Le prove scrivono su una cartella temporanea: le note di prova non devono
// toccare quelle vere di chi le esegue.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

process.env.CB_NOTE = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-note-'));

const {
  leggiNote,
  scriviNote,
  salvaNota,
  testoDaMandare,
  disegnaNote,
  applicaAzione,
  indiciVisibili,
  statoIniziale,
  apriNote,
  percorsoNote,
} = await import('./note.js');

const CARTELLA = 'C:\\Users\\tizio\\progetti\\web';
const ALTRA = 'C:\\Users\\tizio\\progetti\\api';

// I testi delle note, per non confrontare oggetti interi.
const righe = (cartella) => leggiNote(cartella).map((n) => n.corpo);

function testNoteVuoteEQuelleCheNonCiSono() {
  assert.deepEqual(leggiNote(CARTELLA), [], 'una cartella senza file non ha note');
  assert.deepEqual(leggiNote(null), [], 'e senza cartella nemmeno si prova a leggere');

  fs.mkdirSync(process.env.CB_NOTE, { recursive: true });
  fs.writeFileSync(percorsoNote(CARTELLA), '{ questo non e json', 'utf8');
  assert.deepEqual(leggiNote(CARTELLA), [], 'un file illeggibile non e un errore');

  // Una nota vuota non e' una nota, in nessuna delle forme che il file puo'
  // avere: la stringa e' il formato piu' vecchio, l'oggetto quello di adesso.
  fs.writeFileSync(
    percorsoNote(CARTELLA),
    JSON.stringify({ note: [{ corpo: 'un testo' }, { corpo: '' }, {}, '   ', 'stringa'] }),
    'utf8',
  );
  assert.deepEqual(righe(CARTELLA), ['un testo', 'stringa'], 'le vuote non entrano');
}

// **Le note scritte quando avevano un titolo non si perdono.** Il titolo diventa
// la prima riga del testo: il file su disco non si tocca — un formato che cambia
// si accetta, non si migra — e a leggerlo ci pensa `normalizza`.
function testIlTitoloVecchioDiventaLaPrimaRiga() {
  fs.writeFileSync(
    percorsoNote(CARTELLA),
    JSON.stringify({
      note: [
        { titolo: 'Porte', corpo: 'liberane una sotto la 3000' },
        { titolo: '', corpo: 'questa non ne aveva' },
        { titolo: 'solo il titolo', corpo: '' },
      ],
    }),
    'utf8',
  );

  assert.deepEqual(
    righe(CARTELLA),
    ['Porte\nliberane una sotto la 3000', 'questa non ne aveva', 'solo il titolo'],
    'il titolo scende in prima riga, e da solo diventa il testo',
  );

  // Riscrivendole, sul disco resta la forma nuova: il titolo non torna piu'.
  scriviNote(CARTELLA, leggiNote(CARTELLA));
  const salvato = JSON.parse(fs.readFileSync(percorsoNote(CARTELLA), 'utf8'));
  assert.ok(
    salvato.note.every((n) => n.titolo === undefined),
    'e riscritte non hanno piu un titolo',
  );
}

// Le note stanno alla **cartella**, non alla sessione: e' la ragione per cui
// esistono, e la differenza con la coda dei prompt.
function testLeNoteSonoDellaCartella() {
  scriviNote(CARTELLA, [{ corpo: 'note del web' }]);
  scriviNote(ALTRA, [{ corpo: 'note dell api' }]);

  assert.deepEqual(righe(CARTELLA), ['note del web']);
  assert.deepEqual(righe(ALTRA), ['note dell api'], 'due cartelle non si mescolano');

  // Il nome del file e' lo slug della cartella, lo stesso che usa Claude per i
  // transcript: l'archivio si legge a occhio.
  assert.match(percorsoNote(CARTELLA), /C--Users-tizio-progetti-web\.json$/);
}

function testSalvaEcancella() {
  scriviNote(CARTELLA, []);
  assert.equal(fs.existsSync(percorsoNote(CARTELLA)), false, 'nessuna nota, nessun file');

  salvaNota(CARTELLA, 0, { corpo: 'nota uno' });
  salvaNota(CARTELLA, 9, { corpo: 'nota due' });
  assert.deepEqual(righe(CARTELLA), ['nota uno', 'nota due'], 'un indice fuori aggiunge');

  salvaNota(CARTELLA, 0, { corpo: 'nota uno corretta' });
  assert.deepEqual(righe(CARTELLA)[0], 'nota uno corretta', 'un indice dentro sostituisce');

  // Gli spazi ai bordi si ripuliscono, come nella coda.
  salvaNota(CARTELLA, 9, { corpo: '  spazi intorno  ' });
  assert.equal(righe(CARTELLA)[2], 'spazi intorno');

  // Svuotare una nota e' il modo di cancellarla: nessun tasto in piu' da imparare.
  salvaNota(CARTELLA, 2, { corpo: '' });
  assert.deepEqual(righe(CARTELLA), ['nota uno corretta', 'nota due'], 'svuotata sparisce');

  // Una nota nuova lasciata vuota non si aggiunge: invio a vuoto non deve
  // riempire l'elenco di righe che non dicono niente.
  salvaNota(CARTELLA, 2, { corpo: '   ' });
  assert.equal(leggiNote(CARTELLA).length, 2, 'la nuova vuota non entra');
}

// Quello che arriva nella barra di Claude e' il testo della nota, e niente altro.
function testTestoDaMandare() {
  assert.equal(testoDaMandare({ corpo: 'liberane una' }), 'liberane una');
  assert.equal(testoDaMandare({ corpo: '  intorno  ' }), 'intorno', 'senza gli spazi ai bordi');
  assert.equal(testoDaMandare({ corpo: 'due\nrighe' }), 'due\nrighe', 'gli a capo restano');
  assert.equal(testoDaMandare({ corpo: '   ' }), '', 'niente da mandare');
}

// Tutta la logica della schermata sta in applicaAzione, quindi si prova senza
// terminale: quando una nota si salva, e cosa fanno i tre invii.
function testIlGiroDeiTreInvii() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });
  const scrivi = (testo) => [...testo].forEach((c) => batti('carattere', c));

  scrivi('la 4310');
  assert.deepEqual(leggiNote(CARTELLA), [], 'scrivendo non si salva ancora niente');

  batti('acapo');
  scrivi('la 4311');
  assert.equal(stato.bozza.corpo, 'la 4310\nla 4311', 'shift+invio va a capo');

  batti('invio');
  assert.deepEqual(righe(CARTELLA), ['la 4310\nla 4311'], 'invio salva');
  assert.equal(stato.bozza.corpo, '', 'e apre la nota nuova, con la bozza pulita');
  assert.equal(stato.indice, 1, 'in fondo all elenco');

  // Backspace cancella nel testo, non la nota.
  scrivi('sbagliatx');
  batti('cancella');
  scrivi('o');
  assert.equal(stato.bozza.corpo, 'sbagliato');

  // Invio a vuoto su una nota nuova non aggiunge una riga che non dice niente.
  batti('cancella');
  for (let i = 0; i < 20; i += 1) batti('cancella');
  batti('invio');
  assert.equal(leggiNote(CARTELLA).length, 1, 'invio a vuoto non aggiunge niente');
}

// Un testo incollato e' una nota sola, a capo compresi: prima ogni a capo
// arrivava come invio, e incollare tre righe faceva tre note (quando il blocco
// non veniva scartato in blocco dai marcatori del bracketed paste).
function testIncollareFaUnaNotaSola() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });

  // Quello che incolli resta tutto dentro la nota che stai scrivendo: spezzarlo
  // vorrebbe dire dividere un testo in punti che non hai scelto tu.
  batti('incolla', 'Porte del progetto\nla 4310 e la 4311\nla 4312 e libera');
  assert.equal(
    stato.bozza.corpo,
    'Porte del progetto\nla 4310 e la 4311\nla 4312 e libera',
    'tutto dentro, con i suoi a capo',
  );
  assert.deepEqual(leggiNote(CARTELLA), [], 'niente e stato salvato per conto suo');

  batti('invio');
  assert.deepEqual(
    righe(CARTELLA),
    ['Porte del progetto\nla 4310 e la 4311\nla 4312 e libera'],
    'una nota sola',
  );
}

// Le frecce ← → muovono il cursore dentro al testo, e da li' si scrive e si
// cancella: prima il testo si poteva solo allungare in fondo, e una parola
// sbagliata a meta' di una nota lunga costringeva a cancellare tutto il resto.
// Su e giu' restano il passaggio da una nota all'altra.
function testIlCursoreSiMuoveNelTesto() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });
  const scrivi = (testo) => [...testo].forEach((c) => batti('carattere', c));

  scrivi('Prte');
  assert.equal(stato.cursore, 4, 'scrivendo, il cursore sta in coda');

  // Tre frecce a sinistra e la lettera che mancava, subito dopo la P.
  batti('freccia', 'sinistra');
  batti('freccia', 'sinistra');
  batti('freccia', 'sinistra');
  assert.equal(stato.cursore, 1);
  scrivi('o');
  assert.equal(stato.bozza.corpo, 'Porte', 'la lettera entra dove sta il cursore');
  assert.equal(stato.cursore, 2, 'che si sposta di uno');

  // In testa la freccia si ferma, e il backspace non ha niente da togliere.
  for (let i = 0; i < 4; i += 1) batti('freccia', 'sinistra');
  assert.equal(stato.cursore, 0, 'il cursore si ferma in testa');
  batti('cancella');
  assert.equal(stato.bozza.corpo, 'Porte', 'e li backspace non mangia niente');

  // Salvata e riaperta, il cursore torna in fondo: la si riapre per continuarla,
  // non per riscriverla da capo.
  batti('invio');
  batti('freccia', 'su');
  assert.equal(stato.bozza.corpo, 'Porte');
  assert.equal(stato.cursore, [...stato.bozza.corpo].length, 'in fondo al testo');
}

function testLeFrecceSalvanoEsiSpostano() {
  scriviNote(CARTELLA, [{ corpo: 'prima' }, { corpo: 'seconda' }]);
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });

  assert.equal(stato.indice, 2, 'si apre sulla nota nuova');

  // Scrivendo qualcosa e poi salendo, quello che si e' scritto non si perde:
  // perderlo per una freccia sarebbe la cosa piu' sgradevole possibile.
  applicaAzione(stato, { tipo: 'carattere', valore: 'x' });
  batti('freccia', 'su');
  assert.equal(righe(CARTELLA).length, 3, 'la bozza e stata salvata');
  assert.equal(stato.bozza.corpo, 'seconda', 'e il cursore e su una nota che esiste');

  batti('freccia', 'su');
  assert.equal(stato.bozza.corpo, 'prima');
  batti('freccia', 'su');
  assert.equal(stato.indice, 0, 'in cima non si sale oltre');

  // Modificare una nota che esiste e confermare non ne aggiunge una: si
  // sostituisce.
  applicaAzione(stato, { tipo: 'carattere', valore: '!' });
  batti('invio');
  assert.deepEqual(righe(CARTELLA)[0], 'prima!', 'la nota e stata modificata');
  assert.equal(righe(CARTELLA).length, 3, 'e non se ne e aggiunta una');

  // Destra e sinistra non spostano fra le note: l'elenco e verticale, e li' le
  // frecce orizzontali muovono il cursore nel testo.
  const prima = stato.indice;
  batti('freccia', 'destra');
  assert.equal(stato.indice, prima);
}

function testMandaESce() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  stato.bozza = { corpo: 'aggiorna il README' };

  const esito = applicaAzione(stato, { tipo: 'manda' });
  assert.deepEqual(esito, { manda: 'aggiorna il README' }, 'ctrl+invio consegna il testo');
  // Mandata, la nota ha fatto il suo lavoro: se ne va. Il testo non si perde —
  // diventa un prompt, quindi un nodo dell'albero.
  assert.deepEqual(leggiNote(CARTELLA), [], 'la nota nuova mandata non si accumula');

  // E vale anche per una nota che era gia' in elenco.
  scriviNote(CARTELLA, [{ corpo: 'questa no' }, { corpo: 'da mandare' }]);
  const seconda = statoIniziale(CARTELLA);
  applicaAzione(seconda, { tipo: 'freccia', valore: 'su' }); // sulla seconda
  assert.deepEqual(applicaAzione(seconda, { tipo: 'manda' }), { manda: 'da mandare' });
  assert.deepEqual(righe(CARTELLA), ['questa no'], 'mandata, sparisce dall elenco');

  // A nota vuota non c'e' niente da mandare, e non e' un errore.
  const vuoto = statoIniziale(CARTELLA);
  assert.equal(applicaAzione(vuoto, { tipo: 'manda' }), null);
  assert.deepEqual(righe(CARTELLA), ['questa no'], 'e non tocca le altre');

  assert.equal(applicaAzione(vuoto, { tipo: 'annulla' }), 'indietro', 'esc risale di un passo');
  assert.equal(applicaAzione(vuoto, { tipo: 'esci' }), 'esci', 'canc esce da tutto');
}

function testDisegno() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  stato.note = [{ corpo: 'la porta 4310 e presa' }, { corpo: 'una nota qualunque' }];
  stato.indice = 2;
  stato.bozza = { corpo: 'riga uno\nriga due' };
  // Il cursore sta dove lo stato dice, non per forza in fondo: da quando le
  // frecce lo muovono, la schermata deve disegnarlo nel punto in cui la
  // prossima lettera andra' davvero a finire. Qui lo si mette in fondo, che e'
  // il caso di chi sta scrivendo.
  stato.cursore = stato.bozza.corpo.length;

  const disegno = disegnaNote(stato, { colonne: 90, altezza: 26 });
  const testo = disegno.join('\n');

  assert.equal(disegno.length, 26, 'la schermata riempie lo schermo esatto');
  assert.match(testo, /2 note/, 'dice quante sono');
  assert.match(testo, /di C:\\Users\\tizio\\progetti\\web/, 'e di quale cartella');
  assert.match(testo, /la porta 4310 e presa/);
  assert.match(testo, /una nota qualunque/);
  // Il separatore sta sopra ogni nota, compresa la prima: e' quello che apre
  // l'elenco.
  assert.match(disegno[5], /^ +─+$/, 'il separatore apre l elenco');
  assert.equal(
    disegno.filter((r) => /^ +─+$/.test(r)).length,
    4,
    'uno per nota, uno per il riquadro, e quello sopra la legenda',
  );
  // La nota su cui si scrive sta in un riquadro, come il prompt scelto
  // nell'albero e come la barra di stato di Claude Code.
  assert.match(testo, /╭─+╮/, 'il riquadro e attorno a quella attiva');
  assert.match(testo, /│ riga due█/, 'con il cursore dove sta davvero');
  // La legenda sta in fondo, e qui i tasti sono tanti: se non ci stanno su una
  // riga si spezza su due invece di perderne. Ogni tasto della schermata
  // compare, o sarebbe un tasto che non sai di avere.
  const barra = `${disegno[24]}${disegno[25]}`;
  for (const tasto of ['invio', 'shift+invio', '←→', 'ctrl+invio', 'ctrl+f', 'ctrl+canc', 'esc', 'canc']) {
    assert.ok(barra.includes(tasto), `la legenda nomina ${tasto}`);
  }
  assert.match(disegno[23], /^ +─+$/, 'col separatore sopra a tutt e due');

  // Con il cursore su una nota di prima, il posto della nota nuova resta
  // annunciato in fondo: senza, l'elenco sembrerebbe finire con l'ultima nota.
  stato.indice = 0;
  stato.bozza = { corpo: 'la porta 4310 e presa' };
  const suUnaVecchia = disegnaNote(stato, { colonne: 90, altezza: 26 });
  assert.match(suUnaVecchia.join('\n'), /nota nuova/, 'il posto della nota nuova si vede');
  // L'ultima riga piena **prima** del separatore che chiude la pagina: si conta
  // da li' e non dal fondo, perche' la legenda puo' essere alta una riga o due.
  const chiusura = suUnaVecchia.findLastIndex((r) => /^ +─+$/.test(r));
  const ultimaPiena = suUnaVecchia
    .slice(0, chiusura)
    .filter((r) => r.trim() !== '')
    .at(-1);
  assert.match(ultimaPiena, /nota nuova/, 'ed e in fondo all elenco');

  // Il riquadro vuoto porta il proprio nome: senza, non si saprebbe che i tasti
  // finiscono li' dentro.
  const nuova = disegnaNote(statoIniziale(CARTELLA), { colonne: 90, altezza: 20 }).join('\n');
  assert.match(nuova, /^ +│ █la nota +│$/m, 'il riquadro vuoto si annuncia');
  assert.match(nuova, /nessuna nota/, 'e a elenco vuoto lo dice');

  // Nessuna riga puo' eccedere la larghezza: una piu' lunga andrebbe a capo, e
  // il capo sfasa tutto il disegno sotto.
  stato.bozza.corpo = 'una nota molto piu lunga di quanto lo schermo sia largo, e va a capo';
  for (const riga of disegnaNote(stato, { colonne: 40, altezza: 14 })) {
    assert.ok(riga.length <= 40, `riga lunga ${riga.length}: ${riga}`);
  }
}

// Con qualche nota in archivio il riquadro non deve finire sotto il bordo dello
// schermo: si scriverebbe alla cieca. Lo scorrimento si ancora al riquadro, non
// all'inizio dell'elenco.
function testIlRiquadroRestaSempreVisibile() {
  scriviNote(CARTELLA, []);
  const stato = statoIniziale(CARTELLA);
  stato.note = Array.from({ length: 12 }, (_, i) => ({ corpo: `il testo della nota ${i + 1}` }));

  // Sulla nota nuova, in fondo: e' il caso in cui il riquadro e' piu' lontano
  // dall'inizio dell'elenco.
  stato.indice = 12;
  stato.bozza = { corpo: 'sto scrivendo qui' };
  const inFondo = disegnaNote(stato, { colonne: 90, altezza: 20 });
  assert.equal(inFondo.length, 20, 'la schermata riempie lo schermo esatto');
  assert.match(inFondo.join('\n'), /sto scrivendo qui/, 'il riquadro si vede');
  assert.match(inFondo.join('\n'), /╰─+╯/, 'compreso il bordo di sotto');
  assert.match(inFondo.join('\n'), /altre \d+ righe/, 'e si dice quante restano fuori');

  // Salendo su una nota di mezzo il riquadro si vede lo stesso.
  stato.indice = 5;
  stato.bozza = { corpo: 'quella di mezzo, modificata' };
  const inMezzo = disegnaNote(stato, { colonne: 90, altezza: 20 }).join('\n');
  assert.match(inMezzo, /quella di mezzo/, 'il riquadro si vede anche a meta elenco');
  assert.match(inMezzo, /╰─+╯/, 'con il suo bordo');

  // Anche su uno schermo molto basso, dove ci sta poco piu' del riquadro.
  const basso = disegnaNote(stato, { colonne: 90, altezza: 12 }).join('\n');
  assert.match(basso, /quella di mezzo/, 'e su uno schermo basso');
}

// Cancellare piu' note in una volta: si segnano con ctrl+spazio e si tolgono con
// ctrl+canc. Senza niente di segnato, ctrl+canc toglie quella sotto il cursore —
// cosi' segnare non e' obbligatorio per cancellarne una sola.
function testCancellazioneMultipla() {
  const cinque = () =>
    scriviNote(
      CARTELLA,
      Array.from({ length: 5 }, (_, i) => ({ corpo: `n${i + 1}` })),
    );

  cinque();
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });

  // Senza segni, ctrl+canc toglie quella sotto il cursore.
  batti('freccia', 'su'); // sull ultima (indice 4)
  assert.equal(stato.indice, 4);
  batti('togli');
  assert.deepEqual(righe(CARTELLA), ['n1', 'n2', 'n3', 'n4'], 'senza segni toglie quella corrente');

  // Segnandone piu' d'una, ctrl+canc le toglie tutte insieme.
  cinque();
  const secondo = statoIniziale(CARTELLA);
  const battiB = (tipo, valore) => applicaAzione(secondo, { tipo, valore });
  const suB = (n) => {
    for (let i = 0; i < n; i += 1) battiB('freccia', 'su');
  };

  suB(5); // in cima (indice 0)
  battiB('segna');
  battiB('freccia', 'giu');
  battiB('freccia', 'giu');
  battiB('segna'); // indice 2
  battiB('freccia', 'giu');
  battiB('freccia', 'giu');
  battiB('segna'); // indice 4
  assert.equal(secondo.segnate.size, 3, 'tre segnate');

  battiB('togli');
  assert.deepEqual(righe(CARTELLA), ['n2', 'n4'], 'toglie tutte quelle segnate, non solo la prima');
  assert.equal(secondo.segnate.size, 0, 'e i segni si azzerano');

  // Ripremendo ctrl+spazio il segno si toglie.
  cinque();
  const terzo = statoIniziale(CARTELLA);
  const battiC = (tipo, valore) => applicaAzione(terzo, { tipo, valore });
  battiC('freccia', 'su');
  battiC('segna');
  assert.equal(terzo.segnate.size, 1);
  battiC('segna');
  assert.equal(terzo.segnate.size, 0, 'il segno si toglie ripremendo');

  // La nota nuova non si segna: non esiste ancora.
  battiC('freccia', 'giu'); // giu' dall ultima si torna alla nota nuova
  assert.equal(terzo.indice, 5, 'sulla nota nuova');
  battiC('segna');
  assert.equal(terzo.segnate.size, 0, 'la nota nuova non si segna');
  // E ctrl+canc li' non toglie niente, invece di togliere l ultima per sbaglio.
  battiC('togli');
  assert.equal(leggiNote(CARTELLA).length, 5, 'e non cancella niente');

  // Il marchio sta dentro il rientro, non prima: segnare non sposta il testo di
  // lato, o le note segnate e quelle no non sarebbero piu' incolonnate.
  // Il cursore va spostato dopo aver segnato: la nota su cui sta si disegna nel
  // riquadro, non nell'elenco, e il marchio non si vedrebbe.
  const conSegno = statoIniziale(CARTELLA);
  applicaAzione(conSegno, { tipo: 'freccia', valore: 'su' });
  applicaAzione(conSegno, { tipo: 'segna' });
  applicaAzione(conSegno, { tipo: 'freccia', valore: 'su' });
  const disegno = disegnaNote(conSegno, { colonne: 90, altezza: 30 });
  const rigaSegnata = disegno.find((r) => r.includes('✗'));
  assert.match(rigaSegnata, /^ {2}✗ \S/, 'il marchio sta nel rientro di quattro colonne');

  // I segni sono indici: se l elenco cambia lunghezza si azzerano, o starebbero
  // su note diverse da quelle scelte.
  battiC('freccia', 'su');
  battiC('segna');
  assert.equal(terzo.segnate.size, 1);
  terzo.bozza = { corpo: '' }; // svuotata: sparisce, e gli indici scalano
  battiC('freccia', 'su');
  assert.equal(terzo.segnate.size, 0, 'cambiando il numero di note i segni si azzerano');
}

function testLaRicerca() {
  scriviNote(CARTELLA, [
    { corpo: 'la porta 4310 e presa' },
    { corpo: 'deploy: ricordati il passo delle migrazioni' },
    { corpo: 'la porta di servizio e chiusa' },
  ]);
  const stato = statoIniziale(CARTELLA);
  const batti = (tipo, valore) => applicaAzione(stato, { tipo, valore });
  const scrivi = (testo) => [...testo].forEach((c) => batti('carattere', c));

  assert.equal(stato.ricerca, null, 'appena aperta non si sta cercando');

  batti('cerca');
  assert.equal(stato.ricerca, '', 'ctrl+f apre la ricerca, ancora vuota');
  assert.deepEqual(indiciVisibili(stato), [0, 1, 2], 'e a filtro vuoto si vede tutto');

  // Cercando, i caratteri vanno nella ricerca e non nella nota.
  scrivi('port');
  assert.equal(stato.ricerca, 'port');
  assert.deepEqual(indiciVisibili(stato), [0, 2], 'trova nel testo delle note');
  assert.equal(stato.indice, 0, 'e il cursore va sulla prima trovata');

  // Le frecce passano fra le trovate, saltando quelle che il filtro esclude.
  batti('freccia', 'giu');
  assert.equal(stato.indice, 2, 'la freccia salta la nota che non corrisponde');
  batti('freccia', 'giu');
  assert.equal(stato.indice, 2, 'e in fondo alle trovate si ferma');

  // Maiuscole e minuscole non contano.
  for (let i = 0; i < 4; i += 1) batti('cancella');
  scrivi('DEPLOY');
  assert.deepEqual(indiciVisibili(stato), [1], 'la ricerca non guarda le maiuscole');
  assert.equal(stato.indice, 1, 'e il cursore la segue');

  // Invio smette di cercare lasciando il cursore sulla nota trovata: e' il senso
  // di aver cercato.
  batti('invio');
  assert.equal(stato.ricerca, null, 'invio chiude la ricerca');
  assert.equal(stato.indice, 1, 'e la nota trovata resta selezionata');
  assert.match(stato.bozza.corpo, /^deploy/, 'pronta da modificare');

  // Da qui i caratteri tornano nella nota, nel punto dove sta il cursore — che
  // aprendola e' la fine del testo.
  scrivi('!');
  batti('invio');
  assert.match(righe(CARTELLA)[1], /!$/, 'la nota trovata si modifica');

  // Una ricerca che non trova niente non seleziona niente e non rompe.
  batti('cerca');
  scrivi('zzz');
  assert.deepEqual(indiciVisibili(stato), [], 'nessuna corrispondenza');
  batti('freccia', 'giu');
  assert.match(
    disegnaNote(stato, { colonne: 90, altezza: 20 }).join('\n'),
    /nessuna nota corrisponde/,
    'e lo dice a schermo',
  );

  // Esc smette di cercare invece di uscire: e' il solito passo indietro.
  assert.equal(batti('annulla'), null, 'esc non chiude la schermata');
  assert.equal(stato.ricerca, null, 'chiude la ricerca');
  // Il secondo esc invece esce, perche' ora non si sta piu' cercando.
  assert.equal(batti('annulla'), 'indietro');
}

// Il ciclo vero con un terminale finto: e' l'unico modo di verificare che i tasti
// arrivino dove devono, compresi i tre invii nelle loro codifiche.
async function testCicloDeiTasti() {
  scriviNote(CARTELLA, []);
  const ingresso = new EventEmitter();
  ingresso.resume = () => {};
  ingresso.pause = () => {};
  const disegni = [];
  const uscita = new EventEmitter();
  uscita.write = (t) => disegni.push(t);
  uscita.columns = 90;
  uscita.rows = 24;

  const attesa = apriNote({ cartella: CARTELLA, ingresso, uscita });
  const batti = (testo) => ingresso.emit('data', Buffer.from(testo, 'latin1'));

  batti('prima riga');
  // shift+invio in codifica win32 (vk 13, shift fra i modificatori): a capo.
  batti('\x1b[13;28;13;1;16;1_');
  batti('seconda');
  batti('\r'); // invio semplice: salva
  assert.deepEqual(righe(CARTELLA), ['prima riga\nseconda'], 'i tre invii fanno tre cose');

  // Un ctrl da solo non ridisegna: cancellerebbe la selezione del testo.
  disegni.length = 0;
  batti('\x1b[17;29;0;1;8;1_');
  assert.equal(disegni.length, 0, 'ctrl da solo non ridisegna');

  // Esc risale di un passo.
  batti('\x1b');
  assert.equal(await attesa, 'indietro');
  assert.equal(ingresso.listenerCount('data'), 0, 'la schermata si stacca dallo stdin');

  // ctrl+invio in codifica kitty consegna la nota.
  const seconda = apriNote({ cartella: CARTELLA, ingresso, uscita });
  batti('da mandare');
  batti('\x1b[13;5u');
  assert.deepEqual(await seconda, { manda: 'da mandare' }, 'ctrl+invio manda la nota');

  // Canc esce da tutto.
  const terza = apriNote({ cartella: CARTELLA, ingresso, uscita });
  batti('\x1b[3~');
  assert.equal(await terza, 'esci');
}

const prove = [
  testNoteVuoteEQuelleCheNonCiSono,
  testIlTitoloVecchioDiventaLaPrimaRiga,
  testLeNoteSonoDellaCartella,
  testSalvaEcancella,
  testTestoDaMandare,
  testIlGiroDeiTreInvii,
  testIncollareFaUnaNotaSola,
  testIlCursoreSiMuoveNelTesto,
  testLeFrecceSalvanoEsiSpostano,
  testMandaESce,
  testDisegno,
  testIlRiquadroRestaSempreVisibile,
  testCancellazioneMultipla,
  testLaRicerca,
  testCicloDeiTasti,
];

for (const prova of prove) {
  await prova();
  console.log(`ok  ${prova.name}`);
}

fs.rmSync(process.env.CB_NOTE, { recursive: true, force: true });
console.log(`\n${prove.length} prove superate`);
