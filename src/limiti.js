// L'ora in cui la finestra dei token riparte.
//
// Claude Code non la scrive nel transcript — verificato su una sessione da 10 MB,
// dove non compare affatto — e cb non legge mai lo schermo. L'unica fonte
// ufficiale e' il JSON che il CLI passa sullo stdin del comando della statusline:
// `rate_limits.five_hour.resets_at`, l'istante del reset in secondi epoch. La
// documentazione del CLI lo dice: «Only present for subscribers after first API
// response».
//
// Quel comando pero' lo esegue Claude, non cb. Chi scrive la statusline salva il
// numero in un file, e cb lo legge di li': e' un accordo fra i due, non un modo di
// spiare. Senza il file non si sa niente e la coda fa come prima.
//
// Che sia un file e non una variabile: la statusline gira in un altro processo, e
// il wrapper deve poterlo leggere anche ore dopo.
//
// Si guarda solo la finestra delle cinque ore: e' quella che si esaurisce in una
// giornata di lavoro, mentre quella dei sette giorni, quando finisce, non riparte
// in un'attesa che abbia senso aspettare col processo aperto.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Percorso del file dei limiti. CB_LIMITI lo sposta, che serve alle prove.
// ritorna: percorso del file
export function percorsoLimiti() {
  return process.env.CB_LIMITI || path.join(os.homedir(), '.claude', 'cb', 'limiti.json');
}

// Legge i limiti salvati dalla statusline.
// Un file assente, vuoto o illeggibile non e' un errore: significa solo che la
// statusline non e' stata agganciata.
// ritorna: { cinqueOre: {usato, resetIl}, setteGiorni: {...}, scrittoIl } | null
export function leggiLimiti() {
  try {
    const dati = JSON.parse(fs.readFileSync(percorsoLimiti(), 'utf8'));
    return dati && typeof dati === 'object' ? dati : null;
  } catch {
    return null;
  }
}

// Quando la statusline ha scritto questi limiti, in millisecondi.
//
// Serve a sapere **di chi** sono: cambiando account o team i limiti sul disco
// restano quelli di prima finche' la statusline non gira di nuovo, e sono di
// qualcun altro. Il campo e' in secondi come `resetIl`, ma qualche versione
// potrebbe darlo in millisecondi: si riconosce dalla grandezza invece di fidarsi.
// limiti: quelli di leggiLimiti(), o null
// ritorna: millisecondi epoch, o null se non si sa
export function istanteScrittura(limiti) {
  const grezzo = limiti?.scrittoIl;
  if (typeof grezzo !== 'number' || !Number.isFinite(grezzo)) return null;
  return grezzo > 1e12 ? grezzo : grezzo * 1000;
}

// Vero se la finestra delle cinque ore e' finita.
//
// Cento e non «quasi cento»: la coda si ferma quando i token **sono** finiti, non
// quando stanno per finire. Fermarsi prima vorrebbe dire decidere al posto di chi
// lavora che l'ultimo turno non vale la pena — e magari quel turno era corto.
//
// Il prezzo, dichiarato: se il CLI non arriva mai a segnare 100 esatto la
// sospensione non scatta, e la coda spende l'ultimo prompt su un turno che potrebbe
// morire a meta'. La percentuale e' l'unico segnale che c'e': cb non legge lo
// schermo, e nel transcript i limiti non compaiono.
// limiti: quelli di leggiLimiti(), o null
// ritorna: true se non c'e' piu' finestra
export function limiteEsaurito(limiti) {
  const usato = limiti?.cinqueOre?.usato;
  // Una percentuale che non c'e' non e' uno zero: la statusline la omette finche'
  // non arriva la prima risposta dell'API, e li' non si sa niente.
  return typeof usato === 'number' && usato >= 100;
}
