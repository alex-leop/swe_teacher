// Starry Wall — app logic

// Sampling weights for the active review pool (bins 1–5). Lower bins (more
// recently struggled-with) are sampled far more often. Unseen words are NOT in
// this pool — they are introduced separately, count-limited, by frequency rank.
const BIN_WEIGHTS = { 1: 16, 2: 8, 3: 4, 4: 2, 5: 1 };
const MASTERED_WEIGHT = 1;          // mastered words resurface rarely
const MAX_MASTERED_PER_SESSION = 2; // cap mastered resurfacing per session
const REQUEUE_OFFSET = 4;           // positions ahead to re-insert a wrong word
const DEFAULT_NEW_COUNT = 10;

let words = [];       // [{id, sv, de, rank}]
let progress = { bins: {}, mastered: [] };

let session = null;
// session: {
//   direction,
//   set:[wordId,...],          distinct working set (drives progress/total)
//   attempts:{[wordId]:n},     wrong tries so far this session
//   done:Set<wordId>,          answered correctly at least once
//   queue:[wordId,...],        live order; wrong words get re-pushed
//   index, phase:'question'|'answer'
// }

// ── Bootstrap ───────────────────────────────────────────────────────────────

async function init() {
  [words, progress] = await Promise.all([
    fetch('/words.json').then((r) => r.json()),
    fetch('/api/progress').then((r) => r.json()),
  ]);
  renderHome();
}

// ── Progress persistence ────────────────────────────────────────────────────

async function saveProgress() {
  await fetch('/api/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(progress),
  });
}

// ── Bin helpers ──────────────────────────────────────────────────────────────

// Returns the stored bin (0 = manually-added/not-yet-seen, 1–5 = active review),
// or undefined for an unseen word with no progress entry.
function getBin(wordId) {
  return progress.bins[wordId];
}

function isMastered(wordId) {
  return progress.mastered.includes(wordId);
}

function binCounts() {
  // "Neu" (index 0) = unseen words (no bin entry) plus manually-added bin-0 words.
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, mastered: 0 };
  const masteredSet = new Set(progress.mastered);
  for (const w of words) {
    if (masteredSet.has(w.id)) {
      counts.mastered++;
      continue;
    }
    const bin = getBin(w.id); // undefined = unseen
    counts[bin === undefined ? 0 : bin]++;
  }
  return counts;
}

// ── Session builder ───────────────────────────────────────────────────────────

// Draw `n` distinct ids from a list of {id, weight}, weighted, without replacement.
function weightedSample(entries, n) {
  const pool = entries.slice();
  const picked = [];
  while (picked.length < n && pool.length > 0) {
    const totalWeight = pool.reduce((s, e) => s + e.weight, 0);
    let r = Math.random() * totalWeight;
    let i = 0;
    while (i < pool.length - 1 && (r -= pool[i].weight) > 0) i++;
    picked.push(pool[i].id);
    pool.splice(i, 1);
  }
  return picked;
}

// Build a session working set: `newCount` brand-new words (manual bin-0 first,
// then unseen by ascending frequency rank) mixed with weighted review words
// drawn from the active pool (bins 1–5, plus a few mastered for retention).
// Returns a shuffled array of distinct word ids.
function buildSession(total, newCount) {
  const masteredSet = new Set(progress.mastered);

  // New-word candidates: manual (bin 0) first, then unseen sorted by rank.
  const bin0 = [];
  const unseen = [];
  const review = [];
  for (const w of words) {
    if (masteredSet.has(w.id)) continue;
    const bin = getBin(w.id);
    if (bin === 0) bin0.push(w);
    else if (bin === undefined) unseen.push(w);
    else review.push({ id: w.id, weight: BIN_WEIGHTS[bin] ?? 1 });
  }
  unseen.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  const newCandidates = [...bin0, ...unseen].map((w) => w.id);

  // Mastered resurface rarely: a few, at low weight, folded into review draws.
  const masteredEntries = progress.mastered.map((id) => ({ id, weight: MASTERED_WEIGHT }));

  const wantNew = Math.min(newCount, newCandidates.length);
  const wantReview = total - wantNew;

  const newIds = newCandidates.slice(0, wantNew);

  // Draw review words, allotting at most MAX_MASTERED_PER_SESSION to mastered.
  const masteredPick = weightedSample(masteredEntries, Math.min(MAX_MASTERED_PER_SESSION, wantReview));
  const reviewIds = weightedSample(review, wantReview - masteredPick.length);
  let set = [...newIds, ...reviewIds, ...masteredPick];

  // Backfill if a group ran short, so the set reaches `total` where possible.
  if (set.length < total) {
    const chosen = new Set(set);
    const extraNew = newCandidates.filter((id) => !chosen.has(id));
    for (const id of extraNew) {
      if (set.length >= total) break;
      set.push(id);
      chosen.add(id);
    }
    if (set.length < total) {
      const extraReview = weightedSample(
        review.filter((e) => !chosen.has(e.id)),
        total - set.length
      );
      set.push(...extraReview);
    }
  }

  // Shuffle so new and review words interleave (Fisher–Yates).
  for (let i = set.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [set[i], set[j]] = [set[j], set[i]];
  }
  return set;
}

// ── Home view ────────────────────────────────────────────────────────────────

function renderHome() {
  document.getElementById('quiz-view').style.display = 'none';
  document.getElementById('done-overlay').style.display = 'none';
  document.getElementById('home-view').style.display = 'flex';

  const counts = binCounts();
  for (let b = 0; b <= 5; b++) {
    document.getElementById(`bin-count-${b}`).textContent = `(${counts[b]})`;
  }
  document.getElementById('bin-count-mastered').textContent = `(${counts.mastered})`;
}

document.getElementById('btn-start').addEventListener('click', () => {
  const total = parseInt(document.getElementById('word-count').value, 10) || 20;
  const newCountRaw = parseInt(document.getElementById('new-count').value, 10);
  const newCount = Number.isNaN(newCountRaw) ? DEFAULT_NEW_COUNT : newCountRaw;
  const direction = document.querySelector('input[name="direction"]:checked').value;
  const set = buildSession(total, newCount);
  if (set.length === 0) {
    alert('Keine Wörter verfügbar. Alle gemeistert!');
    return;
  }
  const attempts = {};
  for (const id of set) attempts[id] = 0;
  session = {
    direction,
    set,
    attempts,
    done: new Set(),
    queue: set.slice(),
    index: 0,
    phase: 'question',
  };
  showQuestion();
});

// ── Add word (home view) ─────────────────────────────────────────────────────

let addLookupPos = null; // pos from the last dict.cc prefill, if any

async function lookupAddWord() {
  const sv = document.getElementById('add-sv').value.trim();
  if (!sv) return;
  const data = await fetch('/api/translate?sv=' + encodeURIComponent(sv)).then((r) => r.json());
  if (data.de) document.getElementById('add-de').value = data.de;
  if (data.svForms) document.getElementById('add-sv-forms').value = data.svForms;
  addLookupPos = data.pos || null;
}

async function addWord() {
  const sv = document.getElementById('add-sv').value.trim();
  const de = document.getElementById('add-de').value.trim();
  const svForms = document.getElementById('add-sv-forms').value.trim();
  if (!sv || !de) {
    alert('Schwedisch und Deutsch sind erforderlich.');
    return;
  }
  const res = await fetch('/api/words', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sv, de, svForms: svForms || undefined, pos: addLookupPos }),
  });
  const word = await res.json();
  words.push(word);
  progress.bins[word.id] = 0; // new words start in high-priority bin 0
  await saveProgress();
  document.getElementById('add-sv').value = '';
  document.getElementById('add-de').value = '';
  document.getElementById('add-sv-forms').value = '';
  addLookupPos = null;
  renderHome();
}

// ── Quiz view ────────────────────────────────────────────────────────────────

function showQuizView() {
  document.getElementById('home-view').style.display = 'none';
  document.getElementById('quiz-view').style.display = 'flex';
}

// Lazily enrich a word with dict.cc data (German base + Swedish inflected forms).
// Caches onto the in-memory word object so each word is fetched at most once.
async function enrichWord(word) {
  if (word.svForms !== undefined) return word; // already enriched (incl. null)
  try {
    const data = await fetch(
      '/api/translate?id=' + word.id + '&sv=' + encodeURIComponent(word.sv)
    ).then((r) => r.json());
    word.svForms = data.svForms ?? null;
    word.pos = data.pos ?? null;
    if (data.de) word.de = data.de; // keep existing translation if dict.cc had none
  } catch {
    word.svForms = null; // don't retry on failure within this session
  }
  return word;
}

// Lazily attach a Tatoeba example sentence to a word (Swedish, A2-ish). Cached
// onto the word so each is fetched at most once; null = looked up, no match.
async function enrichExample(word) {
  if (word.example !== undefined) return word;
  try {
    const data = await fetch('/api/example?id=' + word.id).then((r) => r.json());
    word.example = data.example ?? null;
  } catch {
    word.example = null;
  }
  return word;
}

function renderCards(word) {
  const svText = word.svForms || word.sv;
  const svIsQuestion = session.direction !== 'de-sv';
  const qText = svIsQuestion ? svText : word.de;
  const aText = svIsQuestion ? word.de : svText;
  document.getElementById('question-word').textContent = qText;
  document.getElementById('answer-word').textContent = aText;
  const hasForms = Boolean(word.svForms && word.svForms.includes('|'));
  document.getElementById('question-card').classList.toggle('has-forms', hasForms && svIsQuestion);
  document.getElementById('answer-card').classList.toggle('has-forms', hasForms && !svIsQuestion);

  // Example sentence + speaker live on the Swedish card, whichever side that is.
  const svSide = svIsQuestion ? 'question' : 'answer';
  const otherSide = svIsQuestion ? 'answer' : 'question';
  document.getElementById(`${svSide}-example`).textContent = word.example || '';
  document.getElementById(`${otherSide}-example`).textContent = '';
  document.getElementById(`${svSide}-speak`).style.display = '';
  document.getElementById(`${otherSide}-speak`).style.display = 'none';
}

function currentWord() {
  if (!session) return null;
  return words.find((w) => w.id === session.queue[session.index]);
}

// ── Text-to-speech (Web Speech API, free) ────────────────────────────────────

function speakSwedish(text) {
  if (!text || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'sv-SE';
  const voice = speechSynthesis.getVoices().find((v) => (v.lang || '').toLowerCase().startsWith('sv'));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// Speak the example sentence once revealed, otherwise just the Swedish word.
function speakCurrent() {
  const word = currentWord();
  if (!word) return;
  const revealed = session && session.phase === 'answer';
  speakSwedish(revealed && word.example ? word.example : word.sv);
}

// ── In-session correction ────────────────────────────────────────────────────

function enterEditMode() {
  const word = currentWord();
  if (!word) return;
  document.getElementById('edit-de').value = word.de || '';
  document.getElementById('edit-sv').value = word.svForms || word.sv || '';
  document.getElementById('quiz-body').style.display = 'none';
  document.getElementById('edit-panel').style.display = 'flex';
}

function exitEditMode() {
  document.getElementById('edit-panel').style.display = 'none';
  document.getElementById('quiz-body').style.display = 'flex';
}

async function saveCorrection() {
  const word = currentWord();
  if (!word) return;
  word.de = document.getElementById('edit-de').value.trim();
  word.svForms = document.getElementById('edit-sv').value.trim() || null;
  await fetch('/api/words', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: word.id, de: word.de, svForms: word.svForms, pos: word.pos ?? null }),
  });
  exitEditMode();
  renderCards(word);
}

async function deleteWord() {
  const word = currentWord();
  if (!word) return;
  if (!confirm(`Wort "${word.sv}" wirklich löschen?`)) return;

  await fetch('/api/words', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: word.id }),
  });

  // Drop the word from all in-memory stores.
  const wi = words.findIndex((w) => w.id === word.id);
  if (wi !== -1) words.splice(wi, 1);
  delete progress.bins[word.id];
  progress.mastered = progress.mastered.filter((id) => id !== word.id);
  await saveProgress();

  // Scrub the word from the live session, keeping the index aligned to the same
  // upcoming word so we don't skip or repeat one after the splice.
  let removedBeforeIndex = 0;
  for (let i = session.queue.length - 1; i >= 0; i--) {
    if (session.queue[i] !== word.id) continue;
    session.queue.splice(i, 1);
    if (i < session.index) removedBeforeIndex++;
  }
  session.index -= removedBeforeIndex;
  session.set = session.set.filter((id) => id !== word.id);
  session.done.delete(word.id);
  delete session.attempts[word.id];

  exitEditMode();
  if (session.done.size >= session.set.length || session.index >= session.queue.length) {
    showDone();
  } else {
    showQuestion();
  }
}

function showQuestion() {
  showQuizView();
  exitEditMode(); // never linger in edit mode across words
  session.phase = 'question';
  const wordId = session.queue[session.index];
  const word = words.find((w) => w.id === wordId);

  renderCards(word); // show base immediately
  document.getElementById('answer-card').classList.add('answer-hidden');
  // Example sentence stays hidden until reveal, in both directions.
  document.getElementById('question-example').classList.add('example-hidden');
  document.getElementById('answer-example').classList.add('example-hidden');

  document.getElementById('btn-reveal').disabled = false;
  document.getElementById('btn-wrong').disabled = true;
  document.getElementById('btn-correct').disabled = true;

  // Show distinct words completed out of the working set (queue grows on retries).
  const progress_label = `${session.done.size} / ${session.set.length}`;
  document.getElementById('quiz-progress').textContent = progress_label;

  // Enrich current word, then re-render if it's still on screen.
  const reRender = () => {
    if (session && session.queue[session.index] === wordId) renderCards(word);
  };
  enrichWord(word).then(reRender);
  enrichExample(word).then(reRender);

  // Prefetch the next word to hide latency.
  const nextId = session.queue[session.index + 1];
  if (nextId !== undefined) {
    const next = words.find((w) => w.id === nextId);
    if (next) {
      enrichWord(next);
      enrichExample(next);
    }
  }
}

function revealAnswer() {
  if (session.phase !== 'question') return;
  session.phase = 'answer';
  document.getElementById('answer-card').classList.remove('answer-hidden');
  document.getElementById('question-example').classList.remove('example-hidden');
  document.getElementById('answer-example').classList.remove('example-hidden');
  document.getElementById('btn-reveal').disabled = true;
  document.getElementById('btn-wrong').disabled = false;
  document.getElementById('btn-correct').disabled = false;
}

// Apply the bin transition for a word that has just been finished (answered
// correctly this turn). `firstTry` = correct with no prior wrong attempt.
function applyResult(wordId, firstTry) {
  const masteredIdx = progress.mastered.indexOf(wordId);
  if (masteredIdx !== -1) {
    // Mastered word: a wrong attempt earlier this session pulls it back to
    // active review at bin 1; a clean first-try keeps it mastered.
    if (!firstTry) {
      progress.mastered.splice(masteredIdx, 1);
      progress.bins[wordId] = 1;
    }
    return;
  }

  const bin = getBin(wordId); // undefined = unseen, 0 = manually-added
  if (bin === undefined || bin === 0) {
    // First sighting always settles at bin 1, regardless of attempts.
    progress.bins[wordId] = 1;
    return;
  }

  // Active review (bins 1–5): first-try-correct promotes one bin; struggled stays.
  if (firstTry) {
    if (bin >= 5) {
      delete progress.bins[wordId];
      if (!progress.mastered.includes(wordId)) progress.mastered.push(wordId);
    } else {
      progress.bins[wordId] = bin + 1;
    }
  }
}

async function handleAnswer(correct) {
  if (session.phase !== 'answer') return;

  const wordId = session.queue[session.index];

  if (correct) {
    applyResult(wordId, session.attempts[wordId] === 0);
    session.done.add(wordId);
    await saveProgress();
  } else {
    session.attempts[wordId]++;
    // Re-queue the word a few positions ahead so it recurs later this session
    // (never back-to-back). It will keep coming back until answered correctly.
    const pos = Math.min(session.index + REQUEUE_OFFSET, session.queue.length);
    session.queue.splice(pos, 0, wordId);
  }

  session.index++;
  if (session.done.size >= session.set.length) {
    showDone();
  } else {
    showQuestion();
  }
}

function showDone() {
  const overlay = document.getElementById('done-overlay');
  overlay.style.display = 'flex';
  const counts = binCounts();
  document.getElementById('done-stats').textContent =
    `Neu: ${counts[0]} | Gemeistert: ${counts.mastered} | Bin 1: ${counts[1]} | Bin 2: ${counts[2]} | Bin 3: ${counts[3]} | Bin 4: ${counts[4]} | Bin 5: ${counts[5]}`;
  setTimeout(() => {
    overlay.style.display = 'none';
    renderHome();
  }, 3000);
}

// ── Button listeners ────────────────────────────────────────────────────────

document.getElementById('btn-reveal').addEventListener('click', revealAnswer);
document.getElementById('btn-wrong').addEventListener('click', () => handleAnswer(false));
document.getElementById('btn-correct').addEventListener('click', () => handleAnswer(true));

document.getElementById('btn-stop').addEventListener('click', async () => {
  await saveProgress();
  exitEditMode();
  renderHome();
});

document.getElementById('btn-edit').addEventListener('click', enterEditMode);
document.getElementById('btn-edit-save').addEventListener('click', saveCorrection);
document.getElementById('btn-edit-cancel').addEventListener('click', exitEditMode);
document.getElementById('btn-delete').addEventListener('click', deleteWord);

document.getElementById('btn-add-lookup').addEventListener('click', lookupAddWord);
document.getElementById('btn-add-save').addEventListener('click', addWord);

document.getElementById('question-speak').addEventListener('click', speakCurrent);
document.getElementById('answer-speak').addEventListener('click', speakCurrent);

// ── Keyboard ─────────────────────────────────────────────────────────────────

document.addEventListener('keydown', (e) => {
  if (document.getElementById('quiz-view').style.display === 'none') return;
  if (document.getElementById('edit-panel').style.display !== 'none') return; // editing
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
    revealAnswer();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    handleAnswer(false);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    handleAnswer(true);
  } else if (e.key === 's' || e.key === 'S') {
    e.preventDefault();
    speakCurrent();
  }
});

// ── Start ────────────────────────────────────────────────────────────────────

init();
