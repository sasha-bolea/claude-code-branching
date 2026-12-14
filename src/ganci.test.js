// Prove dell'hook della squadra (hooks/cb-hook.mjs).
//
// Qui l'hook si lancia come **processo vero**, con il payload su stdin e la
// risposta letta da stdout, esattamente come lo lancia Claude Code. E' l'unico
// modo di provare quello che conta davvero — che due istanze si neghino il file
// a vicenda — perche' il coordinamento esiste solo fra processi diversi.
//
// Le prove sono scritte come una storia sola, in ordine: A entra, arriva B, si
// contendono un file, A finisce il turno, B passa. Spezzarla in prove
// indipendenti vorrebbe dire ricostruire ogni volta lo stato di prima, che e'
// piu' codice e prova meno.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(QUI, '..', 'hooks', 'cb-hook.mjs');

const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-ganci-'));
const cartella = path.join(radice, 'progetto');
fs.mkdirSync(cartella, { recursive: true });

const AMBIENTE = {
  ...process.env,
  CB_LAVORI: path.join(radice, 'lavori'),
  CB_SQUADRA: '1',
  CB_LINGUA: 'it',
};

// Lancia l'hook con un payload, come fa Claude Code.
// evento: nome passato sulla riga di comando
// dati: il payload da mettere su stdin
// ambiente: variabili aggiuntive
// ritorna: { uscita, risposta } — risposta e' il JSON stampato, o null
function gancio(evento, dati, ambiente = {}) {
  const esito = spawnSync(process.execPath, [HOOK, evento], {
    input: JSON.stringify(dati),
    encoding: 'utf8',
    env: { ...AMBIENTE, ...ambiente },
  });

  const stampato = (esito.stdout ?? '').trim();
  let risposta = null;
  if (stampato) {
    try {
      risposta = JSON.parse(stampato);
    } catch {
      assert.fail(`l hook ha stampato qualcosa che non e JSON: ${stampato}`);
    }
  }
  return { uscita: esito.status, risposta, errori: esito.stderr ?? '' };
}

const A = 'sessione-aaaa';
const B = 'sessione-bbbb';

const modifica = (sessione, file) => ({
  session_id: sessione,
  cwd: cartella,
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
  tool_input: { file_path: path.join(cartella, file) },
});

// Entrando da sola l'istanza riceve comunque la presentazione: la regola sui file
// riservati va saputa **prima** di sbattere contro un rifiuto, e quando arriva la
// seconda potrebbe essere tardi.
function testChiEntraSaLaRegola() {
  const esito = gancio('sessionstart', {
    session_id: A,
    cwd: cartella,
    hook_event_name: 'SessionStart',
  });
  assert.equal(esito.uscita, 0);

  const testo = esito.risposta?.hookSpecificOutput?.additionalContext ?? '';
  assert.ok(testo.includes('istanza A'), `deve sapere chi e: ${testo}`);
  assert.ok(testo.includes('riservato'), 'e che un file in scrittura e riservato');
  assert.ok(/sola|unica/.test(testo), 'e che per ora e sola');

  // La presa riuscita non stampa niente: mai un "allow", che scavalcherebbe i
  // permessi dell'utente.
  const scrittura = gancio('pretooluse', modifica(A, 'src/wrapper.js'));
  assert.equal(scrittura.risposta, null, 'la presa riuscita non stampa niente');
  console.log('ok  testChiEntraSaLaRegola');
}

// Arrivata la seconda, la presentazione le dice chi c'e' e cosa tiene.
function testLaSecondaSiPresenta() {
  const esito = gancio('sessionstart', {
    session_id: B,
    cwd: cartella,
    hook_event_name: 'SessionStart',
  });

  const testo = esito.risposta?.hookSpecificOutput?.additionalContext ?? '';
  assert.ok(testo.includes('istanza B'), `B deve sapere di essere B: ${testo}`);
  assert.ok(testo.includes('A'), 'e deve sapere che c e A');
  // **E cosa ha in mano A**: senza, lo scoprirebbe solo sbattendo su un rifiuto.
  assert.ok(testo.includes('src/wrapper.js'), `B deve sapere cosa tiene A: ${testo}`);
  console.log('ok  testLaSecondaSiPresenta');
}

// Il cuore: B non puo' scrivere il file che A ha in mano, e sa da chi.
//
// Da notare, perche' e' la ragione per cui questa prova esiste in quest'ordine:
// **A ha preso il file mentre era ancora sola** (nella prova qui sopra), e B e'
// arrivata dopo. Chi provasse a risparmiare salvando il registro solo quando c'e'
// compagnia romperebbe proprio questo caso — l'istanza sola non registrerebbe
// niente, e la seconda troverebbe libero un file che l'altra sta scrivendo. E'
// stato provato, e questa prova e' cascata: e' il suo lavoro.
function testIlFilePresoVieneNegato() {
  const esito = gancio('pretooluse', modifica(B, 'src/wrapper.js'));
  const uscita = esito.risposta?.hookSpecificOutput;

  assert.equal(uscita?.permissionDecision, 'deny', 'la scrittura viene negata');
  assert.ok(uscita.permissionDecisionReason.includes('src/wrapper.js'), 'dice quale file');
  assert.ok(uscita.permissionDecisionReason.includes('A'), 'e di chi e');
  assert.equal(esito.uscita, 0, 'ma l hook esce 0: non e un errore, e una decisione');

  // Un altro file invece passa: si nega il conflitto, non l'istanza.
  assert.equal(gancio('pretooluse', modifica(B, 'src/coda.js')).risposta, null, 'altro file, passa');
  console.log('ok  testIlFilePresoVieneNegato');
}

// Finito il turno di A, il file torna di tutti. E' la differenza fra una presa
// che dura il turno e una che dura la sessione.
function testFinitoIlTurnoIlFileSiLibera() {
  gancio('stop', { session_id: A, cwd: cartella, hook_event_name: 'Stop' });
  const dopo = gancio('pretooluse', modifica(B, 'src/wrapper.js'));
  assert.equal(dopo.risposta, null, 'ora B puo scrivere');
  console.log('ok  testFinitoIlTurnoIlFileSiLibera');
}

// Spenta, non deve fare assolutamente niente — nemmeno negare.
function testSpentaNonFaNiente() {
  const preso = gancio('pretooluse', modifica(A, 'src/nuovo.js'));
  assert.equal(preso.risposta, null, 'A prende il file');

  const esito = gancio('pretooluse', modifica(B, 'src/nuovo.js'), { CB_SQUADRA: '0' });
  assert.equal(esito.risposta, null, 'con la squadra spenta non si nega niente');
  assert.equal(esito.uscita, 0);
  console.log('ok  testSpentaNonFaNiente');
}

// **Il muro.** Un payload spazzatura, un evento che non esiste, uno stdin vuoto:
// qualunque cosa arrivi, l'hook esce 0 e non stampa. Un'eccezione qui, con
// codice 2, bloccherebbe ogni Edit di ogni sessione Claude della macchina.
function testNienteLoFaEsplodere() {
  const casi = [
    ['pretooluse', 'non e json'],
    ['pretooluse', '{}'],
    ['pretooluse', '{"session_id":"x"}'],
    ['evento-che-non-esiste', '{"session_id":"x","cwd":"' + cartella.replace(/\\/g, '/') + '"}'],
    ['stop', ''],
  ];

  for (const [evento, ingresso] of casi) {
    const esito = spawnSync(process.execPath, [HOOK, evento], {
      input: ingresso,
      encoding: 'utf8',
      env: AMBIENTE,
    });
    assert.equal(esito.status, 0, `"${ingresso}" doveva uscire 0`);
    assert.equal((esito.stdout ?? '').trim(), '', `"${ingresso}" non doveva stampare niente`);
  }
  console.log('ok  testNienteLoFaEsplodere');
}

// Uscendo, l'istanza molla tutto e sparisce dall'elenco.
async function testUscendoSiMollaTutto() {
  gancio('sessionend', { session_id: B, cwd: cartella, hook_event_name: 'SessionEnd' });

  process.env.CB_LAVORI = AMBIENTE.CB_LAVORI;
  const { stato } = await import('./lavori.js');
  const rimaste = stato(cartella).istanze.map((i) => i.sessione);
  assert.ok(!rimaste.includes(B), 'B non e piu in elenco');
  console.log('ok  testUscendoSiMollaTutto');
}

testChiEntraSaLaRegola();
testLaSecondaSiPresenta();
testIlFilePresoVieneNegato();
testFinitoIlTurnoIlFileSiLibera();
testSpentaNonFaNiente();
testNienteLoFaEsplodere();
await testUscendoSiMollaTutto();

fs.rmSync(radice, { recursive: true, force: true });
console.log('ganci.test.js: tutto a posto');
