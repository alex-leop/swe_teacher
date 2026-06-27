# Starry Wall

Browser-based Swedish vocabulary flashcard app using a Leitner spaced-repetition system.
Words move between 5 bins based on whether you get them right or wrong; mastered words
leave rotation. Progress is saved to a local file and can be synced across machines via git.

## Project structure

```
swe_teacher/
├── server.js                 # Node HTTP server (port 3000, saves progress.json)
├── package.json
├── words.json                # Swedish-German word list (generated once, committed to git)
├── progress.json             # Your bin state (generated at runtime, commit to sync across machines)
├── sentences.json            # Swedish example sentences per word (Tatoeba, committed)
├── lib/
│   ├── dictcc.js             # dict.cc lookup (translations + inflected forms)
│   └── sentences.js          # Tatoeba example-sentence lookup
├── scripts/
│   ├── build-wordlist.js     # One-time script to fetch 20k words with translations
│   └── build-sentences.js    # Build sentences.json from the Tatoeba corpus
├── index.html
├── style.css
└── app.js
```

## Setup

Requires **Node.js 18+**. If not installed: `brew install node`

```bash
cd swe_teacher
node server.js
# Open http://localhost:3000
```

## Build the word list (first time only)

The sample `words.json` included in the repo is for testing. To generate the full 20,000-word
Swedish-German list, run:

```bash
node scripts/build-wordlist.js
```

This fetches the Swedish frequency list and translates each word to German using the free
MyMemory API. Takes ~2 hours. Progress is saved every 100 words — interrupt and re-run safely.
The resulting `words.json` is committed to git so other machines don't need to regenerate it.

## Build the example sentences (optional)

Each word can show a short Swedish example sentence on reveal, sourced from the
[Tatoeba](https://tatoeba.org) corpus of human-written sentences (so grammar is
natural and correct). To (re)build `sentences.json`:

```bash
npm run build-sentences
```

This downloads the Swedish Tatoeba dump (~630 KB) via `curl`/`bunzip2`, picks the
shortest sentence containing each word (short ≈ simple, roughly A2), and writes a
compact `sentences.json` that is committed to git. Words with no Tatoeba match
simply show no sentence. Sentences are cached onto each word in `words.json` the
first time it is studied, so re-studying reuses the same sentence with no lookup.

Example sentences are from **Tatoeba** and licensed **CC-BY**.

## Pronunciation

Press **s** (or click the 🔊 button) during a quiz to hear the Swedish word — or
the example sentence once revealed — read aloud via the browser's built-in
text-to-speech. No setup or API key required.

## Syncing progress between machines

`progress.json` stores your bin state. Commit and push it to git, then pull on another machine:

```bash
git add progress.json
git commit -m "sync progress"
git push
```

## How it works

**Home page**: Shows 5 bins + a Mastered count. Set how many words to practice and pick a
direction (German → Swedish or Swedish → German), then click Start.

**Quiz**:
- A word is shown in the question card
- Think of the translation, then press **Space** (or click Übersetzen) to reveal it
- Press **→** or click **Richtig** if you got it right
- Press **←** or click **Falsch** if you got it wrong
- Click **Beenden** at any time to stop and save

**Bin movement**:
- Correct: word moves to the next bin (bin 5 → Mastered, leaves rotation)
- Wrong: word drops back one bin (bin 1 stays at bin 1)

**Word selection weighting** (lower bins appear more often):

| Bin | Weight |
|-----|--------|
| 1   | 8      |
| 2   | 5      |
| 3   | 3      |
| 4   | 2      |
| 5   | 1      |
