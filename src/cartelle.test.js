// Prove del selettore della cartella di lavoro.
// I colori si spengono prima di importare il modulo: le righe vanno misurate
// nude, altrimenti si conterebbero anche le sequenze ANSI.
process.env.NO_COLOR = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Il selettore legge i profili dalle impostazioni: vanno dirottate su un file di
// prova, o queste prove direbbero cose diverse a seconda di quanti profili ha
// configurato chi le esegue — verdi qui e rosse altrove.
process.env.CB_IMPOSTAZIONI = path.join(os.tmpdir(), 'cb-prove-cartelle-impostazioni.json');
fs.rmSync(process.env.CB_IMPOSTAZIONI, { force: true });
import { EventEmitter } from 'node:events';
import { azioniNavigazione } from './tasti.js';
import {
  annotaCartellaScelta,
  applicaAzione,
  applicaNome,
  componiRighe,
  creaCartella,
  disegna,
  figli,
  nomeValido,
  selezionaCartella,
  statoIniziale,
} from './cartelle.js';

// Albero finto su disco: una home con dentro la radice dei progetti.
//   home/
//     REPOSITORY/
//       alfa/  (con sotto/ e nota.txt)
//       beta/
//     .nascosta/
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-cartelle-'));
const radice = path.join(base, 'REPOSITORY');
const alfa = path.join(radice, 'alfa');
fs.mkdirSync(path.join(alfa, 'sotto'), { recursive: true });
fs.mkdirSync(path.join(radice, 'beta'), { recursive: true });
fs.mkdirSync(path.join(base, '.nascosta'), { recursive: true });
fs.writeFileSync(path.join(alfa, 'nota.txt'), 'x');

const contestoBase = (espansi) => ({ home: base, radice, extra: null, espansi: new Set(espansi) });

// --- figli ---------------------------------------------------------------

{
  const voci = figli(base, { home: base, radice });
  assert.deepEqual(
    voci.map((v) => v.percorso),
    [radice],
    'la home mostra solo la radice dei progetti',
  );
}

{
  const voci = figli(base, { home: base, radice, extra: '/altrove' });
  assert.equal(voci.length, 2, 'la cartella corrente fuori dalla radice compare sotto la home');
  assert.equal(voci[1].percorso, '/altrove');
}

{
  const voci = figli(alfa, { home: base, radice });
  assert.deepEqual(
    voci.map((v) => path.basename(v.percorso)),
    ['sotto', 'nota.txt'],
    'prima le cartelle, poi i file',
  );
  assert.equal(voci[0].cartella, true);
  assert.equal(voci[1].cartella, false);
}

{
  const voci = figli(path.join(base, 'inesistente'), { home: base, radice });
  assert.deepEqual(voci, [], 'una cartella illeggibile si comporta come vuota');
}

// --- componiRighe --------------------------------------------------------

{
  const righe = componiRighe(contestoBase([base, radice]));
  assert.deepEqual(
    righe.map((r) => r.percorso),
    [base, radice, alfa, path.join(radice, 'beta')],
    'con home e radice aperte si vedono i progetti, non il loro contenuto',
  );
  assert.match(righe[2].etichetta, /^ {3}├─ 📁 alfa$/, 'connettore di fratello non ultimo');
  assert.match(righe[3].etichetta, /^ {3}└─ 📁 beta$/, 'connettore di ultimo fratello');
  assert.equal(righe[2].haFigli, true);
  assert.equal(righe[3].haFigli, false, 'beta e\' vuota: non si puo\' espandere');
}

{
  const righe = componiRighe(contestoBase([base, radice, alfa]));
  const dentroAlfa = righe.filter((r) => r.livello === 3).map((r) => r.etichetta);
  assert.equal(dentroAlfa.length, 2, 'alfa aperta mostra i suoi due figli');
  assert.match(
    dentroAlfa[0],
    /^ {3}│ {2}├─ 📁 sotto$/,
    'il ramo di alfa continua sotto i suoi figli',
  );
  assert.match(dentroAlfa[1], /^ {3}│ {2}└─ 📄 nota\.txt$/);
}

// --- statoIniziale -------------------------------------------------------

{
  const stato = statoIniziale({ home: base, radice, cwd: alfa });
  assert.equal(stato.selezione, alfa, 'dentro la radice la selezione cade sulla cwd');
  assert.equal(stato.extra, null);
  assert.ok(stato.espansi.has(radice) && stato.espansi.has(alfa), 'la catena fino alla cwd e\' aperta');
}

{
  const fuori = path.join(base, 'altrove');
  const stato = statoIniziale({ home: base, radice, cwd: fuori });
  assert.equal(stato.extra, fuori, 'una cwd fuori dalla radice compare come voce in piu\'');
  assert.equal(stato.selezione, fuori);
}

{
  const stato = statoIniziale({ home: base, radice, cwd: base });
  assert.equal(stato.extra, null, 'la home non si duplica come voce extra');
  assert.equal(stato.selezione, radice);
}

// --- applicaAzione -------------------------------------------------------

// Stato di prova con home e radice aperte, selezione su alfa (indice 2).
const statoDiProva = (indice = 2) => {
  const contesto = contestoBase([base, radice]);
  return { contesto, righe: componiRighe(contesto), indice, ripresa: false };
};

{
  const stato = statoDiProva();
  assert.equal(applicaAzione(stato, 'giu').esito, 'continua');
  assert.equal(stato.indice, 3);
  applicaAzione(stato, 'giu');
  assert.equal(stato.indice, 0, 'l\'elenco gira: sotto l\'ultimo si torna in cima');
  applicaAzione(stato, 'su');
  assert.equal(stato.indice, 3, 'e sopra il primo si va in fondo');
}

{
  const stato = statoDiProva();
  applicaAzione(stato, 'apri');
  assert.ok(stato.contesto.espansi.has(alfa), 'spazio apre la cartella selezionata');
  assert.equal(stato.righe[stato.indice].percorso, alfa, 'la selezione resta sulla stessa cartella');
  assert.equal(stato.righe.length, 6, 'i due figli di alfa sono comparsi');
  applicaAzione(stato, 'apri');
  assert.equal(stato.righe.length, 4, 'un secondo spazio la richiude');
}

{
  const stato = statoDiProva();
  applicaAzione(stato, 'destra');
  assert.ok(stato.contesto.espansi.has(alfa), 'la freccia destra espande');
  applicaAzione(stato, 'destra');
  assert.equal(
    stato.righe[stato.indice].percorso,
    path.join(alfa, 'sotto'),
    'su una cartella gia\' aperta la freccia destra entra nel primo figlio',
  );
  applicaAzione(stato, 'sinistra');
  assert.equal(
    stato.righe[stato.indice].percorso,
    alfa,
    'da un figlio senza sottocartelle aperte la freccia sinistra risale al genitore',
  );
  applicaAzione(stato, 'sinistra');
  assert.equal(stato.contesto.espansi.has(alfa), false, 'e sul genitore aperto lo richiude');
}

{
  const stato = statoDiProva(3); // beta, senza figli
  applicaAzione(stato, 'destra');
  assert.equal(stato.righe.length, 4, 'una cartella vuota non si espande');
  assert.equal(stato.indice, 3, 'e la selezione non si muove');
}

{
  const stato = statoDiProva();
  applicaAzione(stato, 'modo');
  assert.equal(stato.ripresa, true, '"r" alterna avvio normale e ripresa');
  applicaAzione(stato, 'modo');
  assert.equal(stato.ripresa, false);
}

{
  assert.equal(applicaAzione(statoDiProva(), 'conferma').esito, 'conferma');
  assert.equal(applicaAzione(statoDiProva(), 'annulla').esito, 'annulla');
}

// --- azioniNavigazione ------------------------------------------------------

{
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b[A\x1b[B')), ['su', 'giu'], 'frecce ANSI');
  assert.deepEqual(azioniNavigazione(Buffer.from('wsad')), ['su', 'giu', 'sinistra', 'destra'], 'wasd');
  assert.deepEqual(azioniNavigazione(Buffer.from(' ')), ['apri']);
  assert.deepEqual(azioniNavigazione(Buffer.from('r')), ['modo']);
  assert.deepEqual(azioniNavigazione(Buffer.from('\r')), ['conferma']);
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b')), ['annulla']);
  assert.deepEqual(azioniNavigazione(Buffer.from('\x03')), ['annulla'], 'ctrl+c annulla');
}

{
  // win32-input-mode: pressione di "r" (vk 82) e suo rilascio, che non conta.
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b[82;19;114;1;0;1_')), ['modo']);
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b[82;19;114;0;0;1_')), [], 'il rilascio si ignora');
  // Invio e freccia su nella stessa lettura: due azioni, non una.
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b[38;72;0;1;0;1_\x1b[13;28;13;1;0;1_')), [
    'su',
    'conferma',
  ]);
}

{
  // Le coordinate del mouse non devono diventare comandi.
  assert.deepEqual(azioniNavigazione(Buffer.from('\x1b[<35;40;12M')), []);
}

// --- disegna -------------------------------------------------------------

{
  const stato = statoDiProva();
  const pagina = disegna(stato, 12, 60);
  const righe = pagina.replace(/^\x1b\[H\x1b\[2J/, '').split('\r\n');
  assert.equal(righe.length, 12, 'la pagina riempie esattamente lo schermo');
  assert.ok(
    righe.every((r) => r.length <= 60),
    'nessuna riga eccede la larghezza: una piu\' lunga andrebbe a capo e sfaserebbe il disegno',
  );
  assert.match(righe[1], /avvio normale/);
  assert.ok(
    righe.some((r) => r.includes('▸') && r.includes('alfa')),
    'la riga selezionata e\' marcata',
  );
  // Anche su 60 colonne la legenda nomina canc: un tasto scritto solo sui
  // terminali larghi e' un tasto che non sai di avere, e Canc vale proprio
  // perche' e' lo stesso in ogni schermata.
  assert.match(righe[righe.length - 1], /esc indietro {2}canc/, 'la legenda resta in fondo');
}

{
  const stato = { ...statoDiProva(), ripresa: true };
  assert.match(disegna(stato, 12, 60), /ripresa della conversazione/);
}

{
  // Senza profili configurati del profilo non si parla: una riga in piu' toglie
  // una cartella all'elenco, e non si paga per una funzione che non si usa.
  const senza = disegna(statoDiProva(), 12, 80);
  assert.doesNotMatch(senza, /profilo:/, 'nessuna riga del profilo');
  assert.doesNotMatch(senza, /m profilo/, 'e la legenda non lo nomina');

  // Con almeno un profilo la riga compare, e la legenda annuncia il tasto.
  const stato = { ...statoDiProva(), profili: [null, 'gateway'], profilo: null };
  const con = disegna(stato, 12, 80);
  assert.match(con, /profilo: Claude, come l'hai lanciato/, 'parte dall ambiente di partenza');
  assert.match(con, /m profilo/, 'e la legenda lo annuncia');

  assert.match(
    disegna({ ...stato, profilo: 'gateway' }, 12, 80),
    /profilo: gateway/,
    'e mostra quello scelto',
  );
}

{
  // `m` scorre i profili in intestazione, come `r` fa col modo: sono pochi, e
  // una schermata a parte sarebbe un passo in piu' per niente.
  const stato = { ...statoDiProva(), profili: [null, 'gateway', 'lavoro'], profilo: null };

  applicaAzione(stato, 'profilo');
  assert.equal(stato.profilo, 'gateway', 'primo giro');
  applicaAzione(stato, 'profilo');
  assert.equal(stato.profilo, 'lavoro', 'secondo giro');
  applicaAzione(stato, 'profilo');
  assert.equal(stato.profilo, null, 'e si torna all ambiente di partenza');

  // Senza profili il tasto non deve fare niente, nemmeno inventare un valore.
  const nudo = { ...statoDiProva(), profili: [null], profilo: null };
  applicaAzione(nudo, 'profilo');
  assert.equal(nudo.profilo, null, 'senza profili configurati m non cambia niente');
}

{
  // Schermo basso: la finestra scorre e tiene dentro la selezione.
  const contesto = contestoBase([base, radice, alfa]);
  const righe = componiRighe(contesto);
  const stato = { contesto, righe, indice: righe.length - 1, ripresa: false };
  const pagina = disegna(stato, 7, 60).replace(/^\x1b\[H\x1b\[2J/, '');
  assert.ok(pagina.includes('▸'), 'la selezione resta visibile anche in fondo all\'elenco');
  assert.equal(pagina.includes('REPOSITORY'), false, 'le righe in cima sono scorse via');
}

// --- ciclo interattivo e hand-off ---------------------------------------

// Terminale finto: basta un emettitore con write/resume/pause. Il selettore non
// tocca altro, e cosi' il ciclo intero e' verificabile senza un TTY.
function terminaleFinto() {
  const ingresso = new EventEmitter();
  ingresso.isTTY = false;
  ingresso.resume = () => {};
  ingresso.pause = () => {};

  const uscita = new EventEmitter();
  uscita.scritto = '';
  uscita.rows = 20;
  uscita.columns = 80;
  uscita.write = (testo) => {
    uscita.scritto += testo;
  };

  return { ingresso, uscita };
}

{
  const { ingresso, uscita } = terminaleFinto();
  const attesa = selezionaCartella({ radice, cwd: alfa, ingresso, uscita });
  ingresso.emit('data', Buffer.from('r')); // passa alla ripresa
  ingresso.emit('data', Buffer.from('\r'));
  const scelta = await attesa;
  assert.deepEqual(
    scelta,
    { percorso: alfa, ripresa: true, profilo: null },
    'invio conferma cartella, modo e profilo',
  );
  assert.match(uscita.scritto, /\x1b\[\?1049h/, 'la pagina va sullo schermo alternativo');
  assert.match(uscita.scritto, /\x1b\[\?1049l/, 'e all\'uscita il terminale torna com\'era');
}

{
  const { ingresso, uscita } = terminaleFinto();
  const attesa = selezionaCartella({ radice, cwd: alfa, ingresso, uscita });
  ingresso.emit('data', Buffer.from('\x1b'));
  assert.equal(await attesa, null, 'esc annulla la scelta');
}

{
  const { ingresso, uscita } = terminaleFinto();
  const attesa = selezionaCartella({ radice, cwd: alfa, ingresso, uscita });
  // La cwd parte gia' aperta: due "s" scendono su "sotto" e poi su nota.txt.
  ingresso.emit('data', Buffer.from('ss'));
  ingresso.emit('data', Buffer.from('\r'));
  const scelta = await attesa;
  assert.equal(scelta.percorso, alfa, 'scegliendo un file si prende la cartella che lo contiene');
}

{
  const file = path.join(base, 'scelta.txt');
  process.env.CB_CARTELLA_SCELTA = file;
  annotaCartellaScelta(alfa);
  assert.equal(fs.readFileSync(file, 'utf8'), alfa, 'la cartella scelta finisce nel file di hand-off');
  delete process.env.CB_CARTELLA_SCELTA;
  annotaCartellaScelta(radice);
  assert.equal(fs.readFileSync(file, 'utf8'), alfa, 'senza la variabile non scrive niente');
}

// --- cartella nuova -------------------------------------------------------

// Il nome di una cartella: quello che si rifiuta si rifiuta **dicendo perche'**,
// e i separatori sono vietati apposta — un nome con dentro uno slash creerebbe
// una catena di cartelle che nessuno ha chiesto.
{
  assert.equal(nomeValido('progetto'), true);
  assert.equal(nomeValido('con spazi e accenti à'), true);
  assert.equal(nomeValido(''), false, 'il vuoto non e un nome');
  assert.equal(nomeValido('.'), false);
  assert.equal(nomeValido('..'), false, 'e nemmeno risalire di un livello');
  for (const brutto of ['con/slash', 'con\\backslash', 'due:punti', 'ast*', 'quale?', 'vir"', 'a<b', 'a>b', 'a|b']) {
    assert.equal(nomeValido(brutto), false, `${brutto} non e un nome valido`);
  }
}

// La creazione vera: una cartella che esiste gia' **non e' un errore**, perche'
// il risultato che volevi c'e' gia'.
{
  const dove = path.join(base, 'crea');
  fs.mkdirSync(dove, { recursive: true });

  const fatta = creaCartella(dove, 'nuova');
  assert.equal(fatta.percorso, path.join(dove, 'nuova'));
  assert.ok(fs.existsSync(fatta.percorso), 'la cartella c e davvero');

  const ancora = creaCartella(dove, 'nuova');
  assert.equal(ancora.percorso, path.join(dove, 'nuova'), 'gia esistente: si torna la sua');
  assert.equal(ancora.errore, undefined, 'e non e un errore');

  const spazi = creaCartella(dove, '  con spazi  ');
  assert.ok(fs.existsSync(path.join(dove, 'con spazi')), 'gli spazi ai bordi si tolgono');

  assert.ok(creaCartella(dove, 'con/slash').errore, 'un nome invalido non crea niente');
  assert.equal(fs.existsSync(path.join(dove, 'con')), false, 'e non crea nemmeno il pezzo prima');
}

// Il campo del nome dentro al selettore: si apre con `+` sulla riga scelta, si
// scrive, e invio crea. Da un file si crea nella cartella che lo contiene, come
// fa invio: la riga dice **dove**, non per forza cosa.
{
  const stato = {
    contesto: statoIniziale({ home: base, radice, cwd: alfa }),
    ripresa: false,
  };
  stato.righe = componiRighe(stato.contesto);
  stato.indice = stato.righe.findIndex((r) => r.percorso === alfa);

  applicaAzione(stato, 'nuova');
  assert.equal(stato.nuova.genitore, alfa, 'il campo si apre sulla cartella scelta');

  for (const c of 'creata') applicaNome(stato, { tipo: 'carattere', valore: c });
  assert.equal(stato.nuova.nome, 'creata');

  // Il cursore si muove come in ogni altro campo di cb.
  applicaNome(stato, { tipo: 'freccia', valore: 'sinistra' });
  applicaNome(stato, { tipo: 'carattere', valore: 'X' });
  assert.equal(stato.nuova.nome, 'creatXa', 'si scrive nel punto del cursore');
  applicaNome(stato, { tipo: 'cancella' });
  assert.equal(stato.nuova.nome, 'creata');

  applicaNome(stato, { tipo: 'invio' });
  assert.equal(stato.nuova, null, 'creata: il campo si chiude');
  assert.ok(fs.existsSync(path.join(alfa, 'creata')), 'e la cartella esiste');
  assert.equal(
    stato.righe[stato.indice].percorso,
    path.join(alfa, 'creata'),
    'col cursore sopra, che e dove si vuole essere subito dopo averla fatta',
  );

  // Un nome invalido lascia il campo aperto col motivo scritto: il nome si
  // corregge invece di doverlo riscrivere da capo.
  applicaAzione(stato, 'nuova');
  for (const c of 'a/b') applicaNome(stato, { tipo: 'carattere', valore: c });
  applicaNome(stato, { tipo: 'invio' });
  assert.ok(stato.nuova, 'il campo resta aperto');
  assert.ok(stato.nuova.errore, 'e dice cosa non va');
  applicaNome(stato, { tipo: 'cancella' });
  assert.equal(stato.nuova.errore, null, 'riscrivendo, il messaggio di prima se ne va');

  // Esc lascia perdere: niente cartella e niente messaggi.
  applicaNome(stato, { tipo: 'annulla' });
  assert.equal(stato.nuova, null);
  assert.equal(fs.existsSync(path.join(alfa, 'ab')), false, 'non ha creato niente');

  // Invio a vuoto chiude e basta: un campo vuoto non e' una richiesta.
  applicaAzione(stato, 'nuova');
  applicaNome(stato, { tipo: 'invio' });
  assert.equal(stato.nuova, null, 'invio a vuoto chiude il campo');
}

// Il ciclo vero: `+` apre il campo, le lettere ci finiscono dentro invece di
// navigare — «s» non deve scendere di una riga mentre scrivi «sotto».
{
  const { ingresso, uscita } = terminaleFinto();
  const attesa = selezionaCartella({ radice, cwd: alfa, ingresso, uscita });
  const batti = (testo) => ingresso.emit('data', Buffer.from(testo, 'utf8'));

  batti('+');
  assert.match(uscita.scritto, /cartella nuova in alfa/, 'il campo dice dove sta creando');
  assert.match(uscita.scritto, /scrivi il nome/, 'e la legenda cambia coi tasti');

  batti('sss');
  assert.match(uscita.scritto, /cartella nuova in alfa: sss█/, 'le lettere sono lettere');

  // `scritto` accumula ogni disegno: per dire che il campo **non** c'e' piu' si
  // guarda solo quello che viene scritto da qui in avanti.
  uscita.scritto = '';
  batti('\r');
  assert.ok(fs.existsSync(path.join(alfa, 'sss')), 'invio crea la cartella');
  assert.doesNotMatch(uscita.scritto, /cartella nuova in/, 'e il campo si chiude');
  assert.match(uscita.scritto, /▸.*sss/, 'col cursore sulla cartella appena fatta');

  batti('\x1b');
  assert.equal(await attesa, null);
}

fs.rmSync(base, { recursive: true, force: true });
console.log('cartelle.test.js: tutto a posto');
