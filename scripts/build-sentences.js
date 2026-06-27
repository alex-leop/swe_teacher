// One-time script to build sentences.json — a compact { "<sv word>": "<short
// swedish example sentence>" } map drawn from the free, human-written Tatoeba
// corpus (CC-BY). Only words present in words.json are kept, so the output stays
// small. Run: node scripts/build-sentences.js  (re-run to refresh.)
//
// A2 level is approximated by preferring the SHORTEST sentence that contains a
// word — short tends to mean simple. Some rarer words have no Tatoeba sentence
// and are simply left out (the app shows no example for them).

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WORDS_FILE = path.join(ROOT, 'words.json');
const OUTPUT_FILE = path.join(ROOT, 'sentences.json');
const TSV_FILE = path.join(ROOT, 'swe_sentences.tsv'); // gitignored cache

const DUMP_URL =
  'https://downloads.tatoeba.org/exports/per_language/swe/swe_sentences.tsv.bz2';

// A2-ish window: short enough to be simple, long enough to be a real sentence.
const MIN_WORDS = 3;
const MAX_WORDS = 9;
const MAX_CHARS = 55;

// Reduce a Swedish form to its bare lemma for matching: drop a leading article /
// infinitive marker and any "[...]" note. Same idea as lib/dictcc.js.
function lemma(form) {
  return form
    .replace(/^(att|en|ett)\s+/i, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim()
    .toLowerCase();
}

// Tokenize a Swedish sentence into lowercase word tokens.
function tokenize(text) {
  return text.toLowerCase().split(/[^a-zåäöéü]+/).filter(Boolean);
}

function ensureDump() {
  if (fs.existsSync(TSV_FILE)) {
    console.log(`Using cached ${path.basename(TSV_FILE)}`);
    return;
  }
  console.log(`Downloading + decompressing Tatoeba Swedish dump...`);
  try {
    execSync(`curl -fsSL "${DUMP_URL}" | bunzip2 > "${TSV_FILE}"`, {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  } catch (e) {
    console.error('\nAutomatic download failed. Fetch it manually with:\n');
    console.error(`  curl -fsSL "${DUMP_URL}" | bunzip2 > "${TSV_FILE}"\n`);
    throw e;
  }
}

function main() {
  ensureDump();

  const words = JSON.parse(fs.readFileSync(WORDS_FILE, 'utf8'));

  // Pass 1: token -> shortest qualifying sentence across the whole corpus.
  const best = new Map();
  const lines = fs.readFileSync(TSV_FILE, 'utf8').split('\n');
  let scanned = 0;
  for (const line of lines) {
    const tab = line.indexOf('\t', line.indexOf('\t') + 1); // skip id + lang
    if (tab === -1) continue;
    const text = line.slice(tab + 1).trim();
    if (!text || text.length > MAX_CHARS) continue;
    if (/[0-9"»«()]/.test(text)) continue; // skip quotes/parentheticals/numbers
    const tokens = tokenize(text);
    if (tokens.length < MIN_WORDS || tokens.length > MAX_WORDS) continue;
    scanned++;
    for (const tok of new Set(tokens)) {
      const prev = best.get(tok);
      if (!prev || text.length < prev.length) best.set(tok, text);
    }
  }
  console.log(`Indexed ${best.size} distinct words from ${scanned} sentences.`);

  // Pass 2: for each word in words.json, pick a sentence by base form, then by
  // any inflected-form lemma. Keep the shortest hit.
  const out = {};
  let matched = 0;
  for (const w of words) {
    const keys = [lemma(w.sv)];
    if (typeof w.svForms === 'string') {
      for (const f of w.svForms.split('|')) keys.push(lemma(f));
    }
    let pick = null;
    for (const k of keys) {
      const cand = best.get(k);
      if (cand && (!pick || cand.length < pick.length)) pick = cand;
    }
    if (pick) {
      out[w.sv] = pick;
      matched++;
    }
  }

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(out));
  const pct = ((matched / words.length) * 100).toFixed(1);
  console.log(`Done! ${matched}/${words.length} words (${pct}%) got a sentence.`);
  console.log(`Wrote ${path.basename(OUTPUT_FILE)}.`);
}

main();
