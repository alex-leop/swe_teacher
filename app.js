// Starry Wall — app logic

const BIN_WEIGHTS = [20, 8, 5, 3, 2, 1]; // index 0 = new (bin 0), 1–5 = Leitner bins

let words = [];       // [{id, sv, de, rank}]
let progress = { bins: {}, mastered: [] };

let session = null;
// session: { direction, total, queue:[wordId,...], index, phase:'question'|'answer' }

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

function getBin(wordId) {
  return progress.bins[wordId] ?? 1;
}

function isMastered(wordId) {
  return progress.mastered.includes(wordId);
}

function binCounts() {
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, mastered: 0 };
  const masteredSet = new Set(progress.mastered);
  for (const w of words) {
    if (masteredSet.has(w.id)) {
      counts.mastered++;
    } else {
      counts[getBin(w.id)]++;
    }
  }
  return counts;
}

// ── Weighted queue builder ───────────────────────────────────────────────────

function buildQueue(total) {
  const masteredSet = new Set(progress.mastered);
  const pool = [];
  for (const w of words) {
    if (masteredSet.has(w.id)) continue;
    const bin = getBin(w.id);
    const weight = BIN_WEIGHTS[bin] ?? 1;
    for (let i = 0; i < weight; i++) pool.push(w.id);
  }
  if (pool.length === 0) return [];
  const queue = [];
  for (let i = 0; i < total; i++) {
    queue.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  // Guarantee newly-added (bin 0) words appear, interleaved at random positions.
  // The huge weighted pool alone would rarely surface them, so splice them in.
  const newIds = words
    .filter((w) => !masteredSet.has(w.id) && getBin(w.id) === 0)
    .map((w) => w.id);
  for (const id of newIds.slice(0, total)) {
    queue[Math.floor(Math.random() * queue.length)] = id;
  }
  return queue;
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
  const direction = document.querySelector('input[name="direction"]:checked').value;
  const queue = buildQueue(total);
  if (queue.length === 0) {
    alert('Keine Wörter verfügbar. Alle gemeistert!');
    return;
  }
  session = { direction, total, queue, index: 0, phase: 'question' };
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
}

function currentWord() {
  if (!session) return null;
  return words.find((w) => w.id === session.queue[session.index]);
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

function showQuestion() {
  showQuizView();
  exitEditMode(); // never linger in edit mode across words
  session.phase = 'question';
  const wordId = session.queue[session.index];
  const word = words.find((w) => w.id === wordId);

  renderCards(word); // show base immediately
  document.getElementById('answer-card').classList.add('answer-hidden');

  document.getElementById('btn-reveal').disabled = false;
  document.getElementById('btn-wrong').disabled = true;
  document.getElementById('btn-correct').disabled = true;

  const progress_label = `${session.index + 1} / ${session.total}`;
  document.getElementById('quiz-progress').textContent = progress_label;

  // Enrich current word, then re-render if it's still on screen.
  enrichWord(word).then(() => {
    if (session && session.queue[session.index] === wordId) renderCards(word);
  });

  // Prefetch the next word to hide latency.
  const nextId = session.queue[session.index + 1];
  if (nextId !== undefined) {
    const next = words.find((w) => w.id === nextId);
    if (next) enrichWord(next);
  }
}

function revealAnswer() {
  if (session.phase !== 'question') return;
  session.phase = 'answer';
  document.getElementById('answer-card').classList.remove('answer-hidden');
  document.getElementById('btn-reveal').disabled = true;
  document.getElementById('btn-wrong').disabled = false;
  document.getElementById('btn-correct').disabled = false;
}

async function handleAnswer(correct) {
  if (session.phase !== 'answer') return;

  const wordId = session.queue[session.index];
  const bin = getBin(wordId);

  if (correct) {
    if (bin >= 5) {
      // promote to mastered
      delete progress.bins[wordId];
      if (!progress.mastered.includes(wordId)) progress.mastered.push(wordId);
    } else {
      progress.bins[wordId] = bin + 1;
    }
  } else {
    if (bin > 1) {
      progress.bins[wordId] = bin - 1;
    }
    // bin 1 stays at 1
  }

  await saveProgress();

  session.index++;
  if (session.index >= session.total) {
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

document.getElementById('btn-add-lookup').addEventListener('click', lookupAddWord);
document.getElementById('btn-add-save').addEventListener('click', addWord);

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
  }
});

// ── Start ────────────────────────────────────────────────────────────────────

init();
