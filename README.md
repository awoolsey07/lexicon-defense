# Lexicon Defense

A single-page, zero-dependency browser game for drilling GRE vocabulary. It's a
Space-Invaders skeleton where "shooting" is a discrimination task: a definition
is pinned above your cannon, a formation of word tiles descends, and you fire
at the tile that matches. No frameworks, no build step, no CDN — just
`index.html`, `style.css`, `game.js`, and `words.json`.

## How to play

1. Open the page (see **Running locally** below — do not double-click
   `index.html` directly; see the file:// note).
2. Read the definition in the panel above your cannon.
3. Move with `←`/`→` or `A`/`D` (desktop) or drag anywhere in the lower band
   (mobile). Fire with `Space` or the FIRE button / tap.
4. Shoot the descending tile whose word matches the definition.
   - Hit the right tile: the wave clears, you score points, and the next
     prompt loads.
   - Hit the wrong tile: the formation drops a row, your combo resets, and the
     correct tile is briefly highlighted before you move on. That word will
     come back later in the round. A wrong answer also **drains one shield
     segment** (`▮▮▮▮` in the HUD); when the shield empties you lose a heart
     and it refills.
   - Let the formation reach the bottom: you lose a life and the prompt counts
     as a miss.
5. From level 4 onward, roughly 1 in 4 prompts **reverses**: the word appears
   on the prompt panel and the descending tiles carry short definitions
   instead. You have to retrieve in both directions.
6. Clear all 12 prompts in a round (3 lives) to advance. At the end of every
   round you enter the **Repair Bay**: for each word you missed, you're shown
   only its definition and must **type the word from memory**. This step is
   mandatory — there is no skip button.
7. Progress (per-word spaced-repetition state, high score, best level, day
   streak, words mastered) is saved to `localStorage` and picked up next
   session. Use "Reset Progress" on the title screen to wipe it (behind a
   confirmation).

## Learning-science rationale

- **Discriminative distractors.** Distractor tiles are pulled from each
  word's `near` list — its nearest neighbors by definition similarity — not
  random words. This forces you to actually discriminate between close
  synonyms instead of eliminating obviously-wrong options by vibes. From
  level 3, distractors are drawn only from the *top four* nearest neighbors,
  raising the difficulty of the discrimination itself.
- **Within-round resurfacing.** A missed word doesn't just vanish into a
  results screen — it's re-inserted into the prompt queue at least three
  prompts later, in the *same* round. This is a lightweight expanding-retrieval
  effect: you get a second shot at the same item while it's still fresh,
  which is more effective for encoding than passively reading a "you got this
  wrong" list.
- **Repair Bay (mandatory typed recall).** Multiple-choice hits often reflect
  *recognition*, not *recall* — you can pick the right tile via elimination
  without being able to produce the word yourself. The Repair Bay strips away
  all the tiles and options and asks you to type the word cold, from only its
  definition. The scaffolding is deliberately withheld at first: the **first**
  wrong attempt gets only "Not quite — try again from memory," because showing
  the shape of the answer immediately turns recall back into recognition. From
  the second attempt you get letter-by-letter feedback (matched letters in
  green, mismatches in red), which keeps feedback informative instead of
  binary. After 3 failed attempts the first letter is revealed; after 5, the
  word is shown and you must copy-type it to proceed. **Any word that needed a
  full reveal is pushed back to the end of the Repair Bay queue**, so you have
  to produce it cold once more before the round can close — copy-typing an
  answer you were just shown is not recall, and the gate does not accept it as
  such.
- **Reverse prompts.** Once you've built some fluency (level 4+), a quarter of
  prompts flip the direction: word shown, definitions to choose from. This
  breaks rote positional or pattern memorization (e.g., "the third tile is
  always right") and forces genuinely bidirectional retrieval — produce the
  meaning from the word, not just the word from the meaning.
- **Leitner spaced repetition.** Every word has a box (1–5) and a due date.
  Correct answers promote a word up to one box (capped at 5); any wrong answer
  demotes it straight back to box 1. Box intervals are 0 / 1 / 3 / 7 / 21
  days. Each round samples roughly 60% "due" words (lowest box first) and 40%
  brand-new words, so review is front-loaded onto the words you're actually
  struggling with, while new vocabulary keeps entering the pipeline. A word
  reaching box 5 counts as "mastered" and is tracked on a 0/995 progress bar
  on the title screen.

## Handling long definitions

A few entries in `words.json` run to ~350 characters (the longest, on
*graft*, is 346). Three different surfaces show word text and each is handled
differently:

- **Prompt panel (DOM):** plain CSS wrapping (`word-wrap`/`overflow-wrap`,
  `hyphens: auto`) inside a flex container with no fixed height, so it grows
  to fit the text instead of clipping it.
- **Descending tiles (Canvas 2D)**, used for reverse-mode definition tiles:
  `drawFitText()` in `game.js` greedily word-wraps the string into lines that
  fit the tile's pixel width at the current font size, then — if the wrapped
  block is still taller than the tile — shrinks the font size in 1px steps
  (down to an 8px floor) and re-wraps, and as a last resort truncates the
  final line with an ellipsis so it can never overflow the tile box.
- **Repair Bay definition display (DOM):** wraps normally and additionally
  sits in a `max-height: 40vh; overflow-y: auto` container, so even an
  unusually long definition scrolls instead of pushing the type-in field off
  screen on small phones.

## Running locally

Browsers block `fetch()` of local files under `file://` in many
configurations, so opening `index.html` by double-clicking may show a loading
error. Serve the folder instead:

```bash
cd site
python3 -m http.server 8000
```

Then open `http://localhost:8000/` in your browser. The game shows an
explicit on-screen error (never a silent failure or a blocking `alert()`) if
`words.json` can't be fetched, with this same instruction.

## Deploying to GitHub Pages

This folder is already a git repo with an initial commit. It must be the repo
**root** so Pages serves the relative asset paths correctly.

### Option A — with the `gh` CLI

```bash
brew install gh          # if not already installed
gh auth login

cd /Users/Shared/claude-work/gre-game/site
gh repo create lexicon-defense --public --source=. --remote=origin --push

# Enable Pages from the main branch root
gh api repos/:owner/lexicon-defense/pages -X POST \
  -f "source[branch]=main" -f "source[path]=/"

# Live URL
gh api repos/:owner/lexicon-defense/pages --jq .html_url
```

### Option B — no CLI

1. Create a new **public** repo named `lexicon-defense` at
   <https://github.com/new>. Do not add a README, .gitignore, or licence —
   the repo must start empty.
2. Push this folder to it:

```bash
cd /Users/Shared/claude-work/gre-game/site
git remote add origin https://github.com/<your-username>/lexicon-defense.git
git branch -M main
git push -u origin main
```

3. In the repo: **Settings → Pages → Source: Deploy from a branch**, branch
   `main`, folder `/ (root)`, then Save.

Your game will be at `https://<your-username>.github.io/lexicon-defense/`.
The first deploy takes a minute or two. The `.nojekyll` file disables Jekyll
processing so Pages serves the static files as-is.

### Note on saved progress

`localStorage` is scoped per origin, so progress built up at
`http://localhost:8000` does **not** carry over to the deployed
`github.io` URL — the live site starts fresh. Worth knowing before you sink
hours into a local streak.

## Implementation notes

- All game state updates run inside a single `requestAnimationFrame` loop
  driven by delta-time, so descent speed and bullet travel are
  framerate-independent.
- The loop pauses automatically on `visibilitychange` (tab hidden) and via an
  explicit pause button / `Esc`, both routed through DOM overlays — never
  `alert()`/`confirm()`.
- `prefers-reduced-motion` slows the loading spinner and removes the
  flash-transition easing; the progress bar fill also skips its transition.
- Formation descent is expressed as *seconds to cross the playfield* rather
  than a fixed px/sec constant, so pacing is identical on a phone and a large
  desktop monitor.
- The canvas backing store is resized via a `ResizeObserver` on the playfield
  wrapper, not just `window.resize` — the prompt panel changes height with
  every definition, which resizes the canvas without firing a window event.
- `prefers-color-scheme` drives a full light/dark palette via CSS custom
  properties in `style.css`.
- localStorage access is wrapped in try/catch; if it's unavailable or full,
  the game falls back to in-memory state for the rest of the session instead
  of crashing.
