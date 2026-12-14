// Consegna della coda dal pty: i prompt accodati partono da soli quando Claude
// smette di scrivere.
//
// E' la strada che vale dentro cb, e batte l'hook: il prompt viene scritto nel
// pty seguito da invio, cioe' esattamente come lo scriveresti tu, quindi nel
// transcript diventa un record `user` vero e nell'albero un nodo da cui si puo'
// ripartire. L'hook puo' solo consegnarlo come motivo di un `decision: block`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

process.env.CB_CODA = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-consegna-'));
process.env.CB_LIMITI = path.join(process.env.CB_CODA, 'limiti.json');
// E le impostazioni si dirottano lo stesso: senza, le prove leggerebbero quelle
// **vere** di chi le esegue, e un valore salvato sul suo computer basterebbe a
// farle fallire da lui e non qui.
process.env.CB_IMPOSTAZIONI = path.join(process.env.CB_CODA, 'impostazioni.json');

const { Wrapper } = await import('./wrapper.js');
const { scriviCoda, leggiCoda } = await import('./coda.js');

// Scrive i limiti come li scriverebbe la statusline: `fraMinuti` quanto manca al
// reset, `usato` la percentuale consumata (100 = finestra finita). `null` cancella
// il file, cioe' la statusline non e' agganciata.
// scrittoIl: quando la statusline li ha scritti, in secondi epoch. Per difetto
// adesso; passandolo indietro nel tempo si simula il file rimasto dal vecchio
// account, che e' il caso che conta dopo un cambio.
function limiti(fraMinuti, usato = 20, scrittoIl = Math.floor(Date.now() / 1000)) {
  if (fraMinuti === null) {
    fs.rmSync(process.env.CB_LIMITI, { force: true });
    return;
  }
  fs.writeFileSync(
    process.env.CB_LIMITI,
    JSON.stringify({
      cinqueOre: { usato, resetIl: Math.floor(Date.now() / 1000) + fraMinuti * 60 },
      scrittoIl,
    }),
    'utf8',
  );
}

// L'invio come arriva davvero dai byte grezzi.
const INVIO = Buffer.from('\r');

// Il wrapper con un pty finto che registra cosa gli viene scritto: e' l'unica
// cosa che conta qui, e non serve un terminale.
//
// Prima del prompt parte sempre un ctrl+u che svuota la barra: quello che c'era
// scritto va sostituito, non allungato. Nelle prove interessa il prompt, quindi
// `scritto` lo tiene da parte — che ci sia lo verifica testLaBarraSiSvuotaPrima.
function wrapperFinto(sessione) {
  const wrapper = new Wrapper({ cwd: process.cwd() });
  const tutto = [];
  const scritto = [];
  wrapper.sessionId = sessione;
  wrapper.scrivi = () => {};
  wrapper.registra = () => {};
  wrapper.processo = {
    write: (t) => {
      tutto.push(t);
      if (t !== SVUOTA_BARRA) scritto.push(t);
    },
    resize: () => {},
    kill: () => {},
  };
  // Nel wrapper vero l'invio parte in una scrittura a parte, un decimo di secondo
  // dopo il testo (vedi `mandaPrompt`): attaccato in coda a un blocco lungo il
  // CLI lo legge come a capo di un incolla e il prompt resta nella barra. Qui si
  // ricompone subito, perche' a queste prove interessa **cosa** arriva a Claude e
  // non con quale tempistica — e aspettare il ritardo in diciotto prove le
  // renderebbe lente per niente. Che l'invio sia staccato lo verifica
  // testLInvioNonSiAttaccaAlTesto, che usa quello vero.
  wrapper.mandaPrompt = (testo) => {
    wrapper.processo.write(SVUOTA_BARRA);
    wrapper.processo.write(`${testo}\r`);
  };

  return { wrapper, scritto, tutto };
}

// Ctrl+u: lo stesso carattere che il wrapper manda per svuotare la barra.
const SVUOTA_BARRA = '\x15';

const respiro = (ms) => new Promise((r) => setTimeout(r, ms));

// I prompt di una coda, senza gli interruttori.
const testi = (sessione) => leggiCoda(sessione).map((voce) => voce.testo);

// La quiete vera e' 1500 ms: le prove non la aspettano, chiamano direttamente
// il controllo. Che sia il silenzio dell'output a farlo scattare lo verifica
// testLaConsegnaAspettaCheClaudeTaccia.
async function testMandaIlPrimoQuandoClaudeEFermo() {
  const { wrapper, scritto } = wrapperFinto('s1');
  scriviCoda('s1', ['primo prompt', 'secondo prompt']);

  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['primo prompt\r'], 'il prompt parte con l invio in coda');
  assert.deepEqual(testi('s1'), ['secondo prompt'], 'e sparisce dalla coda');

  // Uno per volta: il secondo parte al controllo dopo, cioe' a fine del turno
  // che il primo ha appena aperto.
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['primo prompt\r', 'secondo prompt\r'], 'poi tocca al secondo');
  assert.deepEqual(leggiCoda('s1'), [], 'la coda si svuota');

  // Coda vuota: non si scrive niente, o si manderebbe un invio a vuoto a ogni
  // quiete, cioe' un turno per niente ogni secondo e mezzo.
  wrapper.consegnaCoda();
  assert.equal(scritto.length, 2, 'a coda vuota non parte niente');
}

// Quello che c'era nella barra va **sostituito**, non allungato: un abbozzo
// lasciato li' da prima si incollerebbe in testa al prompt che parte, e l'invio
// manderebbe il miscuglio. E' lo stesso guaio che `ultimoTasto` evita mentre stai
// digitando, ma con un testo fermo da minuti, che nessuna quiete puo' rivelare.
function testLaBarraSiSvuotaPrima() {
  const { wrapper, tutto } = wrapperFinto('s7');
  scriviCoda('s7', ['il prompt vero']);

  wrapper.consegnaCoda();
  assert.deepEqual(tutto, [SVUOTA_BARRA, 'il prompt vero\r'], 'prima ctrl+u, poi il prompt');
  // In due scritture separate e non in una: arrivando nello stesso blocco, il
  // carattere di controllo e il testo verrebbero letti come un incollaggio solo.
  assert.equal(tutto.length, 2, 'due scritture, non una');
}

// Mentre l'utente digita non si inietta: il testo si mescolerebbe a quello che
// sta scrivendo, e l'invio manderebbe il miscuglio.
function testNonInterrompeChiStaScrivendo() {
  const { wrapper, scritto } = wrapperFinto('s2');
  scriviCoda('s2', ['non devi partire adesso']);

  wrapper.ultimoTasto = Date.now();
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, [], 'con un tasto appena battuto la coda tace');
  assert.deepEqual(testi('s2'), ['non devi partire adesso'], 'e il prompt resta in coda');

  // Passata la finestra, parte.
  wrapper.ultimoTasto = Date.now() - 5000;
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['non devi partire adesso\r'], 'smesso di scrivere, parte');
}

// Con una schermata di cb aperta la coda parte lo stesso: il prompt si scrive nel
// pty di Claude, non nello stdin che la schermata si e' presa, quindi non c'e'
// niente da cui difendersi — e un turno saltato perche' stavi guardando l'albero
// sarebbe un turno perso per niente.
function testConLOverlayApertoParteLoStesso() {
  const { wrapper, scritto } = wrapperFinto('s3');
  scriviCoda('s3', ['aspetta']);

  wrapper.inOverlay = true;
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['aspetta\r'], 'con l overlay aperto si consegna lo stesso');
}

// Gli interruttori valgono anche qui, e non solo nell'hook: dentro cb la
// consegna la fa il pty, quindi e' questo il posto dove stop e salta devono
// fermare qualcosa davvero.
function testStopESaltaFermanoLaConsegna() {
  const { wrapper, scritto } = wrapperFinto('s6');
  scriviCoda('s6', [
    { testo: 'scavalcato', stop: false, salta: true },
    { testo: 'questo parte', stop: false, salta: false },
    { testo: 'barriera', stop: true, salta: false },
    { testo: 'dietro la barriera', stop: false, salta: false },
  ]);

  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['questo parte\r'], 'parte il primo non saltato');
  assert.deepEqual(
    testi('s6'),
    ['scavalcato', 'barriera', 'dietro la barriera'],
    'e sparisce solo lui: il saltato resta al suo posto',
  );

  // Adesso in testa c'e' il saltato, e subito dopo la barriera: non deve
  // partire piu' niente, nemmeno quello che sta dietro.
  wrapper.consegnaCoda();
  assert.equal(scritto.length, 1, 'oltre lo stop non passa niente');

  // Tolto lo stop, la coda riprende — e il saltato resta scavalcato.
  scriviCoda('s6', [
    { testo: 'scavalcato', stop: false, salta: true },
    { testo: 'barriera', stop: false, salta: false },
    { testo: 'dietro la barriera', stop: false, salta: false },
  ]);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['questo parte\r', 'barriera\r'], 'spento lo stop, riparte');
}

// Un prompt su piu' righe va incollato: gli a capo grezzi verrebbero letti come
// invii, e il prompt partirebbe a pezzi.
function testIlPromptSuPiuRigheSiIncolla() {
  const { wrapper, scritto } = wrapperFinto('s4');
  scriviCoda('s4', ['prima riga\nseconda riga']);

  wrapper.consegnaCoda();
  assert.match(scritto[0], /^\x1b\[200~prima riga\nseconda riga\x1b\[201~\r$/, 'incollato, poi invio');
}

// E' il silenzio dell'output a far partire la coda: finche' Claude disegna, il
// conto si riarma. cb non legge quello che c'e' a schermo — cambia a ogni
// versione del CLI — ma quando l'output smette di arrivare.
async function testLaConsegnaAspettaCheClaudeTaccia() {
  const { wrapper, scritto } = wrapperFinto('s5');
  scriviCoda('s5', ['parti quando ha finito']);

  // Output che continua: il conto riparte da capo ogni volta.
  for (let i = 0; i < 6; i += 1) {
    wrapper.rimandaConsegna();
    await respiro(60);
  }
  assert.deepEqual(scritto, [], 'finche arriva output, la coda aspetta');

  // Il pty tace: scaduta la quiete, il prompt parte da solo.
  wrapper.rimandaConsegna();
  await respiro(1700);
  assert.deepEqual(scritto, ['parti quando ha finito\r'], 'taciuto il pty, parte da solo');

  clearTimeout(wrapper.timerCoda);
}

// Una nota consegnata con ctrl+invio finisce **nella barra, non inviata**: la
// coda manda, le note consegnano. Il testo resta li' pronto da correggere o da
// completare, e a mandarlo e' un invio dell'utente.
//
// Si sostituisce `apriNote`, non `mostraNote`: la schermata vera si prende lo
// stdin, ma quello che conta qui — cosa arriva al pty — sta in mostraNote, e
// stubbando quella non si proverebbe niente.
async function testLaNotaFinisceNellaBarraSenzaInvio() {
  const { wrapper, tutto } = wrapperFinto('s8');
  wrapper.apriNote = async () => ({ manda: 'il corpo della nota' });

  assert.equal(await wrapper.mostraNote(), 'esci', 'consegnata la nota si torna a Claude');
  assert.deepEqual(tutto, [SVUOTA_BARRA, 'il corpo della nota'], 'barra svuotata, poi il testo');
  assert.ok(
    !tutto.some((t) => t.endsWith('\r')),
    'nessuna scrittura finisce con invio: la nota non parte da sola',
  );

  // Su piu' righe va incollata, o gli a capo verrebbero letti come invii — cioe'
  // proprio la cosa che questo modo esiste per non fare.
  const seconda = wrapperFinto('s9');
  seconda.wrapper.apriNote = async () => ({ manda: 'prima riga\nseconda riga' });
  await seconda.wrapper.mostraNote();
  assert.equal(seconda.tutto[1], '\x1b[200~prima riga\nseconda riga\x1b[201~', 'incollata');
  assert.ok(!seconda.tutto[1].endsWith('\r'), 'e sempre senza invio');

  // Esc e Canc invece non scrivono niente nella barra.
  const terza = wrapperFinto('s10');
  terza.wrapper.apriNote = async () => 'indietro';
  assert.equal(await terza.wrapper.mostraNote(), 'indietro');
  assert.deepEqual(terza.tutto, [], 'tornando indietro la barra non si tocca');
}

// Coi token **esauriti** la coda si sospende: un prompt consegnato adesso resta
// senza risposta, cioe' e' speso. A 99 invece parte: la coda si ferma quando i
// token sono finiti, non quando stanno per finire.
function testATokenEsauritiLaCodaSiSospende() {
  const { wrapper, scritto } = wrapperFinto('p1');
  scriviCoda('p1', ['non partire adesso']);

  limiti(90, 99);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['non partire adesso\r'], 'a 99 la coda parte ancora');

  scriviCoda('p1', ['questo no']);
  limiti(90, 100);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto.length, 1, 'a 100 si sospende');
  assert.equal(wrapper.codaSospesa, true, 'e resta segnata come sospesa');
  assert.deepEqual(testi('p1'), ['questo no'], 'il prompt resta in coda, non si perde');
}

// La sospensione **non** finisce da sola quando la finestra riparte: la finestra
// nuova e' dell'utente, e la coda non se la prende senza che lui abbia ricominciato.
function testLaFinestraNuovaDaSolaNonRiattivaLaCoda() {
  const { wrapper, scritto } = wrapperFinto('p2');
  scriviCoda('p2', ['aspetta il mio via']);

  limiti(90, 100);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, [], 'sospesa');

  // Finestra ripartita: la percentuale e' tornata bassa, ma non basta.
  limiti(300, 5);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, [], 'la coda resta ferma anche a token tornati');
  assert.deepEqual(testi('p2'), ['aspetta il mio via'], 'e il prompt e ancora li');
}

// A riattivare la coda e' il primo invio dell'utente — ma solo a finestra
// ripartita: prima del reset i token sono ancora finiti, e la coda tornerebbe a
// sospendersi al controllo dopo.
function testLaRiattivaIlPrimoInvio() {
  const { wrapper, scritto } = wrapperFinto('p4');
  scriviCoda('p4', ['dopo il tuo via']);

  limiti(90, 100);
  wrapper.consegnaCoda();
  assert.equal(wrapper.codaSospesa, true, 'sospesa');

  // Invio con i token ancora finiti: non riattiva niente.
  wrapper.gestisciInput(INVIO);
  assert.equal(wrapper.codaSospesa, true, 'un invio prima del reset non riattiva');

  // Finestra ripartita, e adesso l'invio vale.
  limiti(300, 5);
  wrapper.gestisciInput(INVIO);
  assert.equal(wrapper.codaSospesa, false, 'il primo invio della finestra nuova riattiva');

  // La consegna aspetta comunque che tu smetta di scrivere: l'invio appena battuto
  // conta come «sta scrivendo», ed e' giusto.
  wrapper.ultimoTasto = 0;
  wrapper.consegnaCoda();
  // I due invii di prima sono nell'elenco perche' il wrapper li inoltra a Claude,
  // ed e' giusto: erano tasti dell'utente. Qui interessa solo che dopo di loro
  // arrivi il prompt della coda.
  assert.equal(scritto.at(-1), 'dopo il tuo via\r', 'e poi la coda riparte');
  assert.deepEqual(testi('p4'), [], 'la coda si e svuotata');
}

// L'invio non si attacca al testo: parte in una scrittura sua, poco dopo.
//
// Un blocco lungo arrivato in un colpo solo il CLI lo legge come un incolla, e un
// `\r` che sta **dentro** quel blocco diventa un a capo del testo invece del
// tasto Invio: il prompt resta scritto nella barra, senza partire. Misurato su un
// prompt di 154 caratteri consegnato dalla coda — quelli corti partivano, e per
// questo non si era visto prima.
async function testLInvioNonSiAttaccaAlTesto() {
  const { wrapper, tutto } = wrapperFinto('p5');
  delete wrapper.mandaPrompt; // qui serve quello vero, non la scorciatoia delle prove

  const lungo = 'x'.repeat(154);
  wrapper.mandaPrompt(lungo);

  assert.deepEqual(tutto, [SVUOTA_BARRA, lungo], 'prima ctrl+u e il testo, senza invio');

  await respiro(250);
  assert.deepEqual(tutto, [SVUOTA_BARRA, lungo, '\r'], 'e l invio arriva dopo, da solo');
}

// Cambiando account o team la coda riparte, anche se il file dei limiti dice
// ancora «esauriti».
//
// E' il caso per cui si cambia account: i token del primo sono finiti. La coda
// pero' restava sospesa dietro a un limite che riguardava l'account di prima — e
// il file resta quello finche' la statusline non gira di nuovo, cioe' fino alla
// prima risposta dell'API del nuovo. Fra le due cose la coda era ferma per niente.
async function testIlCambioDiAccountRiattivaLaCoda() {
  const { wrapper, scritto } = wrapperFinto('p6');
  scriviCoda('p6', ['riparti col nuovo account']);

  // Scritti dieci secondi fa: sono i limiti del **vecchio** account, quelli che
  // dopo il cambio restano sul disco finche' la statusline del nuovo non gira.
  limiti(90, 100, Math.floor(Date.now() / 1000) - 10);
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, [], 'a token esauriti si sospende');
  assert.equal(wrapper.codaSospesa, true);

  // Il cambio. Il file dei limiti resta com'era: e' del vecchio account, e la
  // statusline del nuovo non ha ancora scritto.
  wrapper.accountCambiato();
  wrapper.ultimoTasto = 0;
  wrapper.consegnaCoda();
  assert.deepEqual(scritto, ['riparti col nuovo account\r'], 'col cambio la coda riparte');

  // Ma i limiti **del nuovo** account contano: se sono davvero esauriti si
  // risospende, o basterebbe cambiare account per ignorarli per sempre.
  scriviCoda('p6', ['questo no']);
  // Scritti **dopo** il cambio: e' la statusline del nuovo account che ha girato.
  limiti(90, 100, Math.floor(Date.now() / 1000) + 2);
  wrapper.consegnaCoda();
  assert.equal(scritto.length, 1, 'i limiti nuovi la sospendono di nuovo');
  assert.deepEqual(testi('p6'), ['questo no'], 'e il prompt resta in coda');

  limiti(null); // le prove condividono il file: si lascia com'era
}

// Un processo nuovo riparte anche con la coda: e' il secondo modo in cui i token
// tornano — chiudi e riapri, o cambi ramo — e la sospensione era d'istanza,
// quindi un cambio ramo se la portava dietro.
async function testUnProcessoNuovoRiattivaLaCoda() {
  const { wrapper } = wrapperFinto('p7');
  wrapper.eseguibile = 'claude.exe';
  wrapper.creaProcesso = () => ({
    onData: () => {},
    onExit: () => {},
    write: () => {},
    kill: () => {},
    resize: () => {},
  });

  limiti(90, 100);
  wrapper.consegnaCoda();
  assert.equal(wrapper.codaSospesa, true, 'sospesa');

  wrapper.avviaClaude({ riprendi: 'sessione-nuova' });
  assert.equal(wrapper.codaSospesa, false, 'il processo nuovo la riattiva');

  limiti(null);
}

// **Se mandi tu un prompt, quello in coda se ne va.**
//
// La coda manda al posto tuo quando non ci sei. Se ci sei e scrivi tu, quel turno
// l'hai preso: prima il prompt accodato partiva comunque al turno dopo, e chi
// scriveva «continua» piu' in fretta della coda si ritrovava il doppione — che e'
// il caso da cui questa prova e' nata.
//
// Le tre situazioni che **non** devono consumare sono la meta' importante: un
// invio a vuoto non e' un prompt, e un invio battuto mentre Claude scrive e' una
// risposta a una domanda, non un turno preso.
async function testIlTuoPromptSiPrendeLoSlotDellaCoda() {
  const { wrapper, scritto } = wrapperFinto('slot1');
  scriviCoda('slot1', ['continua da dove eri']);
  // I tasti che batti vengono inoltrati a Claude: senza zittire l'inoltro
  // finirebbero in `scritto` insieme a cio' che manda la coda, e la prova
  // guarderebbe le proprie dita invece del prompt automatico.
  wrapper.inoltra = () => {};

  // Fine turno: la coda si arma. Tu scrivi e mandi prima che scada la quiete.
  wrapper.rimandaConsegna();
  for (const c of 'continua tu') wrapper.gestisciInput(Buffer.from(c));
  wrapper.gestisciInput(Buffer.from('\r'));

  await respiro(1800);
  assert.deepEqual(scritto, [], 'la coda non manda niente: il turno l hai preso tu');
  assert.deepEqual(leggiCoda('slot1'), [], 'e il prompt e stato consumato');

  // Un invio a vuoto non e' un prompt.
  const vuoto = wrapperFinto('slot2');
  scriviCoda('slot2', ['resta']);
  vuoto.wrapper.ultimoOutput = Date.now() - 5000; // Claude fermo da un pezzo
  vuoto.wrapper.gestisciInput(Buffer.from('\r'));
  assert.deepEqual(testi('slot2'), ['resta'], 'un invio a vuoto non consuma');

  // Un invio battuto mentre Claude scrive e' una risposta, non un turno preso.
  const risposta = wrapperFinto('slot3');
  scriviCoda('slot3', ['resta']);
  risposta.wrapper.ultimoOutput = Date.now(); // sta scrivendo proprio adesso
  risposta.wrapper.gestisciInput(Buffer.from('si'));
  risposta.wrapper.gestisciInput(Buffer.from('\r'));
  assert.deepEqual(testi('slot3'), ['resta'], 'rispondere a una domanda non consuma');

  // Hai preso **un turno**, non la coda: con due accodati ne resta uno.
  const due = wrapperFinto('slot4');
  scriviCoda('slot4', ['uno', 'due']);
  due.wrapper.ultimoOutput = Date.now() - 5000;
  for (const c of 'faccio io il primo') due.wrapper.gestisciInput(Buffer.from(c));
  due.wrapper.gestisciInput(Buffer.from('\r'));
  assert.deepEqual(testi('slot4'), ['due'], 'ne consuma uno solo');
}

const prove = [
  testIlTuoPromptSiPrendeLoSlotDellaCoda,
  testLInvioNonSiAttaccaAlTesto,
  testMandaIlPrimoQuandoClaudeEFermo,
  testATokenEsauritiLaCodaSiSospende,
  testLaFinestraNuovaDaSolaNonRiattivaLaCoda,
  testLaRiattivaIlPrimoInvio,
  testNonInterrompeChiStaScrivendo,
  testConLOverlayApertoParteLoStesso,
  testLaBarraSiSvuotaPrima,
  testLaNotaFinisceNellaBarraSenzaInvio,
  testStopESaltaFermanoLaConsegna,
  testIlPromptSuPiuRigheSiIncolla,
  testLaConsegnaAspettaCheClaudeTaccia,
  testIlCambioDiAccountRiattivaLaCoda,
  testUnProcessoNuovoRiattivaLaCoda,
];

for (const prova of prove) {
  await prova();
  console.log(`ok  ${prova.name}`);
}

fs.rmSync(process.env.CB_CODA, { recursive: true, force: true });
console.log(`\n${prove.length} prove superate`);
