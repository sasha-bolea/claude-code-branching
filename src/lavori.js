// Le prese sui file: chi sta scrivendo cosa, fra le istanze di Claude aperte
// sulla stessa cartella.
//
// Il problema che risolve: due finestre di Claude sullo stesso progetto si
// sovrascrivono i file senza accorgersene. L'unica difesa, finora, era una
// convenzione scritta a mano (`docs/procedure.md`), nata da un incidente vero.
//
// **La presa dura il turno, non la sessione.** Si prende quando Claude sta
// davvero per scrivere quel file, e si molla tutto quando la risposta finisce.
// Tenere un file per tutta la sessione vorrebbe dire bloccarlo anche nelle ore in
// cui quell'istanza sta ferma ad aspettare te — cioe' quasi sempre.
//
// **Vivezza per battito, non per pid.** Un pid non dice niente di utile qui:
// dentro cb il processo di Claude viene ricreato a ogni cambio ramo, e fuori da
// Windows i modi per chiedere «quel processo c'e' ancora?» cambiano da sistema a
// sistema. Ogni istanza tocca invece un file suo (`vivo-<sessione>`), e la data di
// quel file dice quando l'abbiamo vista l'ultima volta. Un'istanza che sparisce —
// terminale chiuso, processo ucciso, blackout — smette di battere, e le sue prese
// scadono da sole senza che nessuno debba accorgersene.
//
// Ci sono due archivi apposta, con due regole diverse:
//
//   - `registro.json`, uno per cartella, **sotto lock**: lo leggono e riscrivono
//     tutte le istanze, e un legge-fondi-scrivi come quello delle impostazioni
//     qui perderebbe prese — cioe' lascerebbe due istanze convinte di avere lo
//     stesso file, che e' esattamente cio' che il modulo esiste per impedire.
//   - `vivo-<sessione>`, uno per istanza, **senza lock**: ognuna scrive solo il
//     proprio, quindi non c'e' niente da contendere. E' il battito, ed e' la cosa
//     che si fa piu' spesso: farla passare dal lock significherebbe mettere in
//     fila tutte le istanze a ogni chiamata di strumento.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chiaveCartella } from './chiave.js';

// Quanto resta valido un battito.
//
// Un'ora, e i quindici minuti di prima erano **sbagliati**: dentro cb il battito
// lo rinfresca un timer del wrapper, ma un'istanza lanciata con `claude` liscio
// batte solo quando scatta un hook — e mentre aspetta te non scatta niente.
// Ventitre' minuti passati a leggere, o a scrivere un prompt lungo, la facevano
// sparire dall'elenco pur essendo viva e col terminale aperto davanti. Misurato:
// due istanze al lavoro, e la schermata che diceva «nessun altro».
//
// Il prezzo di una soglia larga e' che un'istanza morta male resta in elenco piu'
// a lungo. Si paga volentieri, perche' non blocca niente: le **prese** hanno una
// scadenza loro, molto piu' corta, e si mollano a fine turno.
const SCADENZA_ISTANZA = 60 * 60 * 1000;

// Quanto resta valida una presa. Una presa dura un turno, e un turno lunghissimo
// e' comunque piu' corto di questo: oltre, il rilascio non e' arrivato — hook
// tolto, processo ucciso a meta' risposta — e tenere il file bloccato per sempre
// sarebbe il modo peggiore di fallire.
const SCADENZA_PRESA = 20 * 60 * 1000;

// Il lock: quanto si insiste, e dopo quanto un lock rimasto li' si considera di
// un processo morto. Due secondi sono un'eternita' per una scrittura da qualche
// centinaio di byte.
//
// La scadenza si confronta solo contro un valore largo, mai contro zero:
// misurato, `Date.now() - statSync().mtimeMs` puo' venire **negativo** di qualche
// decimo di millisecondo, perche' la data di un file appena scritto puo' stare
// avanti all'orologio.
const LOCK_SCADENZA = 2000;
const LOCK_TENTATIVI = 500;
const LOCK_PAUSA = 2;

// Cartella delle prese. CB_LAVORI ha la precedenza: serve alle prove, che non
// devono scrivere sul registro vero.
// ritorna: percorso della cartella
export function cartellaLavori() {
  return process.env.CB_LAVORI || path.join(os.homedir(), '.claude', 'cb', 'lavori');
}

// Cartella delle prese di una cartella di lavoro.
//
// La chiave e' `chiaveCartella` e **non** lo slug di Claude: quello collide (vedi
// il commento in `src/percorsi.js`), e la collisione peggiore e' silenziosa —
// la stessa cartella scritta con la lettera di unita' minuscola apriva un
// secondo registro, quindi le due istanze non si vedevano e la squadra non
// faceva niente, senza un errore e senza un segno.
// cartella: percorso assoluto della cartella di lavoro
// ritorna: percorso della cartella
export function cartellaDi(cartella) {
  return path.join(cartellaLavori(), chiaveCartella(cartella));
}

// Il registro delle istanze e delle prese.
// cartella: cartella di lavoro
// ritorna: percorso del .json
export function percorsoRegistro(cartella) {
  return path.join(cartellaDi(cartella), 'registro.json');
}

// Il nome di file del battito di un'istanza.
// Il session_id e' un uuid, ma non ci si fida: un carattere che non sta in un
// nome di file scriverebbe fuori dalla cartella.
// sessione: session_id
// ritorna: nome del file
function nomeBattito(sessione) {
  return `vivo-${String(sessione).replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

// Il file del battito di un'istanza.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: percorso del file
export function percorsoBattito(cartella, sessione) {
  return path.join(cartellaDi(cartella), nomeBattito(sessione));
}

// Aspetta senza cedere il controllo. In un hook siamo un processo usa-e-getta e
// tutto il resto e' sincrono: `Atomics.wait` e' l'unico modo di fermarsi davvero
// per qualche millisecondo senza trasformare tutto il modulo in asincrono.
// ms: millisecondi
function attendi(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Ritenta le operazioni che su Windows falliscono perche' **un altro processo
// tiene il file aperto**, non perche' siano sbagliate.
//
// E' la differenza fra funzionare e non funzionare, ed e' misurata: con quattro
// scrittori e tre lettori sullo stesso registro, senza questo le scritture
// sopravvissute erano una su novanta. Windows non ha il comodo «un file aperto si
// puo' sostituire» di Unix: se qualcuno legge, tu ricevi EPERM o EBUSY, e la cosa
// giusta da fare e' riprovare fra due millisecondi.
// azione: funzione sincrona; tentativi: quante volte insistere
// ritorna: quello che ritorna `azione`
function insisti(azione, tentativi = 200) {
  for (let fatti = 0; ; fatti += 1) {
    try {
      return azione();
    } catch (errore) {
      const suo = ['EPERM', 'EBUSY', 'EEXIST', 'EACCES'].includes(errore?.code);
      if (!suo || fatti >= tentativi) throw errore;
      attendi(LOCK_PAUSA);
    }
  }
}

// Esegue `azione` con il registro bloccato.
//
// Il lock e' un file creato con `wx`: o lo crei tu, o esisteva gia'. Funziona
// uguale su ogni sistema, e non richiede niente di installato. Un lock rimasto
// da un processo morto si riconosce dall'eta' e si forza.
//
// Se dopo un secondo non si riesce a prenderlo, **si procede lo stesso**: un
// registro che si rifiuta di rispondere bloccherebbe ogni scrittura di ogni
// istanza, che e' un danno molto peggiore di una presa persa in un caso che, per
// arrivarci, richiede gia' che qualcosa sia rotto.
// percorso: file da proteggere
// azione: funzione sincrona da eseguire
// ritorna: quello che ritorna `azione`
function conLock(percorso, azione) {
  const lock = `${percorso}.lock`;
  fs.mkdirSync(path.dirname(percorso), { recursive: true });

  for (let tentativo = 0; tentativo < LOCK_TENTATIVI; tentativo += 1) {
    let preso;
    try {
      preso = fs.openSync(lock, 'wx');
    } catch {
      // Non e' detto che sia EEXIST: un antivirus di passaggio da' EPERM o EBUSY
      // sullo stesso file. Il trattamento e' lo stesso — riprova — quindi il
      // codice dell'errore non si guarda nemmeno.
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_SCADENZA) fs.unlinkSync(lock);
      } catch {
        // sparito da solo, o non si riesce a toglierlo: si riprova comunque
      }
      attendi(LOCK_PAUSA);
      continue;
    }

    try {
      return azione();
    } finally {
      // Prima si chiude e poi si cancella: su Windows un file aperto non si
      // cancella, e il lock resterebbe li' a bloccare tutti fino alla scadenza.
      try {
        fs.closeSync(preso);
      } catch {
        // gia' chiuso
      }
      try {
        fs.unlinkSync(lock);
      } catch {
        // gia' tolto da chi ha forzato: e' lo stato che volevamo
      }
    }
  }

  // ponytail: dopo un secondo si scrive senza lock. Se capitasse davvero,
  // servirebbe capire chi lo tiene, non insistere di piu'.
  return azione();
}

// Legge il registro.
//
// **Il ripiego «file illeggibile = vuoto» qui sarebbe un disastro**, ed e' il
// motivo per cui questa funzione ha due modi. Altrove in cb quel ripiego e'
// giusto: una nota illeggibile costa una nota. Qui un registro letto male vale
// «nessuno ha preso niente», e chi lo legge cosi' lo **riscrive** cosi': le prese
// di tutte le altre istanze evaporano in silenzio, e il rifiuto smette di
// funzionare proprio mentre serve.
//
// Quindi: dentro il lock (`rigoroso`) un JSON rotto **lancia**, e chi chiama
// rinuncia all'operazione — che, per un hook, vuol dire lasciar passare la
// scrittura invece di cancellare il lavoro degli altri. Fuori dal lock, in sola
// lettura, un file colto a meta' vale come vuoto e non fa danno a nessuno.
// cartella: cartella di lavoro; rigoroso: true dentro il lock
// ritorna: { istanze, prese }
function leggiRegistro(cartella, rigoroso = false) {
  let testo;
  try {
    testo = insisti(() => fs.readFileSync(percorsoRegistro(cartella), 'utf8'));
  } catch (errore) {
    // Il file che non c'e' e' l'unico caso davvero normale: e' la prima istanza.
    if (errore?.code === 'ENOENT') return { istanze: {}, prese: {} };
    if (rigoroso) throw errore;
    return { istanze: {}, prese: {} };
  }

  if (!testo.trim()) return { istanze: {}, prese: {} };

  let dati;
  try {
    dati = JSON.parse(testo);
  } catch (errore) {
    if (rigoroso) throw errore;
    return { istanze: {}, prese: {} };
  }

  return {
    istanze: dati?.istanze && typeof dati.istanze === 'object' ? dati.istanze : {},
    prese: dati?.prese && typeof dati.prese === 'object' ? dati.prese : {},
  };
}

// Scrive il registro **sul posto**, non con temporaneo piu' rinomina.
//
// La rinomina e' la ricetta canonica per la scrittura atomica, ed e' quella che
// cb usa altrove (`limiti.json`). **Su Windows non regge qui**, ed e' misurato:
// `MoveFileEx` fallisce se un qualsiasi altro processo tiene il file aperto, e a
// un registro che tutte le istanze leggono di continuo basta un lettore per far
// morire ogni scrittura. Con tre scrittori e due lettori, delle novanta scritture
// tentate ne sopravviveva **una**, e gli scrittori morivano di EPERM.
//
// La ricetta che regge — provata a 120 scritture su 120 con quattro scrittori e
// tre lettori a martello — e' questa: il lock garantisce che scriva uno solo, la
// scrittura avviene sul posto, e `insisti` ripassa sopra gli EPERM che i lettori
// provocano. Il prezzo e' che un lettore puo' cogliere il file a meta': per
// questo chi legge fuori dal lock tratta un JSON monco come vuoto, e chi legge
// dentro il lock lancia (vedi `leggiRegistro`).
// cartella: cartella di lavoro; registro: { istanze, prese }
function scriviRegistro(cartella, registro) {
  fs.mkdirSync(cartellaDi(cartella), { recursive: true });
  insisti(() => fs.writeFileSync(percorsoRegistro(cartella), JSON.stringify(registro), 'utf8'));
}

// Quando un'istanza e' stata vista l'ultima volta.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: millisecondi epoch, 0 se non ha mai battuto
function ultimoBattito(cartella, sessione) {
  try {
    return fs.statSync(percorsoBattito(cartella, sessione)).mtimeMs;
  } catch {
    return 0;
  }
}

// Segna che questa istanza c'e' ancora. Senza lock e senza leggere niente: e'
// l'operazione piu' frequente di tutto il modulo.
// cartella: cartella di lavoro; sessione: session_id
export function batti(cartella, sessione) {
  if (!cartella || !sessione) return;
  try {
    fs.mkdirSync(cartellaDi(cartella), { recursive: true });
    insisti(() => fs.writeFileSync(percorsoBattito(cartella, sessione), '', 'utf8'), 20);
  } catch {
    // Battito non scritto: l'istanza sembrera' ferma. Al massimo le sue prese
    // scadono prima, che e' il modo giusto di sbagliare.
  }
}

// Toglie dal registro le istanze che non battono piu' e le prese scadute.
//
// Funzione pura sul registro — le date le decide chi chiama — cosi' le prove
// possono far invecchiare le cose senza aspettare un quarto d'ora.
// registro: { istanze, prese }
// vivi: Set dei session_id ancora vivi
// ora: istante di riferimento
// ritorna: registro ripulito (oggetto nuovo)
export function ripulisci(registro, vivi, ora) {
  const istanze = {};
  for (const [sessione, voce] of Object.entries(registro.istanze)) {
    if (vivi.has(sessione)) istanze[sessione] = voce;
  }

  const prese = {};
  for (const [file, presa] of Object.entries(registro.prese)) {
    if (!istanze[presa.sessione]) continue; // l'istanza non c'e' piu'
    if (ora - (presa.presoIl ?? 0) > SCADENZA_PRESA) continue; // presa dimenticata
    prese[file] = presa;
  }

  return { istanze, prese };
}

// I session_id che stanno ancora battendo in questa cartella.
//
// Il nome del file e' il session_id ripulito, quindi si confronta il ripulito: e'
// la stessa forma con cui le istanze finiscono nel registro.
// cartella: cartella di lavoro; ora: istante di riferimento
// ritorna: Set di session_id
function sessioniVive(cartella, ora) {
  const vivi = new Set();
  let voci = [];
  try {
    voci = fs.readdirSync(cartellaDi(cartella));
  } catch {
    return vivi;
  }
  for (const voce of voci) {
    if (!voce.startsWith('vivo-')) continue;
    try {
      const quando = fs.statSync(path.join(cartellaDi(cartella), voce)).mtimeMs;
      if (ora - quando <= SCADENZA_ISTANZA) vivi.add(voce.slice('vivo-'.length));
    } catch {
      continue;
    }
  }
  return vivi;
}

// Le sessioni vive, nella forma con cui stanno nel registro.
// Il registro e' indicizzato per session_id vero; i file di battito portano il
// nome ripulito. Il confronto si fa su quello ripulito, o un id con un carattere
// strano risulterebbe morto pur battendo.
// cartella: cartella di lavoro; registro: { istanze }; ora: istante
// ritorna: Set di session_id come stanno nel registro
function viviNelRegistro(cartella, registro, ora) {
  const battenti = sessioniVive(cartella, ora);
  const vivi = new Set();
  for (const sessione of Object.keys(registro.istanze)) {
    if (battenti.has(nomeBattito(sessione).slice('vivo-'.length))) vivi.add(sessione);
  }
  return vivi;
}

// Il nome corto della prossima istanza: la prima lettera libera.
//
// Un uuid non si legge, e «l'istanza 7f3a-…» non dice niente a nessuno.
// Le lettere si riciclano quando un'istanza se ne va, e va bene: contano finche'
// si sta lavorando insieme.
// istanze: quelle gia' registrate
// ritorna: una lettera, o '?' se sono finite
function nomeLibero(istanze) {
  const presi = new Set(Object.values(istanze).map((i) => i.nome));
  for (let codice = 65; codice <= 90; codice += 1) {
    const lettera = String.fromCharCode(codice);
    if (!presi.has(lettera)) return lettera;
  }
  return '?';
}

// La chiave con cui un file entra nel registro.
//
// Sempre **relativa alla cartella di lavoro**: due istanze possono raggiungere lo
// stesso progetto da percorsi diversi, e confrontare percorsi assoluti vorrebbe
// dire non riconoscere lo stesso file. Su Windows il confronto ignora le
// maiuscole, perche' li' `SRC/Wrapper.js` e `src/wrapper.js` sono lo stesso file
// e trattarli come due lascerebbe passare proprio la scrittura contesa.
// cartella: cartella di lavoro; file: percorso del file toccato
// ritorna: chiave, oppure null se il file sta fuori dalla cartella
export function chiaveFile(cartella, file) {
  if (!cartella || !file) return null;
  const dentro = path.relative(cartella, path.resolve(cartella, file));
  if (!dentro || dentro.startsWith('..') || path.isAbsolute(dentro)) return null;
  const normale = dentro.split(path.sep).join('/');
  return process.platform === 'win32' ? normale.toLowerCase() : normale;
}

// Registra un'istanza che comincia.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: { nome, altre } — il proprio nome e le altre istanze vive
export function entra(cartella, sessione) {
  if (!cartella || !sessione) return { nome: '?', altre: [] };
  batti(cartella, sessione);

  return conLock(percorsoRegistro(cartella), () => {
    const ora = Date.now();
    const letto = leggiRegistro(cartella, true);
    const registro = ripulisci(letto, viviNelRegistro(cartella, letto, ora), ora);

    // Gia' registrata: e' una ripresa, o un hook SessionStart che arriva due
    // volte. Il nome non si cambia — sarebbe un'altra istanza.
    //
    // Nel registro sta solo cio' che serve a decidere: il nome per parlarsi e
    // l'ora d'ingresso per l'ordine. Il modello e il ramo git non entrano in
    // nessuna decisione, e il ramo per giunta cambia sotto i piedi: se un giorno
    // la schermata vorra' mostrarlo, lo chiedera' a git in quel momento invece
    // di fidarsi di una copia vecchia di ore.
    const nome = registro.istanze[sessione]?.nome ?? nomeLibero(registro.istanze);
    registro.istanze[sessione] = {
      nome,
      entrataIl: registro.istanze[sessione]?.entrataIl ?? ora,
      recenti: registro.istanze[sessione]?.recenti ?? [],
      recentiIl: registro.istanze[sessione]?.recentiIl ?? 0,
    };
    scriviRegistro(cartella, registro);

    const altre = Object.entries(registro.istanze)
      .filter(([id]) => id !== sessione)
      .map(([, voce]) => voce);
    return { nome, altre };
  });
}

// Toglie un'istanza e tutte le sue prese.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: il nome che aveva, o null se non era registrata
export function esci(cartella, sessione) {
  if (!cartella || !sessione) return null;

  const nome = conLock(percorsoRegistro(cartella), () => {
    const ora = Date.now();
    const letto = leggiRegistro(cartella, true);
    const suo = letto.istanze[sessione]?.nome ?? null;

    const registro = ripulisci(letto, viviNelRegistro(cartella, letto, ora), ora);
    delete registro.istanze[sessione];
    for (const [file, presa] of Object.entries(registro.prese)) {
      if (presa.sessione === sessione) delete registro.prese[file];
    }
    scriviRegistro(cartella, registro);
    return suo;
  });

  try {
    fs.unlinkSync(percorsoBattito(cartella, sessione));
  } catch {
    // gia' sparito: e' lo stato che volevamo
  }
  return nome;
}

// Prova a prendere un file per il turno in corso.
//
// Prendere e' anche battere: se stai scrivendo, sei viva.
// cartella: cartella di lavoro; file: percorso del file; sessione: session_id
// ritorna: { preso: true } | { preso: false, di, da } — nome di chi ce l'ha e da
//          quanti secondi
export function prendi(cartella, file, sessione) {
  const chiave = chiaveFile(cartella, file);
  // Fuori dalla cartella non si coordina niente: un file di sistema o un altro
  // progetto non e' roba di questa squadra.
  if (!chiave || !sessione) return { preso: true };
  batti(cartella, sessione);

  return conLock(percorsoRegistro(cartella), () => {
    const ora = Date.now();
    const letto = leggiRegistro(cartella, true);
    const registro = ripulisci(letto, viviNelRegistro(cartella, letto, ora), ora);
    const presa = registro.prese[chiave];

    if (presa && presa.sessione !== sessione) {
      return {
        preso: false,
        di: registro.istanze[presa.sessione]?.nome ?? '?',
        da: Math.max(0, Math.round((ora - presa.presoIl) / 1000)),
      };
    }

    // Se l'istanza non e' nel registro (hook SessionStart mai arrivato) la si
    // aggiunge qui: meglio una squadra che si accorge di te alla prima scrittura
    // che una presa attribuita a nessuno.
    if (!registro.istanze[sessione]) {
      registro.istanze[sessione] = { nome: nomeLibero(registro.istanze), entrataIl: ora };
    }
    registro.prese[chiave] = { sessione, presoIl: presa?.presoIl ?? ora };
    scriviRegistro(cartella, registro);
    return { preso: true, chiave };
  });
}

// Molla tutti i file presi da questa istanza: si chiama a fine turno.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: array delle chiavi rilasciate
export function rilasciaTurno(cartella, sessione) {
  if (!cartella || !sessione) return [];
  batti(cartella, sessione);

  return conLock(percorsoRegistro(cartella), () => {
    const registro = leggiRegistro(cartella, true);
    const mollati = [];
    for (const [file, presa] of Object.entries(registro.prese)) {
      if (presa.sessione !== sessione) continue;
      delete registro.prese[file];
      mollati.push(file);
    }
    if (mollati.length > 0) {
      // I file mollati restano annotati sull'istanza: **una presa dura il turno**,
      // e la schermata della squadra si guarda proprio fra un turno e l'altro —
      // senza questa memoria ogni istanza risulterebbe ferma e senza file, che e'
      // vero e inutile. Gli ultimi tre: l'elenco di mezz'ora non starebbe in riga.
      const voce = registro.istanze[sessione];
      if (voce) {
        voce.recenti = [...new Set([...(voce.recenti ?? []), ...mollati])].slice(-3);
        voce.recentiIl = Date.now();
      }
      scriviRegistro(cartella, registro);
    }
    return mollati;
  });
}

// Libera un file a mano, chiunque ce l'abbia.
//
// **La via d'uscita, e non e' un lusso.** Una presa rimasta appesa in un modo che
// la scadenza non copre — o semplicemente un rifiuto che l'utente non condivide —
// senza questo diventa «disinstallo l'hook»: il primo blocco spurio si porta via
// la fiducia in tutta la funzione. Da riga di comando e con un tasto nella
// schermata, in dieci secondi.
// cartella: cartella di lavoro; file: percorso del file
// ritorna: true se c'era qualcosa da liberare
export function libera(cartella, file) {
  const chiave = chiaveFile(cartella, file);
  if (!chiave) return false;

  return conLock(percorsoRegistro(cartella), () => {
    const registro = leggiRegistro(cartella, true);
    if (!registro.prese[chiave]) return false;
    delete registro.prese[chiave];
    scriviRegistro(cartella, registro);
    return true;
  });
}

// Chi c'e' e chi ha cosa, per la schermata e per il roster della presentazione.
// Sola lettura: niente lock, e un registro colto a meta' scrittura vale come
// vuoto invece di lanciare (vedi `leggiRegistro`).
// cartella: cartella di lavoro
// ritorna: { istanze: [{ sessione, nome, entrataIl, vistoIl, file }] }
export function stato(cartella) {
  if (!cartella) return { istanze: [] };
  const ora = Date.now();
  const letto = leggiRegistro(cartella);
  const registro = ripulisci(letto, viviNelRegistro(cartella, letto, ora), ora);

  const istanze = Object.entries(registro.istanze).map(([sessione, voce]) => ({
    sessione,
    ...voce,
    vistoIl: ultimoBattito(cartella, sessione),
    file: Object.entries(registro.prese)
      .filter(([, presa]) => presa.sessione === sessione)
      .map(([file]) => file),
  }));

  istanze.sort((a, b) => (a.entrataIl ?? 0) - (b.entrataIl ?? 0));
  return { istanze };
}

// Il nome corto di un'istanza, per dire di chi e' una presa.
// Sola lettura e senza lock: e' un'etichetta, e sbagliarla non fa danno.
// cartella: cartella di lavoro; sessione: session_id
// ritorna: la lettera, o '?' se non e' registrata
export function nomeDi(cartella, sessione) {
  if (!cartella || !sessione) return '?';
  return leggiRegistro(cartella).istanze[sessione]?.nome ?? '?';
}

// Vero se in questa cartella c'e' almeno un'altra istanza viva.
//
// **E' la domanda che decide se gli hook parlano o stanno zitti.** Girano su ogni
// sessione in ogni cartella, e chi lavora da solo — cioe' quasi sempre — non deve
// pagare un token ne' vedere una riga di roba che non lo riguarda.
// cartella: cartella di lavoro; sessione: session_id di chi chiede
// ritorna: true se c'e' compagnia
export function inCompagnia(cartella, sessione) {
  if (!cartella || !sessione) return false;
  const vivi = sessioniVive(cartella, Date.now());
  vivi.delete(nomeBattito(sessione).slice('vivo-'.length));
  return vivi.size > 0;
}
