// dict.cc lookup — fetch a German↔Swedish result page and extract the German
// base word plus the Swedish inflected forms.
//
//   lookup('hus') -> { de: 'Haus',  pos: 'NOUN', svForms: 'ett hus | huset | hus | husen' }
//   lookup('gå')  -> { de: 'gehen', pos: 'VERB', svForms: 'att gå | går | gick | gått' }
//   lookup('och') -> { de: 'und',   pos: null,   svForms: null }   // no inflection table
//
// Returns null only when the page can't be fetched. dict.cc has no API, so this
// parses the public result page at https://desv.dict.cc/?s=<word>.

const https = require('https');

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': USER_AGENT } }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// Reduce a form to its bare lemma for matching: drop a leading Swedish article /
// infinitive marker and any "[...]" disambiguation note (e.g. "en man [om person]").
function lemma(form) {
  return form
    .replace(/^(att|en|ett)\s+/i, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim();
}

// Parse a `var xArr = new Array("a","b",...);` literal into an array of strings.
function parseArr(html, name) {
  const m = html.match(new RegExp('var\\s+' + name + '\\s*=\\s*new Array\\(([\\s\\S]*?)\\);'));
  if (!m) return [];
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let mm;
  while ((mm = re.exec(m[1])) !== null) {
    out.push(decodeEntities(mm[1].replace(/\\"/g, '"')));
  }
  return out;
}

function parse(html, svWord) {
  const target = svWord.toLowerCase();

  // German base word: paired translation arrays c1Arr (sv) ↔ c2Arr (de).
  let de = null;
  const c1 = parseArr(html, 'c1Arr');
  const c2 = parseArr(html, 'c2Arr');
  for (let k = 1; k < c1.length; k++) {
    if (lemma(c1[k]).toLowerCase() === target) {
      de = stripTags(c2[k] || '') || null;
      break;
    }
  }

  // Inflection table: <b ...>POS</b> ... <td width="95%"> form | form | ... </td>
  let svForms = null;
  let pos = null;
  const re =
    /<b style="color:#333;cursor:help">(\w+)<\/b>[\s\S]*?<td width="95%"[^>]*>([\s\S]*?)<\/td>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const blockPos = m[1];
    const forms = stripTags(m[2]);
    if (!forms.includes('|')) continue;
    const base = lemma(forms.split('|')[0]).toLowerCase();
    if (base === target) {
      svForms = forms;
      pos = blockPos;
      break; // first exact-lemma match wins
    }
  }

  return { de, pos, svForms };
}

async function lookup(svWord) {
  const url = `https://desv.dict.cc/?s=${encodeURIComponent(svWord)}`;
  let html;
  try {
    html = await get(url);
  } catch {
    return null;
  }
  return parse(html, svWord);
}

module.exports = { lookup, parse };

// CLI: `node lib/dictcc.js hus`
if (require.main === module) {
  const word = process.argv[2];
  if (!word) {
    console.error('Usage: node lib/dictcc.js <swedish-word>');
    process.exit(1);
  }
  lookup(word).then((r) => console.log(JSON.stringify(r, null, 2)));
}
