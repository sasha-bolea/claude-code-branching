// Prove sul rispecchio della barra di Claude: funzioni pure, si provano senza
// terminale e senza avviare Claude — come campo.js e tasti.js, di cui questo
// modulo si serve.

import assert from 'node:assert/strict';
import { ombraIniziale, aggiornaOmbra } from './ombra.js';

const esc = String.fromCharCode(27);
const testo = (s) => Buffer.from(s, 'latin1');
const buf = (...byte) => Buffer.from(byte);

// Sequenza win32-input-mode: ESC[Vk;Sc;Uc;Kd;Cs;Rc_ — kd=1 pressione, kd=0
// rilascio; cs=32 (NUMLOCK) di norma nessun modificatore, 8 = ctrl sinistro.
const win32 = (vk, uc, kd = 1, cs = 32) => testo(`${esc}[${vk};1;${uc};${kd};${cs};1_`);
const lettera = (c) => win32(c.toUpperCase().charCodeAt(0), c.charCodeAt(0));
const rilascioDi = (vk, uc) => win32(vk, uc, 0);

// Scrivere lettera per lettera ricostruisce lo stesso testo che arriverebbe a
// Claude: e' il caso comune, e deve restare affidabile.
function testScritturaSemplice() {
  let ombra = ombraIniziale();
  for (const c of 'abc') ombra = aggiornaOmbra(ombra, lettera(c));
  assert.equal(ombra.testo, 'abc');
  assert.equal(ombra.cursore, 3);
  assert.equal(ombra.sicura, true);
}

// Backspace e Canc modificano il punto giusto: prima e dopo il cursore.
function testBackspaceECanc() {
  let ombra = ombraIniziale();
  for (const c of 'ciao') ombra = aggiornaOmbra(ombra, lettera(c));
  ombra = aggiornaOmbra(ombra, win32(8, 0)); // backspace: via la 'o'
  assert.equal(ombra.testo, 'cia');
  ombra = aggiornaOmbra(ombra, win32(37, 0)); // freccia sinistra
  ombra = aggiornaOmbra(ombra, win32(46, 0)); // canc: via la 'a' sotto il cursore
  assert.equal(ombra.testo, 'ci');
  assert.equal(ombra.sicura, true);
}

// Le frecce muovono il cursore, e scrivere in mezzo inserisce li' — non in fondo.
function testFreccePoiScrittura() {
  let ombra = ombraIniziale();
  for (const c of 'ciao') ombra = aggiornaOmbra(ombra, lettera(c));
  ombra = aggiornaOmbra(ombra, win32(37, 0)); // sinistra: cursore prima della 'o'
  ombra = aggiornaOmbra(ombra, win32(37, 0)); // sinistra: prima della 'a'
  ombra = aggiornaOmbra(ombra, lettera('X'));
  assert.equal(ombra.testo, 'ciXao');
}

// Home ed End portano il cursore ai due capi.
function testHomeEnd() {
  let ombra = ombraIniziale();
  for (const c of 'ciao') ombra = aggiornaOmbra(ombra, lettera(c));
  ombra = aggiornaOmbra(ombra, win32(36, 0)); // home
  ombra = aggiornaOmbra(ombra, lettera('>'));
  assert.equal(ombra.testo, '>ciao');
  ombra = aggiornaOmbra(ombra, win32(35, 0)); // end
  ombra = aggiornaOmbra(ombra, lettera('!'));
  assert.equal(ombra.testo, '>ciao!');
}

// Ctrl+u svuota la barra, come fa cb stesso per consegnare la coda: dopo, il
// rispecchio resta affidabile — e' uno stato conosciuto, non indovinato.
function testCtrlUSvuotaERestaSicuro() {
  let ombra = ombraIniziale();
  for (const c of 'roba da buttare') ombra = aggiornaOmbra(ombra, lettera(c));
  ombra = aggiornaOmbra(ombra, win32(0x55, 0x15, 1, 8)); // ctrl+u: uc e' il carattere di controllo
  assert.equal(ombra.testo, '');
  assert.equal(ombra.sicura, true);
}

// L'invio (il prompt e' partito) svuota la barra e riparte affidabile.
function testInvioSvuota() {
  let ombra = ombraIniziale();
  for (const c of 'un prompt') ombra = aggiornaOmbra(ombra, lettera(c));
  ombra = aggiornaOmbra(ombra, win32(13, 13));
  assert.equal(ombra.testo, '');
  assert.equal(ombra.sicura, true);
}

// La freccia su richiama lo storico di Claude: un contenuto che cb non ha mai
// visto. Il rispecchio si dichiara non sicuro, e ci resta finche' la barra non
// torna a uno stato conosciuto (invio o ctrl+u) — scrivere dopo non lo rimette
// a posto, perche' il testo di partenza resta quello indovinato.
function testStoricoRendeInsicuro() {
  let ombra = ombraIniziale();
  ombra = aggiornaOmbra(ombra, lettera('a'));
  ombra = aggiornaOmbra(ombra, win32(38, 0)); // freccia su
  assert.equal(ombra.sicura, false);
  ombra = aggiornaOmbra(ombra, lettera('b'));
  assert.equal(ombra.sicura, false, 'scrivere dopo non basta a fidarsi di nuovo');
}

// Ctrl+freccia (salto per parola) segue le stesse regole ignote: non sicuro.
function testSaltoPerParolaRendeInsicuro() {
  let ombra = ombraIniziale();
  ombra = aggiornaOmbra(ombra, lettera('a'));
  ombra = aggiornaOmbra(ombra, win32(39, 0, 1, 8)); // ctrl+destra
  assert.equal(ombra.sicura, false);
}

// I rilasci (Kd=0 con lo stesso vk di un tasto vero, non di un modificatore)
// non contano come pressione: solo la pressione modifica il testo.
function testIlRilascioNonScriveDueVolte() {
  let ombra = ombraIniziale();
  ombra = aggiornaOmbra(ombra, win32(65, 65));
  ombra = aggiornaOmbra(ombra, rilascioDi(65, 65));
  assert.equal(ombra.testo, 'A');
}

// Un blocco incollato entra tutto insieme, a capo compresi: e' cosi' che si
// tratta l'incolla ovunque in cb, e vale anche qui.
function testIncollaEntraTuttoInsieme() {
  let ombra = ombraIniziale();
  ombra = aggiornaOmbra(ombra, testo(`${esc}[200~riga1\nriga2${esc}[201~`));
  assert.equal(ombra.testo, 'riga1\nriga2');
  assert.equal(ombra.sicura, true);
}

// Senza win32-input-mode (terminale che manda i byte grezzi) i comandi di
// base restano seguibili: e' il ripiego, non il caso principale.
function testByteGrezzi() {
  let ombra = ombraIniziale();
  ombra = aggiornaOmbra(ombra, buf(0x61, 0x62)); // "ab"
  assert.equal(ombra.testo, 'ab');
  ombra = aggiornaOmbra(ombra, buf(0x7f)); // backspace grezzo
  assert.equal(ombra.testo, 'a');
  ombra = aggiornaOmbra(ombra, buf(0x15)); // ctrl+u grezzo
  assert.equal(ombra.testo, '');
  assert.equal(ombra.sicura, true);
}

// Una sequenza di controllo non modellata (Home in codifica ANSI, non win32)
// si dichiara non sicura invece di essere ignorata in silenzio.
function testSequenzaAnsiNonModellata() {
  const ombra = aggiornaOmbra(ombraIniziale(), testo(`${esc}[1~`));
  assert.equal(ombra.sicura, false);
}

const prove = [
  testScritturaSemplice,
  testBackspaceECanc,
  testFreccePoiScrittura,
  testHomeEnd,
  testCtrlUSvuotaERestaSicuro,
  testInvioSvuota,
  testStoricoRendeInsicuro,
  testSaltoPerParolaRendeInsicuro,
  testIlRilascioNonScriveDueVolte,
  testIncollaEntraTuttoInsieme,
  testByteGrezzi,
  testSequenzaAnsiNonModellata,
];

for (const prova of prove) {
  prova();
  console.log(`ok  ${prova.name}`);
}
