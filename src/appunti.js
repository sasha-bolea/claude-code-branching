// Copiare un testo negli appunti del sistema.
//
// Non esiste una via portabile, e cb non aggiunge dipendenze per una riga: ogni
// sistema ha il suo comando, e si passa da quello. Il testo va sempre sullo
// **stdin** del comando e mai sulla riga di comando — un prompt contiene
// virgolette, a capo, dollari e tutto il resto, e infilarlo in una riga di shell
// vorrebbe dire trovare il modo giusto di proteggerlo su tre sistemi diversi.
//
// Su Windows si passa da PowerShell e **non** da `clip.exe`: quello legge lo
// stdin con la codepage della console, e un prompt con gli accenti arriva negli
// appunti storpiato (verificato). `Set-Clipboard` no.
//
// Un comando che non c'e' — `xclip` non installato, che su Linux e' il caso
// normale — non e' un errore: si torna `false`, e chi ha premuto il tasto legge
// che la copia non e' riuscita invece di credere di avere il testo in mano.

import { spawn } from 'node:child_process';

// Comando e argomenti per questo sistema.
// ritorna: [comando, argomenti]
function comandoAppunti() {
  // `.exe` esplicito: e' un eseguibile vero e lo si nomina per intero, come per
  // `claude.exe` in src/eseguibile.js.
  if (process.platform === 'win32') {
    return ['powershell.exe', ['-NoProfile', '-Command', '$input | Set-Clipboard']];
  }
  if (process.platform === 'darwin') return ['pbcopy', []];
  return ['xclip', ['-selection', 'clipboard']];
}

// Copia un testo negli appunti.
// testo: quello da copiare; vuoto o assente non fa niente
// ritorna: Promise<boolean> — true se il comando e' uscito 0
export function copiaNegliAppunti(testo) {
  if (!testo) return Promise.resolve(false);
  const [comando, argomenti] = comandoAppunti();

  return new Promise((risolvi) => {
    let processo;
    try {
      processo = spawn(comando, argomenti, { stdio: ['pipe', 'ignore', 'ignore'] });
    } catch {
      return risolvi(false);
    }
    let finito = false;
    const chiudi = (esito) => {
      if (finito) return;
      finito = true;
      risolvi(esito);
    };
    // Un comando che non esiste arriva qui, non al `catch`: spawn e' asincrono.
    processo.on('error', () => chiudi(false));
    processo.on('close', (codice) => chiudi(codice === 0));
    // Se il comando muore prima di leggere, la scrittura dà EPIPE: e' gia'
    // raccontata da `close`, e lasciarla salire ucciderebbe cb per una copia.
    processo.stdin.on('error', () => {});
    processo.stdin.end(testo, 'utf8');
  });
}
