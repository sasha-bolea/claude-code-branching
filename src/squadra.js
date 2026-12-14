// La schermata della squadra: chi sta lavorando in questa cartella e cosa ha in
// mano.
//
// **Sola lettura**, con un tasto solo che agisce: `x`, che libera un file.
//
// Quel tasto e' **la via d'uscita**, e non e' un lusso. Una presa rimasta appesa
// in un modo che la scadenza non copre — o semplicemente un rifiuto che non
// condividi — senza un modo di togliersela in dieci secondi diventa
// «disinstallo l'hook»: il primo blocco spurio si porta via la fiducia in tutta
// la funzione.
//
// Si apre con `l` dall'albero, ed e' l'unica schermata di cb che parla di
// qualcosa che non e' la tua conversazione.

import fs from 'node:fs';
import { azioniNavigazione } from './tasti.js';
import { sovrapposizioneIstruzioni } from './istruzioni.js';
import { stato as statoSquadra, libera, percorsoRegistro } from './lavori.js';
import { legendaSuRighe, coloraTasti, tagliaVisibile } from './vista.js';
import { arancioneForte, grigio, normale } from './stile.js';
import { T } from './lingua.js';

// Righe della pagina che non sono elenco: intestazione, righe vuote, separatore,
// e la legenda in fondo.
const RIGHE_FISSE = 6;

// Quanto indietro si guarda per dire «era su questo file».
//
// Serve perche' **una presa dura il turno**: si molla allo Stop, e la schermata la
// si guarda proprio fra un turno e l'altro. Mostrando solo le prese, ogni istanza
// risultava ferma e senza file — vero, e inutile. Mezz'ora e' la finestra in cui
// «dove stava lavorando» dice ancora qualcosa.
const RECENTI = 30 * 60 * 1000;

// Ogni quanto la schermata si riguarda da sola.
//
// Le altre istanze lavorano **mentre** stai guardando: e' il motivo per cui la
// schermata esiste, e una fotografia ferma al momento in cui l'hai aperta sarebbe
// la cosa meno utile possibile. Due secondi.
const RINFRESCO = 2000;

// La firma di cio' che si vede: se non cambia, non si ridisegna.
//
// Un ridisegno a orologeria si porterebbe via la selezione fatta col mouse —
// e' la stessa ragione per cui un tasto che non produce azioni non ridisegna.
// Uno `stat`: la data del registro, che cambia a ogni presa e a ogni rilascio.
// cartella: cartella di lavoro
// ritorna: stringa che cambia solo quando cambia qualcosa
function firma(cartella) {
  try {
    return String(fs.statSync(percorsoRegistro(cartella)).mtimeMs);
  } catch {
    // registro non ancora nato: non c'e' niente che possa cambiare
    return '0';
  }
}

// Le voci su cui si puo' stare col cursore: un file preso per riga.
//
// Il cursore sta sui **file**, non sulle istanze: l'unica azione della schermata
// libera un file, e mettere il cursore su un'istanza vorrebbe dire poi chiedere
// «quale dei suoi?».
// istanze: da stato() di lavori.js
// ritorna: array di { nome, file }
export function presePrese(istanze) {
  const voci = [];
  for (const istanza of istanze) {
    for (const file of istanza.file) voci.push({ nome: istanza.nome, file });
  }
  return voci;
}

// Da quanto tempo, in forma breve.
// quando: millisecondi epoch; ora: adesso
// ritorna: '12s' | '4m' | '2h'
function da(quando, ora) {
  const secondi = Math.max(0, Math.round((ora - quando) / 1000));
  if (secondi < 60) return `${secondi}s`;
  if (secondi < 3600) return `${Math.round(secondi / 60)}m`;
  return `${Math.round(secondi / 3600)}h`;
}

// Compone la pagina intera.
//
// Funzione pura come `disegna` in cartelle.js: si guarda senza terminale e si
// prova senza premere tasti.
// dati: { istanze, indice }
// dimensioni: { colonne, altezza }
// ritorna: array di righe pronte da scrivere
export function disegnaSquadra(dati, { colonne = 100, altezza = 30 } = {}) {
  const taglia = (riga) => tagliaVisibile(riga, colonne);
  const ora = Date.now();
  // **Ogni** riga passa dal taglio, intestazione compresa. Una riga piu' lunga
  // della larghezza la manda a capo il terminale, e quel capo sfasa tutto il
  // disegno sotto: e' il sottotitolo che sforava a 40 colonne, colto dalla prova.
  const righe = [
    taglia(`  ${arancioneForte('cb')}  ${normale(T.squadraSchermo.titolo)}`),
    taglia(grigio(`  ${T.squadraSchermo.sottotitolo}`)),
    '',
  ];

  if (dati.istanze.length === 0) {
    righe.push(taglia(grigio(`  ${T.squadraSchermo.nessuna}`)));
  }

  // Le istanze, una riga ciascuna: cosa sta scrivendo adesso, oppure — se il suo
  // turno e' finito — dove stava lavorando. Sono due informazioni diverse, e la
  // seconda esiste perche' la prima e' vuota quasi sempre: le prese si mollano a
  // fine turno, e questa schermata si guarda fra un turno e l'altro.
  for (const istanza of dati.istanze) {
    const cosa =
      istanza.file.length > 0
        ? T.squadraSchermo.staScrivendo(istanza.file.join(', '))
        : istanza.recenti?.length > 0
          ? grigio(T.squadraSchermo.ultimiFile(istanza.recenti.join(', ')))
          : grigio(T.squadraSchermo.nienteInMano);
    const riga = `  ${istanza.nome}  ${istanza.sessione.slice(0, 8)}  ${cosa}  ${grigio(
      T.squadraSchermo.vista(da(istanza.vistoIl, ora)),
    )}`;
    righe.push(taglia(riga));
  }

  // I file presi: e' su questi che sta il cursore, ed e' quello che si libera.
  const prese = presePrese(dati.istanze);
  if (prese.length > 0) {
    righe.push('', taglia(grigio(`  ${T.squadraSchermo.inMano}`)));
    prese.forEach((presa, i) => {
      const scelta = i === dati.indice;
      const riga = `  ${scelta ? '▸' : ' '} ${presa.file}  ${grigio(`(${presa.nome})`)}`;
      righe.push(scelta ? arancioneForte(taglia(riga)) : taglia(riga));
    });
  }

  const legenda = legendaSuRighe(T.squadraSchermo.legende, colonne - 2);

  // La legenda in fondo allo schermo, sempre nello stesso posto: gli elenchi qui
  // hanno altezze molto diverse, e una legenda che sale e scende si legge peggio
  // di una che sta ferma.
  const contenuto = righe.slice(0, Math.max(0, altezza - legenda.length));
  while (contenuto.length < altezza - legenda.length) contenuto.push('');
  return [...contenuto, ...legenda.map((riga) => taglia(`  ${coloraTasti(riga)}`))];
}

// Rilegge tutto dal disco. Esportata perche' e' lei a comporre quello che si vede
// — prese vive **e** file toccati di recente — e disegnare senza passarci mostra
// ogni istanza come ferma: e' cascata cosi' la prima verifica.
//
// A ogni tasto, non una volta all'apertura: mentre la schermata e' a video le
// altre istanze stanno lavorando — e' il motivo per cui esiste — quindi un elenco
// tenuto in memoria mostrerebbe prese che non ci sono piu'.
// cartella: cartella di lavoro; indice: dove era il cursore
// ritorna: { istanze, indice }
export function rileggi(cartella, indice = 0) {
  const { istanze } = statoSquadra(cartella);
  const ora = Date.now();

  // I file toccati di recente li annota `rilasciaTurno` sull'istanza: qui si
  // scartano quelli troppo vecchi per dire ancora qualcosa, e quelli che
  // l'istanza ha di nuovo in mano — quelli hanno una riga loro, e piu' forte.
  const conRecenti = istanze.map((istanza) => {
    const fresco = ora - (istanza.recentiIl ?? 0) <= RECENTI;
    const suoi = fresco ? (istanza.recenti ?? []).filter((f) => !istanza.file.includes(f)) : [];
    return { ...istanza, recenti: [...suoi].reverse() };
  });

  const prese = presePrese(istanze);
  return {
    istanze: conRecenti,
    // Il cursore non deve restare oltre la fine: le prese si liberano da sole a
    // fine turno, quindi l'elenco si accorcia sotto le dita.
    indice: Math.max(0, Math.min(indice, prese.length - 1)),
  };
}

// Applica un'azione della tastiera. Muta `dati`, come negli altri selettori.
// dati: stato della schermata; azione: stringa da azioniNavigazione
// cartella: cartella di lavoro
// ritorna: 'continua' | 'indietro' | 'esci' | 'istruzioni'
export function applicaAzione(dati, azione, cartella) {
  const prese = presePrese(dati.istanze);

  switch (azione) {
    case 'su':
      dati.indice = Math.max(0, dati.indice - 1);
      return 'continua';
    case 'giu':
      dati.indice = Math.min(prese.length - 1, dati.indice + 1);
      return 'continua';
    // `x` libera il file sotto il cursore. Non si chiede conferma: liberare non
    // cancella niente e si rifa' da se' — il file torna prendibile, e la prima
    // istanza che ci scrive lo riprende.
    case 'libera': {
      const presa = prese[dati.indice];
      if (presa) libera(cartella, presa.file);
      Object.assign(dati, rileggi(cartella, dati.indice));
      return 'continua';
    }
    case 'annulla':
      return 'indietro';
    case 'esci':
      return 'esci';
    case 'istruzioni':
      return 'istruzioni';
    default:
      return 'continua';
  }
}

// Mostra la schermata e aspetta.
//
// Come i selettori: si prende lo stdin, sta sul buffer alternativo, e alla
// chiusura lascia tutto com'era. Nessun tracciamento del mouse, cosi' i percorsi
// dei file si possono selezionare e copiare.
// cartella: cartella di lavoro
// ritorna: Promise<'indietro'|'esci'>
export function apriSquadra({ cartella, ingresso = process.stdin, uscita = process.stdout } = {}) {
  const dati = rileggi(cartella);
  const istruzioni = sovrapposizioneIstruzioni(T.istruzioni.squadra);

  return new Promise((risolvi) => {
    const dimensioni = () => ({ colonne: uscita.columns || 100, altezza: uscita.rows || 30 });
    const ridisegna = () => {
      const righe = istruzioni.aperta
        ? istruzioni.disegna(dimensioni())
        : disegnaSquadra(dati, dimensioni());
      uscita.write(`\x1b[H\x1b[2J${righe.join('\r\n')}`);
    };

    // **La schermata si riguarda da sola.** Le altre istanze lavorano mentre stai
    // guardando — e' il motivo per cui esiste — e una fotografia ferma all'apertura
    // sarebbe la cosa meno utile possibile.
    //
    // Ridisegna **solo se qualcosa e' cambiato**: un ridisegno a orologeria si
    // porterebbe via la selezione fatta col mouse, ed e' la stessa ragione per cui
    // un tasto che non produce azioni non ridisegna. Due `stat` ogni due secondi.
    let vista = firma(cartella);
    const rinfresco = setInterval(() => {
      if (istruzioni.aperta) return; // con le istruzioni a schermo non si tocca niente
      const adesso = firma(cartella);
      if (adesso === vista) return;
      vista = adesso;
      Object.assign(dati, rileggi(cartella, dati.indice));
      ridisegna();
    }, RINFRESCO);
    rinfresco.unref?.();

    const chiudi = (esito) => {
      clearInterval(rinfresco);
      ingresso.removeListener('data', suDati);
      uscita.removeListener('resize', ridisegna);
      if (ingresso.isTTY) ingresso.setRawMode(false);
      ingresso.pause();
      uscita.write('\x1b[?25h\x1b[?1049l');
      risolvi(esito);
    };

    const suDati = (byte) => {
      const azioni = azioniNavigazione(byte);
      // Un tasto che non produce azioni non deve ridisegnare: il ridisegno
      // ripulisce lo schermo, e con lui se ne va la selezione fatta col mouse.
      if (azioni.length === 0) return;

      if (istruzioni.aperta) {
        istruzioni.tasti(azioni, dimensioni());
        return ridisegna();
      }

      for (const azione of azioni) {
        const esito = applicaAzione(dati, azione, cartella);
        if (esito === 'indietro' || esito === 'esci') return chiudi(esito);
        if (esito === 'istruzioni') {
          istruzioni.apri();
          break;
        }
      }
      // Si rilegge a ogni tasto: le altre istanze stanno lavorando adesso.
      if (!istruzioni.aperta) {
        Object.assign(dati, rileggi(cartella, dati.indice));
        // La firma si riallinea: appena liberato un file il registro cambia, e
        // senza questo il rinfresco ridisegnerebbe di nuovo due secondi dopo.
        vista = firma(cartella);
      }
      ridisegna();
    };

    uscita.write('\x1b[?1049h\x1b[?25l');
    if (ingresso.isTTY) ingresso.setRawMode(true);
    ingresso.resume();
    ingresso.on('data', suDati);
    uscita.on('resize', ridisegna);
    ridisegna();
  });
}

// Prova della schermata senza avviare Claude: `node src/squadra.js [cartella]`.
if (import.meta.main) {
  const cartella = process.argv[2] ?? process.cwd();
  console.log(await apriSquadra({ cartella }));
}
