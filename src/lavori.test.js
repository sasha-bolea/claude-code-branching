// Prove delle prese sui file (src/lavori.js).
//
// La prova che conta e' `testPiuProcessiInsieme`, ed e' in fondo: le altre
// verificano la logica, quella verifica che il registro **sopravviva a piu'
// processi veri**. Non e' pignoleria — la prima versione di questo modulo
// scriveva con temporaneo+rinomina, che e' la ricetta canonica, e su Windows
// perdeva ottantanove scritture su novanta appena qualcuno leggeva il file.
// Nessuna prova a processo singolo se ne accorge: dentro un processo solo non
// c'e' nessuno che tenga il file aperto mentre tu lo sostituisci.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  batti,
  chiaveFile,
  entra,
  esci,
  inCompagnia,
  libera,
  percorsoRegistro,
  prendi,
  rilasciaTurno,
  ripulisci,
  stato,
} from './lavori.js';

const QUESTO = fileURLToPath(import.meta.url);

// Cartella di prova, e archivio delle prese spostato li' dentro: una prova che
// scrivesse sul registro vero si prenderebbe i file delle sessioni aperte.
const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-lavori-'));
const cartella = path.join(radice, 'progetto');
fs.mkdirSync(cartella, { recursive: true });
process.env.CB_LAVORI = path.join(radice, 'archivio');

// ---------------------------------------------------------------- il martello
//
// Invocato come processo figlio dalla prova multi-processo. Sta qui e non in un
// file a parte perche' e' la stessa prova: separarlo vorrebbe dire un file che
// non si capisce da solo.
if (process.argv[2] === '--scrittore') {
  const [, , , mia, quanti, dove, archivio] = process.argv;
  process.env.CB_LAVORI = archivio;
  batti(dove, mia);
  for (let i = 0; i < Number(quanti); i += 1) {
    prendi(dove, `${mia}-${i}.txt`, mia);
  }
  process.exit(0);
}

if (process.argv[2] === '--lettore') {
  // Legge il registro **nudo**, senza lock: e' il lettore innocente che su
  // Windows fa fallire ogni rinomina. Deve poter martellare senza rompere niente.
  const [, , , dove, archivio, fino] = process.argv;
  process.env.CB_LAVORI = archivio;
  const scadenza = Number(fino);
  while (Date.now() < scadenza) {
    try {
      fs.readFileSync(percorsoRegistro(dove), 'utf8');
    } catch {
      // il file puo' non esserci ancora, o essere in scrittura: e' il punto
    }
  }
  process.exit(0);
}

// ------------------------------------------------------------------- le prove

// La chiave di un file: relativa alla cartella, e mai fuori da essa.
function testChiaveFile() {
  assert.equal(chiaveFile(cartella, path.join(cartella, 'src', 'a.js')), 'src/a.js');
  assert.equal(chiaveFile(cartella, 'src/a.js'), 'src/a.js', 'anche relativo');
  assert.equal(
    chiaveFile(cartella, path.join(radice, 'fuori.txt')),
    null,
    'fuori dalla cartella non si coordina niente',
  );
  assert.equal(chiaveFile(cartella, path.join(cartella, '..', 'fuori.txt')), null, 'nemmeno con ..');

  if (process.platform === 'win32') {
    assert.equal(
      chiaveFile(cartella, 'SRC/A.js'),
      chiaveFile(cartella, 'src/a.js'),
      'su Windows SRC/A.js e src/a.js sono lo stesso file',
    );
  }
  console.log('ok  testChiaveFile');
}

// Le istanze morte e le prese dimenticate escono dal registro.
function testRipulisci() {
  const ora = 1_000_000_000;
  const registro = {
    istanze: { viva: { nome: 'A' }, morta: { nome: 'B' } },
    prese: {
      'a.js': { sessione: 'viva', presoIl: ora - 1000 },
      'b.js': { sessione: 'morta', presoIl: ora - 1000 },
      'c.js': { sessione: 'viva', presoIl: ora - 60 * 60 * 1000 },
    },
  };
  const pulito = ripulisci(registro, new Set(['viva']), ora);

  assert.deepEqual(Object.keys(pulito.istanze), ['viva'], 'la morta esce');
  assert.deepEqual(Object.keys(pulito.prese), ['a.js'], 'esce la presa della morta e quella vecchia');
  console.log('ok  testRipulisci');
}

// Il cuore: il secondo che chiede lo stesso file viene respinto, e sa da chi.
function testUnaPresaPerVolta() {
  const dove = path.join(radice, 'presa');
  fs.mkdirSync(dove, { recursive: true });

  const a = entra(dove, 'sessione-a');
  const b = entra(dove, 'sessione-b');
  assert.equal(a.nome, 'A');
  assert.equal(b.nome, 'B', 'i nomi si assegnano in ordine di arrivo');
  assert.equal(b.altre.length, 1, 'B vede A');

  assert.equal(prendi(dove, 'src/wrapper.js', 'sessione-a').preso, true);

  const negato = prendi(dove, 'src/wrapper.js', 'sessione-b');
  assert.equal(negato.preso, false, 'il secondo non passa');
  assert.equal(negato.di, 'A', 'e sa di chi e');
  assert.ok(typeof negato.da === 'number' && negato.da >= 0, 'e da quanto');

  assert.equal(prendi(dove, 'src/coda.js', 'sessione-b').preso, true, 'un altro file passa');
  assert.equal(
    prendi(dove, 'src/wrapper.js', 'sessione-a').preso,
    true,
    'chi ce l ha gia lo riprende senza problemi',
  );

  // Fine turno di A: il file torna libero, e quello di B resta suo.
  const mollati = rilasciaTurno(dove, 'sessione-a');
  assert.deepEqual(mollati, ['src/wrapper.js']);
  assert.equal(prendi(dove, 'src/wrapper.js', 'sessione-b').preso, true, 'ora B puo');

  console.log('ok  testUnaPresaPerVolta');
}

// La via d'uscita: liberare a mano quello che nessuno molla.
function testLiberaAMano() {
  const dove = path.join(radice, 'libera');
  fs.mkdirSync(dove, { recursive: true });
  entra(dove, 'sessione-a');
  entra(dove, 'sessione-b');
  prendi(dove, 'bloccato.js', 'sessione-a');

  assert.equal(prendi(dove, 'bloccato.js', 'sessione-b').preso, false);
  assert.equal(libera(dove, 'bloccato.js'), true, 'liberare dice di averlo fatto');
  assert.equal(libera(dove, 'bloccato.js'), false, 'la seconda volta non c e piu niente');
  assert.equal(prendi(dove, 'bloccato.js', 'sessione-b').preso, true, 'e ora passa');
  console.log('ok  testLiberaAMano');
}

// Uscendo si portano via anche le proprie prese.
function testUscireMollaTutto() {
  const dove = path.join(radice, 'uscita');
  fs.mkdirSync(dove, { recursive: true });
  entra(dove, 'sessione-a');
  entra(dove, 'sessione-b');
  prendi(dove, 'suo.js', 'sessione-a');

  assert.equal(esci(dove, 'sessione-a'), 'A', 'esci restituisce il nome che aveva');
  assert.equal(prendi(dove, 'suo.js', 'sessione-b').preso, true, 'il file e libero');
  assert.equal(
    stato(dove).istanze.filter((i) => i.sessione === 'sessione-a').length,
    0,
    'e non e piu in elenco',
  );
  console.log('ok  testUscireMollaTutto');
}

// **La domanda che decide se gli hook parlano.** Da soli non si disturba nessuno.
function testDaSoliNessunaCompagnia() {
  const dove = path.join(radice, 'solitudine');
  fs.mkdirSync(dove, { recursive: true });

  entra(dove, 'sessione-a');
  assert.equal(inCompagnia(dove, 'sessione-a'), false, 'da sola non e in compagnia');

  entra(dove, 'sessione-b');
  assert.equal(inCompagnia(dove, 'sessione-a'), true, 'arrivata B, si');
  assert.equal(inCompagnia(dove, 'sessione-b'), true, 'e vale per tutt e due');

  esci(dove, 'sessione-b');
  assert.equal(inCompagnia(dove, 'sessione-a'), false, 'andata via B, di nuovo sola');
  console.log('ok  testDaSoliNessunaCompagnia');
}

// Un registro illeggibile **non deve valere come vuoto** dentro il lock.
//
// Altrove in cb il ripiego «file rotto = niente» e' giusto. Qui no: chi lo legge
// cosi' lo riscrive cosi', e le prese di tutte le altre istanze evaporano in
// silenzio. Meglio lanciare e lasciare che l'hook rinunci — cioe' lasci passare
// la scrittura — che cancellare il lavoro degli altri.
function testRegistroRottoNonCancellaLePrese() {
  const dove = path.join(radice, 'rotto');
  fs.mkdirSync(dove, { recursive: true });
  entra(dove, 'sessione-a');
  prendi(dove, 'importante.js', 'sessione-a');

  const registro = percorsoRegistro(dove);
  const buono = fs.readFileSync(registro, 'utf8');
  fs.writeFileSync(registro, '{"istanze":{"sessione-a"', 'utf8'); // JSON monco

  assert.throws(
    () => prendi(dove, 'altro.js', 'sessione-a'),
    'con il registro rotto si rinuncia, non si riscrive',
  );

  // E il file non e' stato toccato: rimettendolo a posto le prese ci sono ancora.
  assert.equal(fs.readFileSync(registro, 'utf8'), '{"istanze":{"sessione-a"', 'nessuno lo ha riscritto');
  fs.writeFileSync(registro, buono, 'utf8');
  assert.equal(
    prendi(dove, 'importante.js', 'sessione-b').preso,
    false,
    'la presa di A e sopravvissuta',
  );
  console.log('ok  testRegistroRottoNonCancellaLePrese');
}

// ------------------------------------------------- la prova che conta davvero

// Quattro processi che scrivono e tre che leggono, sullo stesso registro.
//
// Il numero atteso e' esatto: quattro scrittori per trenta file ciascuno fanno
// centoventi prese, e devono esserci **tutte**. Con la scrittura per rinomina qui
// ne sopravviveva una: i lettori tengono il file aperto e su Windows la rinomina
// fallisce con EPERM, uccidendo lo scrittore a meta' lavoro.
function testPiuProcessiInsieme() {
  const dove = path.join(radice, 'squadra');
  fs.mkdirSync(dove, { recursive: true });
  const archivio = process.env.CB_LAVORI;
  const SCRITTORI = 4;
  const CIASCUNO = 30;

  const lettori = [];
  const fino = Date.now() + 15_000;
  for (let i = 0; i < 3; i += 1) {
    lettori.push(
      spawn(process.execPath, [QUESTO, '--lettore', dove, archivio, String(fino)], {
        stdio: 'ignore',
      }),
    );
  }

  const scrittori = [];
  for (let i = 0; i < SCRITTORI; i += 1) {
    scrittori.push(
      spawnSync(process.execPath, [QUESTO, '--scrittore', `s${i}`, String(CIASCUNO), dove, archivio], {
        stdio: 'inherit',
      }),
    );
  }

  for (const lettore of lettori) lettore.kill();

  for (const [i, esito] of scrittori.entries()) {
    assert.equal(esito.status, 0, `lo scrittore ${i} e morto: ${esito.stderr ?? ''}`);
  }

  const registro = JSON.parse(fs.readFileSync(percorsoRegistro(dove), 'utf8'));
  const quante = Object.keys(registro.prese).length;
  assert.equal(
    quante,
    SCRITTORI * CIASCUNO,
    `sono sopravvissute ${quante} prese su ${SCRITTORI * CIASCUNO}`,
  );
  assert.equal(Object.keys(registro.istanze).length, SCRITTORI, 'e ci sono tutte le istanze');
  console.log(`ok  testPiuProcessiInsieme (${quante} prese, ${SCRITTORI} processi + 3 lettori)`);
}

testChiaveFile();
testRipulisci();
testUnaPresaPerVolta();
testLiberaAMano();
testUscireMollaTutto();
testDaSoliNessunaCompagnia();
testRegistroRottoNonCancellaLePrese();
testPiuProcessiInsieme();

fs.rmSync(radice, { recursive: true, force: true });
console.log('lavori.test.js: tutto a posto');
