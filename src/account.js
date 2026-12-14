// Chi sei per Claude Code adesso: l'account e il team (l'organizzazione).
//
// Serve al prompt automatico del cambio account o team. Cambiando team con
// `/login` **cb non se ne accorgerebbe mai**: il processo non riparte per mano
// sua — resta quello di prima — e cb non legge lo schermo, che e' la regola su
// cui si regge tutto il resto. Il cambio pero' lascia un segno su disco:
// `~/.claude.json` porta `oauthAccount`, e li' dentro l'uuid dell'account e
// quello dell'organizzazione.
//
// Si confrontano gli **uuid** e non la data del file: `.claude.json` lo riscrive
// Claude di continuo, per cose che non c'entrano niente (la cronologia, i flag di
// onboarding). Guardare l'mtime vorrebbe dire mandare un prompt ogni pochi minuti.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Percorso del file di configurazione di Claude Code. CB_CONFIG_CLAUDE lo sposta,
// che serve alle prove: la configurazione vera non si tocca.
// ritorna: percorso del .json
export function percorsoConfigClaude() {
  return process.env.CB_CONFIG_CLAUDE || path.join(os.homedir(), '.claude.json');
}

// Account e team in vigore adesso.
//
// Un file assente, illeggibile o senza `oauthAccount` non e' un errore: vuol dire
// solo che non si sa chi sei — con una chiave API al posto del login, per esempio —
// e allora non c'e' nessun cambio da riconoscere.
// ritorna: { account, organizzazione } | null
export function leggiAccount() {
  try {
    const dati = JSON.parse(fs.readFileSync(percorsoConfigClaude(), 'utf8'));
    const oauth = dati?.oauthAccount;
    if (!oauth) return null;
    return {
      account: oauth.accountUuid ?? null,
      organizzazione: oauth.organizationUuid ?? null,
    };
  } catch {
    return null;
  }
}

// Vero se fra i due si e' cambiato account o team.
//
// Un `null` da una parte sola **non** e' un cambio: il file viene riscritto per
// intero e in mezzo puo' capitare di leggerlo mentre e' monco, o senza il campo.
// Trattarlo come un cambio vorrebbe dire mandare un prompt per una lettura
// sfortunata — e il prompt costa token.
// prima, adesso: valori di leggiAccount()
// ritorna: true se c'e' stato un cambio vero
export function cambiatoAccount(prima, adesso) {
  if (!prima || !adesso) return false;
  return prima.account !== adesso.account || prima.organizzazione !== adesso.organizzazione;
}
