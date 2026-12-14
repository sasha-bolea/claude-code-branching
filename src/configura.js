// Schermata delle impostazioni, quella che compare al primo avvio: lingua,
// cartella di lavoro, scorciatoia che apre l'albero.
//
// Compare una volta sola perche' e' l'unico momento in cui queste tre domande
// hanno senso tutte insieme. Dopo si torna con `cb --impostazioni`, e chi
// preferisce le variabili d'ambiente continua a usarle: hanno la precedenza sul
// file (vedi `impostazione` in impostazioni.js).
//
// Come i due selettori, il disegno e' una funzione pura e i tasti sono
// un'applicazione di azioni sullo stato: cosi' la schermata si prova senza un
// terminale vero.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { azioniNavigazione, azioniTesto, FINESTRA_SCORCIATOIA } from './tasti.js';
import { sovrapposizioneIstruzioni } from './istruzioni.js';
import { coloraTasti } from './vista.js';
import { arancione, arancioneForte, grigio, normale, rosso } from './stile.js';
import { radicePredefinita } from './cartelle.js';
import {
  LINGUE,
  SCORCIATOIE,
  impostazione,
  impostazioneAccesa,
  aggiornaImpostazioni,
} from './impostazioni.js';
import { titoliAiAttivi } from './titoli.js';
import { allinea } from './installa.js';
import { T } from './lingua.js';

// Righe della schermata, nell'ordine in cui si presentano. 'fatto' non e'
// un'impostazione: e' la riga che chiude, e sta in fondo perche' invio faccia
// cose diverse a seconda di dove sei senza che il significato cambi — invio
// agisce sempre "su questa riga".
const VOCI = [
  'lingua',
  'radice',
  'scorciatoia',
  'titoliAi',
  'squadra',
  'fatto',
];

// Le voci che si accendono e si spengono: hanno due stati e non una rosa di
// valori, quindi freccia e invio le commutano invece di farle ruotare.
const INTERRUTTORI = ['titoliAi', 'squadra'];

// Larghezza della colonna delle etichette, per incolonnare i valori. Tiene
// l'etichetta piu' lunga con un respiro: una che la riempisse tutta incollerebbe
// il valore al testo, e la colonna non si vedrebbe piu'.
const COLONNA = 26;

// Stato di partenza: i valori in vigore adesso, cosi' la schermata non propone
// mai qualcosa di diverso da quello che cb sta gia' facendo.
// ritorna: { indice, valori }
// Espande la tilde iniziale: la schermata mostra i percorsi con `~`, quindi deve
// anche accettarli riscritti cosi'. Solo in testa — una tilde in mezzo e' un nome
// di cartella come un altro.
// testo: percorso digitato
// ritorna: percorso assoluto
export function espandiTilde(testo) {
  const pulito = testo.trim();
  if (pulito === '~') return os.homedir();
  if (pulito.startsWith('~/') || pulito.startsWith('~\\')) {
    return path.join(os.homedir(), pulito.slice(2));
  }
  return pulito;
}

export function statoIniziale() {
  return {
    indice: 0,
    // Non null quando si sta scrivendo il percorso: e' il testo digitato finora.
    modifica: null,
    valori: {
      lingua: LINGUE.includes(impostazione('lingua', '')) ? impostazione('lingua', '') : LINGUE[0],
      radice: impostazione('radice', radicePredefinita()),
      scorciatoia: impostazione('scorciatoia', SCORCIATOIE[0]),
      // Dall'ambiente arriva una stringa e dal file un booleano: la normalizzazione
      // sta in un posto solo (`impostazioneAccesa`), o qui '0' passerebbe per acceso.
      titoliAi: titoliAiAttivi(),
      squadra: impostazioneAccesa('squadra'),
    },
  };
}

// Passa al valore successivo (o precedente) di una voce che ha una rosa di
// scelte. La cartella non ne ha una: si sceglie con l'albero delle cartelle.
// valori: valori correnti
// voce: 'lingua' | 'scorciatoia' | 'titoliAi'
// passo: +1 o -1
function ruota(valori, voce, passo) {
  // Un interruttore ha due stati: destra e sinistra fanno la stessa cosa, cioe'
  // passare all'altro. Come nel menu del ripristino, dove chiedersi quale sia
  // "avanti" fra due stati sarebbe una domanda senza risposta.
  if (INTERRUTTORI.includes(voce)) return { ...valori, [voce]: !valori[voce] };

  const rosa = voce === 'lingua' ? LINGUE : SCORCIATOIE;
  const attuale = rosa.indexOf(valori[voce]);
  const prossimo = (attuale + passo + rosa.length) % rosa.length;
  return { ...valori, [voce]: rosa[prossimo] };
}

// Applica un'azione della tastiera allo stato. Muta `stato`, come negli altri
// selettori.
// azione: una delle stringhe prodotte da azioniNavigazione
// ritorna: { esito } — 'continua' | 'fatto'
export function applicaAzione(stato, azione) {
  const voce = VOCI[stato.indice];

  switch (azione) {
    case 'su':
      stato.indice = (stato.indice - 1 + VOCI.length) % VOCI.length;
      break;
    case 'giu':
      stato.indice = (stato.indice + 1) % VOCI.length;
      break;
    case 'destra':
      if (voce !== 'radice' && voce !== 'fatto') stato.valori = ruota(stato.valori, voce, 1);
      break;
    case 'sinistra':
      if (voce !== 'radice' && voce !== 'fatto') stato.valori = ruota(stato.valori, voce, -1);
      break;
    case 'conferma':
      // Invio agisce sulla riga: sulla cartella apre il campo dove scriverla,
      // sulle voci a rosa fa avanzare come la freccia, su "fatto" chiude.
      if (voce === 'fatto') return { esito: 'fatto' };
      if (voce === 'radice') {
        // Si parte dal percorso in vigore: chi vuole cambiarlo di poco corregge
        // invece di riscriverlo tutto.
        stato.modifica = stato.valori.radice;
        break;
      }
      stato.valori = ruota(stato.valori, voce, 1);
      break;
    case 'annulla':
      // Esc non annulla: tiene quello che si vede. Le impostazioni hanno sempre
      // un valore valido, e richiedere la schermata a ogni avvio finche' non la
      // si completa sarebbe una molestia, non un aiuto.
      return { esito: 'fatto' };
    default:
      break;
  }

  return { esito: 'continua' };
}

// Applica un tasto mentre si sta scrivendo il percorso.
// Invio conferma quello che si e' scritto, Esc lascia il percorso di prima: sono
// le due uscite che ci si aspetta da un campo di testo, e non chiudono la
// schermata — si torna all'elenco delle impostazioni.
// azione: uno degli oggetti prodotti da azioniTesto
// ritorna: { esito } — sempre 'continua', il campo non chiude la schermata
export function applicaTesto(stato, azione) {
  // A campo chiuso non c'e' niente da modificare. Senza questa riga un tasto di
  // troppo scriveva su `null`: 'carattere' dava la stringa "nullx", e 'invio'
  // moriva su null.trim(). Sono i due modi in cui una lettura che contiene piu'
  // di un tasto arriva qui dopo che il campo si e' gia' chiuso.
  if (stato.modifica === null) return { esito: 'continua' };

  switch (azione.tipo) {
    case 'carattere':
      stato.modifica += azione.valore;
      break;
    // Un percorso incollato: gli a capo se ne vanno, invece di valere come
    // invio. Copiando un percorso dal gestore file ne viene dietro spesso uno.
    case 'incolla':
      stato.modifica += azione.valore.replace(/\n/g, '').trim();
      break;
    case 'cancella':
      stato.modifica = stato.modifica.slice(0, -1);
      break;
    case 'invio': {
      // Un campo lasciato vuoto non e' una scelta: si tiene quello di prima.
      const scritto = espandiTilde(stato.modifica);
      if (scritto) stato.valori = { ...stato.valori, radice: scritto };
      stato.modifica = null;
      break;
    }
    case 'annulla':
      stato.modifica = null;
      break;
    default:
      break;
  }

  return { esito: 'continua' };
}

// Valore mostrato accanto a un'etichetta.
// valori: valori correnti; voce: riga da descrivere
// ritorna: testo del valore, o stringa vuota per "fatto"
function valoreMostrato(valori, voce) {
  if (voce === 'lingua') return T.configura.nomiLingua[valori.lingua] ?? valori.lingua;
  if (voce === 'scorciatoia') return valori.scorciatoia;
  if (voce === 'radice') return valori.radice.replace(os.homedir(), '~');
  if (INTERRUTTORI.includes(voce)) {
    return valori[voce] ? T.configura.acceso : T.configura.spento;
  }
  return '';
}

// Compone la schermata intera.
// Funzione pura come `disegna` in cartelle.js: si guarda senza terminale e si
// prova senza premere tasti.
// stato: { indice, valori }
// ritorna: array di righe pronte da scrivere
export function disegnaImpostazioni(stato, altezza = 30, larghezza = 100) {
  // Si taglia il testo **prima** di colorarlo: tagliare una riga gia' colorata
  // spezzerebbe una sequenza ANSI a meta' e il terminale resterebbe tinto.
  const taglia = (testo) => (testo.length > larghezza ? testo.slice(0, larghezza) : testo);

  const righe = [
    `  ${arancioneForte('cb')}  ${normale(taglia(T.configura.titolo))}`,
    grigio(taglia(`  ${T.configura.sottotitolo}`)),
    '',
  ];

  const scrivendo = stato.modifica !== null;

  VOCI.forEach((voce, i) => {
    const scelta = i === stato.indice;
    const etichetta = T.configura.voci[voce];
    // "fatto" e' un'azione, non una coppia etichetta/valore: sta da sola, e una
    // riga vuota sopra la stacca dalle impostazioni.
    if (voce === 'fatto') righe.push('');

    // Mentre si scrive, la riga della cartella mostra il testo digitato con un
    // cursore in coda: e' l'unico segnale che i tasti stanno finendo li'.
    if (voce === 'radice' && scrivendo) {
      const campo = `  ▸ ${etichetta.padEnd(COLONNA)}${stato.modifica}█`;
      righe.push(arancioneForte(taglia(campo)));
      return;
    }

    const valore = valoreMostrato(stato.valori, voce);

    // Il suggerimento sta solo sulla riga selezionata: e' un aiuto per chi ci sta
    // sopra adesso, e su tutte le righe sarebbe rumore.
    const suggerimento =
      !scelta || scrivendo
        ? ''
        : voce === 'radice'
          ? `   ${T.configura.scegliCartella}`
          : voce === 'scorciatoia' && stato.valori.scorciatoia === SCORCIATOIE[0]
            ? `   (${T.configura.consigliata})`
            : // Le due voci che spendono token da sole: cosa fanno si dice qui,
              // prima di accenderle, e non in una pagina che si apre a parte.
              INTERRUTTORI.includes(voce)
              ? `   ${T.configura.spiega[voce]}`
              : '';

    const testo = valore
      ? `  ${scelta && !scrivendo ? '▸' : ' '} ${etichetta.padEnd(COLONNA)}${valore}${suggerimento}`
      : `  ${scelta && !scrivendo ? '▸' : ' '} ${etichetta}`;
    righe.push(scelta && !scrivendo ? arancioneForte(taglia(testo)) : normale(taglia(testo)));
  });

  // "esc esc" e' anche la scorciatoia di ripristino di Claude, e cb la copre
  // solo se i due Esc arrivano dentro la finestra: piu' lenti, e si apre il menu
  // di Claude. Va detto qui — nel punto in cui la si sceglie — perche' da fuori
  // sembra che cb non risponda, e non che si sia stati lenti.
  //
  // Si mostra ogni volta che quel valore e' scelto, non solo con la riga
  // selezionata: e' una conseguenza della scelta, non un aiuto per la riga.
  if (!scrivendo && stato.valori.scorciatoia === 'esc esc') {
    righe.push('');
    for (const riga of T.configura.avvisoEscEsc(FINESTRA_SCORCIATOIA)) {
      righe.push(arancione(taglia(`  ${riga}`)));
    }
  }

  // Le combinazioni di soli modificatori hanno due cose da dire prima che uno le
  // scelga: come si premono (e come **non** si premono, o si scriverebbe una @
  // aprendo l'albero), e che fuori da Windows Terminal non arrivano affatto —
  // cioe' resteresti senza scorciatoia, che e' il modo peggiore di scoprirlo.
  if (!scrivendo && stato.valori.scorciatoia.startsWith('ctrl+alt')) {
    righe.push('');
    for (const riga of T.configura.avvisoModificatori) righe.push(arancione(taglia(`  ${riga}`)));
  }

  // Una cartella che non c'e' non e' un errore da bloccare — puo' nascere dopo —
  // ma tacerla lascerebbe l'utente con un selettore vuoto e nessuna spiegazione.
  if (!scrivendo && !fs.existsSync(stato.valori.radice)) {
    righe.push('', rosso(taglia(`  ${T.configura.nonEsiste}`)));
  }

  // Le istruzioni non stanno piu' nelle barre dei tasti — il posto l'hanno preso
  // le impostazioni — quindi il tasto va detto **qui**, che e' l'unica schermata
  // in cui si arriva da tutte le altre. Un tasto che funziona ma non e' scritto
  // da nessuna parte e' un tasto che non hai.
  if (!scrivendo) righe.push('', grigio(taglia(`  ${T.configura.doveSonoLeIstruzioni}`)));

  // La legenda in fondo allo schermo, come negli altri selettori: l'elenco e'
  // corto e fisso, ma il posto della legenda dev'essere sempre lo stesso.
  const varianti = scrivendo ? T.configura.legendeTesto : T.configura.legende;
  const legenda =
    varianti.find((testo) => testo.length + 2 <= larghezza) ?? varianti[varianti.length - 1];
  while (righe.length < altezza - 1) righe.push('');
  // I tasti in arancione, come in ogni altra schermata.
  righe.push(`  ${coloraTasti(taglia(legenda))}`);

  return righe.slice(0, altezza);
}

// Mostra la schermata e salva quello che si sceglie.
// Usa lo schermo alternativo come gli altri selettori, cosi' alla chiusura il
// terminale torna com'era.
// ritorna: Promise<{ lingua, radice, scorciatoia }> — sempre un valore, mai null
export function configura({ ingresso = process.stdin, uscita = process.stdout } = {}) {
  const stato = statoIniziale();
  const istruzioni = sovrapposizioneIstruzioni(T.istruzioni.configura);

  return new Promise((risolvi) => {
    const dimensioni = () => ({ colonne: uscita.columns || 100, altezza: uscita.rows || 30 });
    const ridisegna = () => {
      const righe = istruzioni.aperta
        ? istruzioni.disegna(dimensioni())
        : disegnaImpostazioni(stato, uscita.rows || 30, uscita.columns || 100);
      uscita.write(`\x1b[H\x1b[2J${righe.join('\r\n')}`);
    };

    // Rimette il terminale come lo aveva trovato e restituisce le impostazioni.
    const chiudi = () => {
      ingresso.removeListener('data', suDati);
      uscita.removeListener('resize', ridisegna);
      if (ingresso.isTTY) ingresso.setRawMode(false);
      ingresso.pause();
      uscita.write('\x1b[?25h\x1b[?1049l');
      // Solo le tre voci di questa schermata: quello che si configura a mano
      // (`profili`, `promptDaRimandare`, `giorniPulizia`) resta dov'e'. Scrivendo
      // l'oggetto intero si cancellava, ed e' una perdita silenziosa — te ne
      // accorgi la volta dopo, quando il tasto che avevi configurato non fa piu'
      // niente.
      aggiornaImpostazioni(stato.valori);

      // **L'interruttore della squadra e' anche il suo installatore.** Gli hook
      // sono il motore: senza di loro l'impostazione accesa non fa niente, e
      // finche' andavano aggiunti a mano in `settings.json` la funzione non si
      // accendeva per nessuno. Acceso li mette, spento li toglie — lasciarli
      // installati a fare da guardia spenta vorrebbe dire pagare un avvio di Node
      // a ogni chiamata di strumento per una funzione che hai spento.
      //
      // Non lancia mai: un'installazione che non riesce non deve impedire di
      // salvare le altre impostazioni. Cosa e' andato storto lo dice `cb squadra`,
      // che e' il posto dove si va a guardare.
      try {
        allinea(stato.valori.squadra === true);
      } catch {
        // permessi, disco pieno, file di qualcun altro: `cb squadra` lo dira'
      }

      risolvi(stato.valori);
    };

    // Quale tokenizzatore usare dipende da dove siamo: mentre si scrive un
    // percorso le lettere sono lettere, fuori di li' w/a/s/d sono le frecce.
    // Va deciso a ogni lettura, non una volta sola: si entra e si esce dal campo
    // senza che il ciclo cambi.
    const suDati = (dati) => {
      // Con le istruzioni aperte i tasti sono loro. Si decodifica come sotto,
      // perche' anche qui dipende da dove eravamo: nel campo del percorso F1 e'
      // l'unico tasto che le apre, fuori vale anche "i".
      if (istruzioni.aperta) {
        const azioni = stato.modifica !== null ? azioniTesto(dati) : azioniNavigazione(dati);
        if (azioni.length === 0) return;
        istruzioni.tasti(azioni, dimensioni());
        return ridisegna();
      }

      if (stato.modifica !== null) {
        const azioni = azioniTesto(dati);
        // Niente da fare, niente da ridisegnare: vedi cartelle.js — un ctrl
        // premuto da solo cancellava la selezione che si stava per copiare.
        if (azioni.length === 0) return;
        for (const azione of azioni) {
          if (azione.tipo === 'istruzioni') {
            istruzioni.apri();
            return ridisegna();
          }
          applicaTesto(stato, azione);
          // Chiuso il campo, il resto della lettura non e' piu' testo: il tasto
          // Invio arriva come `\r\n` su molti terminali, cioe' due azioni, e la
          // seconda finirebbe su un campo che non c'e' piu'.
          if (stato.modifica === null) break;
        }
        return ridisegna();
      }

      const azioni = azioniNavigazione(dati);
      if (azioni.length === 0) return; // vedi sopra: niente azioni, niente ridisegno
      for (const azione of azioni) {
        if (azione === 'istruzioni') {
          istruzioni.apri();
          return ridisegna();
        }
        const { esito } = applicaAzione(stato, azione);
        if (esito === 'fatto') return chiudi();
        // Invio sulla cartella apre il campo: da qui in poi i tasti sono testo,
        // e quelli rimasti in questa stessa lettura non vanno interpretati come
        // navigazione.
        if (stato.modifica !== null) break;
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

// Apre le impostazioni da dentro un'altra schermata, e la rimette come stava.
//
// Le impostazioni non sono una sovrapposizione come le istruzioni: hanno un
// campo di testo (il percorso) e una navigazione loro, e farle vivere dentro il
// ciclo di ogni schermata vorrebbe dire riscrivere quella logica cinque volte.
// Si prendono lo stdin per il tempo che restano aperte, quindi l'ascoltatore di
// chi le apre va staccato prima, o i tasti arriverebbero a tutt'e due.
//
// Alla chiusura `configura` torna al buffer normale — e' una schermata che di
// solito si apre da sola — mentre chi la chiama ci vive dentro: il buffer
// alternativo va riaperto qui, o la schermata che torna a video si ritroverebbe
// in mezzo allo storico del terminale.
//
// ingresso, uscita: gli stessi della schermata che chiama
// suDati: il suo ascoltatore dei tasti, da staccare e riattaccare
// ridisegna: il suo ridisegno, se e' agganciato al ridimensionamento
// ritorna: Promise<{ lingua, radice, scorciatoia, titoliAi, squadra }>
export async function apriImpostazioni({ ingresso, uscita, suDati, ridisegna } = {}) {
  if (suDati) ingresso.removeListener('data', suDati);
  if (ridisegna) uscita.removeListener('resize', ridisegna);
  try {
    return await configura({ ingresso, uscita });
  } finally {
    uscita.write('\x1b[?1049h\x1b[?25l'); // schermo alternativo, cursore nascosto
    if (ingresso.isTTY) ingresso.setRawMode(true);
    ingresso.resume();
    if (suDati) ingresso.on('data', suDati);
    if (ridisegna) uscita.on('resize', ridisegna);
  }
}

// Prova della schermata senza avviare Claude: `node src/configura.js`.
// Scrive su un file di prova, non sulle impostazioni vere.
if (import.meta.main) {
  process.env.CB_IMPOSTAZIONI ??= `${os.tmpdir()}/cb-impostazioni-prova.json`;
  console.log(await configura());
  console.log(`salvate in ${process.env.CB_IMPOSTAZIONI}`);
}
