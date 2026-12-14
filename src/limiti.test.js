// I limiti d'uso, letti dal file che scrive la statusline.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-limiti-'));
process.env.CB_LIMITI = path.join(cartella, 'limiti.json');

const { leggiLimiti, istanteScrittura, limiteEsaurito } = await import('./limiti.js');

// Scrive il file come lo scriverebbe la statusline.
function scrivi(dati) {
  fs.writeFileSync(process.env.CB_LIMITI, JSON.stringify(dati), 'utf8');
}

// Senza il file non si sa niente, e non sapere niente vuol dire non cambiare
// niente: la coda va avanti come se la statusline non fosse mai stata agganciata.
function testSenzaFileNonSiSaNiente() {
  fs.rmSync(process.env.CB_LIMITI, { force: true });
  assert.equal(leggiLimiti(), null, 'niente file, niente limiti');
  assert.equal(istanteScrittura(null), null);
  assert.equal(limiteEsaurito(null), false, 'e nessuna sospensione');

  // Un file illeggibile vale come assente.
  fs.writeFileSync(process.env.CB_LIMITI, '{ meta', 'utf8');
  assert.equal(leggiLimiti(), null, 'un json monco vale come assente');
}

// Cento e non «quasi cento»: la coda si ferma quando i token **sono** finiti.
// Una percentuale che manca non e' uno zero — la statusline la omette finche' non
// arriva la prima risposta dell'API, e li' non si sa niente.
function testLaSospensioneScattaAiTokenFiniti() {
  scrivi({ cinqueOre: { usato: 99 } });
  assert.equal(limiteEsaurito(leggiLimiti()), false, 'a 99 la coda va avanti');

  scrivi({ cinqueOre: { usato: 100 } });
  assert.equal(limiteEsaurito(leggiLimiti()), true, 'a 100 si sospende');

  scrivi({ cinqueOre: {} });
  assert.equal(limiteEsaurito(leggiLimiti()), false, 'una percentuale assente non e uno zero');
}

// Il campo dice **di chi** sono i limiti: dopo un cambio account quelli scritti
// prima valgono come non saputi. Il CLI da' i secondi, ma campi affini girano in
// millisecondi: si riconosce dalla grandezza invece di fidarsi.
function testSecondiEMillisecondi() {
  scrivi({ scrittoIl: 1_700_000_600 }); // secondi
  assert.equal(istanteScrittura(leggiLimiti()), 1_700_000_600_000, 'i secondi diventano ms');

  scrivi({ scrittoIl: 1_700_000_600_000 }); // gia' millisecondi
  assert.equal(istanteScrittura(leggiLimiti()), 1_700_000_600_000, 'i ms restano tali');

  scrivi({ scrittoIl: 'ieri' });
  assert.equal(istanteScrittura(leggiLimiti()), null, 'un valore che non e un numero non si sa');
}

const prove = [
  testSenzaFileNonSiSaNiente,
  testLaSospensioneScattaAiTokenFiniti,
  testSecondiEMillisecondi,
];

for (const prova of prove) {
  prova();
  console.log(`ok  ${prova.name}`);
}

fs.rmSync(cartella, { recursive: true, force: true });
console.log(`\n${prove.length} prove superate`);
