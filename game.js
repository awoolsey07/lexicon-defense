/* ===========================================================
   LEXICON DEFENSE — game.js
   Zero-dependency Space-Invaders-style GRE vocabulary drill.
   Canvas 2D arcade layer + DOM overlays for menus/Repair Bay.
   =========================================================== */
(function () {
  "use strict";

  /* ---------------------------------------------------------
     0. STORAGE (Leitner spaced repetition, localStorage-safe)
     --------------------------------------------------------- */
  var STORAGE_KEY = "lexicon-defense-v1";
  var DAY_MS = 24 * 60 * 60 * 1000;
  var BOX_INTERVAL_DAYS = [0, 0, 1, 3, 7, 21]; // index by box 1-5

  var memoryFallback = null; // used if localStorage unavailable
  var storageUsable = true;

  function loadState() {
    var fresh = {
      words: {},         // id(string) -> {seen,correct,wrong,streak,box,due}
      stats: {
        highScore: 0,
        bestLevel: 1,
        dayStreak: 0,
        lastPlayedDay: null,
        totalMastered: 0
      }
    };
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fresh;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return fresh;
      parsed.words = parsed.words || {};
      parsed.stats = Object.assign(fresh.stats, parsed.stats || {});
      return parsed;
    } catch (e) {
      storageUsable = false;
      memoryFallback = fresh;
      return fresh;
    }
  }

  function saveState(state) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      storageUsable = false;
      memoryFallback = state; // keep in memory for the rest of the session
    }
  }

  var STATE = loadState();

  function getWordState(id) {
    var key = String(id);
    if (!STATE.words[key]) {
      STATE.words[key] = { seen: 0, correct: 0, wrong: 0, streak: 0, box: 1, due: 0 };
    }
    return STATE.words[key];
  }

  function updateDayStreak() {
    var today = new Date().toISOString().slice(0, 10);
    if (STATE.stats.lastPlayedDay === today) return;
    var yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
    if (STATE.stats.lastPlayedDay === yesterday) {
      STATE.stats.dayStreak = (STATE.stats.dayStreak || 0) + 1;
    } else {
      STATE.stats.dayStreak = 1;
    }
    STATE.stats.lastPlayedDay = today;
    saveState(STATE);
  }

  function leitnerCorrect(id) {
    var ws = getWordState(id);
    var wasMastered = ws.box >= 5;
    ws.seen++; ws.correct++; ws.streak++;
    ws.box = Math.min(5, ws.box + 1);
    ws.due = Date.now() + BOX_INTERVAL_DAYS[ws.box] * DAY_MS;
    var nowMastered = ws.box >= 5;
    if (!wasMastered && nowMastered) {
      STATE.stats.totalMastered = countMastered();
    }
    return !wasMastered && nowMastered;
  }

  function leitnerWrong(id) {
    var ws = getWordState(id);
    ws.seen++; ws.wrong++; ws.streak = 0;
    ws.box = 1;
    ws.due = Date.now(); // due again this session
  }

  function countMastered() {
    var c = 0;
    for (var k in STATE.words) if (STATE.words[k].box >= 5) c++;
    return c;
  }

  function resetProgress() {
    STATE = {
      words: {},
      stats: { highScore: 0, bestLevel: 1, dayStreak: 0, lastPlayedDay: null, totalMastered: 0 }
    };
    saveState(STATE);
  }

  /* ---------------------------------------------------------
     1. WORD BANK LOADING
     --------------------------------------------------------- */
  var WORDS = [];        // raw array
  var WORDS_BY_ID = {};  // id -> word object

  function fetchWords() {
    var el = document.getElementById("loading-text");
    var errEl = document.getElementById("loading-error");

    fetch("./words.json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!Array.isArray(data) || data.length === 0) throw new Error("Empty word bank");
        WORDS = data;
        WORDS.forEach(function (w) { WORDS_BY_ID[w.id] = w; });
        el.textContent = "Loaded " + WORDS.length + " words.";
        showScreen("title");
        refreshTitleScreen();
      })
      .catch(function (err) {
        el.textContent = "Could not load words.json.";
        errEl.hidden = false;
        errEl.innerHTML =
          "Fetch failed (" + escapeHtml(String(err.message || err)) + "). " +
          "If you opened this file directly (file://), your browser is blocking local " +
          "fetches. Run a tiny local server instead, e.g.:<br><code>python3 -m http.server 8000</code>" +
          "<br>then open <code>http://localhost:8000/</code>.";
      });
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------------------------------------------------
     2. SCREEN MANAGEMENT
     --------------------------------------------------------- */
  var screens = ["loading", "title", "howto", "game", "pause", "repair", "summary", "gameover"];
  function showScreen(name) {
    screens.forEach(function (s) {
      var el = document.getElementById("screen-" + s);
      if (!el) return;
      if (s === "pause") { // overlay, doesn't hide game underneath
        el.classList.toggle("active", name === "pause");
        return;
      }
      el.classList.toggle("active", s === name);
    });
    if (name === "pause") document.getElementById("screen-pause").classList.add("active");
  }

  function refreshTitleScreen() {
    var mastered = countMastered();
    document.getElementById("mastered-count").textContent = mastered + " / " + WORDS.length;
    var pct = WORDS.length ? (mastered / WORDS.length) * 100 : 0;
    document.getElementById("mastered-bar").style.width = pct + "%";
    document.getElementById("stat-highscore").textContent = STATE.stats.highScore || 0;
    document.getElementById("stat-level").textContent = STATE.stats.bestLevel || 1;
    document.getElementById("stat-streak").textContent = STATE.stats.dayStreak || 0;
  }

  /* ---------------------------------------------------------
     3. ROUND / PROMPT SELECTION
     --------------------------------------------------------- */
  var PROMPTS_PER_ROUND = 12;

  function pickRoundWords() {
    var now = Date.now();
    var due = [];
    var unseen = [];
    var seenNotDue = [];

    WORDS.forEach(function (w) {
      var ws = STATE.words[String(w.id)];
      if (!ws || ws.seen === 0) {
        unseen.push(w);
      } else if (ws.due <= now) {
        due.push(w);
      } else {
        seenNotDue.push(w);
      }
    });

    due.sort(function (a, b) {
      return getWordState(a.id).box - getWordState(b.id).box;
    });

    shuffle(unseen);
    shuffle(seenNotDue);

    var wantDue = Math.round(PROMPTS_PER_ROUND * 0.6);
    var wantNew = PROMPTS_PER_ROUND - wantDue;

    var picked = [];
    picked = picked.concat(due.slice(0, wantDue));
    var remainingDue = due.slice(wantDue);

    picked = picked.concat(unseen.slice(0, wantNew));
    var remainingNew = unseen.slice(wantNew);

    // Fill shortfalls
    var pool = remainingDue.concat(remainingNew).concat(seenNotDue);
    var i = 0;
    while (picked.length < PROMPTS_PER_ROUND && i < pool.length) {
      picked.push(pool[i]); i++;
    }
    // Last resort: repeat from full word list (shouldn't happen with 995 words)
    if (picked.length < PROMPTS_PER_ROUND) {
      var all = WORDS.slice();
      shuffle(all);
      var j = 0;
      while (picked.length < PROMPTS_PER_ROUND && j < all.length) {
        picked.push(all[j]); j++;
      }
    }
    shuffle(picked);
    return picked.slice(0, PROMPTS_PER_ROUND);
  }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function pickDistractors(word, count, hardMode) {
    var pool = (word.near || []).slice();
    if (hardMode) pool = pool.slice(0, 4);
    pool = pool.filter(function (id) { return id !== word.id && WORDS_BY_ID[id]; });
    shuffle(pool);
    var chosen = pool.slice(0, count).map(function (id) { return WORDS_BY_ID[id]; });

    if (chosen.length < count) {
      var extra = WORDS.filter(function (w) {
        return w.id !== word.id && chosen.indexOf(w) === -1;
      });
      shuffle(extra);
      while (chosen.length < count && extra.length) chosen.push(extra.pop());
    }
    return chosen;
  }

  /* ---------------------------------------------------------
     4. GAME STATE
     --------------------------------------------------------- */
  var G = null; // active game/round state, created in startGame()

  function startGame() {
    updateDayStreak();
    G = {
      level: 1,
      lives: 3,
      score: 0,
      combo: 0,
      shield: SHIELD_MAX,
      roundIndex: 1,
      running: true,
      paused: false
    };
    startRound();
    showScreen("game");
    requestResize();
    lastTime = 0;
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function startRound() {
    var words = pickRoundWords();
    G.queue = words.map(function (w) { return makePrompt(w); });
    G.originalCount = G.queue.length;
    G.promptsDone = 0;
    G.roundMisses = {};      // id -> {word, missCount}
    G.roundCorrectIds = {};  // id -> true (got correct at least once, no miss ever) -- for "mastered this round"
    G.roundAllIds = {};      // id -> true, every distinct word drilled this round
    G.roundNewlyMastered = 0;
    G.roundHits = 0;
    G.roundAttempts = 0;
    nextPrompt(true);
  }

  function makePrompt(word, isResurface) {
    var reverse = G.level >= 4 && Math.random() < 0.25;
    var hardMode = G.level >= 3;
    var distractorCount = Math.min(5, 3 + Math.floor((G.level - 1) / 2));
    var distractors = pickDistractors(word, distractorCount, hardMode);
    return {
      word: word,
      reverse: reverse,
      distractors: distractors,
      isResurface: !!isResurface
    };
  }

  function requeueMiss(word) {
    // Reinsert at least 3 prompts later in the queue (or at the end if queue is short).
    var insertAt = Math.min(G.queue.length, 3);
    G.queue.splice(insertAt, 0, makePrompt(word, true));
  }

  function nextPrompt(isFirst) {
    G.wrongFlashUntil = 0;
    G.correctHighlightId = null;
    if (G.queue.length === 0) {
      endRound();
      return;
    }
    var p = G.queue.shift();
    if (!isFirst) G.promptsDone = Math.min(G.originalCount, G.promptsDone + (p.isResurface ? 0 : 1));
    else G.promptsDone = 0;
    G.roundAllIds[p.word.id] = true;
    G.current = p;
    G.promptStartTime = performance.now();
    buildFormation(p);
    updatePromptPanel(p);
    updateHud();
  }

  /* ---------------------------------------------------------
     5. FORMATION / ENTITIES
     --------------------------------------------------------- */
  function buildFormation(prompt) {
    var tiles = prompt.distractors.concat([prompt.word]);
    shuffle(tiles);
    var cols = tiles.length;
    G.formation = {
      tiles: tiles.map(function (w, idx) {
        return {
          word: w,
          col: idx,
          isTarget: w.id === prompt.word.id,
          alive: true,
          hitFlash: 0
        };
      }),
      cols: cols,
      row: 0,          // descent progress in rows (fractional)
      x: 0,             // computed on resize
      y: 0,
      dropSpeed: baseDropSpeed(),
      dir: 1,
      wobble: 0
    };
    layoutFormation();
  }

  function baseDropSpeed() {
    // Expressed as "seconds to cross the playfield" rather than a raw px/sec
    // constant, so pacing is identical on a phone and a large desktop screen.
    var seconds = Math.max(6, 16 - (G.level - 1) * 1.8);
    var travel = Math.max(240, (viewH || 600) - 70 - 14 - 54);
    return travel / seconds;
  }

  function layoutFormation() {
    if (!G || !G.formation || !canvas || viewW < 1) return;
    var w = viewW;
    var cols = G.formation.cols;
    var margin = 12;
    var minGap = 8;
    // Cap the playfield width on wide desktop screens -- stretching four tiles
    // across 1700px leaves absurd gaps and makes aiming a chore.
    var avail = Math.min(w - margin * 2, 880);
    // Fit the whole row: cols tiles + (cols-1) gaps must span `avail`.
    var tileW = Math.min(160, (avail - minGap * (cols - 1)) / cols);
    tileW = Math.max(52, tileW);
    var gapX = cols > 1 ? (avail - tileW * cols) / (cols - 1) : 0;
    if (gapX < 0) gapX = 0; // extremely narrow viewport: allow tiles to touch
    G.formation.tileW = tileW;
    G.formation.tileH = 54;
    // Centre the row rather than left-anchoring it.
    var rowW = tileW * cols + gapX * (cols - 1);
    G.formation.startX = Math.max(margin, (w - rowW) / 2);
    G.formation.gapX = gapX;
    G.formation.baseY = 14;
    // Descent is derived from playfield height, so recompute it whenever the
    // surface is measured or resized (the first formation is built before the
    // game screen has been laid out).
    G.formation.dropSpeed = baseDropSpeed();
  }

  function bulletFire() {
    if (!G.running || G.paused || !G.formation) return;
    if (G.bullet) return; // one bullet at a time, classic arcade feel
    G.bullet = { x: G.cannonX, y: viewH - 46, speed: 620 };
  }

  /* ---------------------------------------------------------
     6. INPUT
     --------------------------------------------------------- */
  var keys = {};
  var canvas, ctx;
  var rafId = null;
  var lastTime = 0;

  // Canvas drawing colors sourced from CSS custom properties, so the
  // arcade layer follows the same palette/light-dark switching as the DOM.
  // Cached here (not inside requestResize/render) and refreshed on load,
  // resize, and OS theme change.
  var THEME = {};
  function refreshThemeColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(name, fallback) {
      var val = cs.getPropertyValue(name);
      return val ? val.trim() : fallback;
    }
    THEME.bg = v("--bg", "#15130e");
    THEME.panel = v("--panel", "#201e17");
    THEME.panelBorder = v("--panel-border", "#3a362b");
    THEME.text = v("--text", "#ece7d9");
    THEME.textDim = v("--text-dim", "#9a9282");
    THEME.accent = v("--accent", "#c39a5f");
    THEME.accentInk = v("--accent-ink", "#15130e");
    THEME.danger = v("--danger", "#a85f52");
    THEME.good = v("--good", "#7f9270");
  }
  refreshThemeColors();
  window.addEventListener("resize", refreshThemeColors);
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", refreshThemeColors);
  }

  function initInput() {
    canvas = document.getElementById("game-canvas");
    ctx = canvas.getContext("2d");

    window.addEventListener("keydown", function (e) {
      if (e.code === "Escape") { togglePause(); return; }
      if (screensState() !== "game") return;
      if (e.code === "Space") { e.preventDefault(); bulletFire(); }
      keys[e.code] = true;
    });
    window.addEventListener("keyup", function (e) { keys[e.code] = false; });

    // Touch controls
    var band = document.getElementById("touch-move-band");
    var fireBtn = document.getElementById("touch-fire");
    var dragging = false;

    function moveTo(clientX) {
      var rect = canvas.getBoundingClientRect();
      var relX = clientX - rect.left;
      G.cannonX = clamp(relX, 20, viewW - 20);
    }

    band.addEventListener("touchstart", function (e) {
      dragging = true; moveTo(e.touches[0].clientX); e.preventDefault();
    }, { passive: false });
    band.addEventListener("touchmove", function (e) {
      if (dragging) { moveTo(e.touches[0].clientX); e.preventDefault(); }
    }, { passive: false });
    band.addEventListener("touchend", function () { dragging = false; });

    // Also allow dragging directly on canvas
    canvas.addEventListener("touchstart", function (e) {
      dragging = true; moveTo(e.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener("touchmove", function (e) {
      if (dragging) moveTo(e.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener("touchend", function () { dragging = false; });
    // Mouse: clicking aims the cannon at the pointer, then fires. Without the
    // aim step a mouse user can only reposition via the keyboard.
    canvas.addEventListener("click", function (e) {
      if (G && G.running) moveTo(e.clientX);
      bulletFire();
    });

    fireBtn.addEventListener("touchstart", function (e) { e.preventDefault(); bulletFire(); }, { passive: false });
    fireBtn.addEventListener("click", function () { bulletFire(); });
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function screensState() {
    var active = document.querySelector(".screen.active:not(#screen-pause)");
    return active ? active.id.replace("screen-", "") : null;
  }

  /* ---------------------------------------------------------
     7. UPDATE / RENDER LOOP
     --------------------------------------------------------- */
  // Cached CSS-pixel drawing surface size. Everything that draws reads these,
  // never clientWidth/clientHeight mid-frame -- a stale backing store vs. a
  // restretched CSS box is what produced the smearing trails.
  var viewW = 0, viewH = 0;

  function requestResize() {
    if (!canvas) return;
    var wrap = document.getElementById("canvas-wrap");
    var dpr = window.devicePixelRatio || 1;
    var w = wrap.clientWidth, h = wrap.clientHeight;
    // While the game screen is display:none the wrap measures 0. Pinning an
    // inline 0px size here would make the canvas permanently collapsed, so bail
    // and wait for the ResizeObserver to fire once it is actually laid out.
    if (w < 1 || h < 1) return;
    viewW = w;
    viewH = h;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (G && !G.cannonX) G.cannonX = w / 2;
    layoutFormation();
  }
  window.addEventListener("resize", requestResize);

  // The prompt panel changes height with each definition, which resizes the
  // canvas wrap without firing a window resize event. Observe the wrap directly.
  if (typeof ResizeObserver !== "undefined") {
    var canvasResizeObserver = new ResizeObserver(function () { requestResize(); });
    var observeWrap = function () {
      var wrap = document.getElementById("canvas-wrap");
      if (wrap) canvasResizeObserver.observe(wrap);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", observeWrap);
    } else {
      observeWrap();
    }
  }

  function loop(t) {
    rafId = requestAnimationFrame(loop);
    if (!lastTime) lastTime = t;
    var dt = Math.min(0.05, (t - lastTime) / 1000);
    lastTime = t;

    if (G && G.running && !G.paused) {
      update(dt, t);
    }
    render(t);
  }

  function update(dt, t) {
    var w = viewW, h = viewH;

    // Cannon movement (keyboard)
    var speed = 320;
    if (keys.ArrowLeft || keys.KeyA) G.cannonX -= speed * dt;
    if (keys.ArrowRight || keys.KeyD) G.cannonX += speed * dt;
    if (G.cannonX == null) G.cannonX = w / 2;
    G.cannonX = clamp(G.cannonX, 22, w - 22);

    // Formation descent + wobble
    var f = G.formation;
    if (f) {
      f.wobble += dt;
      f.row += (f.dropSpeed * dt) / f.tileH;
      var currentY = f.baseY + f.row * f.tileH;
      var bottomLimit = h - 70;
      if (currentY + f.tileH >= bottomLimit) {
        formationReachedBottom();
      }
    }

    // Bullet
    if (G.bullet) {
      G.bullet.y -= G.bullet.speed * dt;
      checkBulletCollision();
      if (G.bullet && G.bullet.y < 0) G.bullet = null;
    }

    // Tile hit flash decay
    if (f) {
      f.tiles.forEach(function (tile) { if (tile.hitFlash > 0) tile.hitFlash -= dt; });
    }
  }

  function checkBulletCollision() {
    var f = G.formation;
    if (!f || !G.bullet) return;
    var by = G.bullet.y;
    var currentY = f.baseY + f.row * f.tileH;
    for (var i = 0; i < f.tiles.length; i++) {
      var tile = f.tiles[i];
      if (!tile.alive) continue;
      var tx = f.startX + tile.col * (f.tileW + f.gapX);
      var tw = f.tileW, th = f.tileH;
      if (G.bullet.x >= tx && G.bullet.x <= tx + tw && by >= currentY && by <= currentY + th) {
        handleTileHit(tile);
        G.bullet = null;
        return;
      }
    }
  }

  function handleTileHit(tile) {
    G.roundAttempts++;
    if (tile.isTarget) {
      onCorrectHit(tile);
    } else {
      onWrongHit(tile);
    }
  }

  function elapsedPromptSeconds() {
    return (performance.now() - G.promptStartTime) / 1000;
  }

  function speedBonus() {
    var s = elapsedPromptSeconds();
    if (s >= 6) return 1.0;
    return 2.0 - (s / 6) * 1.0;
  }

  function onCorrectHit(tile) {
    tile.hitFlash = 1;
    G.combo++;
    G.roundHits++;
    var comboMult = Math.min(3, 1 + G.combo * 0.15);
    var gained = Math.round(100 * comboMult * speedBonus());
    G.score += gained;

    var wasMiss = !!G.roundMisses[tile.word.id];
    var justMastered = leitnerCorrect(tile.word.id);
    if (justMastered) G.roundNewlyMastered++;
    if (!wasMiss) G.roundCorrectIds[tile.word.id] = true;

    flashFeedback("hit");
    saveState(STATE);

    // brief pause before advancing so the player sees the hit
    G.current = null;
    setTimeout(function () { if (G.running) nextPrompt(); }, 260);
    G.running = G.running; // no-op guard
    G.awaitingAdvance = true;
  }

  function onWrongHit(tile) {
    recordMiss(G.current.word);
    G.combo = 0;
    damageFormationDrop();
    tile.hitFlash = -1; // wrong flash marker
    highlightCorrectTile();
    flashFeedback("miss");
    setTimeout(function () {
      if (G.running) nextPrompt();
    }, 900);
  }

  function highlightCorrectTile() {
    var f = G.formation;
    if (!f) return;
    f.tiles.forEach(function (t) { if (t.isTarget) t.hitFlash = 2; });
  }

  function recordMiss(word) {
    if (!G.roundMisses[word.id]) {
      G.roundMisses[word.id] = { word: word, missCount: 0 };
    }
    G.roundMisses[word.id].missCount++;
    leitnerWrong(word.id);
    saveState(STATE);
    requeueMiss(word);
  }

  var SHIELD_MAX = 4;

  // A wrong answer drains one shield segment. When the shield empties it costs a
  // heart and refills -- previously shieldDamage was incremented and drawn but
  // never read, so wrong answers carried no consequence at all.
  function damageFormationDrop() {
    var f = G.formation;
    if (f) f.row += 1.2; // formation drops a row
    G.shield = (G.shield == null ? SHIELD_MAX : G.shield) - 1;
    if (G.shield <= 0) {
      G.shield = SHIELD_MAX;
      loseLife();
    }
    updateHud();
  }

  function formationReachedBottom() {
    if (!G.current) return;
    recordMiss(G.current.word);
    loseLife();
    flashFeedback("miss");
    G.current = null;
    setTimeout(function () { if (G.running) nextPrompt(); }, 500);
  }

  function loseLife() {
    G.lives--;
    if (G.lives <= 0) {
      G.running = false;
      setTimeout(gameOver, 400);
    }
  }

  function flashFeedback(kind) {
    var el = document.getElementById("feedback-flash");
    el.classList.remove("hit", "miss");
    void el.offsetWidth;
    el.classList.add(kind);
  }

  /* ---------------------------------------------------------
     8. RENDER
     --------------------------------------------------------- */
  function render() {
    if (!ctx || !canvas) return;
    var w = viewW, h = viewH;
    ctx.clearRect(0, 0, w, h);
    if (!G || screensState() !== "game") return;

    drawStars(w, h);

    var f = G.formation;
    if (f) {
      var y = f.baseY + f.row * f.tileH;
      f.tiles.forEach(function (tile) {
        if (!tile.alive && tile.hitFlash <= 0) return;
        var x = f.startX + tile.col * (f.tileW + f.gapX);
        drawTile(tile, x, y, f.tileW, f.tileH, G.current && G.current.reverse);
      });
    }

    // Cannon
    drawCannon(G.cannonX, h - 40);

    // Bullet
    if (G.bullet) {
      ctx.fillStyle = THEME.accent;
      ctx.fillRect(G.bullet.x - 2, G.bullet.y - 10, 4, 14);
    }

  }

  function drawStars(w, h) {
    ctx.fillStyle = color_mix_alpha(THEME.textDim, 0.04);
    ctx.fillRect(0, 0, w, h);
  }

  // Small helper: hex or rgb() color string -> rgba string at given alpha.
  // Canvas doesn't understand CSS color-mix(), so blend manually.
  function color_mix_alpha(hex, alpha) {
    var c = hexToRgb(hex);
    if (!c) return "rgba(0,0,0," + alpha + ")";
    return "rgba(" + c.r + "," + c.g + "," + c.b + "," + alpha + ")";
  }
  function hexToRgb(hex) {
    if (!hex) return null;
    hex = hex.trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
    var num = parseInt(h, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function drawCannon(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = THEME.text;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(16, 14);
    ctx.lineTo(-16, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = THEME.accent;
    ctx.fillRect(-4, -22, 8, 10);
    ctx.restore();
  }

  // The shield now lives in the HUD as discrete segments, not as a bar painted
  // across the bottom of the playfield.

  function drawTile(tile, x, y, tw, th, reverseMode) {
    var flashing = tile.hitFlash;
    ctx.save();
    ctx.translate(x, y);

    var isCorrectFlash = flashing > 1;      // target being highlighted after a miss
    var isGoodFlash = flashing > 0 && flashing <= 1;
    var isBadFlash = flashing < 0;

    ctx.fillStyle = isCorrectFlash ? color_mix_alpha(THEME.good, 0.3)
      : isGoodFlash ? color_mix_alpha(THEME.good, 0.4)
      : isBadFlash ? color_mix_alpha(THEME.danger, 0.35)
      : color_mix_alpha(THEME.panel, 0.92);
    ctx.strokeStyle = isCorrectFlash ? THEME.accent : THEME.panelBorder;
    ctx.lineWidth = isCorrectFlash ? 2.5 : 1;
    roundRect(ctx, 0, 0, tw, th, 8);
    ctx.fill();
    ctx.stroke();

    var label = reverseMode ? tile.word.def : tile.word.word;
    // Words start large and shrink to fit; reverse-mode definitions start
    // smaller since they are much longer.
    drawFitText(ctx, label, tw - 12, th - 10, reverseMode ? 13 : 20, tw / 2, th / 2);

    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Shrink-to-fit + word-wrap text renderer for canvas tiles.
  // Tries decreasing font sizes until the wrapped text fits within maxW x maxH.
  function drawFitText(ctx, text, maxW, maxH, maxFont, cx, cy) {
    var minFont = 8;
    // Guard: if the caller passes a maxFont below minFont the loop below would
    // never run and `lines` would stay undefined. Always measure at least once.
    var font = Math.max(minFont, maxFont);
    var lines, lineHeight;

    for (;;) {
      ctx.font = "600 " + font + "px " + getComputedFont();
      lines = wrapLines(ctx, text, maxW);
      lineHeight = font * 1.18;
      if (lines.length * lineHeight <= maxH || font <= minFont) break;
      font -= 1;
    }
    // If still doesn't fit at minFont, clip to as many lines as fit and ellipsize last.
    var maxLines = Math.max(1, Math.floor(maxH / lineHeight));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      var last = lines[maxLines - 1];
      while (ctx.measureText(last + "…").width > maxW && last.length > 1) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last + "…";
    }

    ctx.fillStyle = THEME.text;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    var totalH = lines.length * lineHeight;
    var startY = cy - totalH / 2 + lineHeight / 2;
    lines.forEach(function (line, i) {
      ctx.fillText(line, cx, startY + i * lineHeight);
    });
  }

  function getComputedFont() {
    return "system-ui, -apple-system, Helvetica, Arial, sans-serif";
  }

  // Greedy word-wrap: splits text into lines that fit maxWidth given ctx.font.
  function wrapLines(ctx, text, maxWidth) {
    var words = text.split(/\s+/);
    var lines = [];
    var cur = "";
    for (var i = 0; i < words.length; i++) {
      var candidate = cur ? cur + " " + words[i] : words[i];
      if (ctx.measureText(candidate).width <= maxWidth) {
        cur = candidate;
      } else {
        if (cur) lines.push(cur);
        // If a single word is wider than maxWidth, hard-break it.
        if (ctx.measureText(words[i]).width > maxWidth) {
          var broken = hardBreak(ctx, words[i], maxWidth);
          for (var b = 0; b < broken.length - 1; b++) lines.push(broken[b]);
          cur = broken[broken.length - 1];
        } else {
          cur = words[i];
        }
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function hardBreak(ctx, word, maxWidth) {
    var out = [];
    var chunk = "";
    for (var i = 0; i < word.length; i++) {
      var test = chunk + word[i];
      if (ctx.measureText(test).width > maxWidth && chunk) {
        out.push(chunk);
        chunk = word[i];
      } else {
        chunk = test;
      }
    }
    if (chunk) out.push(chunk);
    return out;
  }

  /* ---------------------------------------------------------
     9. PROMPT PANEL / HUD (DOM)
     --------------------------------------------------------- */
  function updatePromptPanel(prompt) {
    var tag = document.getElementById("prompt-tag");
    var text = document.getElementById("prompt-text");
    if (prompt.reverse) {
      tag.textContent = "WORD — find its definition";
      tag.classList.add("reverse");
      text.textContent = prompt.word.word.toUpperCase();
    } else {
      tag.textContent = "DEFINITION";
      tag.classList.remove("reverse");
      text.textContent = prompt.word.def;
    }
  }

  function updateHud() {
    document.getElementById("hud-score").textContent = "Score " + G.score;
    document.getElementById("hud-combo").textContent = "Combo x" + (1 + Math.floor(G.combo * 0.15 * 10) / 10);
    document.getElementById("hud-level").textContent = "Lvl " + G.level;
    document.getElementById("hud-lives").textContent = "♥".repeat(Math.max(0, G.lives));
    var shield = G.shield == null ? SHIELD_MAX : G.shield;
    var shieldEl = document.getElementById("hud-shield");
    shieldEl.textContent = "▮".repeat(Math.max(0, shield)) + "▯".repeat(Math.max(0, SHIELD_MAX - shield));
    shieldEl.classList.toggle("shield-low", shield <= 1);
    var doneDisplay = Math.min(G.originalCount, G.promptsDone + 1);
    document.getElementById("hud-prompt-count").textContent = "Prompt " + doneDisplay + "/" + G.originalCount;
  }

  /* ---------------------------------------------------------
     10. PAUSE / RESUME
     --------------------------------------------------------- */
  function togglePause() {
    if (!G || screensState() === null) return;
    if (screensState() !== "game" && !document.getElementById("screen-pause").classList.contains("active")) return;
    if (document.getElementById("screen-pause").classList.contains("active")) {
      resumeGame();
    } else if (screensState() === "game") {
      pauseGame();
    }
  }

  function pauseGame() {
    if (!G) return;
    G.paused = true;
    showScreenOverlayOn();
  }
  function resumeGame() {
    if (!G) return;
    G.paused = false;
    document.getElementById("screen-pause").classList.remove("active");
    lastTime = 0;
  }
  function showScreenOverlayOn() {
    document.getElementById("screen-pause").classList.add("active");
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden && G && G.running) pauseGame();
  });

  /* ---------------------------------------------------------
     11. END OF ROUND / REPAIR BAY
     --------------------------------------------------------- */
  function endRound() {
    var missedWords = Object.keys(G.roundMisses).map(function (id) { return G.roundMisses[id]; });
    if (missedWords.length === 0) {
      finishRoundSummary();
    } else {
      startRepairBay(missedWords);
    }
  }

  var repair = null;
  function startRepairBay(missedWords) {
    repair = {
      items: shuffle(missedWords.slice()),
      index: 0,
      attempts: 0
    };
    showScreen("repair");
    renderRepairItem();
  }

  function renderRepairItem() {
    var item = repair.items[repair.index];
    document.getElementById("repair-index").textContent = repair.index + 1;
    document.getElementById("repair-total").textContent = repair.items.length;
    document.getElementById("repair-def").textContent = item.word.def;
    document.getElementById("repair-hint").hidden = true;
    document.getElementById("repair-hint").textContent = "";
    document.getElementById("repair-feedback").innerHTML = "";
    var input = document.getElementById("repair-input");
    input.value = "";
    input.disabled = false;
    repair.attempts = 0;
    setTimeout(function () { input.focus(); }, 30);
  }

  function normalizeAnswer(s) {
    return s.trim().toLowerCase();
  }

  function checkRepairAnswer(raw) {
    var item = repair.items[repair.index];
    var target = normalizeAnswer(item.word.word);
    var altTarget = item.word.alt ? normalizeAnswer(item.word.alt) : null;
    var answer = normalizeAnswer(raw);
    var correct = answer === target || (altTarget && answer === altTarget);

    if (correct) {
      document.getElementById("repair-feedback").innerHTML =
        '<span style="color:var(--good)">Correct — ' + escapeHtml(item.word.word) + "</span>";
      document.getElementById("repair-input").disabled = true;
      setTimeout(advanceRepair, 700);
      return;
    }

    repair.attempts++;

    var hintEl = document.getElementById("repair-hint");
    if (repair.attempts === 1) {
      // No letter-level scaffolding on the first miss -- showing the shape of
      // the answer immediately turns recall back into recognition.
      document.getElementById("repair-feedback").innerHTML =
        '<span class="repair-nudge">Not quite. Try again from memory.</span>';
      hintEl.hidden = true;
      return;
    }

    renderLetterFeedback(raw, item.word.word);

    if (repair.attempts >= 5) {
      hintEl.hidden = false;
      hintEl.textContent = "Answer: " + item.word.word + " — type it exactly to continue.";
      repair.forceCopy = true;
      item.neededReveal = true;
    } else if (repair.attempts >= 3) {
      hintEl.hidden = false;
      hintEl.textContent = "Starts with: " + item.word.word[0].toUpperCase();
    }
  }

  function renderLetterFeedback(raw, target) {
    var a = raw.trim().toLowerCase();
    var t = target.toLowerCase();
    var len = Math.max(a.length, t.length);
    var html = "";
    for (var i = 0; i < len; i++) {
      var ch = a[i] !== undefined ? a[i] : "_";
      var cls = (a[i] !== undefined && a[i] === t[i]) ? "letter-correct" : "letter-wrong";
      html += '<span class="letter-box ' + cls + '">' + escapeHtml(ch) + "</span>";
    }
    document.getElementById("repair-feedback").innerHTML = html;
  }

  function advanceRepair() {
    var item = repair.items[repair.index];
    repair.forceCopy = false;
    // Copy-typing a revealed answer is not recall. Requeue that word once at the
    // end of the gate so it has to be produced cold before the round closes.
    if (item && item.neededReveal && !item.requeued) {
      item.requeued = true;
      item.neededReveal = false;
      repair.items.push(item);
    }
    repair.index++;
    if (repair.index >= repair.items.length) {
      repair = null;
      finishRoundSummary();
    } else {
      renderRepairItem();
    }
  }

  function initRepairForm() {
    var form = document.getElementById("repair-form");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = document.getElementById("repair-input");
      var raw = input.value;
      if (!raw.trim()) return;
      if (repair.forceCopy) {
        var target = repair.items[repair.index].word.word;
        if (normalizeAnswer(raw) === normalizeAnswer(target)) {
          document.getElementById("repair-feedback").innerHTML =
            '<span style="color:var(--good)">Correct — ' + escapeHtml(target) + "</span>";
          setTimeout(advanceRepair, 500);
        } else {
          renderLetterFeedback(raw, target);
        }
        input.value = "";
        return;
      }
      checkRepairAnswer(raw);
      input.value = "";
    });
  }

  /* ---------------------------------------------------------
     12. ROUND SUMMARY
     --------------------------------------------------------- */
  function finishRoundSummary() {
    var attempts = G.roundAttempts || 1;
    var accuracy = Math.round((G.roundHits / attempts) * 100);
    accuracy = isFinite(accuracy) ? Math.max(0, Math.min(100, accuracy)) : 100;

    document.getElementById("summary-accuracy").textContent = accuracy + "%";
    document.getElementById("summary-score").textContent = G.score;
    document.getElementById("summary-mastered").textContent = G.roundNewlyMastered;

    var missedIds = Object.keys(G.roundMisses);
    var hardest = "—";
    if (missedIds.length) {
      missedIds.sort(function (a, b) { return G.roundMisses[b].missCount - G.roundMisses[a].missCount; });
      hardest = WORDS_BY_ID[missedIds[0]].word;
    }
    document.getElementById("summary-hardest-word").textContent = hardest;

    var listEl = document.getElementById("summary-word-list");
    listEl.innerHTML = "";
    var allIds = Object.keys(G.roundAllIds);
    allIds.forEach(function (id) {
      var w = WORDS_BY_ID[id];
      var missed = !!G.roundMisses[id];
      var div = document.createElement("div");
      div.className = "swl-item";
      div.innerHTML = '<span class="swl-word' + (missed ? " missed" : "") + '">' + escapeHtml(w.word) +
        '</span> — <span class="swl-def">' + escapeHtml(w.def) + "</span>";
      listEl.appendChild(div);
    });

    // Persist high score / level
    STATE.stats.highScore = Math.max(STATE.stats.highScore || 0, G.score);
    STATE.stats.bestLevel = Math.max(STATE.stats.bestLevel || 1, G.level);
    STATE.stats.totalMastered = countMastered();
    saveState(STATE);

    document.getElementById("summary-title").textContent = "Round " + G.roundIndex + " Complete — Level " + G.level;
    showScreen("summary");
  }

  function goToNextRound() {
    G.level++;
    G.roundIndex++;
    G.score += 0;
    G.combo = 0;
    // Clearing the Repair Bay restores the shield for the next round.
    G.shield = SHIELD_MAX;
    G.running = true;
    startRound();
    showScreen("game");
  }

  /* ---------------------------------------------------------
     13. GAME OVER
     --------------------------------------------------------- */
  function gameOver() {
    STATE.stats.highScore = Math.max(STATE.stats.highScore || 0, G.score);
    STATE.stats.bestLevel = Math.max(STATE.stats.bestLevel || 1, G.level);
    saveState(STATE);
    document.getElementById("gameover-score").textContent = G.score;
    document.getElementById("gameover-level").textContent = G.level;
    showScreen("gameover");
  }

  /* ---------------------------------------------------------
     14. WIRE UP UI
     --------------------------------------------------------- */
  function initUI() {
    document.getElementById("btn-play").addEventListener("click", function () {
      startGame();
    });
    document.getElementById("btn-howto").addEventListener("click", function () { showScreen("howto"); });
    document.getElementById("btn-howto-back").addEventListener("click", function () { showScreen("title"); });

    document.getElementById("btn-reset").addEventListener("click", function () {
      showConfirmOverlay(
        "Reset all progress? This clears every word's spaced-repetition state, your high score, and streak.",
        function () {
          resetProgress();
          refreshTitleScreen();
        }
      );
    });

    document.getElementById("btn-pause").addEventListener("click", pauseGame);
    document.getElementById("btn-resume").addEventListener("click", resumeGame);
    document.getElementById("btn-quit").addEventListener("click", function () {
      resumeGame();
      G.running = false;
      showScreen("title");
      refreshTitleScreen();
    });

    document.getElementById("btn-next-round").addEventListener("click", goToNextRound);
    document.getElementById("btn-summary-title").addEventListener("click", function () {
      G.running = false;
      showScreen("title");
      refreshTitleScreen();
    });

    document.getElementById("btn-gameover-retry").addEventListener("click", function () {
      startGame();
    });
    document.getElementById("btn-gameover-title").addEventListener("click", function () {
      showScreen("title");
      refreshTitleScreen();
    });

    initRepairForm();
  }

  // Minimal non-blocking confirm overlay (no window.confirm per spec).
  function showConfirmOverlay(message, onConfirm) {
    var existing = document.getElementById("confirm-overlay");
    if (existing) existing.remove();
    var div = document.createElement("div");
    div.id = "confirm-overlay";
    div.className = "screen overlay active";
    div.innerHTML =
      '<div class="pause-box"><h2>Are you sure?</h2><p style="color:var(--text-dim)">' +
      escapeHtml(message) +
      '</p><button class="btn btn-danger" id="confirm-yes">Yes, reset</button>' +
      '<button class="btn btn-secondary" id="confirm-no">Cancel</button></div>';
    document.body.appendChild(div);
    document.getElementById("confirm-yes").addEventListener("click", function () {
      div.remove(); onConfirm();
    });
    document.getElementById("confirm-no").addEventListener("click", function () { div.remove(); });
  }

  /* ---------------------------------------------------------
     15. BOOT
     --------------------------------------------------------- */
  function boot() {
    initInput();
    initUI();
    showScreen("loading");
    fetchWords();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
