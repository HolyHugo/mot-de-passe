// Moteur du jeu télévisé "Mot de Passe" (France 2) — Mode Soirée 100 % tactile à voix haute

(function () {
  'use strict';

  const STORAGE_USED = 'mdp_used_words_v2';
  const STORAGE_RECORD = 'mdp_records_v2';
  const STORAGE_SOUND = 'mdp_sound_v1';

  const PYRAMID_LEVELS = [
    { step: 1, amount: 1000, label: '1 000 €', level: 1, diffLabel: 'Accessible', safe: true },
    { step: 2, amount: 5000, label: '5 000 €', level: 1, diffLabel: 'Courant', safe: false },
    { step: 3, amount: 20000, label: '20 000 €', level: [1, 2], diffLabel: 'Classique TV', safe: true },
    { step: 4, amount: 50000, label: '50 000 €', level: 2, diffLabel: 'Confirmé', safe: false },
    { step: 5, amount: 100000, label: '100 000 €', level: [2, 3], diffLabel: 'Sommet', safe: false },
  ];

  const TIMER_CIRCUMFERENCE = 2 * Math.PI * 29; // r = 29

  // ================= CONFIGURATION =================
  const config = {
    partySubmode: 'tv', // 'tv' | 'duo'
    difficulty: 'tv', // 'easy' | 'tv' | 'hard'
    wordCount: 5, // configurable 1..30 (défaut TV : 5 mots)
    tvDuration: 30,
    tvPasses: 1,
    quickFormat: 'express', // 'express' | 'pyramid'
    quickDuration: 30,
    category: 'all',
  };

  let usedPartyKeys = loadValue(STORAGE_USED, []);
  let records = Object.assign({ bestPrize: 0, bestDuoFound: 0, bestDuoTotal: 5 }, loadValue(STORAGE_RECORD, {}));
  let soundEnabled = loadValue(STORAGE_SOUND, true);

  let match = null;
  let round = null;
  let timerInterval = null;

  // ================= DOM =================
  const $ = (id) => document.getElementById(id);

  const screens = {
    home: $('screen-home'),
    handoff: $('screen-handoff'),
    play: $('screen-play'),
    recap: $('screen-recap'),
    scoreboard: $('screen-scoreboard'),
    pyramid: $('screen-pyramid'),
    victory: $('screen-victory'),
  };

  // ================= UTILITAIRES =================
  function loadValue(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function normalizeKey(str) {
    return String(str || '')
      .trim()
      .toUpperCase()
      .replace(/Œ/g, 'OE')
      .replace(/Æ/g, 'AE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9]/g, '');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function formatMoney(amount) {
    return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' €';
  }

  function showScreen(name) {
    Object.entries(screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
    const mainStage = document.querySelector('.main-stage');
    if (mainStage) mainStage.scrollTop = 0;
  }

  function setTopbarContext(text) {
    $('topbar-context').textContent = text;
  }

  // ================= TIRAGE DES MOTS =================
  function getActiveDifficultyLevels() {
    if (config.difficulty === 'easy') return [1];
    if (config.difficulty === 'hard') return [2, 3];
    return [1, 2];
  }

  function resolveRoundLevel(role, defaultLevel) {
    if (config.difficulty === 'easy') return 1;
    if (config.difficulty === 'hard') {
      if (role === 'stage1') return 2;
      if (role === 'stage2' || role === 'pyramid') return 3;
      return [2, 3];
    }
    // Classique TV : 100 % grand public (Manche 1 = Facile, Manche 2 & Duo = Facile + Classique TV)
    if (role === 'stage1') return 1;
    if (role === 'stage2' || role === 'duo') return [1, 2];
    return defaultLevel;
  }

  function drawPartyWords(count, preferredLevel) {
    const usedSet = new Set(usedPartyKeys);
    const bank = window.WORD_BANK || [];
    const byCategory =
      config.category === 'all'
        ? bank
        : bank.filter((item) => item.category === config.category);

    const matchLevel = (list, lvl) => {
      if (!lvl) return list;
      if (Array.isArray(lvl)) return list.filter((item) => lvl.includes(item.level));
      return list.filter((item) => item.level === lvl);
    };

    let candidates = matchLevel(byCategory, preferredLevel).filter(
      (item) => !usedSet.has(normalizeKey(item.word))
    );

    if (candidates.length < count) {
      const extra = byCategory.filter(
        (item) =>
          !usedSet.has(normalizeKey(item.word)) &&
          !candidates.some((c) => c.word === item.word)
      );
      candidates = candidates.concat(shuffle(extra));
    }

    if (candidates.length < count) {
      usedPartyKeys = [];
      saveJson(STORAGE_USED, usedPartyKeys);
      candidates = matchLevel(byCategory, preferredLevel);
      if (candidates.length < count) candidates = byCategory.slice();
    }

    const chosen = [];
    const pickedKeys = new Set();
    const tryPush = (item) => {
      const k = normalizeKey(item.word);
      if (pickedKeys.has(k)) return;
      pickedKeys.add(k);
      chosen.push(item);
    };

    for (const item of shuffle(candidates)) {
      if (chosen.length >= count) break;
      tryPush(item);
    }
    if (chosen.length < count) {
      for (const item of shuffle(bank)) {
        if (chosen.length >= count) break;
        tryPush(item);
      }
    }

    const updated = new Set(usedPartyKeys);
    chosen.forEach((c) => updated.add(normalizeKey(c.word)));
    usedPartyKeys = Array.from(updated);
    saveJson(STORAGE_USED, usedPartyKeys);
    updateWordCounters();
    return chosen;
  }

  function updateWordCounters() {
    const bank = window.WORD_BANK || [];
    const allowedLevels = getActiveDifficultyLevels();
    const filtered = bank.filter(
      (w) =>
        (config.category === 'all' || w.category === config.category) &&
        allowedLevels.includes(w.level)
    );
    const usedSet = new Set(usedPartyKeys);
    const remaining = filtered.filter((w) => !usedSet.has(normalizeKey(w.word))).length;

    const descMap = {
      easy: '100 % mots courants',
      tv: 'Mots TV progressifs',
      hard: 'Vocabulaire exigeant',
    };
    const descEl = $('difficulty-desc');
    if (descEl) descEl.textContent = descMap[config.difficulty] || descMap.tv;

    $('home-word-count').textContent = `${remaining} / ${filtered.length} mots prêts`;
    $('bank-status-text').textContent = `${bank.length} mots français grand public · ${usedPartyKeys.length} déjà tirés`;
  }

  function updateRecordBanner() {
    const parts = [];
    if (records.bestPrize > 0) parts.push(`Record Pyramide : ${formatMoney(records.bestPrize)}`);
    if (records.bestDuoFound > 0) {
      parts.push(`Meilleur Duo : ${records.bestDuoFound}/${records.bestDuoTotal || 5}`);
    }
    $('home-record').textContent = parts.join('  ·  ');
  }

  function setWordCount(nextVal) {
    const clamped = Math.max(1, Math.min(30, parseInt(nextVal, 10) || 5));
    config.wordCount = clamped;
    $('wc-num').textContent = String(clamped);
    $('word-count-display').textContent = `${clamped} mot${clamped > 1 ? 's' : ''}`;
    $('btn-wc-minus').disabled = clamped <= 1;
    $('btn-wc-plus').disabled = clamped >= 30;
    document.querySelectorAll('.wc-preset').forEach((btn) => {
      btn.classList.toggle('active', parseInt(btn.dataset.count, 10) === clamped);
    });
  }

  function syncStartButtonLabel() {
    const btn = $('btn-start-game');
    if (config.partySubmode === 'tv') {
      btn.textContent = "Lancer l'Émission Soirée";
    } else {
      btn.textContent =
        config.quickFormat === 'pyramid' ? 'Lancer la Pyramide' : 'Lancer la partie Duo';
    }
  }

  // ================= INITIALISATION ACCUEIL =================
  function initCategoryChips() {
    const container = $('category-chips');
    container.innerHTML = '';
    Object.entries(window.WORD_CATEGORIES).forEach(([key, meta]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (config.category === key ? ' active' : '');
      btn.textContent = meta.short;
      btn.dataset.cat = key;
      btn.addEventListener('click', () => {
        config.category = key;
        container.querySelectorAll('.chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.cat === key);
        });
        updateWordCounters();
      });
      container.appendChild(btn);
    });
  }

  function syncSoundUI() {
    window.StudioSound.setEnabled(soundEnabled);
    $('icon-sound-on').classList.toggle('hidden', !soundEnabled);
    $('icon-sound-off').classList.toggle('hidden', soundEnabled);
  }

  function initHomeControls() {
    initCategoryChips();
    syncSoundUI();
    setWordCount(config.wordCount);
    updateWordCounters();
    updateRecordBanner();
    syncStartButtonLabel();

    // Nombre de mots configurable (1 à 30)
    $('btn-wc-minus').addEventListener('click', () => setWordCount(config.wordCount - 1));
    $('btn-wc-plus').addEventListener('click', () => setWordCount(config.wordCount + 1));
    document.querySelectorAll('.wc-preset').forEach((btn) => {
      btn.addEventListener('click', () => setWordCount(parseInt(btn.dataset.count, 10)));
    });

    // Onglets Émission TV vs Duo libre
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        config.partySubmode = tab.dataset.submode;
        document.querySelectorAll('.mode-tab').forEach((t) => {
          const isAct = t === tab;
          t.classList.toggle('active', isAct);
          t.setAttribute('aria-selected', String(isAct));
        });
        $('panel-party-tv').classList.toggle('hidden', config.partySubmode !== 'tv');
        $('panel-party-duo').classList.toggle('hidden', config.partySubmode !== 'duo');
        syncStartButtonLabel();
      });
    });

    // Contrôles segmentés
    document.querySelectorAll('.segmented').forEach((group) => {
      const settingKey = group.dataset.setting;
      group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const raw = btn.dataset.value;
          config[settingKey] = /^\d+$/.test(raw) ? parseInt(raw, 10) : raw;

          if (settingKey === 'quickFormat') {
            $('row-quick-duration').classList.toggle('hidden', config.quickFormat !== 'express');
          }
          if (settingKey === 'difficulty') {
            updateWordCounters();
          }
          syncStartButtonLabel();
        });
      });
    });

    // Son
    $('btn-sound').addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      saveJson(STORAGE_SOUND, soundEnabled);
      syncSoundUI();
      if (soundEnabled) window.StudioSound.playPass();
    });

    // Retour accueil
    $('btn-home').addEventListener('click', returnToHome);

    // Modales règles & liste des mots
    $('btn-rules').addEventListener('click', () => {
      updateWordCounters();
      openModal('modal-rules');
    });
    $('btn-home-rules').addEventListener('click', () => {
      updateWordCounters();
      openModal('modal-rules');
    });
    $('btn-wordlist').addEventListener('click', openWordListModal);
    $('btn-home-wordlist').addEventListener('click', openWordListModal);

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    $('btn-reset-used').addEventListener('click', () => {
      usedPartyKeys = [];
      saveJson(STORAGE_USED, usedPartyKeys);
      updateWordCounters();
    });

    // Démarrer
    $('btn-start-game').addEventListener('click', startNewMatch);

    // Contrôles Soirée
    $('btn-reveal-start').addEventListener('click', beginPartyActiveRound);
    $('btn-found').addEventListener('click', () => handlePartyAction('found'));
    $('btn-pass').addEventListener('click', () => handlePartyAction('passed'));
    $('btn-fault').addEventListener('click', () => handlePartyAction('fault'));
    $('btn-pause').addEventListener('click', togglePartyPause);
    $('btn-resume').addEventListener('click', togglePartyPause);
    $('btn-mask-word').addEventListener('click', toggleMaskWord);
    $('btn-use-clue').addEventListener('click', incrementPartyClue);

    // Navigation suite
    $('btn-recap-continue').addEventListener('click', commitRecapAndAdvance);
    $('btn-score-next').addEventListener('click', advanceFromScoreboard);
    $('btn-pyramid-play').addEventListener('click', startPyramidStep);
    $('btn-pyramid-cashout').addEventListener('click', cashoutPyramid);

    $('btn-rematch').addEventListener('click', startNewMatch);
    $('btn-back-menu').addEventListener('click', returnToHome);
  }

  function returnToHome() {
    stopTimer();
    match = null;
    round = null;
    setTopbarContext('Mode Soirée');
    updateWordCounters();
    showScreen('home');
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // ================= MODALE LISTE DES MOTS (100 % TACTILE) =================
  const wlState = {
    initialized: false,
    sortedBank: [],
    level: 'all', // 'all' | '1' | '2' | '3'
    category: 'all',
    alpha: 'all', // 'all' | 'AC' | 'DF' | 'GL' | 'MP' | 'QS' | 'TZ'
    shownLimit: 150,
  };

  const WL_ALPHA_RANGES = {
    AC: /^[A-C]/,
    DF: /^[D-F]/,
    GL: /^[G-L]/,
    MP: /^[M-P]/,
    QS: /^[Q-S]/,
    TZ: /^[T-Z]/,
  };

  const WL_LEVEL_LABELS = {
    1: 'Facile',
    2: 'Classique TV',
    3: 'Difficile',
  };

  function initWordListModal() {
    if (wlState.initialized) return;
    wlState.initialized = true;

    wlState.sortedBank = (window.WORD_BANK || [])
      .slice()
      .sort((a, b) => a.word.localeCompare(b.word, 'fr'));

    // Boutons de niveau
    document.querySelectorAll('#wl-level-tabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        wlState.level = btn.dataset.wlLevel;
        wlState.shownLimit = 150;
        document.querySelectorAll('#wl-level-tabs .seg-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderWordList(true);
      });
    });

    // Puces de thème
    const catContainer = $('wl-cat-chips');
    catContainer.innerHTML = '';
    Object.entries(window.WORD_CATEGORIES || {}).forEach(([key, meta]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (wlState.category === key ? ' active' : '');
      btn.textContent = meta.short;
      btn.dataset.wlCat = key;
      btn.addEventListener('click', () => {
        wlState.category = key;
        wlState.shownLimit = 150;
        catContainer.querySelectorAll('.chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.wlCat === key);
        });
        renderWordList(true);
      });
      catContainer.appendChild(btn);
    });

    // Boutons de plage alphabétique
    document.querySelectorAll('#wl-alpha-tabs .wl-alpha-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        wlState.alpha = btn.dataset.alpha;
        wlState.shownLimit = 150;
        document.querySelectorAll('#wl-alpha-tabs .wl-alpha-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderWordList(true);
      });
    });
  }

  function openWordListModal() {
    if (round && !round.paused && !round.finished) {
      togglePartyPause();
    }
    initWordListModal();
    wlState.shownLimit = 150;
    renderWordList(true);
    openModal('modal-wordlist');
  }

  function renderWordList(resetScroll) {
    const filtered = wlState.sortedBank.filter((item) => {
      if (wlState.level !== 'all' && String(item.level) !== wlState.level) return false;
      if (wlState.category !== 'all' && item.category !== wlState.category) return false;
      if (wlState.alpha !== 'all') {
        const rx = WL_ALPHA_RANGES[wlState.alpha];
        if (rx && !rx.test(normalizeKey(item.word))) return false;
      }
      return true;
    });

    $('wordlist-count-sub').textContent = `${filtered.length} mot${filtered.length > 1 ? 's' : ''} · triés de A à Z`;

    const listEl = $('wordlist-items');
    listEl.innerHTML = '';

    const frag = document.createDocumentFragment();
    const slice = filtered.slice(0, wlState.shownLimit);

    for (const item of slice) {
      const li = document.createElement('li');
      li.className = 'wordlist-row';

      const top = document.createElement('div');
      top.className = 'wordlist-row-top';

      const wordSpan = document.createElement('span');
      wordSpan.className = 'wordlist-word';
      wordSpan.textContent = item.word;

      const badge = document.createElement('span');
      badge.className = `wl-level-badge lvl-${item.level}`;
      badge.textContent = WL_LEVEL_LABELS[item.level] || 'TV';

      top.appendChild(wordSpan);
      top.appendChild(badge);
      li.appendChild(top);

      const forbidden =
        typeof window.getForbiddenWords === 'function'
          ? window.getForbiddenWords(item.word)
          : [];
      if (forbidden.length > 0) {
        const fEl = document.createElement('span');
        fEl.className = 'wordlist-forbidden';
        fEl.textContent = `Interdits : ${forbidden.join(' · ')}`;
        li.appendChild(fEl);
      }

      frag.appendChild(li);
    }

    if (filtered.length > wlState.shownLimit) {
      const remaining = filtered.length - wlState.shownLimit;
      const moreLi = document.createElement('li');
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'btn btn-ghost btn-sm btn-block wordlist-more-btn';
      moreBtn.textContent = `Afficher la suite (+${Math.min(150, remaining)} sur ${remaining} restants)`;
      moreBtn.addEventListener('click', () => {
        wlState.shownLimit += 150;
        renderWordList(false);
      });
      moreLi.appendChild(moreBtn);
      frag.appendChild(moreLi);
    }

    listEl.appendChild(frag);
    if (resetScroll) {
      const scroller = $('wordlist-scroll');
      if (scroller) scroller.scrollTop = 0;
    }
  }

  // ================= DÉMARRAGE D'UNE PARTIE =================
  function startNewMatch() {
    window.StudioSound.init();
    stopTimer();

    const wc = config.wordCount;
    const motPlural = wc > 1 ? 'mots' : 'mot';

    if (config.partySubmode === 'tv') {
      const lvl1 = resolveRoundLevel('stage1', 1);
      const lvl2 = resolveRoundLevel('stage2', 2);
      const queue = [];
      for (let p = 1; p <= config.tvPasses; p++) {
        queue.push({ stage: 1, passNum: p, team: 'A', ptsPerWord: 1, level: lvl1, wordCount: wc, duration: config.tvDuration });
        queue.push({ stage: 1, passNum: p, team: 'B', ptsPerWord: 1, level: lvl1, wordCount: wc, duration: config.tvDuration });
      }
      for (let p = 1; p <= config.tvPasses; p++) {
        queue.push({ stage: 2, passNum: p, team: 'A', ptsPerWord: 2, level: lvl2, wordCount: wc, duration: config.tvDuration });
        queue.push({ stage: 2, passNum: p, team: 'B', ptsPerWord: 2, level: lvl2, wordCount: wc, duration: config.tvDuration });
      }

      match = {
        mode: 'tv',
        wordCount: wc,
        teams: {
          A: { name: 'Équipe Bleue', score: 0, color: 'blue', foundTotal: 0, faultTotal: 0 },
          B: { name: 'Équipe Rouge', score: 0, color: 'red', foundTotal: 0, faultTotal: 0 },
        },
        queue,
        queueIndex: 0,
        suddenDeath: false,
        suddenDeathScores: { A: null, B: null },
        winnerTeam: null,
        pyramid: null,
        totalFound: 0,
        totalPlayed: 0,
      };

      setTopbarContext('Émission TV');
      prepareNextTvTurn();
    } else {
      match = {
        mode: 'quick',
        quickFormat: config.quickFormat,
        wordCount: wc,
        duoName: 'Notre Duo',
        totalFound: 0,
        totalPlayed: 0,
        pyramid: null,
      };

      if (config.quickFormat === 'pyramid') {
        setTopbarContext('Grande Finale');
        enterPyramid('Notre Duo', 'gold');
      } else {
        setTopbarContext(`Duo · ${wc} ${motPlural}`);
        prepareHandoff({
          kind: 'quick-express',
          kicker: `SOIRÉE DUO · ${wc} ${motPlural.toUpperCase()}`,
          teamName: 'Notre Duo',
          teamColor: 'gold',
          instruction: "Passez le téléphone au Donneur d'indices",
          sub: 'Un seul mot d’indice à voix haute (max 3 par mot), puis appuyez sur Trouvé !',
          wordCount: wc,
          duration: config.quickDuration,
          ptsLabel: `${wc} ${motPlural}`,
          ptsPerWord: 1,
          level: resolveRoundLevel('duo', 1),
        });
      }
    }
  }

  // ================= SÉQUENÇAGE MODE SOIRÉE =================
  function prepareNextTvTurn() {
    const turn = match.queue[match.queueIndex];
    const teamObj = match.teams[turn.team];
    const isStage2 = turn.stage === 2;
    const roleHint = isStage2
      ? 'Inversez les rôles ! Le Devineur devient Donneur d’indices.'
      : "Passez le téléphone au Donneur d'indices";

    prepareHandoff({
      kind: 'tv-qualif',
      turn,
      kicker: `MANCHE ${turn.stage} · ${isStage2 ? 'POINTS DOUBLÉS' : 'QUALIFICATION'}`,
      teamName: teamObj.name,
      teamColor: teamObj.color,
      instruction: roleHint,
      sub: isStage2
        ? 'Mots plus subtils : chaque mot trouvé rapporte 2 points !'
        : "Le Devineur ne doit pas voir l'écran. 1 seul mot d'indice à voix haute (max 3 par mot).",
      wordCount: turn.wordCount,
      duration: turn.duration,
      ptsLabel: `+${turn.ptsPerWord} pt${turn.ptsPerWord > 1 ? 's' : ''}`,
      ptsPerWord: turn.ptsPerWord,
      level: turn.level,
    });
  }

  function prepareSuddenDeathTurn(teamKey) {
    const teamObj = match.teams[teamKey];
    prepareHandoff({
      kind: 'sudden-death',
      teamKey,
      kicker: 'MORT SUBITE · ÉGALITÉ PARFAITE',
      teamName: teamObj.name,
      teamColor: teamObj.color,
      instruction: 'Série décisive pour aller en Finale !',
      sub: '3 mots en 20 secondes. L’équipe qui en trouve le plus (ou le plus vite) va en Finale !',
      wordCount: 3,
      duration: 20,
      ptsLabel: 'Décisif',
      ptsPerWord: 1,
      level: 2,
    });
  }

  function prepareHandoff(spec) {
    round = {
      spec,
      items: [],
      queueIndices: [],
      currentIdx: 0,
      remainingSec: spec.duration,
      totalSec: spec.duration,
      paused: false,
      masked: false,
      finished: false,
    };

    $('handoff-phase').textContent = spec.kicker;
    $('handoff-team-name').textContent = spec.teamName;
    const dot = $('handoff-team-dot');
    dot.className = 'team-dot' + (spec.teamColor === 'red' ? ' is-red' : spec.teamColor === 'gold' ? ' is-gold' : '');

    $('handoff-instruction').textContent = spec.instruction;
    $('handoff-sub').textContent = spec.sub;
    $('handoff-words-num').textContent = String(spec.wordCount);
    $('handoff-time-num').textContent = `${spec.duration} s`;
    $('handoff-pts-num').textContent = spec.ptsLabel;

    showScreen('handoff');
  }

  function beginPartyActiveRound() {
    window.StudioSound.playStart();

    const spec = round.spec;
    const drawn = drawPartyWords(spec.wordCount, spec.level);

    round.items = drawn.map((d) => ({
      word: d.word,
      category: d.category,
      status: 'pending',
      cluesUsed: 0,
      revisited: false,
    }));
    round.queueIndices = round.items.map((_, i) => i);
    round.currentIdx = round.queueIndices[0];
    round.remainingSec = spec.duration;
    round.paused = false;
    round.masked = false;
    round.finished = false;

    const teamTag = $('play-team-tag');
    teamTag.textContent = spec.teamName;
    teamTag.className = 'hud-team-tag is-' + spec.teamColor;
    $('play-round-sub').textContent = spec.kicker.split('·')[0].trim();

    $('pause-overlay').classList.add('hidden');
    $('icon-pause').classList.remove('hidden');
    $('icon-play').classList.add('hidden');

    renderPartyProgress();
    renderPartyCard();
    updatePartyTimerDisplay();
    showScreen('play');
    startTimer();
  }

  function renderPartyProgress() {
    const bar = $('word-progress-bar');
    bar.innerHTML = '';
    bar.classList.toggle('is-dense', round.items.length >= 12);
    round.items.forEach((item, idx) => {
      const slot = document.createElement('div');
      slot.className = 'wp-slot';
      if (idx === round.currentIdx && !round.finished) {
        slot.classList.add('is-current');
      } else if (item.status === 'found') {
        slot.classList.add('is-found');
      } else if (item.status === 'passed') {
        slot.classList.add('is-passed');
      } else if (item.status === 'fault') {
        slot.classList.add('is-fault');
      }
      bar.appendChild(slot);
    });
  }

  function renderPartyCard(animClass = '') {
    const item = round.items[round.currentIdx];
    if (!item) return;

    const card = $('password-card');
    card.classList.remove('anim-found', 'anim-fault', 'anim-pass');
    if (animClass) {
      void card.offsetWidth;
      card.classList.add(animClass);
    }

    $('card-index').textContent = `MOT ${round.currentIdx + 1} / ${round.items.length}`;
    const catMeta = window.WORD_CATEGORIES[item.category];
    $('card-category').textContent = catMeta ? catMeta.short : 'CLASSIQUE';

    const wordEl = $('password-word');
    wordEl.textContent = item.word;
    wordEl.classList.toggle('is-long', item.word.length >= 11);

    wordEl.classList.toggle('hidden', round.masked);
    $('password-masked').classList.toggle('hidden', !round.masked);
    $('passed-return-tag').classList.toggle('hidden', !item.revisited || round.masked);

    // Mots interdits les plus proches (masqués si le mot est masqué)
    const forbiddenBox = $('forbidden-box');
    const forbiddenChips = $('forbidden-chips');
    forbiddenBox.classList.toggle('hidden', round.masked);
    if (!round.masked) {
      const forbidden =
        typeof window.getForbiddenWords === 'function'
          ? window.getForbiddenWords(item.word)
          : [];
      forbiddenChips.innerHTML = '';
      if (forbidden.length > 0) {
        forbidden.forEach((fw) => {
          const span = document.createElement('span');
          span.className = 'forbidden-chip';
          span.textContent = fw;
          forbiddenChips.appendChild(span);
        });
      } else {
        const note = document.createElement('span');
        note.className = 'forbidden-fallback';
        note.textContent = 'Même famille · Pluriel · Mot composé';
        forbiddenChips.appendChild(note);
      }
    }

    // Compteur officiel des 3 indices par mot
    const dots = $('clue-dots').children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('used', i < item.cluesUsed);
      dots[i].classList.toggle('maxed', item.cluesUsed >= 3 && i < item.cluesUsed);
    }
    const btnClue = $('btn-use-clue');
    btnClue.disabled = item.cluesUsed >= 3;
    btnClue.textContent = item.cluesUsed >= 3 ? '3/3 max' : `+1 indice (${item.cluesUsed}/3)`;
  }

  function incrementPartyClue() {
    if (!round || round.paused || round.finished) return;
    const item = round.items[round.currentIdx];
    if (!item || item.cluesUsed >= 3) return;
    item.cluesUsed += 1;
    window.StudioSound.playTick(item.cluesUsed === 3);
    renderPartyCard();
  }

  function toggleMaskWord() {
    if (!round || round.finished) return;
    round.masked = !round.masked;
    renderPartyCard();
  }

  function togglePartyPause() {
    if (!round || round.finished) return;
    round.paused = !round.paused;
    $('pause-overlay').classList.toggle('hidden', !round.paused);
    $('icon-pause').classList.toggle('hidden', round.paused);
    $('icon-play').classList.toggle('hidden', !round.paused);
  }

  function handlePartyAction(actionType) {
    if (!round || round.paused || round.finished) return;

    const currentPos = round.queueIndices.indexOf(round.currentIdx);
    const item = round.items[round.currentIdx];
    if (!item) return;

    round.masked = false;

    if (actionType === 'found') {
      item.status = 'found';
      window.StudioSound.playFound();
      if (currentPos !== -1) round.queueIndices.splice(currentPos, 1);
    } else if (actionType === 'fault') {
      item.status = 'fault';
      window.StudioSound.playFault();
      if (currentPos !== -1) round.queueIndices.splice(currentPos, 1);
    } else if (actionType === 'passed') {
      item.status = 'passed';
      item.revisited = true;
      window.StudioSound.playPass();
      if (round.queueIndices.length > 1 && currentPos !== -1) {
        const [moved] = round.queueIndices.splice(currentPos, 1);
        round.queueIndices.push(moved);
      } else if (currentPos !== -1) {
        round.queueIndices.splice(currentPos, 1);
      }
    }

    if (round.queueIndices.length === 0) {
      finishRound(true);
      return;
    }

    round.currentIdx = round.queueIndices[0];
    renderPartyProgress();
    renderPartyCard(
      actionType === 'found' ? 'anim-found' : actionType === 'fault' ? 'anim-fault' : 'anim-pass'
    );
  }

  function updatePartyTimerDisplay() {
    if (!round) return;
    const sec = round.remainingSec;
    const ratio = Math.max(0, sec / round.totalSec);
    const circle = $('timer-circle');
    circle.style.strokeDasharray = String(TIMER_CIRCUMFERENCE);
    circle.style.strokeDashoffset = String(TIMER_CIRCUMFERENCE * (1 - ratio));
    $('timer-digits').textContent = String(sec);
    const wrap = $('timer-wrap');
    wrap.classList.toggle('is-warning', sec <= 10 && sec > 5);
    wrap.classList.toggle('is-danger', sec <= 5);
  }

  // ================= CHRONOMÈTRE =================
  function startTimer() {
    stopTimer();
    timerInterval = setInterval(() => {
      if (!round || round.paused || round.finished) return;

      round.remainingSec = Math.max(0, round.remainingSec - 1);
      updatePartyTimerDisplay();

      if (round.remainingSec > 0 && round.remainingSec <= 5) {
        window.StudioSound.playTick(round.remainingSec <= 3);
      }

      if (round.remainingSec <= 0) {
        finishRound(false);
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // ================= FIN DE SÉRIE & RÉCAPITULATIF =================
  function finishRound(clearedEarly) {
    stopTimer();
    round.finished = true;
    round.clearedEarly = clearedEarly;

    const foundCount = round.items.filter((i) => i.status === 'found').length;
    if (foundCount === round.items.length) {
      window.StudioSound.playVictory();
    } else {
      window.StudioSound.playTimeUp();
    }

    renderRecapScreen();
    showScreen('recap');
  }

  function renderRecapScreen() {
    const spec = round.spec;
    const total = round.items.length;
    const foundCount = round.items.filter((i) => i.status === 'found').length;
    const gainedPts = foundCount * spec.ptsPerWord;

    if (spec.kind === 'pyramid-step') {
      const wonStep = foundCount === total;
      $('recap-kicker').textContent = `PALIER ${spec.pyramidStep.step} · ${spec.pyramidStep.label}`;
      $('recap-headline').textContent = wonStep
        ? `Palier ${spec.pyramidStep.label} remporté !`
        : `${foundCount} mot${foundCount > 1 ? 's' : ''} sur ${total} trouvé${foundCount > 1 ? 's' : ''}`;
      $('recap-points').textContent = wonStep
        ? `Bravo ! Il restait ${round.remainingSec} s au chrono.`
        : `Il fallait les ${total} mots pour franchir ce palier.`;
    } else {
      $('recap-kicker').textContent = round.clearedEarly ? 'SÉRIE TERMINÉE' : 'TEMPS ÉCOULÉ !';
      $('recap-headline').textContent =
        foundCount === total
          ? `Sans-faute ! ${foundCount} sur ${total} !`
          : `${foundCount} mot${foundCount > 1 ? 's' : ''} sur ${total} trouvé${foundCount > 1 ? 's' : ''}`;

      if (spec.kind === 'tv-qualif') {
        $('recap-points').textContent = `+${gainedPts} point${gainedPts > 1 ? 's' : ''} pour ${spec.teamName}`;
      } else if (spec.kind === 'sudden-death') {
        $('recap-points').textContent = `${foundCount}/${total} · Temps restant : ${round.remainingSec} s`;
      } else {
        $('recap-points').textContent = `Temps restant : ${round.remainingSec} s`;
      }
    }

    const list = $('recap-list');
    list.innerHTML = '';

    const cycleOrder = ['found', 'passed', 'fault'];
    const labels = {
      found: 'Trouvé',
      passed: 'Passé',
      fault: 'Faute',
      pending: 'Non vu',
    };

    round.items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'recap-item';
      li.innerHTML = `
        <div class="recap-word-col">
          <span class="recap-word">${item.word}</span>
        </div>
        <span class="status-pill ${item.status === 'pending' ? 'unseen' : item.status}">
          ${labels[item.status] || 'Non vu'}
        </span>
      `;
      li.addEventListener('click', () => {
        const curIdx = cycleOrder.indexOf(item.status);
        item.status = cycleOrder[(curIdx + 1) % cycleOrder.length];
        renderRecapScreen();
      });
      list.appendChild(li);
    });
  }

  function commitRecapAndAdvance() {
    const spec = round.spec;
    const foundCount = round.items.filter((i) => i.status === 'found').length;
    const faultCount = round.items.filter((i) => i.status === 'fault').length;
    const total = round.items.length;

    match.totalFound += foundCount;
    match.totalPlayed += total;

    // 1. Pyramide Finale
    if (spec.kind === 'pyramid-step') {
      const wonStep = foundCount === total;
      const p = match.pyramid;

      if (wonStep) {
        p.currentPrize = spec.pyramidStep.amount;
        if (spec.pyramidStep.safe) {
          p.safePrize = spec.pyramidStep.amount;
        }
        p.currentStepIndex += 1;

        if (p.currentStepIndex >= PYRAMID_LEVELS.length) {
          recordBestPrize(p.currentPrize);
          showVictory({
            kicker: 'JACKPOT HISTORIQUE !',
            title: `${p.teamName} décroche le sommet !`,
            prize: formatMoney(p.currentPrize),
            summary: 'Tous les paliers de la Pyramide ont été franchis sans faillir. Un exploit digne du plateau !',
            confetti: true,
          });
        } else {
          renderPyramidScreen();
          showScreen('pyramid');
        }
      } else {
        const finalPrize = p.safePrize;
        recordBestPrize(finalPrize);
        showVictory({
          kicker: 'FIN DE LA GRANDE FINALE',
          title: finalPrize > 0 ? `Bien joué ${p.teamName} !` : `Dommage ${p.teamName} !`,
          prize: formatMoney(finalPrize),
          summary:
            finalPrize > 0
              ? `Le palier ${spec.pyramidStep.label} vous résiste, mais vous repartez avec votre palier de sécurité de ${formatMoney(finalPrize)} !`
              : `Le palier ${spec.pyramidStep.label} n'a pas été franchi cette fois. Prenez votre revanche !`,
          confetti: finalPrize >= 20000,
        });
      }
      return;
    }

    // 2. Qualifications Émission TV
    if (spec.kind === 'tv-qualif') {
      const teamObj = match.teams[spec.turn.team];
      teamObj.score += foundCount * spec.ptsPerWord;
      teamObj.foundTotal += foundCount;
      teamObj.faultTotal += faultCount;

      const prevStage = spec.turn.stage;
      match.queueIndex += 1;

      if (match.queueIndex >= match.queue.length) {
        showScoreboard('end-qualif');
      } else {
        const nextStage = match.queue[match.queueIndex].stage;
        showScoreboard(nextStage !== prevStage ? 'between-stages' : 'mid-stage');
      }
      return;
    }

    // 3. Mort Subite
    if (spec.kind === 'sudden-death') {
      match.suddenDeathScores[spec.teamKey] = {
        found: foundCount,
        timeLeft: round.remainingSec,
      };

      if (spec.teamKey === 'A') {
        prepareSuddenDeathTurn('B');
      } else {
        const a = match.suddenDeathScores.A;
        const b = match.suddenDeathScores.B;
        if (a.found > b.found || (a.found === b.found && a.timeLeft > b.timeLeft)) {
          match.winnerTeam = 'A';
          showScoreboard('sudden-winner');
        } else if (b.found > a.found || (b.found === a.found && b.timeLeft > a.timeLeft)) {
          match.winnerTeam = 'B';
          showScoreboard('sudden-winner');
        } else {
          match.suddenDeathScores = { A: null, B: null };
          showScoreboard('end-qualif');
        }
      }
      return;
    }

    // 4. Duo libre
    if (spec.kind === 'quick-express') {
      const prevRatio = (records.bestDuoFound || 0) / (records.bestDuoTotal || 5);
      const curRatio = total > 0 ? foundCount / total : 0;
      if (curRatio > prevRatio || (curRatio === prevRatio && foundCount > (records.bestDuoFound || 0))) {
        records.bestDuoFound = foundCount;
        records.bestDuoTotal = total;
        saveJson(STORAGE_RECORD, records);
        updateRecordBanner();
      }

      const perfect = foundCount === total;
      showVictory({
        kicker: 'SÉRIE DUO TERMINÉE',
        title: perfect ? 'Sans-faute !' : 'Belle série !',
        prize: `${foundCount} / ${total}`,
        summary: perfect
          ? `Tous les mots de passe trouvés avec ${round.remainingSec} s d'avance !`
          : `Vous avez trouvé ${foundCount} mot${foundCount > 1 ? 's' : ''} sur ${total}. Enchaînez une nouvelle série !`,
        confetti: perfect || curRatio >= 0.8,
      });
    }
  }

  // ================= TABLEAU DES SCORES =================
  function showScoreboard(state) {
    match.scoreboardState = state;
    const a = match.teams.A;
    const b = match.teams.B;

    $('score-name-a').textContent = a.name;
    $('score-name-b').textContent = b.name;
    $('score-val-a').textContent = String(a.score);
    $('score-val-b').textContent = String(b.score);

    $('score-card-a').classList.toggle('is-leader', a.score > b.score);
    $('score-card-b').classList.toggle('is-leader', b.score > a.score);

    if (state === 'mid-stage') {
      const nextTurn = match.queue[match.queueIndex];
      const nextTeam = match.teams[nextTurn.team];
      $('score-kicker').textContent = `MANCHE ${nextTurn.stage} EN COURS`;
      $('score-title').textContent = 'Score du duel';
      $('score-subtitle').textContent = 'La pression monte sur le plateau !';
      $('score-next-text').textContent = `Au tour de ${nextTeam.name} (${nextTurn.wordCount} mot${nextTurn.wordCount > 1 ? 's' : ''} · +${nextTurn.ptsPerWord} pt${nextTurn.ptsPerWord > 1 ? 's' : ''}/mot).`;
      $('btn-score-next').textContent = `Tour de ${nextTeam.name}`;
    } else if (state === 'between-stages') {
      $('score-kicker').textContent = 'FIN DE LA MANCHE 1';
      $('score-title').textContent = 'Place à la Manche 2 !';
      $('score-subtitle').textContent = 'Les rôles s’inversent dans chaque équipe : le Devineur devient Donneur d’indices.';
      $('score-next-text').textContent = 'En Manche 2, les mots sont plus subtils mais chaque mot trouvé vaut 2 POINTS !';
      $('btn-score-next').textContent = 'Lancer la Manche 2 (×2)';
    } else if (state === 'end-qualif') {
      if (a.score === b.score) {
        match.suddenDeath = true;
        $('score-kicker').textContent = 'ÉGALITÉ PARFAITE !';
        $('score-title').textContent = 'Place à la Mort Subite';
        $('score-subtitle').textContent = `Les deux équipes sont à ${a.score} points !`;
        $('score-next-text').textContent = 'Chaque équipe joue 3 mots en 20 secondes. La meilleure (ou la plus rapide) accède à la Grande Finale !';
        $('btn-score-next').textContent = 'Lancer la Mort Subite';
      } else {
        match.winnerTeam = a.score > b.score ? 'A' : 'B';
        const winner = match.teams[match.winnerTeam];
        $('score-kicker').textContent = 'QUALIFICATION TERMINÉE';
        $('score-title').textContent = `${winner.name} va en Finale !`;
        $('score-subtitle').textContent = `Victoire ${Math.max(a.score, b.score)} à ${Math.min(a.score, b.score)}.`;
        $('score-next-text').textContent = `${winner.name} va maintenant affronter la Pyramide des Gains jusqu'à 100 000 € !`;
        $('btn-score-next').textContent = 'Entrer en Grande Finale';
      }
    } else if (state === 'sudden-winner') {
      const winner = match.teams[match.winnerTeam];
      const sdA = match.suddenDeathScores.A;
      const sdB = match.suddenDeathScores.B;
      $('score-kicker').textContent = 'MORT SUBITE REMPORTÉE';
      $('score-title').textContent = `${winner.name} va en Finale !`;
      $('score-subtitle').textContent = `${a.name} : ${sdA.found}/3 (${sdA.timeLeft}s) · ${b.name} : ${sdB.found}/3 (${sdB.timeLeft}s)`;
      $('score-next-text').textContent = `${winner.name} remporte le duel décisif et accède à la Grande Finale !`;
      $('btn-score-next').textContent = 'Entrer en Grande Finale';
    }

    showScreen('scoreboard');
  }

  function advanceFromScoreboard() {
    const state = match.scoreboardState;
    if (state === 'mid-stage' || state === 'between-stages') {
      prepareNextTvTurn();
    } else if (state === 'end-qualif' && match.suddenDeath && !match.winnerTeam) {
      prepareSuddenDeathTurn('A');
    } else {
      const winner = match.teams[match.winnerTeam];
      setTopbarContext('La Grande Finale');
      enterPyramid(winner.name, winner.color);
    }
  }

  // ================= LA GRANDE FINALE (PYRAMIDE) =================
  function enterPyramid(teamName, teamColor) {
    match.pyramid = {
      teamName,
      teamColor,
      currentStepIndex: 0,
      currentPrize: 0,
      safePrize: 0,
    };
    renderPyramidScreen();
    showScreen('pyramid');
  }

  function renderPyramidScreen() {
    const p = match.pyramid;
    const activeLevel = PYRAMID_LEVELS[p.currentStepIndex];
    const wc = match.wordCount || config.wordCount || 5;
    const motPlural = wc > 1 ? 'mots' : 'mot';

    $('pyramid-team-name').textContent = `${p.teamName} en Finale`;
    $('pyramid-sub').textContent =
      p.currentStepIndex === 0
        ? `${wc} ${motPlural} en 60 secondes (3 indices max par mot) pour gravir la Pyramide !`
        : `Palier validé ! Sécurisez ${formatMoney(p.currentPrize)} ou tentez les ${activeLevel.label} !`;

    const ladder = $('pyramid-ladder');
    ladder.innerHTML = '';

    PYRAMID_LEVELS.forEach((lvl, idx) => {
      const li = document.createElement('li');
      li.className = 'pyramid-step';
      if (idx < p.currentStepIndex) li.classList.add('is-cleared');
      if (idx === p.currentStepIndex) li.classList.add('is-current');

      li.innerHTML = `
        <div class="step-left">
          <span class="step-num">${idx < p.currentStepIndex ? '✓' : lvl.step}</span>
          <span class="step-diff">${lvl.diffLabel}${lvl.safe ? '<span class="step-safe-tag">· Palier sûr</span>' : ''}</span>
        </div>
        <span class="step-amount">${lvl.label}</span>
      `;
      ladder.appendChild(li);
    });

    $('pyramid-current-prize').textContent = formatMoney(p.currentPrize);
    $('pyramid-safe-prize').textContent = formatMoney(p.safePrize);

    $('btn-pyramid-play').textContent = `Tenter le palier ${activeLevel.label}`;
    const cashoutBtn = $('btn-pyramid-cashout');
    if (p.currentPrize > 0) {
      cashoutBtn.classList.remove('hidden');
      cashoutBtn.textContent = `Sécuriser et repartir avec ${formatMoney(p.currentPrize)}`;
    } else {
      cashoutBtn.classList.add('hidden');
    }
  }

  function startPyramidStep() {
    const p = match.pyramid;
    const lvl = PYRAMID_LEVELS[p.currentStepIndex];
    const wc = match.wordCount || config.wordCount || 5;
    const motPlural = wc > 1 ? 'mots' : 'mot';

    prepareHandoff({
      kind: 'pyramid-step',
      pyramidStep: lvl,
      kicker: `FINALE · PALIER ${lvl.step} (${lvl.label})`,
      teamName: p.teamName,
      teamColor: p.teamColor,
      instruction: `Prêt pour les ${lvl.label} ?`,
      sub: `${wc} ${motPlural} à trouver en 60 secondes. Maximum 3 indices par mot !`,
      wordCount: wc,
      duration: 60,
      ptsLabel: lvl.label,
      ptsPerWord: 1,
      level: resolveRoundLevel('pyramid', lvl.level),
    });
  }

  function cashoutPyramid() {
    const p = match.pyramid;
    recordBestPrize(p.currentPrize);
    window.StudioSound.playVictory();
    showVictory({
      kicker: 'GAINS SÉCURISÉS !',
      title: `Bravo ${p.teamName} !`,
      prize: formatMoney(p.currentPrize),
      summary: `Belle maîtrise du risque ! Vous quittez le plateau avec ${formatMoney(p.currentPrize)} en poche.`,
      confetti: true,
    });
  }

  function recordBestPrize(amount) {
    if (amount > (records.bestPrize || 0)) {
      records.bestPrize = amount;
      saveJson(STORAGE_RECORD, records);
      updateRecordBanner();
    }
  }

  // ================= ÉCRAN VICTOIRE & CONFETTIS =================
  function showVictory({ kicker, title, prize, summary, confetti }) {
    $('victory-kicker').textContent = kicker;
    $('victory-title').textContent = title;
    $('victory-prize').textContent = prize;
    $('victory-summary').textContent = summary;

    const accuracy =
      match.totalPlayed > 0
        ? Math.round((match.totalFound / match.totalPlayed) * 100)
        : 0;

    $('victory-stats').innerHTML = `
      <div class="v-stat"><strong>${match.totalFound}</strong><span>Mots trouvés</span></div>
      <div class="v-stat"><strong>${match.totalPlayed}</strong><span>Mots joués</span></div>
      <div class="v-stat"><strong>${accuracy} %</strong><span>Réussite</span></div>
    `;

    showScreen('victory');
    if (confetti) launchConfetti();
  }

  function launchConfetti() {
    const canvas = $('confetti-canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#f7d77e', '#eab949', '#17b370', '#2b7df0', '#e34949', '#fbf8f1'];
    const particles = Array.from({ length: 85 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 140,
      w: 6 + Math.random() * 6,
      h: 10 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 3.6,
      vy: 2.6 + Math.random() * 4.2,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
    }));

    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.055;
        p.rot += p.vrot;
        if (frame > 95) p.alpha = Math.max(0, p.alpha - 0.025);

        if (p.alpha > 0 && p.y < canvas.height + 40) {
          alive++;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      frame++;
      if (alive > 0 && frame < 180) {
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    requestAnimationFrame(tick);
  }

  document.addEventListener('DOMContentLoaded', () => {
    initHomeControls();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
})();
