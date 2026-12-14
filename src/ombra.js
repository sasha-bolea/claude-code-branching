// La barra di Claude rispecchiata tasto per tasto.
//
// cb non legge mai lo schermo: e' la regola che tiene in piedi tutto il resto
// (vedi CLAUDE.md). Per sapere cosa c'e' scritto nella barra di Claude —
// serve a F5, che la manda a una nota invece di lasciarla sparire — l'unica
// via e' seguire ogni tasto che le viene inoltrato, con le stesse funzioni
// pure del campo di coda e note (src/campo.js).
//
// Non tutti i tasti si possono seguire con certezza. La freccia su/giu'
// richiama lo storico dei prompt di Claude — un contenuto che cb non ha mai
// visto — e le combinazioni con ctrl (salto per parola, seleziona tutto...)
// seguono regole che cb non conosce. Seguirle a indovinare scriverebbe una
// nota con un testo che nella barra non c'e' mai stato: il prezzo, dichiarato,
// e' che dopo uno di questi tasti il rispecchio si dice `sicura: false`, e chi
// lo consuma deve avvisare invece di salvare.

import { inserisci, cancella, muovi } from './campo.js';
import {
  tokenizza,
  VK_SINISTRA,
  VK_SU,
  VK_DESTRA,
  VK_GIU,
  VK_INVIO,
  VK_BACKSPACE,
  VK_CANC,
  VK_HOME,
  VK_END,
} from './tasti.js';

// Codice virtuale del tasto U. Con ctrl premuto il terminale consegna il
// carattere di controllo (0x15), non "u": va guardato il codice virtuale,
// come per ctrl+s/ctrl+x nella coda (vedi tasti.js).
const VK_U = 0x55;

// Stato iniziale: barra vuota, rispecchio attendibile.
// ritorna: { testo, cursore, sicura }
export function ombraIniziale() {
  return { testo: '', cursore: 0, sicura: true };
}

// Cancella il carattere sotto il cursore: e' Canc, non backspace. `campo.js`
// non lo definisce perche' la coda e le note non ne hanno bisogno (Canc li
// esce), ma nella barra di Claude e' un tasto di modifica qualunque.
function cancellaAvanti(testo, cursore) {
  const caratteri = [...testo];
  const dove = Math.max(0, Math.min(caratteri.length, cursore));
  if (dove >= caratteri.length) return { testo, cursore: dove };
  return {
    testo: caratteri.slice(0, dove).join('') + caratteri.slice(dove + 1).join(''),
    cursore: dove,
  };
}

// Aggiorna il rispecchio con i byte appena inoltrati a Claude.
// ombra: stato precedente (da ombraIniziale())
// dati: gli stessi byte passati a `inoltra` nel wrapper
// ritorna: il nuovo stato
export function aggiornaOmbra(ombra, dati) {
  let { testo, cursore, sicura } = ombra;

  for (const voce of tokenizza(dati)) {
    if (voce.incolla !== undefined) {
      ({ testo, cursore } = inserisci(testo, cursore, voce.incolla));
      continue;
    }

    const tasto = voce.tasto;
    if (tasto) {
      if (tasto.rilascio) continue;
      // Ogni tasto modellato qui vale solo **senza** ctrl/alt: con uno dei due
      // premuto e' un'altra combinazione (ctrl+freccia salta per parola,
      // ctrl+canc in coda toglie una riga...) con regole che cb non conosce,
      // e finisce nel ramo finale che dichiara il rispecchio non sicuro.
      const semplice = !tasto.ctrl && !tasto.alt;
      if (tasto.vk === VK_INVIO) {
        // Il prompt e' partito: la barra vera si svuota, e con lei il rispecchio.
        testo = '';
        cursore = 0;
        sicura = true;
      } else if (semplice && tasto.vk === VK_BACKSPACE) {
        ({ testo, cursore } = cancella(testo, cursore));
      } else if (semplice && tasto.vk === VK_CANC) {
        ({ testo, cursore } = cancellaAvanti(testo, cursore));
      } else if (semplice && tasto.vk === VK_SINISTRA) {
        cursore = muovi(testo, cursore, 'sinistra');
      } else if (semplice && tasto.vk === VK_DESTRA) {
        cursore = muovi(testo, cursore, 'destra');
      } else if (semplice && tasto.vk === VK_HOME) {
        cursore = 0;
      } else if (semplice && tasto.vk === VK_END) {
        cursore = [...testo].length;
      } else if (tasto.ctrl && tasto.vk === VK_U) {
        // Lo stesso tasto con cui cb svuota la barra per consegnare la coda.
        testo = '';
        cursore = 0;
        sicura = true;
      } else if (tasto.vk === VK_SU || tasto.vk === VK_GIU) {
        sicura = false; // storico dei prompt: contenuto che cb non ha mai visto
      } else if (semplice && tasto.grezzo) {
        ({ testo, cursore } = inserisci(testo, cursore, tasto.grezzo));
      } else {
        sicura = false; // ogni altra combinazione: regole che cb non conosce
      }
      continue;
    }

    // Byte non riconosciuti: sequenze di controllo non modellate (Home/End in
    // codifica ANSI, mouse) o testo grezzo senza win32-input-mode.
    if (voce.bytes[0] === 0x1b) {
      sicura = false;
      continue;
    }
    for (const byte of voce.bytes) {
      if (byte === 0x0d || byte === 0x0a) {
        testo = '';
        cursore = 0;
      } else if (byte === 0x7f || byte === 0x08) {
        ({ testo, cursore } = cancella(testo, cursore));
      } else if (byte === 0x15) {
        testo = '';
        cursore = 0;
      } else if (byte >= 0x20 && byte < 0x7f) {
        ({ testo, cursore } = inserisci(testo, cursore, String.fromCharCode(byte)));
      }
    }
  }

  return { testo, cursore, sicura };
}
