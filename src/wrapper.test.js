import assert from 'node:assert/strict';
import { Wrapper, senzaRipresa, chiedeRipresa } from './wrapper.js';
import { MODI_MOUSE, VK_F5 } from './tasti.js';
import { leggiNote } from './note.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Le note vanno in un archivio di prova: F5 le scrive per davvero, e non deve
// toccare quello dell'utente.
process.env.CB_NOTE = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-wrapper-note-'));

// Costruisce un wrapper con pty e terminale finti, per provare la logica dei
// tasti senza lanciare Claude.
// opzioni: passate al costruttore
// ritorna: { wrapper, inoltrati, stato }
function wrapperFinto(opzioni = {}) {
  const wrapper = new Wrapper(opzioni);
  const inoltrati = [];
  const stato = { overlay: 0 };

  wrapper.processo = { write: () => {}, kill: () => {}, resize: () => {} };
  wrapper.inoltra = (dati) => inoltrati.push([...dati]);
  wrapper.mostraOverlay = () => {
    stato.overlay += 1;
  };
  wrapper.scrivi = () => {};

  return { wrapper, inoltrati, stato };
}

const ESC = 0x1b;
const esc = String.fromCharCode(27);
const attendi = (ms) => new Promise((r) => setTimeout(r, ms));

// Sequenza win32-input-mode: e' la codifica reale su Windows Terminal.
const win32 = (vk, uc, kd = 1, cs = 32) =>
  Buffer.from(`${esc}[${vk};1;${uc};${kd};${cs};1_`, 'latin1');

const ESC_GIU = win32(27, 27, 1);
const ESC_SU = win32(27, 27, 0);

async function testDoppioEscBattutoPiano() {
  // Il caso segnalato: due Esc premuti piu' lenti dell'attesa. Il primo e' gia'
  // stato inoltrato — deve esserlo, o si perderebbe l'interruzione — ma se il
  // conteggio si azzerasse li', il secondo partirebbe da capo e finirebbe anche
  // lui a Claude: due Esc a distanza, che lui rimette insieme e apre il **suo**
  // menu di ripristino. Cioe' quello che cb esiste per sostituire.
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC]));
  await attendi(400); // scade l'attesa: il primo Esc parte verso Claude
  assert.equal(inoltrati.length, 1, 'il primo Esc raggiunge Claude, come deve');
  assert.equal(stato.overlay, 0, 'e da solo non apre niente');

  wrapper.gestisciInput(Buffer.from([ESC]));
  assert.equal(stato.overlay, 1, 'il secondo, seppur tardivo, apre l albero');

  await attendi(400);
  assert.equal(inoltrati.length, 1, 'e non viene inoltrato: Claude ne ha visto uno solo');
}

async function testDueEscLontaniRestanoDueInterruzioni() {
  // Il rovescio: oltre la finestra sono due interruzioni distinte, e l'albero
  // non deve aprirsi. Senza questo limite un Esc premuto adesso e uno fra un
  // minuto aprirebbero l'albero a sorpresa.
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC]));
  await attendi(400);
  // Finestra scaduta a mano: aspettare un secondo vero allungherebbe le prove
  // di un secondo per una cosa che si verifica cosi'.
  wrapper.ultimaPressione = Date.now() - 5000;

  wrapper.gestisciInput(Buffer.from([ESC]));
  assert.equal(stato.overlay, 0, 'l albero non si apre');

  await attendi(400);
  assert.equal(inoltrati.length, 2, 'e tutt e due gli Esc arrivano a Claude');
}

async function testDoppioEscInLettureSeparate() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC]));
  assert.equal(inoltrati.length, 0, 'il primo Esc viene trattenuto');

  wrapper.gestisciInput(Buffer.from([ESC]));
  assert.equal(stato.overlay, 1, 'il secondo Esc apre l albero');

  await attendi(400);
  assert.equal(inoltrati.length, 0, 'nessun Esc raggiunge Claude');
}

async function testDoppioEscNellaStessaLettura() {
  // Regressione: premendo Esc Esc velocemente i due tasti arrivano insieme.
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC, ESC]));

  assert.equal(stato.overlay, 1, 'due Esc nella stessa lettura aprono l albero');
  assert.equal(inoltrati.length, 0, 'nessun Esc raggiunge Claude');
}

async function testDoppioEscWin32() {
  // Il caso reale: Claude abilita win32-input-mode e i tasti arrivano come
  // ESC[27;1;27;1;32;1_, con gli eventi di rilascio in mezzo.
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(ESC_GIU);
  assert.equal(stato.overlay, 0, 'una sola pressione non basta');

  wrapper.gestisciInput(ESC_SU);
  wrapper.gestisciInput(ESC_GIU);

  assert.equal(stato.overlay, 1, 'la seconda pressione apre l albero');
  assert.equal(inoltrati.length, 0, 'niente raggiunge Claude');
}

async function testDoppioEscWin32NellaStessaLettura() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.concat([ESC_GIU, ESC_SU, ESC_GIU]));

  assert.equal(stato.overlay, 1, 'apre l albero anche tutto in una lettura');
  assert.equal(inoltrati.length, 0, 'niente raggiunge Claude');
}

async function testEscSingoloWin32ArrivaAClaude() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(ESC_GIU);
  await attendi(400);

  assert.equal(stato.overlay, 0, 'un Esc solo non apre l albero');
  assert.equal(inoltrati.length, 1, 'viene inoltrato dopo l attesa');
  assert.deepEqual(Buffer.from(inoltrati[0]), ESC_GIU, 'la sequenza e identica all originale');
}

async function testEscSingoloGrezzoArrivaAClaude() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC]));
  await attendi(400);

  assert.equal(stato.overlay, 0, 'un Esc solo non apre l albero');
  assert.deepEqual(inoltrati, [[ESC]], 'viene inoltrato dopo l attesa');
}

async function testCtrlGScattaSubito() {
  const { wrapper, inoltrati, stato } = wrapperFinto({ scorciatoia: 'ctrl+g' });

  wrapper.gestisciInput(win32(71, 7, 1, 8));

  assert.equal(stato.overlay, 1, 'Ctrl+G apre l albero senza attesa');
  assert.equal(inoltrati.length, 0, 'non raggiunge Claude');
}

async function testF2ComeScorciatoia() {
  // La scorciatoia e' configurabile: nessun vincolo su Esc.
  const { wrapper, stato } = wrapperFinto({ scorciatoia: 'f2' });

  wrapper.gestisciInput(win32(0x71, 0, 1));

  assert.equal(stato.overlay, 1, 'F2 apre l albero');
}

async function testAltriTastiPassanoIntatti() {
  const { wrapper, inoltrati, stato } = wrapperFinto();
  const tastoS = win32(83, 115, 1);

  wrapper.gestisciInput(tastoS);

  assert.equal(stato.overlay, 0, 'un tasto qualsiasi non apre l albero');
  assert.deepEqual(Buffer.from(inoltrati[0]), tastoS, 'passa intatto');
}

async function testFrecceNonSonoScorciatoia() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  // Freccia su = ESC [ A
  wrapper.gestisciInput(Buffer.from([ESC, 0x5b, 0x41]));

  assert.equal(stato.overlay, 0, 'le frecce non aprono l albero');
  assert.deepEqual(inoltrati, [[ESC, 0x5b, 0x41]], 'la sequenza passa intatta');
}

async function testEscTrattenutoNonPerdeOrdine() {
  // Esc seguito da un tasto normale: Claude riceve prima l Esc, poi il tasto.
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC]));
  wrapper.gestisciInput(Buffer.from('a'));
  await attendi(400);

  assert.equal(stato.overlay, 0, 'Esc + lettera non apre l albero');
  assert.deepEqual(inoltrati, [[ESC], [0x61]], 'ordine dei tasti conservato');
}

async function testCodaDopoLaScorciatoiaVieneInoltrata() {
  const { wrapper, inoltrati, stato } = wrapperFinto();

  wrapper.gestisciInput(Buffer.from([ESC, ESC, 0x78]));

  assert.equal(stato.overlay, 1, 'l albero si apre');
  assert.deepEqual(inoltrati, [[0x78]], 'il carattere in coda viene inoltrato');
}

async function testTastiIgnoratiInOverlay() {
  const { wrapper, inoltrati } = wrapperFinto();
  wrapper.inOverlay = true;

  wrapper.gestisciInput(Buffer.from('ciao'));

  assert.equal(inoltrati.length, 0, 'mentre l albero e aperto Claude non riceve tasti');
}

// F5 e' un tasto funzione: nessuna attesa, nessun conteggio, scatta subito
// come Ctrl+G.
const F5_GIU = win32(VK_F5, 0, 1);

async function testF5MandaLaBarraAUnaNota() {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-f5-'));
  const { wrapper, stato } = wrapperFinto({ cwd: cartella });
  const scritture = [];
  wrapper.processo.write = (dati) => scritture.push(dati);
  // Il rispecchio e' gia' provato a fondo in ombra.test.js: qui basta un testo
  // affidabile pronto, come se fosse arrivato da una digitazione vera.
  wrapper.ombraBarra = { testo: 'un prompt scritto mentre Claude lavorava', cursore: 41, sicura: true };

  wrapper.gestisciInput(F5_GIU);

  assert.equal(stato.overlay, 0, 'F5 non apre l albero');
  assert.deepEqual(
    leggiNote(cartella).map((n) => n.corpo),
    ['un prompt scritto mentre Claude lavorava'],
    'il testo finisce come nota nuova',
  );
  assert.ok(scritture.some((s) => s === '\x15'), 'la barra viene svuotata (ctrl+u)');
  assert.equal(wrapper.ombraBarra.testo, '', 'il rispecchio torna vuoto');
  assert.equal(wrapper.ombraBarra.sicura, true);
}

async function testF5NonSalvaSeIlRispecchioNonESicuro() {
  // Dopo una freccia su (storico di Claude) il rispecchio non sa piu' cosa c e
  // davvero in barra: meglio non scrivere una nota sbagliata che scriverne una.
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-f5-insicuro-'));
  const { wrapper } = wrapperFinto({ cwd: cartella });
  const scritture = [];
  wrapper.processo.write = (dati) => scritture.push(dati);
  wrapper.ombraBarra = { testo: 'chissa cosa c e davvero', cursore: 0, sicura: false };

  wrapper.gestisciInput(F5_GIU);

  assert.deepEqual(leggiNote(cartella), [], 'niente viene salvato');
  assert.equal(scritture.length, 0, 'la barra vera non viene toccata');
}

function testSenzaRipresa() {
  // Nessun flag di ripresa: gli argomenti passano intatti.
  assert.deepEqual(senzaRipresa(['--dangerously-skip-permissions']), [
    '--dangerously-skip-permissions',
  ]);

  // -r da solo: il selettore lo apriva Claude, al rilancio non serve piu'.
  assert.deepEqual(senzaRipresa(['--dangerously-skip-permissions', '-r']), [
    '--dangerously-skip-permissions',
  ]);
  assert.deepEqual(senzaRipresa(['--resume']), []);
  assert.deepEqual(senzaRipresa(['-c']), []);
  assert.deepEqual(senzaRipresa(['--continue']), []);

  // -r con id: se ne va anche l'id, o Claude lo prenderebbe per un prompt.
  assert.deepEqual(senzaRipresa(['-r', 'abc-123', '--verbose']), ['--verbose']);
  assert.deepEqual(senzaRipresa(['--resume', 'abc-123']), []);
  assert.deepEqual(senzaRipresa(['--resume=abc-123', '--verbose']), ['--verbose']);

  // -r seguito da un altro flag: l'id non c'era, il flag non va mangiato.
  assert.deepEqual(senzaRipresa(['-r', '--verbose']), ['--verbose']);

  // Riconoscimento della richiesta di ripresa, in tutte le sue forme.
  assert.equal(chiedeRipresa(['-r']), true);
  assert.equal(chiedeRipresa(['--resume', 'abc']), true);
  assert.equal(chiedeRipresa(['--resume=abc']), true);
  assert.equal(chiedeRipresa(['-c']), true);
  assert.equal(chiedeRipresa(['--verbose']), false);
  assert.equal(chiedeRipresa([]), false);
}

function testCambioRamoNonRiapreIlSelettore() {
  // Il bug segnalato: avviando con `claude -r` e poi ripristinando un punto,
  // ricompariva l'elenco delle conversazioni della cartella. Il `-r` dell'utente
  // restava in coda agli argomenti, e Claude riceveva due richieste di ripresa:
  // la seconda senza id, quindi riapriva il selettore.
  const avvii = [];
  const wrapper = new Wrapper({ argomentiExtra: ['--dangerously-skip-permissions', '-r'] });
  wrapper.scrivi = () => {};
  wrapper.registra = () => {};
  wrapper.eseguibile = 'claude.exe';
  // Intercetto lo spawn: interessa cosa viene chiesto a Claude, non lanciarlo.
  wrapper.creaProcesso = (argomenti) => {
    avvii.push(argomenti);
    return { onData: () => {}, onExit: () => {}, write: () => {}, kill: () => {}, resize: () => {} };
  };

  // Primo avvio: il -r dell'utente deve arrivare, e' lui che vuole il selettore.
  wrapper.avviaClaude();
  assert.ok(avvii[0].includes('-r'), 'al primo avvio il selettore lo apre Claude');
  assert.ok(!avvii[0].includes('--session-id'), 'e l id non glielo imponiamo');

  // Cambio ramo: cb riprende la sessione che ha creato, e il -r non va ripetuto.
  wrapper.avviaClaude({ riprendi: 'ramo-nuovo' });
  assert.deepEqual(
    avvii[1],
    ['--resume', 'ramo-nuovo', '--dangerously-skip-permissions'],
    'una sola richiesta di ripresa, con l id del ramo',
  );
  assert.equal(avvii[1].filter((a) => a === '-r' || a === '--resume').length, 1);

  // Secondo cambio ramo di fila: deve restare pulito.
  wrapper.avviaClaude({ riprendi: 'ramo-ancora' });
  assert.deepEqual(avvii[2], ['--resume', 'ramo-ancora', '--dangerously-skip-permissions']);
}

// Con l'overlay a schermo il mouse deve tornare a selezionare il testo.
// Claude accende il tracciamento del mouse e da quel momento il terminale manda
// gli eventi all'applicazione invece di selezionare: cb quegli eventi li scarta,
// quindi dall'albero non si riusciva a copiare niente.
function testIlMouseTornaASelezionareNellOverlay() {
  const scritto = [];
  const wrapper = new Wrapper({});
  wrapper.scrivi = (t) => scritto.push(t);
  wrapper.registra = () => {};

  // Quello che Claude manda avviando la sua interfaccia.
  wrapper.osservaMouse('\x1b[?1002h\x1b[?1006h');
  assert.deepEqual([...wrapper.mouseAcceso], ['1002', '1006'], 'presi nota dei modi accesi');

  scritto.length = 0;
  wrapper.mouse(false);
  const spegne = scritto.join('');
  assert.ok(spegne.includes('\x1b[?1002l'), 'spegne 1002');
  assert.ok(spegne.includes('\x1b[?1006l'), 'spegne 1006');

  scritto.length = 0;
  wrapper.mouse(true);
  const accende = scritto.join('');
  assert.ok(accende.includes('\x1b[?1002h') && accende.includes('\x1b[?1006h'), 'e li rimette');
  assert.ok(!accende.includes('1003'), 'senza accendere modi che Claude non aveva chiesto');
}

// Nessuna schermata di cb accende un tracciamento suo. Prima si accendeva il
// minimo che fa arrivare la rotella (?1000+?1006), e la selezione del testo
// restava solo tenendo premuto shift: fra la rotella e il poter copiare quello
// che c'e' a schermo vince il copiare, perche' l'albero si scorre gia' con le
// frecce mentre un testo che non si prende non ha alternative.
function testNessunaSchermataAccendeIlMouse() {
  const scritto = [];
  const wrapper = new Wrapper({});
  wrapper.scrivi = (t) => scritto.push(t);
  wrapper.registra = () => {};

  wrapper.spegniMouse();
  const testo = scritto.join('');
  assert.ok(!/\x1b\[\?\d+h/.test(testo), 'non accende niente');
  for (const modo of MODI_MOUSE) {
    assert.ok(testo.includes(`\x1b[?${modo}l`), `spegne anche ${modo}`);
  }
}

// Lo stato va seguito, non fotografato una volta: se Claude spegne un modo, alla
// chiusura dell'overlay non va riacceso.
function testUnModoSpentoDaClaudeNonTorna() {
  const wrapper = new Wrapper({});
  wrapper.scrivi = () => {};
  wrapper.registra = () => {};

  wrapper.osservaMouse('\x1b[?1003h');
  wrapper.osservaMouse('\x1b[?1003l');
  assert.equal(wrapper.mouseAcceso.size, 0, 'acceso e poi spento vale spento');
}

// L'output del pty arriva a blocchi, e una sequenza puo' essere spezzata a meta'
// fra due letture: senza la coda, quel modo resterebbe acceso sotto l'overlay.
function testSequenzaSpezzataFraDueBlocchi() {
  const wrapper = new Wrapper({});
  wrapper.scrivi = () => {};
  wrapper.registra = () => {};

  wrapper.osservaMouse('roba a schermo\x1b[?10');
  wrapper.osservaMouse('06h altra roba');
  assert.deepEqual([...wrapper.mouseAcceso], ['1006'], 'riconosciuta a cavallo dei due blocchi');
}

// Senza mouse acceso non si scrive niente: un terminale che non lo usa non deve
// ricevere sequenze che non ha chiesto.
function testSenzaMouseNonScriveNiente() {
  const scritto = [];
  const wrapper = new Wrapper({});
  wrapper.scrivi = (t) => scritto.push(t);
  wrapper.registra = () => {};

  wrapper.mouse(false);
  wrapper.mouse(true);
  assert.equal(scritto.length, 0, 'nessuna sequenza inventata');
}

// La scorciatoia scelta nelle impostazioni vale **da subito**, nella sessione in
// corso: fissata alla nascita del wrapper, chi passava da `esc esc` a `f2` si
// ritrovava il tasto nuovo muto e quello vecchio ancora attivo, e concludeva che
// la schermata fosse rotta. Con `--tasto` invece resta ferma, perche' quel flag
// e' una scelta fatta per questo avvio e vince sul file.
async function testLaScorciatoiaCambiataValeSubito() {
  const impostazioni = path.join(os.tmpdir(), 'cb-prova-scorciatoia.json');
  process.env.CB_IMPOSTAZIONI = impostazioni;
  fs.writeFileSync(impostazioni, JSON.stringify({ scorciatoia: 'f2' }), 'utf8');

  // Dalle impostazioni: la rilettura la prende.
  const dalFile = wrapperFinto({ scorciatoia: 'esc esc' });
  dalFile.wrapper.rileggiScorciatoia();
  assert.equal(dalFile.wrapper.descrizioneScorciatoia, 'f2', 'la scorciatoia nuova e in vigore');
  dalFile.wrapper.gestisciInput(win32(113, 0, 1)); // F2
  assert.equal(dalFile.stato.overlay, 1, 'e il tasto nuovo apre l albero');
  dalFile.wrapper.gestisciInput(Buffer.from([ESC]));
  dalFile.wrapper.gestisciInput(Buffer.from([ESC]));
  assert.equal(dalFile.stato.overlay, 1, 'mentre il vecchio non apre piu niente');

  // Da `--tasto`: resta quella dell'avvio, qualunque cosa dica il file.
  const dalFlag = wrapperFinto({ scorciatoia: 'esc esc', scorciatoiaDaFlag: true });
  dalFlag.wrapper.rileggiScorciatoia();
  assert.equal(dalFlag.wrapper.descrizioneScorciatoia, 'esc esc', 'il flag vince sul file');

  // Un valore illeggibile non lascia la sessione senza scorciatoia.
  fs.writeFileSync(impostazioni, JSON.stringify({ scorciatoia: 'ctrl+' }), 'utf8');
  const rotta = wrapperFinto({ scorciatoia: 'f2' });
  rotta.wrapper.rileggiScorciatoia();
  assert.equal(rotta.wrapper.descrizioneScorciatoia, 'f2', 'si tiene quella che funziona');

  fs.rmSync(impostazioni, { force: true });
  delete process.env.CB_IMPOSTAZIONI;
}

// La scorciatoia di soli modificatori: `ctrl+alt`, AltGr compreso.
//
// Non ha un tasto da premere insieme — e' lei il tasto — e scatta **al rilascio,
// se in mezzo non hai digitato niente**. E' l'unico modo perche' conviva con la
// tastiera italiana, dove `AltGr+ò` scrive @: la pressione e' identica a quella
// della scorciatoia, e a distinguerle e' solo quello che viene dopo.
//
// AltGr e Alt sinistro **valgono tutt'e due**: erano due voci separate, e chi ne
// sceglieva una si trovava il tasto vicino muto senza sapere perche'.
async function testModificatoriDaSoliComeScorciatoia() {
  // Ctrl da solo (vk 17) e Alt da solo (vk 18), con lo stato dei modificatori
  // nel campo Cs: 8 = Ctrl sinistro, 2 = Alt sinistro, 1 = Alt destro (AltGr).
  const CTRL_GIU = win32(17, 0, 1, 8);
  const ALT_GIU = win32(18, 0, 1, 10); // Ctrl + Alt sinistro
  const ALT_SU = win32(18, 0, 0, 8);
  const ALTGR_GIU = win32(18, 0, 1, 9); // Ctrl + Alt destro: e' AltGr
  const ALTGR_SU = win32(18, 0, 0, 8);

  {
    const { wrapper, stato } = wrapperFinto({ scorciatoia: 'ctrl+alt' });
    wrapper.gestisciInput(CTRL_GIU);
    wrapper.gestisciInput(ALT_GIU);
    assert.equal(stato.overlay, 0, 'premuti e basta non apre: decide il rilascio');
    wrapper.gestisciInput(ALT_SU);
    assert.equal(stato.overlay, 1, 'lasciati senza digitare, apre l albero');
  }

  {
    // Il caso della tastiera italiana: AltGr + ò per scrivere @. La pressione e'
    // identica a quella della scorciatoia, e a fermarla e' solo il tasto digitato
    // in mezzo — non il fatto che sia l'Alt destro.
    const { wrapper, stato } = wrapperFinto({ scorciatoia: 'ctrl+alt' });
    wrapper.gestisciInput(ALTGR_GIU);
    wrapper.gestisciInput(win32(0xba, 0x40, 1, 9)); // la "ò" che diventa @
    wrapper.gestisciInput(ALTGR_SU);
    assert.equal(stato.overlay, 0, 'digitando la @ l albero resta chiuso');

    // Premuto e lasciato pulito, invece, apre: AltGr vale quanto l'Alt sinistro.
    wrapper.gestisciInput(ALTGR_GIU);
    wrapper.gestisciInput(ALTGR_SU);
    assert.equal(stato.overlay, 1, 'AltGr da solo apre come ctrl+alt');
  }

  {
    // `ctrl+altgr` resta scrivibile — impostazioni gia' salvate, CB_TASTO — e fa
    // la stessa cosa: l'Alt sinistro apre come AltGr.
    const { wrapper, stato } = wrapperFinto({ scorciatoia: 'ctrl+altgr' });
    wrapper.gestisciInput(CTRL_GIU);
    wrapper.gestisciInput(ALT_GIU);
    wrapper.gestisciInput(ALT_SU);
    assert.equal(stato.overlay, 1, 'ctrl+altgr vale quanto ctrl+alt');
  }

  {
    // I modificatori arrivano comunque a Claude: sono senza tasto, non gli fanno
    // niente, e trattenerli vorrebbe dire indovinare quali pezzi sono gia' passati.
    const { wrapper, inoltrati } = wrapperFinto({ scorciatoia: 'ctrl+alt' });
    wrapper.gestisciInput(CTRL_GIU);
    assert.equal(inoltrati.length, 1, 'la pressione passa a Claude');
  }
}

const prove = [
  testModificatoriDaSoliComeScorciatoia,
  testLaScorciatoiaCambiataValeSubito,
  testIlMouseTornaASelezionareNellOverlay,
  testNessunaSchermataAccendeIlMouse,
  testUnModoSpentoDaClaudeNonTorna,
  testSequenzaSpezzataFraDueBlocchi,
  testSenzaMouseNonScriveNiente,
  testSenzaRipresa,
  testCambioRamoNonRiapreIlSelettore,
  testDoppioEscInLettureSeparate,
  testDoppioEscBattutoPiano,
  testDueEscLontaniRestanoDueInterruzioni,
  testDoppioEscNellaStessaLettura,
  testDoppioEscWin32,
  testDoppioEscWin32NellaStessaLettura,
  testEscSingoloWin32ArrivaAClaude,
  testEscSingoloGrezzoArrivaAClaude,
  testCtrlGScattaSubito,
  testF2ComeScorciatoia,
  testAltriTastiPassanoIntatti,
  testFrecceNonSonoScorciatoia,
  testEscTrattenutoNonPerdeOrdine,
  testCodaDopoLaScorciatoiaVieneInoltrata,
  testTastiIgnoratiInOverlay,
  testF5MandaLaBarraAUnaNota,
  testF5NonSalvaSeIlRispecchioNonESicuro,
];

for (const prova of prove) {
  await prova();
  console.log(`ok  ${prova.name}`);
}
console.log(`\n${prove.length} prove superate`);

fs.rmSync(process.env.CB_NOTE, { recursive: true, force: true });
