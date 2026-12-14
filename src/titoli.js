// I titoli delle conversazioni, generati con l'AI.
//
// Nell'elenco una conversazione si riconosce dal titolo, e il titolo del CLI
// (`ai-title`) c'e' di rado: misurato, 17 sessioni su 272. Per tutte le altre
// resta il ripiego dell'ultimo prompt — utile, ma e' una frase a meta' presa dal
// punto in cui hai smesso, non il nome della conversazione. Qui il titolo lo si
// chiede a Claude: una volta sola per conversazione, e poi si tiene su disco.
//
// **Spento se non lo si accende** (`titoliAi`, `CB_TITOLI_AI`): spende token
// dell'utente, e una cosa che spende per conto suo si chiede — la stessa regola
// del prompt al reset. Si accende e si spegne da `cb --impostazioni`.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { trovaEseguibileClaude } from './eseguibile.js';
import { impostazioneAccesa } from './impostazioni.js';

const CARTELLA_CB = path.join(os.homedir(), '.claude', 'cb');

// La cartella da cui si lancia Claude per generare i titoli.
//
// Ogni `claude -p` lascia il suo transcript nella cartella progetto della cwd:
// lanciandolo da dove sei, le chiamate di cb comparirebbero nell'elenco delle
// conversazioni insieme alle tue — cioe' proprio nella schermata che i titoli
// dovevano rendere leggibile. Da qui finiscono in un progetto che nessuno apre,
// e a toglierli ci pensa la scadenza dei transcript di Claude: non serve che cb
// aggiunga un quarto accumulo da ripulire.
const CARTELLA_LAVORO = path.join(CARTELLA_CB, 'titoli');

// Il modello: il piu' piccolo che c'e'. Un titolo di cinque parole non ha bisogno
// di altro, e la differenza di prezzo la paga chi usa cb.
const MODELLO = 'haiku';

// Quante conversazioni per chiamata. Il tetto non e' il costo dei token — sono
// una manciata a conversazione — ma il tempo: la schermata e' gia' a video e i
// titoli arrivano dopo, e una lista lunghissima li farebbe arrivare tardi.
const MASSIMO = 20;

// Quanto di ogni prompt si manda al modello. Bastano le prime righe per capire
// di cosa si parla, e il resto sarebbe token spesi per niente.
const CARATTERI = 100;

// Sopra questo tempo la chiamata si abbandona: i titoli sono una comodita', e
// una comodita' non tiene occupato niente.
const ATTESA = 90_000;

// Il prompt di sistema **sostituisce** quello del CLI, non lo allunga.
// Insieme a `--tools ''` e' quello che rende la chiamata sensata: misurato, la
// stessa domanda costa 38.905 token con i valori predefiniti (prompt di sistema,
// definizioni degli strumenti, MCP, CLAUDE.md) e 243 senza. Non e' un ritocco —
// e' la differenza fra otto centesimi e mezzo millesimo a chiamata.
const SISTEMA =
  'Dai un nome breve a conversazioni con un assistente di programmazione. ' +
  'Rispondi solo con righe "N: titolo", una per conversazione, senza altro testo.';

// Percorso dell'archivio dei titoli. CB_TITOLI lo sposta, che serve alle prove.
// ritorna: percorso del .json
export function percorsoTitoli() {
  return process.env.CB_TITOLI || path.join(CARTELLA_CB, 'titoli.json');
}

// Titoli gia' generati, per uuid di radice.
// Un file assente o corrotto vale come vuoto: senza titoli l'elenco ripiega sui
// prompt, come faceva prima che questa funzione esistesse.
// ritorna: { radice -> titolo }
export function titoliSalvati() {
  try {
    const dati = JSON.parse(fs.readFileSync(percorsoTitoli(), 'utf8'));
    return dati && typeof dati === 'object' ? dati : {};
  } catch {
    return {};
  }
}

// Aggiunge titoli all'archivio, rileggendolo prima di scrivere.
// Legge-fonde-scrive come `aggiornaImpostazioni`: fra una generazione e l'altra
// puo' esserci un'altra sessione di cb che ha scritto i suoi, e riscrivere il
// file intero glieli cancellerebbe.
// nuovi: { radice -> titolo }
function aggiungiTitoli(nuovi) {
  try {
    fs.mkdirSync(CARTELLA_CB, { recursive: true });
    fs.writeFileSync(percorsoTitoli(), JSON.stringify({ ...titoliSalvati(), ...nuovi }), 'utf8');
  } catch {
    // Un titolo che non si salva si rigenera la prossima volta: non e' un errore
    // che valga la pena mostrare in mezzo a un elenco.
  }
}

// Vero se la generazione dei titoli e' accesa.
// ritorna: true se accesa
export function titoliAiAttivi() {
  return impostazioneAccesa('titoliAi');
}

// Riduce un prompt alla porzione che si manda al modello.
const perModello = (testo) => (testo ?? '').replace(/\s+/g, ' ').slice(0, CARATTERI);

// Il testo della richiesta: una riga per conversazione, col primo prompt e
// l'ultimo. I due capi bastano — dicono da dove e' partita e dove e' arrivata —
// e sono gia' nella cache dell'indice, quindi non si rilegge nessun transcript.
// scelte: famiglie da titolare
// ritorna: il prompt da passare a Claude
function richiesta(scelte) {
  const righe = scelte.map((famiglia, i) => {
    const inizio = perModello(famiglia.schede.at(-1)?.primoPrompt);
    const fine = perModello(famiglia.schede[0]?.ultimoPrompt);
    return `${i + 1}. inizio: ${inizio} || ultimo: ${fine}`;
  });

  return [
    'Titola queste conversazioni. Massimo 5 parole ciascuno, nella lingua della',
    'conversazione, senza virgolette e senza punto finale. Dai il titolo a cio di',
    'cui la conversazione si occupa, non ripetere il prompt.',
    '',
    ...righe,
  ].join('\n');
}

// Interpreta la risposta del modello.
// Il numero e' l'unico aggancio con la famiglia: una riga senza numero non si sa
// a chi appartenga, e attribuirla per posizione sposterebbe tutti i titoli di uno
// se il modello ne salta una.
// testo: stdout di Claude
// scelte: le famiglie nell'ordine in cui sono state chieste
// ritorna: { radice -> titolo }
export function interpreta(testo, scelte) {
  const titoli = {};
  for (const riga of String(testo).split('\n')) {
    const pezzi = riga.match(/^\s*(\d+)\s*[.:)-]\s*(.+?)\s*$/);
    if (!pezzi) continue;
    const famiglia = scelte[Number(pezzi[1]) - 1];
    if (!famiglia) continue;
    const titolo = pezzi[2].replace(/^["'«»]+|["'«»]+$/g, '').slice(0, 80);
    if (titolo) titoli[famiglia.radice] = titolo;
  }
  return titoli;
}

// Chiede a Claude i titoli delle conversazioni che non ne hanno uno.
//
// Una chiamata sola per tutte, non una per conversazione: il costo di `claude -p`
// e' quasi tutto fisso (l'avvio, il prompt di sistema), quindi venti titoli in
// una chiamata costano quanto uno.
//
// Non lancia mai: i titoli sono una comodita', e un elenco che non si apre perche'
// Claude non ha risposto sarebbe molto peggio dei prompt come titolo.
// famiglie: da raggruppaPerFamiglia
// ritorna: Promise<{ radice -> titolo }> — vuoto se non c'era niente da fare
export async function generaTitoli(famiglie) {
  if (!titoliAiAttivi()) return {};

  const scelte = famiglie.filter((f) => f.daTitolare && f.radice).slice(0, MASSIMO);
  if (scelte.length === 0) return {};

  const argomenti = [
    '-p',
    '--model',
    MODELLO,
    // Senza le definizioni degli strumenti: sono la voce di gran lunga piu' cara
    // della chiamata, e per scrivere un titolo non servono.
    '--tools',
    '',
    // Niente server MCP e niente impostazioni dell'utente (CLAUDE.md, hook,
    // plugin): non c'entrano con un titolo, e si porterebbero dietro il loro peso.
    //
    // `--setting-sources ''` fa anche un secondo lavoro, che vale dichiarare: gli
    // hook della squadra (`hooks/cb-hook.mjs`) stanno nelle impostazioni utente,
    // quindi qui non girano. Senza quel flag ogni generazione di titoli entrerebbe
    // nel registro come un'istanza, si presenterebbe e prenderebbe file. Se un giorno
    // lo si toglie, va rimessa in un altro modo.
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    '',
    '--system-prompt',
    SISTEMA,
    richiesta(scelte),
  ];

  const testo = await new Promise((risolvi) => {
    let processo;
    try {
      fs.mkdirSync(CARTELLA_LAVORO, { recursive: true });
      // stdin chiuso: con stdin aperto Claude aspetta dati per tre secondi.
      processo = spawn(trovaEseguibileClaude(), argomenti, {
        cwd: CARTELLA_LAVORO,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      return risolvi('');
    }

    let uscita = '';
    const sveglia = setTimeout(() => processo.kill(), ATTESA);
    processo.stdout.on('data', (pezzo) => (uscita += pezzo));
    processo.on('error', () => risolvi(''));
    processo.on('close', () => {
      clearTimeout(sveglia);
      risolvi(uscita);
    });
  });

  const titoli = interpreta(testo, scelte);
  if (Object.keys(titoli).length > 0) aggiungiTitoli(titoli);
  return titoli;
}
