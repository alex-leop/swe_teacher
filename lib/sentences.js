// Tatoeba example-sentence lookup. Reads the prebuilt sentences.json map
// ({ "<sv word>": "<short swedish sentence>" }) once into memory and returns a
// sentence for a given word, or null. Build the map with:
//
//   node scripts/build-sentences.js
//
// Sentences are human-written (Tatoeba, CC-BY) so grammar is natural/correct.

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'sentences.json');

let map = {};
try {
  map = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  console.warn('sentences.json not found — run `npm run build-sentences`.');
}

function lemma(form) {
  return form
    .replace(/^(att|en|ett)\s+/i, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim()
    .toLowerCase();
}

// Look up an example for a word object ({ sv, svForms }). Tries the exact base
// form first, then its bare lemma. Returns the sentence string or null.
function findExample(word) {
  return map[word.sv] || map[lemma(word.sv)] || null;
}

module.exports = { findExample };

// CLI: `node lib/sentences.js hund`
if (require.main === module) {
  const sv = process.argv[2];
  if (!sv) {
    console.error('Usage: node lib/sentences.js <swedish-word>');
    process.exit(1);
  }
  console.log(findExample({ sv }));
}
