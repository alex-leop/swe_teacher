// One-time script to build words.json (20,000 Swedish words with German translations)
// Run: node scripts/build-wordlist.js
// Takes ~2 hours due to rate limiting. Resumes from where it left off if interrupted.

const https = require('https');
const fs = require('fs');
const path = require('path');

const WORD_COUNT = 20000;
const OUTPUT_FILE = path.join(__dirname, '..', 'words.json');
const PARTIAL_FILE = path.join(__dirname, '..', 'words_partial.json');
const DELAY_MS = 350; // ~3 req/s

const FREQ_LIST_URL =
  'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/sv/sv_50k.txt';

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(data));
      res.on('error', reject);
    }).on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function translate(word) {
  const encoded = encodeURIComponent(word);
  const url = `https://api.mymemory.translated.net/get?q=${encoded}&langpair=sv|de`;
  try {
    const raw = await get(url);
    const json = JSON.parse(raw);
    if (json.responseStatus === 200) {
      return json.responseData.translatedText || null;
    }
    return null;
  } catch {
    return null;
  }
}

async function main() {
  console.log('Fetching Swedish frequency list...');
  const raw = await get(FREQ_LIST_URL);
  const lines = raw.trim().split('\n').slice(0, WORD_COUNT);
  const svWords = lines.map((l) => l.split(' ')[0].toLowerCase()).filter(Boolean);

  // Resume from partial file if it exists
  let existing = {};
  if (fs.existsSync(PARTIAL_FILE)) {
    const partial = JSON.parse(fs.readFileSync(PARTIAL_FILE, 'utf8'));
    for (const entry of partial) existing[entry.sv] = entry.de;
    console.log(`Resuming — ${Object.keys(existing).length} words already translated.`);
  }

  const results = [];
  let translated = 0;
  let skipped = 0;

  for (let i = 0; i < svWords.length; i++) {
    const sv = svWords[i];
    if (existing[sv]) {
      results.push({ id: i, sv, de: existing[sv], rank: i + 1 });
      skipped++;
      continue;
    }

    const de = await translate(sv);
    if (de) {
      results.push({ id: i, sv, de, rank: i + 1 });
      translated++;
    } else {
      results.push({ id: i, sv, de: sv, rank: i + 1 }); // fallback: use sv as placeholder
      translated++;
    }

    if ((i + 1) % 100 === 0) {
      fs.writeFileSync(PARTIAL_FILE, JSON.stringify(results, null, 2));
      const pct = (((i + 1) / svWords.length) * 100).toFixed(1);
      console.log(`  ${i + 1}/${svWords.length} (${pct}%) — translated: ${translated}, skipped: ${skipped}`);
    }

    await sleep(DELAY_MS);
  }

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(results, null, 2));
  if (fs.existsSync(PARTIAL_FILE)) fs.unlinkSync(PARTIAL_FILE);
  console.log(`Done! Wrote ${results.length} words to words.json`);
}

main().catch((e) => {
  console.error('Error:', e);
  process.exit(1);
});
