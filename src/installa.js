// L'installazione degli hook della squadra nelle impostazioni di Claude Code.
//
// Perche' esiste: gli hook sono il motore della squadra, e finche' andavano
// aggiunti a mano in `~/.claude/settings.json` la funzione non si accendeva —
// non perche' fosse difficile, ma perche' nessuno modifica un JSON di
// configurazione per provare una cosa. cb e' un pacchetto che qualcuno installa,
// e una funzione che richiede un passo manuale, per la maggior parte delle
// persone, non esiste.
//
// **L'interruttore e' l'installatore.** Acceso, gli hook ci sono; spento, non ci
// sono piu'. Non si lasciano installati a fare da guardia spenta: girerebbero a
// ogni chiamata di strumento per uscire subito, cioe' un avvio di Node pagato per
// niente. Un solo comando da capire, e nessuno stato nascosto fra i due.
//
// Tre regole che questo modulo non tradisce mai:
//
//   1. **Non si tocca niente che non sia nostro.** Le voci di cb si riconoscono
//      dal comando, che nomina `cb-hook.mjs`. Tutto il resto del file — altri
//      hook, permessi, modello, statusline — si rilegge e si riscrive com'era.
//   2. **Un file che non si riesce a leggere non si riscrive.** Se il JSON e'
//      rotto si rinuncia e lo si dice: sovrascriverlo vorrebbe dire cancellare
//      la configurazione di qualcuno per installare una comodita'.
//   3. **Copia prima di scrivere.** Una sola, accanto all'originale.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// `impostazioni.js` importa solo fs/os/path: nessun anello, import normale.
import { impostazioneAccesa } from './impostazioni.js';

// I quattro eventi, con il filtro di ognuno.
//
// `PreToolUse` solo sulle scritture: e' l'unico che nega, e non ha senso
// chiamarlo per una lettura.
const EVENTI = [
  ['PreToolUse', 'pretooluse', 'Edit|Write|MultiEdit|NotebookEdit'],
  ['SessionStart', 'sessionstart', null],
  ['Stop', 'stop', null],
  ['SessionEnd', 'sessionend', null],
];

// Come si riconosce una voce di cb dentro le impostazioni di qualcun altro.
const MARCHIO = 'cb-hook.mjs';

// Il file delle impostazioni di Claude Code. CB_SETTINGS lo sposta: serve alle
// prove, che non devono scrivere sulla configurazione di chi le esegue.
// ritorna: percorso del .json
export function percorsoSettings() {
  return process.env.CB_SETTINGS || path.join(os.homedir(), '.claude', 'settings.json');
}

// Il percorso dell'hook **come sta su questo disco**.
//
// Si ricava da qui e non si scrive a mano perche' cb puo' stare in tre posti
// diversi: il repo di sviluppo, `node_modules` globale di npm, o una cartella
// qualsiasi. Barre in avanti anche su Windows: le accetta, e in una riga di
// comando non lasciano niente da interpretare.
// ritorna: percorso assoluto di hooks/cb-hook.mjs
export function percorsoHook() {
  const qui = path.dirname(fileURLToPath(import.meta.url));
  return path.join(qui, '..', 'hooks', 'cb-hook.mjs').split(path.sep).join('/');
}

// Il comando di un evento, nella forma che Claude Code esegue.
// evento: nome minuscolo passato all'hook
// ritorna: la stringa del comando
function comando(evento) {
  return `node "${percorsoHook()}" ${evento}`;
}

// Legge le impostazioni. Un file che non c'e' e' il caso normale della prima
// volta; uno rotto **non** lo e', e va distinto: sul primo si scrive, sul secondo
// no.
// ritorna: { dati, esiste, rotto }
function leggi() {
  let testo;
  try {
    testo = fs.readFileSync(percorsoSettings(), 'utf8');
  } catch {
    return { dati: {}, esiste: false, rotto: false };
  }
  if (!testo.trim()) return { dati: {}, esiste: true, rotto: false };
  try {
    const dati = JSON.parse(testo);
    if (!dati || typeof dati !== 'object') return { dati: {}, esiste: true, rotto: true };
    return { dati, esiste: true, rotto: false };
  } catch {
    return { dati: {}, esiste: true, rotto: true };
  }
}

// Scrive le impostazioni, con una copia dell'originale accanto.
//
// In place e con qualche ritentativo: su Windows la rinomina fallisce se un altro
// processo tiene il file aperto — e questo file lo legge Claude — mentre EPERM e
// EBUSY passano riprovando. E' la stessa lezione del registro delle prese.
// dati: l'oggetto da salvare
// ritorna: percorso della copia, o null se non ce n'era bisogno
function scrivi(dati) {
  const percorso = percorsoSettings();
  let copia = null;

  if (fs.existsSync(percorso)) {
    const quando = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    copia = `${percorso}.prima-di-cb-${quando}.bak`;
    try {
      fs.copyFileSync(percorso, copia);
    } catch {
      copia = null; // senza copia si scrive comunque: e' una rete, non un permesso
    }
  }

  fs.mkdirSync(path.dirname(percorso), { recursive: true });
  const testo = `${JSON.stringify(dati, null, 2)}\n`;
  for (let tentativo = 0; ; tentativo += 1) {
    try {
      fs.writeFileSync(percorso, testo, 'utf8');
      return copia;
    } catch (errore) {
      const suo = ['EPERM', 'EBUSY', 'EACCES'].includes(errore?.code);
      if (!suo || tentativo >= 40) throw errore;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

// Toglie da un elenco di gruppi tutte le voci di cb, e i gruppi che restano vuoti.
// Funzione pura, cosi' si prova senza file.
// gruppi: il valore di un evento dentro `hooks`
// ritorna: array nuovo, senza le voci di cb
export function senzaCb(gruppi) {
  if (!Array.isArray(gruppi)) return [];
  return gruppi
    .map((gruppo) => {
      const hooks = (gruppo?.hooks ?? []).filter(
        (h) => !String(h?.command ?? '').includes(MARCHIO),
      );
      return { ...gruppo, hooks };
    })
    .filter((gruppo) => gruppo.hooks.length > 0);
}

// Quali eventi hanno un hook di cb, e se punta al posto giusto.
//
// Il percorso conta: aggiornando cb, o spostando la cartella, la voce vecchia
// nomina un file che non c'e' piu' — e un hook che non parte non si lamenta, non
// fa niente, e la squadra sembra rotta senza motivo apparente.
// ritorna: { installati, completi, percorsoGiusto, rotto, esiste }
export function statoGanci() {
  const { dati, esiste, rotto } = leggi();
  const hooks = dati.hooks ?? {};
  const atteso = percorsoHook();

  const trovati = [];
  // Eventi che portano una nostra voce ma che cb non usa piu': un avanzo di una
  // versione precedente. Va segnalato, o `allinea` vedrebbe tutto a posto.
  const attesi = new Set(EVENTI.map(([evento]) => evento));
  const estranei = Object.keys(hooks).filter(
    (evento) =>
      !attesi.has(evento) &&
      (hooks[evento] ?? []).some((g) =>
        (g?.hooks ?? []).some((h) => String(h?.command ?? '').includes(MARCHIO)),
      ),
  );
  let percorsoGiusto = true;
  for (const [evento] of EVENTI) {
    const comandi = (hooks[evento] ?? []).flatMap((g) =>
      (g?.hooks ?? []).map((h) => String(h?.command ?? '')),
    );
    const nostri = comandi.filter((c) => c.includes(MARCHIO));
    if (nostri.length === 0) continue;
    trovati.push(evento);
    if (!nostri.some((c) => c.includes(atteso))) percorsoGiusto = false;
  }

  return {
    esiste,
    rotto,
    installati: trovati,
    estranei,
    completi: trovati.length === EVENTI.length && estranei.length === 0,
    percorsoGiusto,
  };
}

// Installa gli hook della squadra.
//
// Idempotente **e** autoriparante: prima si toglie ogni voce di cb — anche una
// che nomina un percorso vecchio — e poi si riscrivono tutte. Cosi' installare
// due volte non duplica niente, e installare dopo un aggiornamento corregge il
// percorso invece di aggiungergliene un altro accanto.
// ritorna: { fatto, copia, motivo } — `motivo` solo quando fatto e' false
export function installa() {
  const { dati, rotto } = leggi();
  if (rotto) return { fatto: false, motivo: 'rotto' };

  dati.hooks = dati.hooks ?? {};

  // Prima si toglie **tutto il nostro, da ogni evento**, poi si rimette quello di
  // adesso. Ripulendo solo gli eventi di `EVENTI` si lascerebbe indietro un evento
  // che cb non usa piu' — e' successo col `PostToolUse` che serviva alla chat —
  // e quell'avanzo continuerebbe ad avviare un Node a ogni chiamata di strumento,
  // per un evento che l'hook non conosce e su cui esce subito.
  for (const evento of Object.keys(dati.hooks)) {
    const puliti = senzaCb(dati.hooks[evento]);
    if (puliti.length === 0) delete dati.hooks[evento];
    else dati.hooks[evento] = puliti;
  }

  for (const [evento, nome, matcher] of EVENTI) {
    const voce = { hooks: [{ type: 'command', command: comando(nome) }] };
    if (matcher) voce.matcher = matcher;
    dati.hooks[evento] = [...(dati.hooks[evento] ?? []), voce];
  }

  try {
    return { fatto: true, copia: scrivi(dati) };
  } catch {
    return { fatto: false, motivo: 'scrittura' };
  }
}

// Toglie gli hook della squadra, e nient'altro.
//
// Spegnere deve voler dire **zero costo**: lasciandoli installati girerebbero a
// ogni chiamata di strumento per uscire subito, cioe' un avvio di Node pagato per
// una funzione che hai spento.
// ritorna: { fatto, copia, motivo }
export function disinstalla() {
  const { dati, esiste, rotto } = leggi();
  if (!esiste) return { fatto: true, copia: null }; // niente da togliere
  if (rotto) return { fatto: false, motivo: 'rotto' };
  if (!dati.hooks) return { fatto: true, copia: null };

  for (const evento of Object.keys(dati.hooks)) {
    const puliti = senzaCb(dati.hooks[evento]);
    // Un evento che resta senza hook si toglie: un elenco vuoto non e' una
    // configurazione, e' un avanzo.
    if (puliti.length === 0) delete dati.hooks[evento];
    else dati.hooks[evento] = puliti;
  }
  if (Object.keys(dati.hooks).length === 0) delete dati.hooks;

  try {
    return { fatto: true, copia: scrivi(dati) };
  } catch {
    return { fatto: false, motivo: 'scrittura' };
  }
}

// Rimette gli hook d'accordo con l'interruttore, a ogni avvio di cb.
//
// **E' questo che rende vera la frase «se l'ho accesa nelle impostazioni,
// funziona».** Prima l'installazione scattava solo al salvataggio della
// schermata, e un interruttore gia' acceso non ricontrollava niente: chi l'aveva
// acceso prima che l'installatore esistesse — o a mano nel file — restava con
// l'impostazione accesa e gli hook assenti, cioe' con una funzione che sembrava
// accesa e non faceva nulla. E' successo davvero, ed e' il modo peggiore di
// fallire: nessun errore, nessun segno, e le istanze che non si vedono.
//
// Copre anche il caso dell'aggiornamento: cb spostato o reinstallato lascia hook
// che nominano un file scomparso, e `allinea` li corregge invece di lasciarli
// morti.
//
// Costa una lettura di `settings.json` per avvio di cb, e **scrive solo quando
// serve davvero**. Inghiotte tutto: un'installazione che non riesce non e' un
// motivo per non far partire Claude — lo dira' `cb squadra`.
// ritorna: true se ha cambiato qualcosa
export function allineaAllAvvio() {
  try {
    return allinea(impostazioneAccesa('squadra')).cambiato === true;
  } catch {
    return false;
  }
}

// Allinea gli hook all'interruttore: acceso installa, spento disinstalla.
//
// E' il punto in cui l'interruttore diventa l'installatore. Si chiama anche
// quando lo stato sembra gia' giusto ma il percorso non lo e': e' il caso
// dell'aggiornamento di cb, in cui c'e' un hook che nomina un file scomparso.
// acceso: come lo vuole l'utente
// ritorna: { fatto, copia, motivo, cambiato }
export function allinea(acceso) {
  const stato = statoGanci();
  if (acceso && stato.completi && stato.percorsoGiusto) return { fatto: true, cambiato: false };
  if (!acceso && stato.installati.length === 0 && stato.estranei.length === 0)
    return { fatto: true, cambiato: false };

  // `cambiato` vuol dire **ha scritto**, non «ha provato»: su un settings.json
  // rotto l'operazione rinuncia, e dire che qualcosa e' cambiato manderebbe chi
  // chiama a raccontare un'installazione che non c'e' stata.
  const esito = acceso ? installa() : disinstalla();
  return { ...esito, cambiato: esito.fatto === true };
}
