#!/usr/bin/env node
// L'hook della squadra: coordina piu' istanze di Claude sulla stessa cartella.
//
// Quattro eventi, un file solo:
//
//   sessionstart   registra l'istanza e le dice chi c'e' e cosa ha in mano
//   pretooluse     prende il file che Claude sta per scrivere, o nega
//   stop           molla tutti i file presi nel turno
//   sessionend     toglie l'istanza
//
// **Non passa da `bin/cb.js`**, ed e' una scelta misurata: quel file importa
// tredici moduli (transcript, indice, albero, tasti, lingua…) e li pagherebbe a
// ogni singola chiamata di strumento, per codice che qui non serve. Tutto il resto
// si carica con import **dinamici**, cioe' solo quando si arriva davvero a usarlo:
// `lingua.js` solo se c'e' qualcosa da stampare, le impostazioni solo se c'e'
// qualcuno con cui coordinarsi.
//
// Il risultato, cronometrato: un evento che esce prima di ogni import costa
// **quanto `node -e ""`**, e la via veloce non si distingue da quello nel rumore.
// Il prezzo di questa funzione e' un avvio di Node per chiamata di strumento — fra
// 105 e 300 ms su questa macchina, secondo il carico — e quell'avvio non si
// comprime. Cio' che si poteva togliere e' stato tolto.
//
// **Esce sempre 0, qualunque cosa accada.** E' la regola dei due hook che
// c'erano gia' (`cb-coda.ps1`, `cb-commit.ps1`), e qui vale il doppio: questo
// hook e' l'unico che puo' **negare** una scrittura, e un'eccezione non gestita
// con codice 2 bloccherebbe ogni Edit di ogni sessione Claude della macchina.
// Il caso peggiore ammesso e' «la squadra non fa niente», mai «Claude non
// scrive piu'».
//
// Installazione: vedi docs/procedure.md

import fs from 'node:fs';
import path from 'node:path';

// Gli strumenti che scrivono su file, e che quindi passano dalla presa.
//
// **Bash non c'e', e non e' una dimenticanza.** Un `sed -i`, una redirezione o uno
// script di build scrivono file e non vengono fermati: e' il limite dichiarato di
// questa funzione. Coprirlo vorrebbe dire indovinare quali file tocca una riga di
// shell, e indovinare male significa negare scritture legittime — cioe' rendere
// la funzione un ostacolo invece di una rete.
const STRUMENTI_SCRITTURA = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// Legge il payload dell'hook dallo stdin.
// Sincrono perche' tutto il resto lo e': siamo un processo usa-e-getta, e un
// giro di asincronia qui non farebbe risparmiare niente a nessuno.
// ritorna: oggetto del payload, {} se illeggibile
function payload() {
  try {
    const testo = fs.readFileSync(0, 'utf8');
    return testo.trim() ? JSON.parse(testo) : {};
  } catch {
    return {};
  }
}

// Stampa la risposta dell'hook e chiude.
// Niente da dire = niente stampato: e' il caso di gran lunga piu' frequente, ed
// e' quello che rende la funzione gratis per chi lavora da solo.
// risposta: oggetto da stampare, o null
function rispondi(risposta) {
  if (risposta) process.stdout.write(JSON.stringify(risposta));
  process.exit(0);
}

// Il contesto da iniettare, nella forma che ogni evento si aspetta.
// evento: nome dell'evento come lo scrive Claude Code
// testo: cosa iniettare
// ritorna: oggetto da stampare
function contesto(evento, testo) {
  return { hookSpecificOutput: { hookEventName: evento, additionalContext: testo } };
}

// Vero se la squadra e' spenta.
//
// `CB_SQUADRA=0` la spegne al volo, senza toccare `settings.json`: quando una
// funzione che intercetta ogni scrittura da fastidio, deve bastare una variabile
// per togliersela di torno — non una modifica a un file di configurazione da
// ritrovare e poi rimettere.
// ritorna: Promise<true> se non si deve fare niente
async function spenta() {
  const ambiente = process.env.CB_SQUADRA;
  if (ambiente !== undefined) return ['', '0', 'false', 'no'].includes(ambiente.toLowerCase());
  const { impostazioneAccesa } = await import('../src/impostazioni.js');
  return !impostazioneAccesa('squadra');
}

// ------------------------------------------------------------------ gli eventi

// Un'istanza comincia: si registra, e le si dice chi altro c'e'.
//
// Il testo arriva **sempre**, anche entrando da soli: dice che la copia di lavoro
// e' condivisa e che un file in scrittura resta riservato a chi lo tiene, ed e'
// cio' che spiega un rifiuto prima che arrivi invece che dopo. Si paga una volta
// per sessione, ed e' corto apposta.
//
// L'unica cosa che dipende dalla compagnia e' **chi c'e' e cosa ha in mano**: da
// soli quell'elenco e' vuoto, e il testo lo dice («per ora sei l'unica»).
async function suSessionStart(dati) {
  const { entra, stato } = await import('../src/lavori.js');
  const { T } = await import('../src/lingua.js');

  const { nome, altre } = entra(dati.cwd, dati.session_id);
  const inMano = new Map(stato(dati.cwd).istanze.map((i) => [i.nome, i.file]));
  const elenco = altre
    .map((a) => {
      const file = inMano.get(a.nome) ?? [];
      return file.length > 0 ? `${a.nome} (${file.join(', ')})` : a.nome;
    })
    .join(', ');
  return contesto('SessionStart', T.squadra.presentazione(nome, elenco));
}

// Claude sta per scrivere un file.
async function suPreToolUse(dati) {
  if (!STRUMENTI_SCRITTURA.has(dati.tool_name)) return null;
  const file = dati.tool_input?.file_path ?? dati.tool_input?.notebook_path;
  if (!file) return null;

  // **La presa si fa sempre, anche da soli.** Saltandola quando non c'e' nessuno,
  // un'istanza che lavora da sola non registra niente: la seconda che arriva
  // trova la cartella apparentemente libera e si prende un file che l'altra sta
  // scrivendo in quel momento — cioe' esattamente il caso che questa funzione
  // esiste per impedire. Provato: la prova `testIlFilePresoVieneNegato` cadeva.
  //
  // Il prezzo e' una scrittura del registro sotto lock a ogni Edit. Si paga
  // volentieri: qui passano solo le **scritture**, che sono rare accanto alle
  // letture, e sono la cosa che si sta proteggendo.
  const { prendi } = await import('../src/lavori.js');
  if (await spenta()) return null;
  const esito = prendi(dati.cwd, file, dati.session_id);
  if (esito.preso) return null; // preso: nessun output, e mai "allow"

  const { T } = await import('../src/lingua.js');
  const nome = path.relative(dati.cwd, path.resolve(dati.cwd, file)).split(path.sep).join('/');

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: T.squadra.negato(nome, esito.di, esito.da),
    },
  };
}

// Il turno e' finito: si molla tutto quello che si era preso.
async function suStop(dati) {
  const { rilasciaTurno } = await import('../src/lavori.js');
  rilasciaTurno(dati.cwd, dati.session_id);
  return null;
}

// L'istanza se ne va: si toglie dal registro, e le sue prese con lei.
async function suSessionEnd(dati) {
  const { esci } = await import('../src/lavori.js');
  esci(dati.cwd, dati.session_id);
  return null;
}

const EVENTI = {
  sessionstart: suSessionStart,
  pretooluse: suPreToolUse,
  stop: suStop,
  sessionend: suSessionEnd,
};

// Il muro. Qualunque cosa succeda qui dentro, si esce 0 e senza dire niente.
try {
  const evento = EVENTI[String(process.argv[2] ?? '').toLowerCase()];
  if (!evento) rispondi(null);

  const dati = payload();
  if (!dati.session_id || !dati.cwd) rispondi(null);
  if (await spenta()) rispondi(null);

  rispondi(await evento(dati));
} catch {
  // Un hook che lancia con codice 2 blocca lo strumento. Qui non succede.
  process.exit(0);
}
