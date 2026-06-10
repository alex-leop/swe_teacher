// Starry Wall — app logic

const BIN_WEIGHTS = [0, 8, 5, 3, 2, 1]; // index = bin number (1–5)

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
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, mastered: 0 };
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
  return queue;
}

// ── Home view ────────────────────────────────────────────────────────────────

function renderHome() {
  document.getElementById('quiz-view').style.display = 'none';
  document.getElementById('done-overlay').style.display = 'none';
  document.getElementById('home-view').style.display = 'flex';

  const counts = binCounts();
  for (let b = 1; b <= 5; b++) {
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

// ── Quiz view ────────────────────────────────────────────────────────────────

function showQuizView() {
  document.getElementById('home-view').style.display = 'none';
  document.getElementById('quiz-view').style.display = 'flex';
}

function showQuestion() {
  showQuizView();
  session.phase = 'question';
  const wordId = session.queue[session.index];
  const word = words.find((w) => w.id === wordId);

  const qText = session.direction === 'de-sv' ? word.de : word.sv;
  const aText = session.direction === 'de-sv' ? word.sv : word.de;

  document.getElementById('question-word').textContent = qText;
  document.getElementById('answer-word').textContent = aText;
  document.getElementById('answer-card').classList.add('answer-hidden');

  document.getElementById('btn-reveal').disabled = false;
  document.getElementById('btn-wrong').disabled = true;
  document.getElementById('btn-correct').disabled = true;

  const progress_label = `${session.index + 1} / ${session.total}`;
  document.getElementById('quiz-progress').textContent = progress_label;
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
    `Gemeistert: ${counts.mastered} | Bin 1: ${counts[1]} | Bin 2: ${counts[2]} | Bin 3: ${counts[3]} | Bin 4: ${counts[4]} | Bin 5: ${counts[5]}`;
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
  renderHome();
});

// ── Keyboard ─────────────────────────────────────────────────────────────────

document.addEventListener('keydown', (e) => {
  if (document.getElementById('quiz-view').style.display === 'none') return;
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
