// Prove dell'installazione degli hook (src/installa.js).
//
// Qui si scrive su un `settings.json` di prova (CB_SETTINGS): una prova che
// toccasse quello vero riscriverebbe la configurazione di Claude Code di chi la
// esegue — cioe' esattamente il danno che questo modulo deve non fare mai.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-installa-'));
process.env.CB_SETTINGS = path.join(radice, 'settings.json');

const {
  installa,
  disinstalla,
  allinea,
  allineaAllAvvio,
  statoGanci,
  senzaCb,
  percorsoHook,
  percorsoSettings,
} = await import('./installa.js');

const leggi = () => JSON.parse(fs.readFileSync(percorsoSettings(), 'utf8'));
const scrivi = (dati) => fs.writeFileSync(percorsoSettings(), JSON.stringify(dati, null, 2), 'utf8');
const pulisci = () => fs.rmSync(percorsoSettings(), { force: true });

// La configurazione di qualcun altro: hook suoi, e roba che non c'entra niente.
const SUA = () => ({
  env: { DISABLE_AUTOUPDATER: '1' },
  permissions: { allow: ['Bash(git status)'] },
  model: 'opus',
  hooks: {
    Stop: [
      {
        hooks: [
          { type: 'command', command: 'pwsh -File notify-stop.ps1' },
          { type: 'command', command: 'pwsh -File cb-commit.ps1' },
        ],
      },
    ],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'pwsh -File todos.ps1' }] }],
  },
});

// Senza file si installa lo stesso: e' la prima volta, non un errore.
function testSenzaFileSiInstallaComunque() {
  pulisci();
  const esito = installa();
  assert.equal(esito.fatto, true, 'si installa anche senza settings.json');
  assert.equal(esito.copia, null, 'e non c era niente da copiare');

  const stato = statoGanci();
  assert.equal(stato.completi, true, 'tutti e quattro gli eventi');
  assert.deepEqual(
    stato.installati,
    ['PreToolUse', 'SessionStart', 'Stop', 'SessionEnd'],
    'e sono quelli giusti',
  );
  assert.equal(stato.percorsoGiusto, true, 'col percorso di questo disco');
  console.log('ok  testSenzaFileSiInstallaComunque');
}

// **La regola che conta: non si perde niente di altrui.**
function testNonSiPerdeNienteDiAltrui() {
  pulisci();
  scrivi(SUA());
  const esito = installa();
  assert.equal(esito.fatto, true);
  assert.ok(esito.copia && fs.existsSync(esito.copia), 'la copia dell originale c e');

  const dopo = leggi();
  assert.deepEqual(dopo.env, { DISABLE_AUTOUPDATER: '1' }, 'env intatto');
  assert.deepEqual(dopo.permissions.allow, ['Bash(git status)'], 'permessi intatti');
  assert.equal(dopo.model, 'opus', 'e anche cio che non c entra niente');

  // Gli hook suoi sopravvivono, e i nostri si aggiungono accanto.
  const comandiStop = dopo.hooks.Stop.flatMap((g) => g.hooks.map((h) => h.command));
  assert.ok(comandiStop.some((c) => c.includes('notify-stop')), 'notify-stop c e ancora');
  assert.ok(comandiStop.some((c) => c.includes('cb-commit')), 'cb-commit c e ancora');
  assert.ok(comandiStop.some((c) => c.includes('cb-hook.mjs')), 'e il nostro si e aggiunto');
  assert.ok(
    dopo.hooks.UserPromptSubmit[0].hooks[0].command.includes('todos'),
    'e un evento che non tocchiamo resta com era',
  );
  console.log('ok  testNonSiPerdeNienteDiAltrui');
}

// Installare due volte non duplica, e dopo uno spostamento **corregge** invece
// di accumulare: un hook che nomina un file scomparso non parte, non si lamenta,
// e la squadra sembra rotta senza motivo apparente.
function testIdempotenteEAutoriparante() {
  pulisci();
  scrivi(SUA());
  installa();
  installa();
  installa();

  const nostri = Object.values(leggi().hooks)
    .flat()
    .flatMap((g) => g.hooks.map((h) => h.command))
    .filter((c) => c.includes('cb-hook.mjs'));
  assert.equal(nostri.length, 4, `tre installazioni, quattro voci: ${nostri.length}`);

  // Ora si finge un percorso vecchio, come dopo un aggiornamento di cb.
  const dati = leggi();
  dati.hooks.SessionStart = [
    { hooks: [{ type: 'command', command: 'node "C:/vecchio/posto/cb-hook.mjs" sessionstart' }] },
  ];
  scrivi(dati);
  assert.equal(statoGanci().percorsoGiusto, false, 'il percorso vecchio si vede');

  installa();
  const rifatti = leggi()
    .hooks.SessionStart.flatMap((g) => g.hooks.map((h) => h.command))
    .filter((c) => c.includes('cb-hook.mjs'));
  assert.equal(rifatti.length, 1, 'una voce sola, non due');
  assert.ok(rifatti[0].includes(percorsoHook()), 'e col percorso corretto');
  assert.equal(statoGanci().percorsoGiusto, true);
  console.log('ok  testIdempotenteEAutoriparante');
}

// Spegnere deve voler dire **zero costo**: gli hook si togliono, il resto resta.
function testDisinstallaSoloIlNostro() {
  pulisci();
  scrivi(SUA());
  installa();
  const esito = disinstalla();
  assert.equal(esito.fatto, true);

  const dopo = leggi();
  assert.equal(JSON.stringify(dopo).includes('cb-hook.mjs'), false, 'niente di nostro resta');
  assert.equal(dopo.model, 'opus', 'e il resto e intatto');

  const comandiStop = dopo.hooks.Stop.flatMap((g) => g.hooks.map((h) => h.command));
  assert.deepEqual(
    comandiStop.map((c) => c.split(' ').at(-1)),
    ['notify-stop.ps1', 'cb-commit.ps1'],
    'gli hook suoi sono tutti li, nell ordine di prima',
  );
  // Gli eventi che restano senza niente spariscono: un elenco vuoto e un avanzo.
  assert.equal(dopo.hooks.PreToolUse, undefined, 'l evento svuotato si toglie');
  assert.equal(dopo.hooks.SessionStart, undefined);
  assert.equal(statoGanci().installati.length, 0);
  console.log('ok  testDisinstallaSoloIlNostro');
}

// **Un file che non si riesce a leggere non si riscrive.** Sovrascriverlo
// vorrebbe dire cancellare la configurazione di qualcuno per installare una
// comodita'.
function testUnFileRottoNonSiRiscrive() {
  pulisci();
  const spazzatura = '{ "hooks": { questo non e json';
  fs.writeFileSync(percorsoSettings(), spazzatura, 'utf8');

  const esito = installa();
  assert.equal(esito.fatto, false, 'non si installa');
  assert.equal(esito.motivo, 'rotto', 'e si dice perche');
  assert.equal(fs.readFileSync(percorsoSettings(), 'utf8'), spazzatura, 'il file e intatto');

  const togli = disinstalla();
  assert.equal(togli.fatto, false, 'e nemmeno si disinstalla');
  assert.equal(fs.readFileSync(percorsoSettings(), 'utf8'), spazzatura, 'sempre intatto');
  console.log('ok  testUnFileRottoNonSiRiscrive');
}

// `senzaCb` e' la funzione che decide cosa e' nostro: si prova da sola, perche'
// e' quella che potrebbe portarsi via l'hook di qualcun altro.
function testSenzaCbToccaSoloIlNostro() {
  const gruppi = [
    {
      matcher: 'Edit',
      hooks: [
        { type: 'command', command: 'pwsh -File suo.ps1' },
        { type: 'command', command: 'node "/x/hooks/cb-hook.mjs" pretooluse' },
      ],
    },
    { hooks: [{ type: 'command', command: 'node "/x/hooks/cb-hook.mjs" stop' }] },
    { hooks: [{ type: 'command', command: 'altro' }] },
  ];
  const puliti = senzaCb(gruppi);

  assert.equal(puliti.length, 2, 'il gruppo rimasto vuoto sparisce');
  assert.equal(puliti[0].matcher, 'Edit', 'il matcher del gruppo resta');
  assert.deepEqual(
    puliti.flatMap((g) => g.hooks.map((h) => h.command)),
    ['pwsh -File suo.ps1', 'altro'],
    'e resta solo cio che non e nostro',
  );
  assert.deepEqual(senzaCb(undefined), [], 'un evento che non c e vale come vuoto');
  console.log('ok  testSenzaCbToccaSoloIlNostro');
}

// `allinea` e' l'interruttore: acceso installa, spento toglie, e non scrive
// quando non c'e' niente da cambiare.
function testAllineaSegueLInterruttore() {
  pulisci();
  scrivi(SUA());

  assert.equal(allinea(true).cambiato, true, 'acceso da spento: cambia');
  assert.equal(statoGanci().completi, true);
  assert.equal(allinea(true).cambiato, false, 'acceso su acceso: non tocca niente');

  assert.equal(allinea(false).cambiato, true, 'spento da acceso: cambia');
  assert.equal(statoGanci().installati.length, 0);
  assert.equal(allinea(false).cambiato, false, 'spento su spento: non tocca niente');
  console.log('ok  testAllineaSegueLInterruttore');
}

// **«Se l'ho accesa nelle impostazioni, deve funzionare».**
//
// E' la prova di quella frase. L'installazione scattava solo al salvataggio della
// schermata, quindi un interruttore acceso **prima** che l'installatore esistesse
// — o acceso a mano nel file — lasciava gli hook assenti: una funzione che sembra
// accesa e non fa niente, che si scopre solo da due istanze che si sovrascrivono. E'
// successo davvero, ed e' il bug che questa prova esiste per non far tornare.
function testLAvvioRimetteGliHookDAccordoConLInterruttore() {
  const impostazioni = path.join(radice, 'impostazioni-avvio.json');
  const prima = process.env.CB_IMPOSTAZIONI;
  process.env.CB_IMPOSTAZIONI = impostazioni;

  // Acceso a mano, e nessun hook: e' esattamente lo stato in cui si finiva.
  pulisci();
  scrivi({ model: 'opus' });
  fs.writeFileSync(impostazioni, JSON.stringify({ squadra: true }), 'utf8');
  assert.equal(statoGanci().installati.length, 0, 'si parte senza hook');

  assert.equal(allineaAllAvvio(), true, 'l avvio se ne accorge e li mette');
  assert.equal(statoGanci().completi, true, 'tutti e quattro');
  assert.equal(leggi().model, 'opus', 'senza toccare il resto');

  // Al giro dopo non c'e' niente da fare, e non deve riscrivere: una copia di
  // troppo a ogni avvio di cb sarebbe rumore nella cartella di qualcuno.
  assert.equal(allineaAllAvvio(), false, 'gia a posto: non tocca niente');

  // Spenta a mano, l'avvio li toglie: spento deve voler dire zero costo, non
  // «hook installati che escono subito».
  fs.writeFileSync(impostazioni, JSON.stringify({ squadra: false }), 'utf8');
  assert.equal(allineaAllAvvio(), true, 'spenta: li toglie');
  assert.equal(statoGanci().installati.length, 0);
  assert.equal(leggi().model, 'opus', 'e anche togliendo non perde niente');

  // E non lancia mai, qualunque cosa trovi: un'installazione che non riesce non
  // e' un motivo per non far partire Claude.
  fs.writeFileSync(percorsoSettings(), '{ rotto', 'utf8');
  fs.writeFileSync(impostazioni, JSON.stringify({ squadra: true }), 'utf8');
  assert.equal(allineaAllAvvio(), false, 'con il file rotto rinuncia in silenzio');
  assert.equal(fs.readFileSync(percorsoSettings(), 'utf8'), '{ rotto', 'e non lo riscrive');

  if (prima === undefined) delete process.env.CB_IMPOSTAZIONI;
  else process.env.CB_IMPOSTAZIONI = prima;
  console.log('ok  testLAvvioRimetteGliHookDAccordoConLInterruttore');
}

// **Un evento che cb non usa piu' va tolto, non lasciato li'.**
//
// Aggiornando cb, il settings.json di chi c'era prima porta ancora gli eventi
// della versione vecchia — e' successo col `PostToolUse` che serviva alla chat
// fra le istanze. Una voce cosi' non fa danno, ma avvia un Node a ogni chiamata
// di strumento per un evento che l'hook non conosce piu'.
function testUnEventoDismessoSeNeVa() {
  pulisci();
  installa();

  // Come se una versione precedente avesse installato anche questo.
  const dati = leggi();
  dati.hooks.PostToolUse = [
    { matcher: 'Edit', hooks: [{ type: 'command', command: `node "${percorsoHook()}" posttooluse` }] },
  ];
  scrivi(dati);

  const prima = statoGanci();
  assert.deepEqual(prima.estranei, ['PostToolUse'], 'lo stato lo vede');
  assert.equal(prima.completi, false, 'e non si dichiara a posto, o nessuno lo toglierebbe');

  assert.equal(allinea(true).cambiato, true, 'quindi allinea riscrive');
  assert.equal(leggi().hooks.PostToolUse, undefined, 'e la voce dismessa non c e piu');
  assert.equal(statoGanci().completi, true, 'mentre gli altri restano installati');
  console.log('ok  testUnEventoDismessoSeNeVa');
}

testSenzaFileSiInstallaComunque();
testNonSiPerdeNienteDiAltrui();
testIdempotenteEAutoriparante();
testDisinstallaSoloIlNostro();
testUnFileRottoNonSiRiscrive();
testSenzaCbToccaSoloIlNostro();
testAllineaSegueLInterruttore();
testUnEventoDismessoSeNeVa();
testLAvvioRimetteGliHookDAccordoConLInterruttore();

fs.rmSync(radice, { recursive: true, force: true });
console.log('installa.test.js: tutto a posto');
