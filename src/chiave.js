// La chiave con cui cb archivia le cose di una cartella di lavoro.
//
// Sta in un modulo suo, e piccolo, per un motivo misurato: la usa l'hook della
// squadra, che gira a ogni chiamata di strumento, e ogni import che si porta
// dietro lo paga migliaia di volte al giorno. Vivendo in `percorsi.js` si
// trascinava `node:readline` e tutto il resto di quel file — cronometrato, ~60 ms
// per chiamata, per una funzione che ha bisogno di tre moduli di sistema.
//
// Duplicarla nell'hook, invece di estrarla, sarebbe stato il modo peggiore: due
// implementazioni della chiave vogliono dire due archivi separati per la stessa
// cartella, cioe' istanze che non si vedono. E' esattamente il bug che questa
// funzione esiste per non avere.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// La chiave di una cartella di lavoro, **quando sbagliarla fa danno**: il
// registro delle prese della squadra.
//
// `slugProgetto` non va bene per questo, e non e' un difetto suo — replica la
// regola di Claude, che serve a trovare i transcript. Ma appiattendo ogni
// carattere su un trattino **collide in tutt'e due le direzioni**, misurato:
//
//   C:\lavoro\mio-progetto  ->  C--lavoro-mio-progetto
//   C:\lavoro-mio\progetto  ->  C--lavoro-mio-progetto   stessa chiave, altro progetto
//   c:\lavoro\mio\progetto  ->  c--lavoro-mio-progetto   stessa cartella, altra chiave
//
// La prima fa negare le scritture fra progetti che non c'entrano niente. La seconda e' peggio perche' e' silenziosa: due istanze nella
// stessa cartella, scritta una volta con la lettera di unita' maiuscola e una
// minuscola, finiscono in **due registri separati** e la squadra non fa niente —
// senza un errore, senza un segno.
//
// Quindi: si risolve il percorso vero (`realpathSync.native`, che scioglie i
// collegamenti e rimette il nome com'e' sul disco), su Windows si ignorano le
// maiuscole, e in coda si mette un pezzo di impronta del percorso completo. Il
// nome leggibile davanti serve solo a riconoscere la cartella guardando
// l'archivio; a distinguere e' l'impronta.
// cartella: percorso assoluto della cartella di lavoro
// ritorna: chiave utilizzabile come nome di cartella
export function chiaveCartella(cartella) {
  let vero = path.resolve(cartella);
  try {
    vero = fs.realpathSync.native(vero);
  } catch {
    // La cartella puo' non esistere piu': il percorso risolto basta lo stesso, e
    // due istanze che la nominano uguale continuano a incontrarsi.
  }
  const confrontabile = process.platform === 'win32' ? vero.toLowerCase() : vero;
  const impronta = createHash('sha1').update(confrontabile).digest('hex').slice(0, 10);
  const nome = path.basename(confrontabile).replace(/[^a-zA-Z0-9]/g, '-') || 'radice';
  return `${nome}-${impronta}`;
}
