// Le note della cartella di lavoro: quello che vuoi ricordarti su un progetto,
// non su una conversazione.
//
// Sono legate alla **cartella**, non alla sessione: e' la differenza con la coda
// dei prompt (src/coda.js), e non e' un dettaglio di implementazione. Una nota
// serve proprio quando la conversazione in cui l'hai scritta e' finita — un
// /clear, un cambio ramo, una finestra chiusa — e la ritrovi in ogni sessione
// aperta li' dentro. La chiave e' lo slug della cartella, lo stesso che usa
// Claude per i suoi transcript (`slugProgetto`), cosi' il file si riconosce a
// occhio guardando l'archivio.
//
// Una nota e' **un testo e basta**, su quante righe vuoi. Il titolo c'e' stato e
// non serviva: la maggior parte delle note e' una riga sola, e darle un titolo
// voleva dire scriverla due volte — piu' un campo in cui il cursore doveva
// partire, un invio che scendeva da un campo all'altro, e una regola su cosa
// fosse salvabile. Tolto quello, la schermata e' la stessa della coda: un
// riquadro, un testo dentro.
//
// Le note vecchie che un titolo ce l'hanno non si perdono: entrando, il titolo
// diventa la **prima riga** del testo (vedi `normalizza`). Il file su disco non
// si tocca — un formato che cambia si accetta, non si migra.
//
// I tre invii fanno tre cose (vedi `azioniNote` in src/tasti.js): invio salva e
// apre la prossima, shift+invio va a capo, ctrl+invio manda la nota a Claude come
// prompt. Sono tutte azioni frequenti, ed e' il motivo per cui l'invio semplice
// tocca a quella che si fa piu' spesso: salvare.
//
// Come la coda, ogni operazione rilegge il file prima di scriverlo: due finestre
// aperte sulla stessa cartella vedono le stesse note, e tenerle in memoria
// significherebbe che l'ultima a scrivere cancella il lavoro dell'altra.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { azioniNote } from './tasti.js';
// `dentro` arriva con un altro nome: qui dentro esiste gia' una variabile che si
// chiama cosi' (le righe dentro al riquadro), e la sua dichiarazione piu' in
// basso metterebbe l'import in zona morta proprio dove serve.
import { inserisci, cancella, muovi, conCursore, dentro as dentroAlTesto } from './campo.js';
import { sovrapposizioneIstruzioni } from './istruzioni.js';
import { slugProgetto } from './percorsi.js';
import { T } from './lingua.js';
// Il riquadro arriva con un altro nome: qui dentro `riquadro` e' gia' la
// funzione che compone il testo della bozza, e che di quello di vista.js si serve
// per i bordi.
import {
  legendaSuRighe,
  aCapo,
  coloraTasti,
  tagliaVisibile,
  riquadro as disegnaRiquadro,
} from './vista.js';
import { arancione, arancioneForte, bianco, grigio, normale } from './stile.js';

// Cartella delle note, accanto alle altre cose di cb. La variabile CB_NOTE ha la
// precedenza: serve alle prove, che non devono scrivere sulle note vere.
// ritorna: percorso della cartella
export function cartellaNote() {
  return process.env.CB_NOTE || path.join(os.homedir(), '.claude', 'cb', 'note');
}

// File delle note di una cartella di lavoro.
// cartella: percorso assoluto della cartella di lavoro
// ritorna: percorso del .json
export function percorsoNote(cartella) {
  return path.join(cartellaNote(), `${slugProgetto(cartella)}.json`);
}

// Normalizza una nota letta dal disco.
//
// **Una nota vuota non e' una nota**: la regola sta qui e non nella schermata
// perche' valga su ogni strada — quello che si scrive, quello che si legge dal
// disco, quello che si manda a Claude.
//
// Tre forme entrano, una sola esce. La stringa e' il formato piu' vecchio;
// `{ corpo }` e' quello di adesso; `{ titolo, corpo }` e' quello di quando le note
// avevano un titolo, e li' **il titolo diventa la prima riga del testo**. Non si
// butta e non si migra il file: le note sono roba dell'utente, e una migrazione
// che sbaglia le perde. Il prezzo e' questa funzione, che costa molto meno.
// voce: quello che c'e' nel file, che potrebbe essere qualsiasi cosa
// ritorna: { corpo } | null se non e' una nota
function normalizza(voce) {
  if (typeof voce === 'string') return voce.trim() ? { corpo: voce } : null;
  if (!voce || typeof voce !== 'object') return null;
  const corpo = typeof voce.corpo === 'string' ? voce.corpo : '';
  const titolo = typeof voce.titolo === 'string' ? voce.titolo.trim() : '';
  // Si uniscono solo i pezzi che ci sono: un titolo senza corpo lasciava un a
  // capo in coda, cioe' una riga vuota dentro la nota.
  const unito = [titolo, corpo].filter((pezzo) => pezzo !== '').join('\n');
  return unito.trim() ? { corpo: unito } : null;
}

// Le posizioni delle note da mostrare, in ordine.
//
// Gli indici restano quelli dell'elenco vero, non della lista filtrata:
// e' con quelli che si salva, e rinumerarli vorrebbe dire scrivere sulla nota
// sbagliata appena il filtro cambia.
// stato: stato della schermata
// ritorna: array di indici dentro stato.note
export function indiciVisibili(stato) {
  const cerca = (stato.ricerca ?? '').trim().toLowerCase();
  const tutti = stato.note.map((_, i) => i);
  if (!cerca) return tutti;
  return tutti.filter((i) => stato.note[i].corpo.toLowerCase().includes(cerca));
}

// Le note di una cartella, nell'ordine in cui sono state scritte.
// Un file assente o illeggibile vale come nessuna nota: le note sono una
// comodita', e non devono poter impedire niente.
// cartella: cartella di lavoro
// ritorna: array di { corpo }
export function leggiNote(cartella) {
  if (!cartella) return [];
  try {
    const dati = JSON.parse(fs.readFileSync(percorsoNote(cartella), 'utf8'));
    if (!Array.isArray(dati?.note)) return [];
    return dati.note.map(normalizza).filter(Boolean);
  } catch {
    return [];
  }
}

// Scrive le note, creando la cartella se manca. Nessuna nota = nessun file,
// invece di un file vuoto che resta li' come avanzo.
// cartella: cartella di lavoro
// note: array di { corpo }
export function scriviNote(cartella, note) {
  if (!cartella) return;
  const percorso = percorsoNote(cartella);
  const pulite = note.map(normalizza).filter(Boolean);
  if (pulite.length === 0) {
    try {
      fs.unlinkSync(percorso);
    } catch {
      // gia' assente: e' lo stato che volevamo
    }
    return;
  }
  fs.mkdirSync(path.dirname(percorso), { recursive: true });
  fs.writeFileSync(percorso, `${JSON.stringify({ note: pulite }, null, 2)}\n`, 'utf8');
}

// Salva una nota, alla posizione data o in fondo.
//
// Una nota svuotata **sparisce**: e' cosi' che si cancella, senza un tasto in
// piu' da imparare. Vale anche per quella nuova, dove invio a vuoto non deve
// lasciare una nota vuota in elenco.
// cartella: cartella di lavoro
// indice: posizione da sostituire, o un indice fuori elenco per aggiungere
// nota: { corpo }
// ritorna: le note aggiornate
export function salvaNota(cartella, indice, nota) {
  const note = leggiNote(cartella);
  const pulita = normalizza({ corpo: nota.corpo.trim() });
  const dentro = indice >= 0 && indice < note.length;

  if (!pulita) {
    if (!dentro) return note; // nota nuova lasciata vuota: non se ne fa niente
    note.splice(indice, 1); // svuotata: e' il modo di cancellarla
  } else if (dentro) {
    note[indice] = pulita;
  } else {
    note.push(pulita);
  }

  scriviNote(cartella, note);
  return note;
}

// La nota come la si manda a Claude: il suo testo, e niente altro.
//
// Il testo finisce nella barra **non inviato**, quindi qualunque cosa esca da qui
// e' correggibile prima di partire.
// nota: { corpo }
// ritorna: testo del prompt, vuoto se la nota e' vuota
export function testoDaMandare(nota) {
  return nota.corpo.trim();
}

// Marchio delle note segnate per la cancellazione.
const SEGNO = '✗';

// Il corpo di una nota spezzato in righe da mostrare.
// Si divide **prima** sugli a capo che l'utente ha messo con shift+invio e solo
// dopo si manda a capo ogni pezzo: passando il corpo intero ad `aCapo` i suoi a
// capo si perderebbero, e due paragrafi diventerebbero un blocco solo.
// corpo: testo della nota
// larghezza: colonne disponibili
// ritorna: array di righe
function righeDelCorpo(corpo, larghezza) {
  return corpo.split('\n').flatMap((pezzo) => (pezzo ? aCapo(pezzo, larghezza) : ['']));
}

// Compone la schermata intera.
// Funzione pura come `disegna` in cartelle.js e `disegnaCoda`: si guarda senza
// terminale e si prova senza premere tasti.
// stato: { note, indice, bozza: { corpo }, cartella }
// ritorna: array di righe pronte da scrivere
export function disegnaNote(stato, { colonne = 100, altezza = 30 } = {}) {
  const larghezza = Math.max(20, colonne - 4);
  const taglia = (testo) => (testo.length > larghezza ? testo.slice(0, larghezza) : testo);
  // Il riquadro sta dentro il rientro di due colonne, con un respiro per parte.
  const larghezzaBox = Math.max(10, larghezza);
  const dentroBox = Math.max(6, larghezzaBox - 4);

  // L'indice oltre l'ultima nota e' la nota nuova: non e' un caso a parte da
  // gestire, e' la posizione in cui si sta sempre appena aperta la schermata.
  const nuova = stato.indice >= stato.note.length;
  // Cercando, i tasti vanno nella ricerca e non nella nota: la stringa vuota e'
  // «ricerca aperta senza niente scritto», che non e' come non cercare.
  const cercando = stato.ricerca !== null && stato.ricerca !== undefined;

  // Ogni nota e' separata dalla successiva da una riga: quella su cui si scrive
  // sta in un riquadro arancione, come il prompt scelto nell'albero e come la
  // barra di stato di Claude Code.
  const elenco = [];
  let fineBox = 0; // ultima riga del riquadro, per tenerlo dentro lo schermo
  const visibili = indiciVisibili(stato);
  // Il separatore sta **sopra ogni** nota, compresa la prima: e' quello che apre
  // l'elenco. Solo fra una nota e l'altra, la prima sembrerebbe attaccata al
  // conto qui sopra invece di essere il primo elemento di una serie.
  for (const i of visibili) {
    const nota = stato.note[i];
    elenco.push(`  ${grigio('─'.repeat(larghezzaBox))}`);
    if (i === stato.indice) {
      elenco.push(...riquadro(stato.bozza, stato.cursore));
      fineBox = elenco.length - 1;
    } else {
      // Una nota segnata porta un marchio davanti alla prima riga: e' l'unica
      // cosa che dice quali sparirebbero premendo ctrl+canc, e va vista a colpo
      // d'occhio prima di premere.
      // Il marchio sta **dentro** il rientro di quattro colonne, non prima: cosi'
      // segnare non sposta il testo di lato e le note restano incolonnate.
      const marchio = stato.segnate.has(i) ? `  ${arancioneForte(SEGNO)} ` : '    ';
      righeDelCorpo(nota.corpo, larghezza - 4).forEach((riga, r) => {
        elenco.push(`${r > 0 ? '    ' : marchio}${grigio(riga)}`);
      });
    }
  }

  if (cercando && visibili.length === 0) {
    elenco.push(`  ${grigio('─'.repeat(larghezzaBox))}`, `    ${grigio(T.note.nessunaCorrispondenza)}`);
  }

  // Cercando, la nota nuova non c'entra: si sta guardando quello che c'e' gia'.
  if (!cercando) {
    elenco.push(`  ${grigio('─'.repeat(larghezzaBox))}`);
    if (nuova) {
      elenco.push(...riquadro(stato.bozza, stato.cursore));
      fineBox = elenco.length - 1;
    } else {
      // Con il cursore su una nota di prima, il posto della nota nuova resta
      // annunciato in fondo: e' cosi' che si sa che scendendo si torna a
      // scrivere, invece di credere che l'elenco finisca con l'ultima nota.
      elenco.push(`    ${grigio(T.note.nuova)}`);
    }
  }

  // Lo scorrimento si ancora al **riquadro**, non all'inizio dell'elenco: con
  // qualche nota in archivio quella su cui si scrive finirebbe sotto il bordo
  // dello schermo, e si scriverebbe alla cieca. La finestra tiene l'ultima riga
  // del riquadro come ultima riga visibile.
  //
  // Quante righe restano fuori si dice, ma **nell'intestazione**: un avviso messo
  // dentro la finestra si mangerebbe una riga del riquadro, cioe' proprio quella
  // che si voleva tenere.
  //
  // La legenda si compone **prima**: puo' occupare piu' di una riga, e sono
  // righe che l'elenco non ha. Contandone sempre una, il riquadro scivolerebbe
  // sotto il bordo proprio sugli schermi stretti, dove la legenda si allunga.
  const legenda = legendaSuRighe(cercando ? T.note.legendeRicerca : T.note.legende, larghezza);
  const TESTATA = 5; // le due righe d'intestazione, una vuota, il conto, una vuota
  const spazio = Math.max(1, altezza - 1 - legenda.length - TESTATA);
  const da = Math.max(0, fineBox - spazio + 1);
  const fuori = da + Math.max(0, elenco.length - (da + spazio));

  // Cercando, al posto del conto delle note c'e' il campo di ricerca con quante
  // ne ha trovate: e' la stessa riga perche' dice la stessa cosa — quante note
  // hai davanti — e spostarla farebbe saltare tutto il disegno sotto.
  // Quante ne sono segnate si dice accanto al conto: e' il numero che ctrl+canc
  // toglierebbe, e va saputo anche quando quelle segnate sono scorse via.
  const segnate = stato.segnate.size > 0 ? `  ${arancioneForte(T.note.quanteSegnate(stato.segnate.size))}` : '';
  const conto = cercando
    ? `${arancione(T.note.cerca)}${bianco(stato.ricerca)}${arancioneForte('█')}  ${grigio(T.note.quanteTrovate(visibili.length))}${segnate}`
    : `${normale(taglia(stato.note.length === 0 ? T.note.vuota : T.note.quante(stato.note.length)))}${segnate}${
        fuori > 0 ? `  ${grigio(T.note.fuoriSchermo(fuori))}` : ''
      }`;

  const righe = [
    `  ${arancioneForte('cb')}  ${normale(taglia(T.note.titolo))}`,
    `  ${grigio(taglia(T.note.sottotitolo(stato.cartella ?? '')))}`,
    '',
    // Come nella coda: il conto si taglia sulle colonne visibili, o sommandogli
    // le segnate e le righe fuori schermo puo' superare il terminale.
    `  ${tagliaVisibile(conto, larghezza)}`,
    '',
    ...elenco.slice(da, da + spazio),
  ];

  // Il riquadro attorno alla nota che si sta scrivendo, col cursore dentro: e'
  // l'unico segnale di dove stanno finendo i tasti.
  // bozza: { corpo }
  // posizione: dove sta il cursore nel testo
  // ritorna: array di righe
  function riquadro(bozza, posizione) {
    const cursore = arancioneForte('█');

    // Vuoto, il riquadro porta il proprio nome in grigio: e' quello che dice che
    // i tasti finiranno li' dentro.
    const vuoto = () => `${cursore}${grigio(T.note.corpo)}`;

    // Il cursore sta dove sta davvero, non per forza in fondo: da quando le
    // frecce lo muovono, disegnarlo sempre in coda direbbe una bugia proprio sul
    // punto in cui la prossima lettera andra' a finire.
    //
    // Si infila nel testo **prima** di mandarlo a capo, cosi' finisce sulla riga
    // giusta — ma come segnaposto e non gia' colorato: le sequenze ANSI si
    // contano come caratteri, e il capo cadrebbe nel posto sbagliato. Il colore
    // arriva dopo, spezzando la riga sul segnaposto: colorare tutto in un pezzo
    // solo non si puo', perche' il reset del cursore spegnerebbe il bianco di
    // quello che viene dopo.
    const SEGNAPOSTO = '\u0000';
    const conIlCursore = (testo) => conCursore(testo, dentroAlTesto(testo, posizione), SEGNAPOSTO);
    const vestita = (riga) => {
      const dove = riga.indexOf(SEGNAPOSTO);
      if (dove < 0) return bianco(riga);
      return `${bianco(riga.slice(0, dove))}${cursore}${bianco(riga.slice(dove + 1))}`;
    };

    // Il testo va a capo da se', ma il cursore occupa una colonna: senza
    // toglierla, la riga che finisce esatta sul bordo sfora di uno.
    const righeCorpo = bozza.corpo
      ? righeDelCorpo(conIlCursore(bozza.corpo), dentroBox - 1).map(vestita)
      : [vuoto()];

    // Il riquadro e' quello di vista.js, lo stesso che disegna il campo della
    // coda: bordi e riempimento stanno in un posto solo. Con un campo solo le due
    // schermate sono ormai la stessa cosa, che era il punto.
    return disegnaRiquadro(righeCorpo, larghezzaBox);
  }

  // La legenda in fondo allo schermo, come in ogni altra schermata: l'elenco
  // cresce a ogni nota, e una legenda che scende si legge peggio.
  //
  // Su piu' righe se serve, come nella coda: qui i tasti sono tanti, e
  // accorciare fino a farceli stare su una riga sola voleva dire buttarne via.
  const corpo = righe.slice(0, Math.max(0, altezza - 1 - legenda.length));
  while (corpo.length < altezza - 1 - legenda.length) corpo.push('');
  // I tasti in arancione, come in ogni altra schermata: e' quello che si cerca
  // con l'occhio quando si vuole solo sapere che cosa premere.
  corpo.push(`  ${grigio('─'.repeat(larghezza))}`);
  for (const riga of legenda) corpo.push(`  ${coloraTasti(taglia(riga))}`);
  return corpo;
}

// Applica un'azione allo stato delle note.
//
// Separata dal ciclo dei tasti perche' e' tutta la logica della schermata, e
// cosi' si prova senza terminale: dove sta il cursore, quando una nota si
// salva, cosa succede a un invio a vuoto.
// stato: { note, indice, bozza, ricerca, cartella }
// azione: quella prodotta da azioniNote
// ritorna: 'indietro' | 'esci' | { manda } quando la schermata deve chiudersi,
//          altrimenti null
export function applicaAzione(stato, azione) {
  if (azione.tipo === 'esci') return 'esci';

  // Cercando la schermata e' un'altra: i tasti scrivono la ricerca, le frecce
  // passano fra le note trovate, e Esc chiude la ricerca invece di uscire — e'
  // il solito passo indietro, ma il passo qui e' questo.
  if (stato.ricerca !== null && stato.ricerca !== undefined) {
    if (azione.tipo === 'annulla' || azione.tipo === 'invio') return chiudiRicerca(stato);
    if (azione.tipo === 'cerca') return chiudiRicerca(stato);
    if (azione.tipo === 'carattere') {
      stato.ricerca += azione.valore;
      return vaiAllaPrimaTrovata(stato);
    }
    // Cercando, un incolla e' una parola da cercare: gli a capo diventano spazi,
    // perche' la ricerca e' una riga.
    if (azione.tipo === 'incolla') {
      stato.ricerca += azione.valore.replace(/\n+/g, ' ');
      return vaiAllaPrimaTrovata(stato);
    }
    if (azione.tipo === 'cancella') {
      stato.ricerca = stato.ricerca.slice(0, -1);
      return vaiAllaPrimaTrovata(stato);
    }
    if (azione.tipo === 'freccia') {
      // Solo su e giu': destra e sinistra qui non hanno dove andare, e
      // `scorriTrovate` le avrebbe prese per un "giu'" — una freccia orizzontale
      // faceva saltare alla nota dopo senza che nessuno l'avesse chiesto.
      if (azione.valore !== 'su' && azione.valore !== 'giu') return null;
      scorriTrovate(stato, azione.valore);
      return null;
    }
    // Mandare una nota trovata e' proprio il motivo per cui la si e' cercata.
    if (azione.tipo === 'manda') return mandaLaBozza(stato);
    // Segnare e cancellare valgono anche cercando: e' spesso il modo piu' rapido
    // di trovare quelle da buttare.
    if (azione.tipo === 'segna') return segna(stato);
    if (azione.tipo === 'togli') return togliSegnate(stato);
    return null;
  }

  if (azione.tipo === 'annulla') return 'indietro';

  // Aprendo la ricerca si salva quello che si stava scrivendo, come per le
  // frecce: perderlo per un ctrl+f sarebbe sgradevole e senza motivo.
  if (azione.tipo === 'cerca') {
    stato.note = salvaEAllinea(stato);
    stato.ricerca = '';
    return vaiAllaPrimaTrovata(stato);
  }

  if (azione.tipo === 'manda') return mandaLaBozza(stato);
  if (azione.tipo === 'segna') return segna(stato);
  if (azione.tipo === 'togli') return togliSegnate(stato);

  // Scrivere, cancellare e incollare avvengono nel punto del cursore: le frecce
  // ← → lo muovono, e senza inserire li' correggere una parola in mezzo a una
  // nota lunga vorrebbe dire cancellare tutto quello che viene dopo.
  const scrivi = (aggiunta) => {
    const dopo = inserisci(stato.bozza.corpo, stato.cursore, aggiunta);
    stato.bozza.corpo = dopo.testo;
    stato.cursore = dopo.cursore;
    return null;
  };

  if (azione.tipo === 'carattere') return scrivi(azione.valore);

  // Un incolla e' una nota sola, con i suoi a capo dentro: prima si spezzava in
  // una nota per riga, perche' ogni a capo arrivava come un invio. Quello che
  // incolli resta tutto dentro la nota che stai scrivendo — spezzarlo vorrebbe
  // dire dividere un testo in punti che non hai scelto tu.
  if (azione.tipo === 'incolla') return scrivi(azione.valore);

  if (azione.tipo === 'cancella') {
    const dopo = cancella(stato.bozza.corpo, stato.cursore);
    stato.bozza.corpo = dopo.testo;
    stato.cursore = dopo.cursore;
    return null;
  }

  if (azione.tipo === 'acapo') return scrivi('\n');

  if (azione.tipo === 'invio') {
    // L'invio salva e apre la nota nuova, cosi' si scrive di seguito senza
    // toccare altro.
    stato.note = salvaEAllinea(stato);
    apriNuova(stato);
    return null;
  }

  if (azione.tipo === 'freccia') {
    // Destra e sinistra muovono il cursore dentro al testo, su e giu' passano da
    // una nota all'altra: due cose diverse su tasti diversi, come nella coda.
    if (azione.valore === 'sinistra' || azione.valore === 'destra') {
      stato.cursore = muovi(stato.bozza.corpo, stato.cursore, azione.valore);
      return null;
    }
    if (azione.valore !== 'su' && azione.valore !== 'giu') return null;
    // Spostandosi si salva quello che si stava scrivendo: perderlo per una
    // freccia sarebbe la cosa piu' sgradevole che questa schermata puo' fare.
    const note = salvaEAllinea(stato);
    // La nota puo' essere sparita (svuotata) o essere nata adesso: l'indice si
    // ricalcola sull'elenco vero, non su quello di prima.
    const spostato = stato.indice + (azione.valore === 'su' ? -1 : 1);
    stato.note = note;
    vaiA(stato, Math.max(0, Math.min(note.length, spostato)));
    return null;
  }

  return null;
}

// Manda la bozza a Claude come prompt, e la toglie dalle note.
//
// Mandata, la nota ha fatto il suo lavoro: era un promemoria di qualcosa da
// chiedere, e adesso lo stai chiedendo. Lasciarla in elenco vorrebbe dire
// ritrovarsela domani senza sapere se e' ancora da fare, e cancellarla a mano
// sarebbe un secondo gesto per una cosa gia' decisa.
//
// Non e' una perdita: il testo diventa un prompt vero e quindi un nodo
// dell'albero, cioe' resta nella conversazione — che e' il posto dove serve
// ritrovarlo, insieme alla risposta.
// stato: stato della schermata
// ritorna: { manda } se c'e' qualcosa da mandare, altrimenti null
function mandaLaBozza(stato) {
  const testo = testoDaMandare(stato.bozza);
  if (!testo) return null; // niente da mandare: il tasto non e' un errore
  // Svuotare una nota e' il modo di cancellarla, e vale anche qui: su una nota
  // nuova (indice fuori elenco) non toglie niente, che e' giusto.
  const prima = stato.note.length;
  stato.note = salvaNota(stato.cartella, stato.indice, { corpo: '' });
  if (stato.note.length !== prima) stato.segnate.clear(); // gli indici sono scalati
  return { manda: testo };
}

// Salva la bozza e tiene allineate le note segnate.
//
// Le segnate sono indici, e un salvataggio puo' spostarli: svuotando una nota
// questa sparisce e tutte quelle dopo scalano di uno, quindi i segni resterebbero
// su note diverse da quelle scelte — e ctrl+canc ne cancellerebbe di sbagliate.
// Quando il numero di note cambia i segni si azzerano: e' l'unica cosa
// sicuramente giusta, e chi stava segnando se ne accorge subito.
// stato: stato della schermata
// ritorna: le note aggiornate
function salvaEAllinea(stato) {
  const prima = stato.note.length;
  const note = salvaNota(stato.cartella, stato.indice, stato.bozza);
  if (note.length !== prima) stato.segnate.clear();
  return note;
}

// Segna o desegna la nota su cui sta il cursore.
// La nota nuova non si segna: non esiste ancora, e cancellarla vorrebbe dire
// niente.
// stato: stato della schermata
// ritorna: null
function segna(stato) {
  if (stato.indice >= stato.note.length) return null;
  if (stato.segnate.has(stato.indice)) stato.segnate.delete(stato.indice);
  else stato.segnate.add(stato.indice);
  return null;
}

// Cancella le note segnate, o quella su cui sta il cursore se non ce n'e' nessuna.
//
// Il ripiego sulla nota corrente serve a non rendere obbligatorio segnare per
// cancellarne una sola. Segnare resta il modo di cancellarne piu' d'una, e nel
// farlo e' anche la conferma: le vedi marcate prima di premere.
//
// Si toglie **dall'indice piu' alto al piu' basso**, o togliendo la prima tutte
// le altre scalerebbero di uno e si cancellerebbe la nota sbagliata.
// stato: stato della schermata
// ritorna: null
function togliSegnate(stato) {
  const daTogliere = stato.segnate.size > 0 ? [...stato.segnate] : [stato.indice];
  const validi = daTogliere.filter((i) => i >= 0 && i < stato.note.length).sort((a, b) => b - a);
  if (validi.length === 0) return null;

  const note = leggiNote(stato.cartella);
  for (const i of validi) note.splice(i, 1);
  scriviNote(stato.cartella, note);

  stato.note = leggiNote(stato.cartella);
  stato.segnate.clear();
  // Il cursore va dove stava, o in fondo se quello che c'era non c'e' piu'.
  vaiA(stato, Math.min(validi[validi.length - 1], stato.note.length));
  return null;
}

// Chiude la ricerca lasciando il cursore dove e' arrivato.
// Il filtro sparisce ma la nota trovata resta selezionata e modificabile: e' il
// senso di aver cercato, e tornare in cima vanificherebbe la ricerca.
// stato: stato della schermata
// ritorna: null, che vuol dire «la schermata resta aperta»
function chiudiRicerca(stato) {
  stato.ricerca = null;
  return null;
}

// Porta il cursore sulla prima nota che corrisponde alla ricerca.
// Serve a ogni carattere digitato: il filtro cambia, e il cursore potrebbe essere
// rimasto su una nota che non compare piu'.
// stato: stato della schermata
// ritorna: null
function vaiAllaPrimaTrovata(stato) {
  const visibili = indiciVisibili(stato);
  if (visibili.length === 0) return null; // niente da selezionare: il filtro non trova
  if (!visibili.includes(stato.indice)) vaiA(stato, visibili[0]);
  return null;
}

// Passa alla nota trovata precedente o successiva.
// Si scorre fra le trovate e non fra tutte: cercando, le altre non ci sono.
// stato: stato della schermata
// direzione: 'su' | 'giu'
function scorriTrovate(stato, direzione) {
  if (direzione !== 'su' && direzione !== 'giu') return;
  const visibili = indiciVisibili(stato);
  if (visibili.length === 0) return;
  const dove = visibili.indexOf(stato.indice);
  const passo = direzione === 'su' ? -1 : 1;
  const prossimo = Math.max(0, Math.min(visibili.length - 1, (dove < 0 ? 0 : dove) + passo));
  vaiA(stato, visibili[prossimo]);
}

// Porta il cursore su una nota, caricandola nella bozza.
// L'indice pari al numero di note e' la nota nuova, che e' una posizione valida.
// stato: stato della schermata
// indice: dove andare
function vaiA(stato, indice) {
  stato.indice = indice;
  if (indice >= stato.note.length) return apriNuova(stato);
  const nota = stato.note[indice];
  stato.bozza = { corpo: nota.corpo };
  // Il cursore in fondo, non in testa: aprendo una nota vecchia la cosa che si fa
  // e' continuarla, e le frecce bastano per tornare dentro.
  stato.cursore = [...nota.corpo].length;
}

// Prepara la nota nuova in fondo all'elenco.
// stato: stato della schermata
function apriNuova(stato) {
  stato.indice = stato.note.length;
  stato.bozza = { corpo: '' };
  stato.cursore = 0;
}

// Lo stato iniziale: le note della cartella, e il cursore sulla nota nuova.
// Si parte dalla nota nuova e non dalla prima perche' la schermata si apre per
// scrivere; per rileggere basta una freccia.
// cartella: cartella di lavoro
// ritorna: lo stato
export function statoIniziale(cartella) {
  const stato = {
    note: leggiNote(cartella),
    indice: 0,
    bozza: null,
    // Posizione del cursore dentro il testo: le frecce ← → lo muovono, e
    // scrivere, cancellare e incollare avvengono li'.
    cursore: 0,
    // `null` = non si sta cercando. La stringa vuota vuol dire «ricerca aperta,
    // ancora senza niente scritto», che e' un altro stato: li' i tasti vanno
    // nella ricerca, non nella nota.
    ricerca: null,
    // Indici delle note segnate per la cancellazione. Un Set e non un campo sulla
    // nota: e' una scelta della schermata aperta adesso, non qualcosa da salvare.
    segnate: new Set(),
    cartella,
  };
  apriNuova(stato);
  return stato;
}

// Mostra le note e le lascia modificare, finche' non si esce.
//
// Come gli altri selettori si prende lo stdin e alla chiusura lo lascia com'era:
// e' il chiamante a rimetterlo come lo vuole (vedi wrapper.js).
// cartella: cartella di lavoro di cui mostrare le note
// ritorna: Promise<'indietro' | 'esci' | { manda }> — Esc risale di un passo,
//          Canc esce dall'interfaccia, ctrl+invio consegna una nota da mandare
export function apriNote({
  cartella,
  ingresso = process.stdin,
  uscita = process.stdout,
} = {}) {
  const stato = statoIniziale(cartella);
  // Come nella coda le istruzioni stanno su F1: qui la i e' una lettera della
  // nota che stai scrivendo.
  const istruzioni = sovrapposizioneIstruzioni(T.istruzioni.note);

  return new Promise((risolvi) => {
    const dimensioni = () => ({ colonne: uscita.columns || 100, altezza: uscita.rows || 30 });
    const ridisegna = () => {
      const righe = istruzioni.aperta
        ? istruzioni.disegna(dimensioni())
        : disegnaNote(stato, dimensioni());
      uscita.write(`\x1b[H\x1b[2J${righe.join('\r\n')}`);
    };

    // Le impostazioni, da qui come da ogni altra schermata (f12). La nota che
    // stavi scrivendo resta dov'era: lo stato di questa schermata non si tocca.
    const vaiAlleImpostazioni = () => {
      ingresso.removeListener('data', suDati);
      import('./configura.js')
        .then(({ apriImpostazioni }) => apriImpostazioni({ ingresso, uscita, suDati, ridisegna }))
        .then(ridisegna);
    };

    const chiudi = (dove) => {
      ingresso.removeListener('data', suDati);
      uscita.removeListener('resize', ridisegna);
      if (ingresso.isTTY) ingresso.setRawMode(false);
      ingresso.pause();
      uscita.write('\x1b[?25h\x1b[?1049l'); // cursore visibile, schermo normale
      risolvi(dove);
    };

    const suDati = (dati) => {
      const azioni = azioniNote(dati);
      // Niente da fare, niente da ridisegnare: ogni ridisegno cancella la
      // selezione del testo fatta col mouse (vedi cartelle.js).
      if (azioni.length === 0) return;
      // Con le istruzioni aperte i tasti sono loro: la nota che stavi scrivendo
      // resta dov'era, e alla chiusura la ritrovi.
      if (istruzioni.aperta) {
        if (istruzioni.tasti(azioni, dimensioni()) === 'esci') return chiudi('esci');
        return ridisegna();
      }
      for (const azione of azioni) {
        if (azione.tipo === 'istruzioni') {
          istruzioni.apri();
          return ridisegna();
        }
        if (azione.tipo === 'impostazioni') return vaiAlleImpostazioni();
        const esito = applicaAzione(stato, azione);
        if (esito !== null) return chiudi(esito);
      }
      ridisegna();
    };

    uscita.write('\x1b[?1049h\x1b[?25l'); // schermo alternativo, cursore nascosto
    if (ingresso.isTTY) ingresso.setRawMode(true);
    ingresso.resume();
    ingresso.on('data', suDati);
    uscita.on('resize', ridisegna);
    ridisegna();
  });
}

// Prova della schermata senza avviare Claude: `node src/note.js [cartella]`.
// Come anteprima.js: si guarda l'interfaccia vera, e le note finiscono in un
// archivio di prova invece che in quello della cartella.
if (process.argv[1] && process.argv[1].endsWith('note.js')) {
  process.env.CB_NOTE = process.env.CB_NOTE || path.join(os.tmpdir(), 'cb-note-prova');
  const esito = await apriNote({ cartella: process.argv[2] ?? process.cwd() });
  console.log(typeof esito === 'string' ? esito : `da mandare: ${esito.manda}`);
}
