// Prove della schermata della squadra (src/squadra.js).
//
// I colori si spengono prima di importare i moduli: le righe si misurano nude.
process.env.NO_COLOR = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-squadra-'));
const cartella = path.join(radice, 'progetto');
fs.mkdirSync(cartella, { recursive: true });
process.env.CB_LAVORI = path.join(radice, 'lavori');

const { entra, prendi, rilasciaTurno, stato } = await import('./lavori.js');
const { disegnaSquadra, presePrese, applicaAzione, apriSquadra, rileggi } = await import(
  './squadra.js'
);

// Una squadra di prova: due istanze e tre file presi.
function preparaSquadra() {
  entra(cartella, 'sess-a');
  entra(cartella, 'sess-b');
  prendi(cartella, 'src/wrapper.js', 'sess-a');
  prendi(cartella, 'src/tasti.js', 'sess-a');
  prendi(cartella, 'src/coda.js', 'sess-b');
}

const dati = () => ({ istanze: stato(cartella).istanze, indice: 0 });

// Terminale finto: un EventEmitter con quel che servono ai selettori. Senza TTY,
// come nelle prove degli altri.
function terminaleFinto() {
  const ingresso = new EventEmitter();
  ingresso.resume = () => {};
  ingresso.pause = () => {};
  const uscita = new EventEmitter();
  uscita.scritto = '';
  uscita.write = (testo) => {
    uscita.scritto += testo;
  };
  uscita.columns = 100;
  uscita.rows = 30;
  return { ingresso, uscita };
}

const respiro = () => new Promise((r) => setTimeout(r, 5));

// Il cursore sta sui file presi, uno per riga, non sulle istanze.
function testIlCursoreStaSuiFile() {
  const prese = presePrese(stato(cartella).istanze);
  assert.equal(prese.length, 3, 'tre file presi in tutto');
  assert.deepEqual(
    prese.map((p) => p.nome),
    ['A', 'A', 'B'],
    'e ognuno sa di chi e',
  );
  console.log('ok  testIlCursoreStaSuiFile');
}

// La pagina non deve mai eccedere l'altezza, e la legenda sta in fondo: una riga
// piu' lunga della larghezza la manda a capo il terminale, e il capo sfasa tutto
// il disegno sotto.
function testLaPaginaStaDentroLoSchermo() {
  for (const [colonne, altezza] of [
    [100, 30],
    [60, 20],
    [40, 12],
  ]) {
    const righe = disegnaSquadra(dati(), { colonne, altezza });
    assert.equal(righe.length, altezza, `a ${colonne}x${altezza} riempie l altezza esatta`);
    for (const riga of righe) {
      assert.ok(riga.length <= colonne, `una riga esce dai bordi a ${colonne}: ${riga.length}`);
    }
    // La legenda e' l'unica riga che dice come si esce: dev'esserci sempre.
    assert.ok(
      righe[righe.length - 1].includes('esc') || righe[righe.length - 1].includes('canc'),
      `senza legenda a ${colonne}x${altezza}`,
    );
  }
  console.log('ok  testLaPaginaStaDentroLoSchermo');
}

// `x` libera il file scelto: e' la via d'uscita da un rifiuto sbagliato.
function testXLiberaIlFileScelto() {
  const stato0 = dati();
  stato0.indice = 1; // src/tasti.js, di A
  const preso = presePrese(stato0.istanze)[1].file;

  applicaAzione(stato0, 'libera', cartella);
  const dopo = presePrese(stato0.istanze).map((p) => p.file);
  assert.ok(!dopo.includes(preso), `${preso} doveva essere libero, restano ${dopo}`);
  assert.equal(dopo.length, 2, 'gli altri due restano presi');

  // E adesso un'altra istanza puo' prenderlo.
  assert.equal(prendi(cartella, preso, 'sess-b').preso, true, 'e B lo prende');
  console.log('ok  testXLiberaIlFileScelto');
}

// Il cursore non resta oltre la fine: le prese si liberano da sole a fine turno,
// quindi l'elenco si accorcia sotto le dita.
function testIlCursoreNonEsceDallElenco() {
  const stato0 = dati();
  stato0.indice = 99;
  applicaAzione(stato0, 'giu', cartella);
  const quante = presePrese(stato0.istanze).length;
  assert.ok(stato0.indice < quante, `indice ${stato0.indice} fuori da ${quante} voci`);
  console.log('ok  testIlCursoreNonEsceDallElenco');
}

// **Esc risale di un passo, Canc esce da tutto**, come in ogni altra schermata.
async function testEscIndietroCancEsci() {
  {
    const { ingresso, uscita } = terminaleFinto();
    const attesa = apriSquadra({ cartella, ingresso, uscita });
    await respiro();
    ingresso.emit('data', Buffer.from('\x1b'));
    assert.equal(await attesa, 'indietro', 'esc torna all albero');
  }
  {
    const { ingresso, uscita } = terminaleFinto();
    const attesa = apriSquadra({ cartella, ingresso, uscita });
    await respiro();
    ingresso.emit('data', Buffer.from('\x1b[3~')); // canc
    assert.equal(await attesa, 'esci', 'canc esce da tutto');
  }
  console.log('ok  testEscIndietroCancEsci');
}

// Un tasto che non produce azioni non deve ridisegnare: ogni ridisegno ripulisce
// lo schermo, e con lui se ne va la selezione fatta col mouse.
async function testUnTastoMutoNonRidisegna() {
  const { ingresso, uscita } = terminaleFinto();
  const attesa = apriSquadra({ cartella, ingresso, uscita });
  await respiro();

  const prima = uscita.scritto.length;
  ingresso.emit('data', Buffer.from('\x1b[17;29;0;1;8;1_')); // ctrl premuto da solo
  await respiro();
  assert.equal(uscita.scritto.length, prima, 'un tasto muto non scrive niente');

  ingresso.emit('data', Buffer.from('\x1b'));
  await attesa;
  console.log('ok  testUnTastoMutoNonRidisegna');
}

// **Fra un turno e l'altro la schermata deve dire ancora qualcosa.**
//
// Una presa dura il turno e si molla allo Stop, e questa schermata si guarda
// proprio fra un turno e l'altro: mostrando solo le prese, ogni istanza risultava
// «ferma, nessun file» — vero, e inutile. Chi guarda vuole sapere dove stanno
// lavorando, e i file mollati restano annotati sull'istanza apposta.
function testDiceCosaScriveOraEDoveEraPrima() {
  const dove = path.join(radice, 'adesso-e-prima');
  fs.mkdirSync(dove, { recursive: true });
  entra(dove, 's-a');
  entra(dove, 's-b');

  // A sta scrivendo adesso: ha la presa.
  prendi(dove, 'js/render.js', 's-a');

  // B ha finito il turno: nessuna presa, ma ha toccato tre file.
  for (const f of ['porte.md', 'docs/ds.md', 'js/stat.js']) prendi(dove, f, 's-b');
  rilasciaTurno(dove, 's-b');

  const dati = rileggi(dove);
  const a = dati.istanze.find((i) => i.nome === 'A');
  const b = dati.istanze.find((i) => i.nome === 'B');

  assert.deepEqual(a.file, ['js/render.js'], 'A ha la presa viva');
  assert.deepEqual(a.recenti, [], 'e non si ripete fra i recenti: ha gia una riga sua');
  assert.deepEqual(b.file, [], 'B non tiene niente, il suo turno e finito');
  assert.deepEqual(
    b.recenti,
    ['js/stat.js', 'docs/ds.md', 'porte.md'],
    'ma si sa dove era, dal piu recente',
  );

  const testo = disegnaSquadra(dati, { colonne: 90, altezza: 16 }).join('\n');
  assert.match(testo, /sta scrivendo js\/render\.js/, 'A: cosa scrive adesso');
  assert.match(testo, /era su js\/stat\.js/, 'B: dove era');
  console.log('ok  testDiceCosaScriveOraEDoveEraPrima');
}

// La schermata si riguarda da sola, ma **solo se qualcosa e' cambiato**: un
// ridisegno a orologeria si porterebbe via la selezione fatta col mouse.
async function testSiAggiornaDaSolaSoloQuandoServe() {
  const dove = path.join(radice, 'rinfresco');
  fs.mkdirSync(dove, { recursive: true });
  entra(dove, 's-uno');

  const { ingresso, uscita } = terminaleFinto();
  const attesa = apriSquadra({ cartella: dove, ingresso, uscita });
  await respiro();

  const dopoApertura = uscita.scritto.length;
  await new Promise((r) => setTimeout(r, 2600)); // un giro di rinfresco a vuoto
  assert.equal(uscita.scritto.length, dopoApertura, 'senza novita non ridisegna');

  // Adesso arriva qualcosa: al giro dopo si vede.
  entra(dove, 's-due');
  prendi(dove, 'src/coda.js', 's-due');
  await new Promise((r) => setTimeout(r, 2600));
  assert.ok(uscita.scritto.length > dopoApertura, 'con una novita ridisegna');
  assert.match(uscita.scritto, /src\/coda\.js/, 'e mostra la presa nuova');

  ingresso.emit('data', Buffer.from('\x1b'));
  await attesa;
  console.log('ok  testSiAggiornaDaSolaSoloQuandoServe');
}

preparaSquadra();
testIlCursoreStaSuiFile();
testLaPaginaStaDentroLoSchermo();
testXLiberaIlFileScelto();
testIlCursoreNonEsceDallElenco();
await testEscIndietroCancEsci();
await testUnTastoMutoNonRidisegna();
testDiceCosaScriveOraEDoveEraPrima();
await testSiAggiornaDaSolaSoloQuandoServe();

fs.rmSync(radice, { recursive: true, force: true });
console.log('squadra.test.js: tutto a posto');
