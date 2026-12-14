#!/usr/bin/env node
import path from 'node:path';
import readline from 'node:readline/promises';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { stdin, stdout } from 'node:process';
import { leggiTranscript } from '../src/transcript.js';
import { scansiona, risolviSessione } from '../src/indice.js';
import { disegnaAlbero } from '../src/albero.js';
import { lanciaClaude, lanciaClaudeDiretto, argomentiRipresa } from '../src/lancia.js';
import { attivaRamoDi } from '../src/attiva.js';
import { impostazione, impostazioniPresenti } from '../src/impostazioni.js';
import { SPEGNI_MODI_INPUT } from '../src/tasti.js';
import { LINGUA, T } from '../src/lingua.js';

// Scorciatoia che apre l'albero: CB_TASTO, poi quella scelta nelle impostazioni,
// poi il predefinito. --tasto sulla riga di comando vince su tutti.
const SCORCIATOIA_PREDEFINITA = impostazione('scorciatoia', 'esc esc');

// Codice di uscita usato quando cb non riesce ad avviarsi (pty non disponibile,
// eseguibile di Claude non trovato, scorciatoia non valida). Chi lancia cb lo
// riconosce e puo' ripiegare su Claude diretto.
const USCITA_AVVIO_FALLITO = 78;

const AIUTO = T.aiuto(SCORCIATOIA_PREDEFINITA);

// Versione dichiarata nel package.json. createRequire e non un import JSON:
// l'import di JSON in ESM vuole un'asserzione di tipo, che cambia sintassi fra
// le versioni di Node ed e' esattamente il genere di cosa che rompe l'avvio.
const VERSIONE = createRequire(import.meta.url)('../package.json').version;

// Accorcia un testo su una riga.
const breve = (testo, n) => {
  const pulito = (testo ?? '').replace(/\s+/g, ' ').trim();
  return pulito.length > n ? `${pulito.slice(0, n - 1)}…` : pulito;
};

// Nome leggibile del progetto di una sessione.
// Lo slug di cartella non e' affidabile (i nomi contengono trattini, non si puo'
// invertire): quando c'e' il cwd reale registrato nel transcript si usa quello.
// scheda: scheda di sessione
// ritorna: nome corto del progetto
const nomeProgetto = (scheda) =>
  scheda.cwd ? path.basename(scheda.cwd) : scheda.progetto.replace(/^[A-Za-z]--/, '');

// Stampa l'elenco delle sessioni, una riga ciascuna.
// schede: risultato di scansiona()
function stampaElenco(schede) {
  schede.forEach((scheda, i) => {
    const marchio = scheda.ripristini > 0 ? `⑂${scheda.ripristini}` : '  ';
    const data = (scheda.ultimoTimestamp ?? '').slice(0, 16).replace('T', ' ');
    console.log(
      `${String(i + 1).padStart(3)}  ${marchio}  ${data}  ${scheda.sessionId.slice(0, 8)}  ` +
        `${nomeProgetto(scheda).padEnd(20)}  ${breve(scheda.titolo || scheda.primoPrompt, 50)}`,
    );
  });
}

// Mostra l'albero di una sessione e restituisce le voci selezionabili.
// scheda: scheda di sessione
// ritorna: { albero, voci }
async function mostraAlbero(scheda) {
  const albero = await leggiTranscript(scheda.percorso);
  const { righe, voci } = disegnaAlbero(albero);

  console.log(`\n${scheda.titolo ?? scheda.sessionId}`);
  console.log(`${scheda.percorso}`);
  console.log(`cwd: ${albero.cwd ?? '?'}   ${T.comandi.legendaElenco}\n`);
  for (const riga of righe) console.log(riga);
  console.log('');

  return { albero, voci };
}

// Riprende una sessione da un punto scelto, forkando in un ramo nuovo.
// Il ramo di partenza non viene toccato: i .jsonl sono append-only.
// scheda: scheda di sessione
// albero: risultato di leggiTranscript della sessione
// voce: nodo prompt scelto (null = riprendi la punta del ramo attivo)
async function riprendi(scheda, albero, voce) {
  // Un nodo su un ramo abbandonato non e' raggiungibile finche' quel ramo non
  // torna attivo: vedi src/attiva.js.
  if (voce) {
    const attivata = attivaRamoDi(scheda.percorso, albero, voce.uuid);
    if (attivata) {
      console.log(T.comandi.ramoRiattivato(attivata.slice(0, 8)));
    }
  }

  const opzioni = {
    sessionId: scheda.sessionId,
    daUuid: voce?.uuid ?? null,
    fork: Boolean(voce),
    cwd: scheda.cwd,
  };
  console.log(`\n> claude ${argomentiRipresa(opzioni).join(' ')}`);
  console.log(`  (in ${opzioni.cwd})\n`);
  const codice = await lanciaClaude(opzioni);
  process.exit(codice ?? 0);
}

// Chiede un numero all'utente entro un intervallo.
// domanda: testo del prompt
// massimo: valore massimo accettato
// ritorna: indice 0-based, oppure null se l'utente annulla
async function chiediNumero(domanda, massimo) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const risposta = (await rl.question(domanda)).trim();
    if (!risposta) return null;
    const n = Number.parseInt(risposta, 10);
    if (!Number.isInteger(n) || n < 1 || n > massimo) {
      console.log(T.comandi.sceltaNonValida);
      return null;
    }
    return n - 1;
  } finally {
    rl.close();
  }
}

// Il comando `cb prune`: toglie i tre accumuli che non scadono da soli.
// Senza --esegui non tocca niente, dice solo cosa toglierebbe: cancellare per
// difetto e' il tipo di scelta che si rimpiange una volta sola.
// resto: argomenti dopo "prune"
async function prune(resto) {
  const { pianoPulizia, applicaPiano, dimensione, GIORNI_PREDEFINITI } = await import(
    '../src/pulizia.js'
  );
  const { radiceGit } = await import('../src/commit.js');

  const posizione = resto.indexOf('--giorni');
  const giorni = posizione >= 0 ? Number(resto[posizione + 1]) : GIORNI_PREDEFINITI;
  if (!Number.isFinite(giorni) || giorni <= 0) {
    console.log(T.pulizia.giorniNonValidi);
    process.exitCode = 1;
    return;
  }

  // I ref stanno dentro un repo: si guardano quelli del repo in cui siamo.
  const radiceRepo = radiceGit(process.cwd());
  const piano = await pianoPulizia({ giorni, radiceRepo });
  const esegui = resto.includes('--esegui');
  const niente =
    piano.sessioni.length === 0 && piano.copie.blob.length === 0 && piano.ref.length === 0;

  console.log(esegui ? T.pulizia.fatto(giorni) : T.pulizia.anteprima(giorni));
  if (niente) {
    console.log(`  ${T.pulizia.nienteDaTogliere}`);
    if (!radiceRepo) console.log(`  ${T.pulizia.fuoriRepo}`);
    return;
  }

  const byteSessioni = piano.sessioni.reduce((somma, s) => somma + s.byte, 0);
  const fatto = esegui ? applicaPiano(piano, { radiceRepo }) : null;
  const riga = (etichetta, quanti, fatti) =>
    console.log(`  ${etichetta.padEnd(24)}${quanti}${fatto ? `   → ${T.pulizia.tolti(fatti)}` : ''}`);

  if (piano.sessioni.length) {
    riga(T.pulizia.sessioni, T.pulizia.quantiFile(piano.sessioni.length, dimensione(byteSessioni)), fatto?.sessioni);
  }
  if (piano.copie.blob.length) {
    riga(T.pulizia.copie, T.pulizia.quantiFile(piano.copie.blob.length, dimensione(piano.copie.byte)), fatto?.copie);
  }
  if (piano.ref.length) {
    riga(T.pulizia.ref, T.pulizia.quantiRef(piano.ref.length), fatto?.ref);
    console.log(`  ${T.pulizia.dopoRef}`);
  }
  if (!radiceRepo) console.log(`  ${T.pulizia.fuoriRepo}`);
  if (!esegui) console.log(T.pulizia.comeProcedere);
}

// Il comando `cb squadra`: com'e' installata la squadra, e l'interruttore.
//
// Senza argomenti **dice la verita' e basta**, ed e' il posto dove si va a
// guardare quando le istanze non si vedono: e' successo davvero, e la risposta era che
// gli hook non c'erano — l'impostazione accesa da sola non fa niente, perche' gli
// hook sono il motore.
//
// `--accendi` e `--spegni` fanno tutto: impostazione **e** hook, che e' l'unico
// modo perche' non possano piu' andare fuori sincrono.
// resto: argomenti dopo "squadra"
async function squadra(resto) {
  const { allinea, statoGanci, percorsoHook, percorsoSettings } = await import(
    '../src/installa.js'
  );
  const { aggiornaImpostazioni, impostazioneAccesa } = await import('../src/impostazioni.js');

  const accendi = resto.includes('--accendi');
  const spegni = resto.includes('--spegni');

  if (accendi || spegni) {
    aggiornaImpostazioni({ squadra: accendi });
    const esito = allinea(accendi);
    if (!esito.fatto) {
      console.log(
        esito.motivo === 'rotto'
          ? T.comandi.settingsRotto(percorsoSettings())
          : T.comandi.settingsNonScritto(percorsoSettings()),
      );
      process.exitCode = 1;
      return;
    }
    if (esito.copia) console.log(T.comandi.copiaFatta(esito.copia));
    console.log(accendi ? T.comandi.squadraAccesa : T.comandi.squadraSpenta);
    return;
  }

  // Il quadro: l'interruttore, gli hook, e il percorso — che e' la cosa che si
  // rompe da sola aggiornando cb, e che nessuno andrebbe a controllare.
  const stato = statoGanci();
  console.log(`${T.comandi.squadraInterruttore}: ${impostazioneAccesa('squadra') ? T.configura.acceso : T.configura.spento}`);
  console.log(
    `${T.comandi.squadraGanci}: ${
      stato.completi ? T.comandi.ganciCompleti : T.comandi.ganciMancanti(stato.installati.length)
    }`,
  );
  if (stato.rotto) console.log(T.comandi.settingsRotto(percorsoSettings()));
  else if (stato.installati.length > 0 && !stato.percorsoGiusto) {
    console.log(T.comandi.ganciAltrove(percorsoHook()));
  }
  if (!impostazioneAccesa('squadra') || !stato.completi) console.log(T.comandi.squadraComeAccendere);
}

// Il comando `cb lavori`: chi ha in mano quali file in questa cartella.
//
// `--libera <file>` e' **la via d'uscita**, e non e' un lusso: una presa rimasta
// appesa in un modo che la scadenza non copre, senza un modo di togliersela in
// dieci secondi, diventa «disinstallo l'hook». Il primo blocco spurio si porta
// via la fiducia in tutta la funzione.
// resto: argomenti dopo "lavori"
async function lavori(resto) {
  const { stato, libera } = await import('../src/lavori.js');
  const cartella = process.cwd();

  const indiceLibera = resto.indexOf('--libera');
  if (indiceLibera >= 0) {
    const file = resto[indiceLibera + 1];
    if (!file) {
      console.log(T.comandi.liberaSenzaFile);
      process.exitCode = 1;
      return;
    }
    console.log(libera(cartella, file) ? T.comandi.liberato(file) : T.comandi.nonEraPreso(file));
    return;
  }

  const { istanze } = stato(cartella);
  if (istanze.length === 0) {
    console.log(T.comandi.nessunaIstanza);
    return;
  }
  for (const istanza of istanze) {
    const file = istanza.file.length > 0 ? istanza.file.join(', ') : T.comandi.nienteInMano;
    console.log(`  ${istanza.nome}  ${istanza.sessione.slice(0, 8)}  ${file}`);
  }
}

async function main() {
  // **Se la squadra e' accesa nelle impostazioni, i suoi hook devono esserci.**
  //
  // Si riallinea a ogni avvio di cb perche' l'interruttore non basta a garantirlo
  // una volta per sempre: prima l'installazione scattava solo al salvataggio della
  // schermata, quindi chi aveva acceso la squadra **prima** che l'installatore
  // esistesse — o a mano nel file — restava con l'impostazione accesa e gli hook
  // assenti. Una funzione che sembra accesa e non fa niente, senza un errore e
  // senza un segno: la si scopre da due istanze che non si vedono. E' successo davvero.
  //
  // Copre anche l'aggiornamento di cb, che lascia hook con il percorso vecchio.
  //
  // Una lettura di `settings.json`, e scrive solo se serve. Non lancia mai, e non
  // dice niente: se qualcosa non va lo racconta `cb squadra`.
  (await import('../src/installa.js')).allineaAllAvvio();

  // Tutto quello che segue "--" e' destinato a Claude, non a cb. Serve per
  // inoltrare argomenti che collidono con i comandi di cb (o che sono prompt).
  const tutti = process.argv.slice(2);
  const separatore = tutti.indexOf('--');
  const argomentiClaude = separatore >= 0 ? tutti.slice(separatore + 1) : [];
  const [comando, ...resto] = separatore >= 0 ? tutti.slice(0, separatore) : tutti;

  if (comando === '--aiuto' || comando === '-h' || comando === '--help') {
    console.log(AIUTO);
    return;
  }

  if (comando === '--version' || comando === '-v') {
    console.log(VERSIONE);
    return;
  }

  // La schermata delle impostazioni, richiesta a mano. Serve un terminale: senza,
  // non c'e' niente da mostrare e niente da premere.
  if (comando === '--impostazioni') {
    if (!process.stdin.isTTY) {
      console.error(`cb: ${T.wrapper.serveTerminale}`);
      process.exitCode = 1;
      return;
    }
    const { configura } = await import('../src/configura.js');
    await configura();
    return;
  }

  // Modalita' predefinita: Claude avvolto, con l'albero a portata di tasto.
  // --tasto e --tasti sono opzioni combinabili, non comandi alternativi.
  const argomenti = [comando, ...resto].filter(Boolean);
  const modiWrapper = ['--tasti', '--tasto', '--senza-file', '--scegli', '--profilo'];
  if (argomenti.length === 0 || modiWrapper.includes(argomenti[0])) {
    // Profilo di variabili d'ambiente con cui lanciare Claude. Si risolve prima
    // di tutto il resto: un nome che non esiste va detto subito, perche'
    // proseguire con l'ambiente di sempre farebbe credere che il gateway sia in
    // uso quando non lo e'.
    const posizioneProfilo = argomenti.indexOf('--profilo');
    const nomeProfilo =
      posizioneProfilo >= 0 && !(argomenti[posizioneProfilo + 1] ?? '--').startsWith('--')
        ? argomenti[posizioneProfilo + 1]
        : null;
    let ambienteProfilo = null;
    if (nomeProfilo) {
      const { leggiProfili, ambienteConProfilo } = await import('../src/profili.js');
      const noti = leggiProfili();
      if (!noti.has(nomeProfilo)) {
        console.error(T.wrapper.profiloSconosciuto(nomeProfilo, [...noti.keys()].join(', ')));
        process.exit(1);
      }
      ambienteProfilo = ambienteConProfilo(process.env, noti.get(nomeProfilo));
    }

    // Uso non interattivo: niente pseudo-terminale, cb si fa da parte. Il profilo
    // invece va applicato lo stesso: cb si fa da parte sull'interfaccia, non
    // sulla scelta del provider.
    const stampa = argomentiClaude.some((a) => a === '-p' || a === '--print');
    if (stampa || !process.stdin.isTTY) {
      const codice = await lanciaClaudeDiretto(argomentiClaude, process.cwd(), ambienteProfilo);
      process.exit(codice ?? 0);
    }

    // Primo avvio: le tre domande che hanno senso solo all'inizio. Sta dopo il
    // ramo non interattivo apposta — con -p o senza terminale non c'e' niente da
    // mostrare, e chiedere bloccherebbe uno script.
    let predefinita = SCORCIATOIA_PREDEFINITA;
    if (!impostazioniPresenti()) {
      const { configura } = await import('../src/configura.js');
      const scelte = await configura();
      predefinita = scelte.scorciatoia;

      // La lingua era gia' stata risolta all'import, e vista.js ne ha catturato
      // legenda e voci del menu: cambiarla adesso lascerebbe la prima sessione
      // mezza in una lingua e mezza nell'altra. Rilanciarsi e' l'unico modo di
      // essere coerenti da subito, e succede una volta sola nella vita.
      if (scelte.lingua !== LINGUA) {
        const esito = spawnSync(process.execPath, [process.argv[1], ...process.argv.slice(2)], {
          stdio: 'inherit',
        });
        process.exit(esito.status ?? 0);
      }
    }

    // Dentro il try ci stanno anche gli import dinamici, non solo l'avvio: il
    // wrapper importa node-pty in cima, e su una macchina dove il modulo nativo
    // non e' compilato e' proprio l'import a lanciare. Fuori di qui quell'errore
    // usciva con 1, e chi ci ha lanciato non ripiegava su Claude — cioe' il
    // ripiego mancava esattamente nel caso per cui esiste.
    try {
      const { Wrapper, chiedeRipresa, senzaRipresa } = await import('../src/wrapper.js');

      // Selettore della cartella: prima si sceglie dove lavorare, poi parte Claude.
      // Il modo (avvio normale o ripresa) si decide li' dentro col tasto "r", e il
      // -r della riga di comando e' solo il modo di partenza.
      let cartella = process.cwd();
      let perClaude = argomentiClaude;
      let ripartenza = null;
      // Il profilo puo' arrivare dalla riga di comando o essere scelto nel
      // navigatore delle cartelle, che e' il momento in cui si decide dove e con
      // cosa lavorare.
      let profilo = nomeProfilo;
      if (argomenti.includes('--scegli')) {
        const { selezionaCartella, annotaCartellaScelta } = await import('../src/cartelle.js');
        const iniziale = chiedeRipresa(argomentiClaude);
        let scelta = null;
        let conversazione = null;

        // Il ciclo e' il "torna indietro": Esc nell'elenco delle conversazioni
        // riporta al navigatore delle cartelle invece di uscire da cb. Esc nel
        // navigatore, che e' il primo passo, esce davvero: non c'e' un passo
        // precedente a cui tornare.
        while (!conversazione) {
          scelta = await selezionaCartella({ cwd: cartella, ripresa: iniziale, profilo });
          // Qui davanti a cb non c'e' ancora niente: Canc ed Esc escono tutt'e
          // due, e Canc non ha una scorciatoia in piu' da offrire. Va comunque
          // riconosciuto, o il valore 'esci' finirebbe letto come una scelta.
          if (!scelta || scelta === 'esci') return;
          cartella = scelta.percorso;
          profilo = scelta.profilo;

          if (!scelta.ripresa) break;

          // La ripresa la gestisce cb con il suo selettore, che raggruppa i rami
          // di una conversazione in un albero solo: il -r dell'utente aprirebbe
          // quello nativo, dove ogni fork e' una conversazione a se'.
          const { selezionaConversazione } = await import('../src/conversazioni.js');
          conversazione = await selezionaConversazione({
            cartella,
            ripristinaCodice: !argomenti.includes('--senza-file'),
          });
          // Canc dall'elenco non risale al navigatore come Esc: esce da cb.
          if (conversazione === 'esci') return;
        }

        annotaCartellaScelta(cartella);

        if (conversazione) {
          // Cartella senza conversazioni: si parte da zero, non si riprende nulla.
          ripartenza = conversazione.nuova ? null : conversazione;
          perClaude = senzaRipresa(argomentiClaude);
        } else if (iniziale) {
          perClaude = senzaRipresa(argomentiClaude);
        }
      }

      const diagnostica = argomenti.includes('--tasti');
      const posizioneTasto = argomenti.indexOf('--tasto');
      const scorciatoia =
        posizioneTasto >= 0
          ? argomenti
              .slice(posizioneTasto + 1)
              .filter((a) => !a.startsWith('--'))
              .join(' ')
          : predefinita;

      // Pulizia dei tre accumuli, in silenzio e al massimo una volta al giorno.
      // Non si attende apposta: legge tutti i transcript di tutti i progetti, e
      // Claude non deve aspettarla per partire. Gira accanto alla sessione, e
      // tocca solo roba di due mesi fa — cioe' niente di quello che la sessione
      // che sta nascendo andra' a leggere.
      import('../src/pulizia.js')
        .then(({ puliziaAutomatica }) => puliziaAutomatica({ cartella }))
        .catch(() => {});

      // Va atteso: avvia() e' asincrona (puo' passare dal ripristino di un ramo),
      // e senza await il suo errore non arriverebbe a questo catch.
      await new Wrapper({
        cwd: cartella,
        argomentiExtra: perClaude,
        scorciatoia: scorciatoia || predefinita,
        // Con `--tasto` la scorciatoia resta quella per tutta la sessione: e' una
        // scelta fatta per questo avvio, e il flag vince sul file di proposito.
        // Senza, viene dalle impostazioni e le segue anche mentre la sessione
        // gira (vedi `rileggiScorciatoia`).
        scorciatoiaDaFlag: posizioneTasto >= 0,
        ripristinaCodice: !argomenti.includes('--senza-file'),
        diagnostica,
        profilo,
      }).avvia({ ripartenza });
    } catch (errore) {
      // Codice dedicato: dice a chi ci ha lanciato che cb non e' partito, e che
      // puo' ripiegare su Claude diretto. Un'uscita normale di Claude non lo usa.
      console.error(`cb: ${errore?.message ?? errore}`);
      process.exit(USCITA_AVVIO_FALLITO);
    }
    return;
  }

  // La pulizia sta prima della scansione: non guarda le sessioni una per una, e
  // "nessuna sessione" non e' una risposta sensata a un prune.
  if (comando === 'prune') {
    await prune(resto);
    return;
  }

  // `cb lavori` — chi ha in mano cosa, e la via d'uscita per liberare un file.
  if (comando === 'lavori') {
    await lavori(resto);
    return;
  }

  // `cb squadra` — com'e' installata la squadra, e come si accende o si spegne.
  if (comando === 'squadra') {
    await squadra(resto);
    return;
  }

  // Il comando si valida prima di scansionare: una scansione a vuoto rispondeva
  // "nessuna sessione" a un comando scritto male, e usciva 0.
  if (!['ls', 'tree', 'open', 'pick'].includes(comando)) {
    console.log(T.comandi.comandoSconosciuto(comando));
    console.log(AIUTO);
    process.exitCode = 1;
    return;
  }

  const schede = await scansiona();
  if (schede.length === 0) {
    console.log(T.comandi.nessunaSessione);
    return;
  }

  if (comando === 'ls') {
    const filtro = resto.join(' ').toLowerCase();
    const filtrate = filtro
      ? schede.filter((s) =>
          `${s.progetto} ${s.titolo ?? ''} ${s.primoPrompt}`.toLowerCase().includes(filtro),
        )
      : schede;
    stampaElenco(filtrate);
    console.log(`\n${T.comandi.quanteSessioni(filtrate.length)}`);
    return;
  }

  if (comando === 'tree' || comando === 'open') {
    const scheda = risolviSessione(resto[0] ?? '', schede);
    if (!scheda) {
      console.log(T.comandi.sessioneNonTrovata(resto[0]));
      process.exitCode = 1;
      return;
    }
    const { albero, voci } = await mostraAlbero(scheda);

    if (comando === 'tree') return;

    const indicato = resto[1] ? Number.parseInt(resto[1], 10) - 1 : null;
    const scelto =
      indicato !== null && indicato >= 0 && indicato < voci.length ? voci[indicato] : null;
    if (indicato !== null && !scelto) {
      console.log(T.comandi.ramoNonValido(resto[1], voci.length));
      process.exitCode = 1;
      return;
    }
    await riprendi(scheda, albero, scelto);
    return;
  }

  // Catalogo interattivo da fuori: sessione, poi ramo.
  stampaElenco(schede.slice(0, 30));
  const iSessione = await chiediNumero(
    T.comandi.chiediSessione(Math.min(30, schede.length)),
    30,
  );
  if (iSessione === null) return;

  const scheda = schede[iSessione];
  const { albero, voci } = await mostraAlbero(scheda);

  const iVoce = await chiediNumero(T.comandi.chiediPunto(voci.length), voci.length);
  await riprendi(scheda, albero, iVoce === null ? null : voci[iVoce]);
}

// Rete di sicurezza: qualunque sia la strada dell'uscita, i modi di input del
// terminale tornano spenti. `Wrapper.chiudi` lo fa gia', ma non tutte le uscite
// ci passano — i `process.exit` sparsi qui, un'eccezione non catturata — e
// bastava una di quelle per lasciare la shell che stampa caratteri a caso a ogni
// tasto. Solo su TTY: verso una pipe le sequenze sporcherebbero l'output.
//
// L'import e' statico e non dinamico apposta: `tasti.js` non tira dentro
// node-pty, quindi la rete c'e' anche sulle macchine dove il modulo nativo non
// compila — cioe' proprio dove cb esce male.
process.on('exit', () => {
  if (process.stdout.isTTY) process.stdout.write(SPEGNI_MODI_INPUT);
});

main().catch((errore) => {
  console.error(`cb: ${errore?.message ?? errore}`);
  process.exit(1);
});
