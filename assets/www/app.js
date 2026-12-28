(function () {
  'use strict';

  const E = window.CasinoEngine;
  const A = window.CasinoAudio;

  const STARTING_BANKROLL = 1000;
  const MIN_BET = 5;
  const STORAGE_KEY = 'trueodds_casino_state_v1';

  const SUIT_SYMBOL = {
    spades: '♠',
    hearts: '♥',
    diamonds: '♦',
    clubs: '♣',
  };

  function defaultStats() {
    return {
      totalWagered: 0,
      totalReturned: 0,
      peakBankroll: STARTING_BANKROLL,
      refills: 0,
      currentStreak: 0,
      bestStreak: 0,
      bjHands: 0,
      bjWins: 0,
      bjBlackjacks: 0,
      bjPushes: 0,
      bjLosses: 0,
      bjSurrenders: 0,
      rlSpins: 0,
      rlWagered: 0,
      rlReturned: 0,
      rlLaPartageSaves: 0,
      sbSpins: 0,
      sbWagered: 0,
      sbReturned: 0,
      sbBonuses: 0,
    };
  }

  let state = {
    bankroll: STARTING_BANKROLL,
    soundEnabled: true,
    showHint: false,
    laPartage: false,
    sbTurbo: false,
    lastBjBet: 25,
    lastRlBets: [],
    rlHistory: [],
    stats: defaultStats(),
  };

  function loadState() {
    try {
      let raw = '';
      if (window.AndroidBridge && typeof window.AndroidBridge.loadState === 'function') {
        raw = window.AndroidBridge.loadState();
      } else {
        raw = localStorage.getItem(STORAGE_KEY) || '';
      }
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.bankroll === 'number' && !isNaN(parsed.bankroll)) {
          state.bankroll = parsed.bankroll;
        }
        state.soundEnabled = parsed.soundEnabled !== false;
        state.showHint = !!parsed.showHint;
        state.laPartage = !!parsed.laPartage;
        state.sbTurbo = !!parsed.sbTurbo;
        state.lastBjBet = Number(parsed.lastBjBet) || 25;
        state.lastRlBets = Array.isArray(parsed.lastRlBets) ? parsed.lastRlBets : [];
        state.rlHistory = Array.isArray(parsed.rlHistory) ? parsed.rlHistory.slice(0, 12) : [];
        state.stats = Object.assign(defaultStats(), parsed.stats || {});
      }
    } catch (_) {
      // Ignore corrupt saved state
    }
    A.setEnabled(state.soundEnabled);
  }

  function saveState() {
    if (state.bankroll > state.stats.peakBankroll) {
      state.stats.peakBankroll = state.bankroll;
    }
    try {
      const raw = JSON.stringify(state);
      if (window.AndroidBridge && typeof window.AndroidBridge.saveState === 'function') {
        window.AndroidBridge.saveState(raw);
      } else {
        localStorage.setItem(STORAGE_KEY, raw);
      }
    } catch (_) {}
  }

  function fmtMoney(num) {
    const rounded = Math.round(num * 100) / 100;
    const isInt = Math.abs(rounded - Math.round(rounded)) < 0.001;
    const abs = Math.abs(rounded);
    const formatted = isInt
      ? Math.round(abs).toLocaleString('en-US')
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (rounded < 0 ? '-$' : '$') + formatted;
  }

  function fmtChipShort(val) {
    if (val >= 1000) {
      const k = val / 1000;
      return Number.isInteger(k) ? k + 'K' : k.toFixed(1) + 'K';
    }
    return String(val);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function updateBankrollUI() {
    document.getElementById('bankroll-value').textContent = fmtMoney(state.bankroll);
  }

  function checkAutoRefill(isRoundActive) {
    if (isRoundActive) return;
    if (state.bankroll < MIN_BET) {
      state.bankroll = STARTING_BANKROLL;
      state.stats.refills += 1;
      saveState();
      updateBankrollUI();
      A.refill();
      showToast('Free $1,000 chip refill!');
    }
  }

  // =========================================================================
  // NAVIGATION & HEADER
  // =========================================================================
  let currentView = 'blackjack';
  function switchView(target) {
    currentView = target;
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById('view-' + target).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.target === target);
    });
    if (target === 'stats') {
      renderStats();
    } else if (target === 'roulette') {
      drawRouletteWheel(wheelAngle);
    }
  }

  window.__handleBack = function () {
    if (currentView !== 'blackjack') {
      switchView('blackjack');
      return true;
    }
    return false;
  };

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.target));
  });

  const soundBtn = document.getElementById('sound-toggle');
  function updateSoundIcon() {
    soundBtn.textContent = state.soundEnabled ? '🔊' : '🔇';
  }
  soundBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    A.setEnabled(state.soundEnabled);
    updateSoundIcon();
    saveState();
  });

  // =========================================================================
  // BLACKJACK CONTROLLER
  // =========================================================================
  let bj = {
    shoe: E.createShoe(E.NUM_DECKS),
    phase: 'betting', // 'betting' | 'insurance' | 'playing' | 'dealer' | 'done'
    pendingBet: 0,
    dealerCards: [],
    dealerHoleHidden: true,
    playerHands: [], // [{ cards, bet, isSplit, isSplitAce, surrendered, outcome, profit }]
    activeHandIdx: 0,
    insuranceBet: 0,
    bannerText: '',
    bannerClass: '',
  };

  function bjUpdateShoeMeta() {
    const decksLeft = (bj.shoe.length / 52).toFixed(1);
    document.getElementById('bj-shoe-info').textContent =
      `6-Deck • S17 • 3:2 • ${bj.shoe.length} left (${decksLeft}d)`;
  }

  function createCardEl(card, hidden = false, compact = false) {
    const el = document.createElement('div');
    if (hidden) {
      el.className = 'playing-card back' + (compact ? ' compact' : '');
      return el;
    }
    const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
    const sym = SUIT_SYMBOL[card.suit];
    el.className = 'playing-card ' + (isRed ? 'red' : 'black') + (compact ? ' compact' : '');
    el.innerHTML =
      `<div class="card-corner"><span class="card-rank">${card.rank}</span><span class="card-suit-sm">${sym}</span></div>` +
      `<div class="card-suit-center">${sym}</div>` +
      `<div class="card-corner bottom"><span class="card-rank">${card.rank}</span><span class="card-suit-sm">${sym}</span></div>`;
    return el;
  }

  function renderBlackjack() {
    bjUpdateShoeMeta();
    updateBankrollUI();

    const hintBtn = document.getElementById('bj-hint-toggle');
    hintBtn.textContent = state.showHint ? 'Hint: ON' : 'Hint: OFF';
    hintBtn.classList.toggle('on', state.showHint);

    // Dealer cards
    const dRow = document.getElementById('bj-dealer-cards');
    dRow.innerHTML = '';
    const dScore = document.getElementById('bj-dealer-score');
    const dBust = document.getElementById('bj-dealer-bust');
    dScore.className = 'score-badge';
    dBust.textContent = '';

    if (bj.dealerCards.length === 0) {
      dScore.textContent = '—';
    } else if (bj.dealerHoleHidden && bj.dealerCards.length >= 2) {
      dRow.appendChild(createCardEl(bj.dealerCards[0], false));
      dRow.appendChild(createCardEl(bj.dealerCards[1], true));
      const upVal = E.cardPoint(bj.dealerCards[0]);
      dScore.textContent = bj.dealerCards[0].rank === 'A' ? 'A' : String(upVal);
      if (bj.phase === 'playing' || bj.phase === 'insurance') {
        const bp = E.DEALER_BUST_PROB[upVal];
        if (bp !== undefined) {
          dBust.textContent = `Bust ~${bp}%`;
        }
      }
    } else {
      bj.dealerCards.forEach((c) => dRow.appendChild(createCardEl(c, false)));
      const dVal = E.handValue(bj.dealerCards);
      dScore.textContent = dVal.isBlackjack ? 'BJ' : String(dVal.total);
      if (dVal.isBust) dScore.classList.add('bust');
      else if (dVal.isBlackjack) dScore.classList.add('bj');
    }

    // Center banner
    const banner = document.getElementById('bj-banner');
    if (bj.bannerText) {
      banner.textContent = bj.bannerText;
      banner.className = 'result-banner ' + bj.bannerClass;
    } else {
      banner.className = 'result-banner hidden';
    }

    // Player hands
    const pContainer = document.getElementById('bj-player-hands');
    pContainer.innerHTML = '';
    if (bj.playerHands.length === 0) {
      const spot = document.createElement('div');
      spot.className = 'empty-spot';
      spot.textContent = bj.pendingBet > 0 ? fmtMoney(bj.pendingBet) : 'BET';
      pContainer.appendChild(spot);
    } else {
      const compact = bj.playerHands.length >= 3;
      bj.playerHands.forEach((hand, idx) => {
        const box = document.createElement('div');
        box.className =
          'player-hand-box' +
          (bj.phase === 'playing' && idx === bj.activeHandIdx ? ' active-hand' : '');

        const row = document.createElement('div');
        row.className = 'card-row';
        hand.cards.forEach((c) => row.appendChild(createCardEl(c, false, compact)));
        box.appendChild(row);

        const meta = document.createElement('div');
        meta.className = 'hand-meta';
        const val = E.handValue(hand.cards);
        const sb = document.createElement('span');
        sb.className = 'score-badge';
        if (val.isBust) sb.classList.add('bust');
        else if (val.isBlackjack && !hand.isSplit) sb.classList.add('bj');
        sb.textContent = val.isBlackjack && !hand.isSplit ? 'BJ' : (val.soft ? `S${val.total}` : String(val.total));
        meta.appendChild(sb);

        const bt = document.createElement('span');
        bt.className = 'hand-bet-tag';
        bt.textContent = fmtMoney(hand.bet);
        meta.appendChild(bt);

        if (hand.outcome) {
          const ot = document.createElement('span');
          ot.className = 'hand-outcome-tag ' + hand.outcome;
          ot.textContent = hand.outcome === 'blackjack' ? 'BJ 3:2' : hand.outcome;
          meta.appendChild(ot);
        }
        box.appendChild(meta);
        pContainer.appendChild(box);
      });
    }

    // Strategy hint pill
    const hintPill = document.getElementById('bj-hint-pill');
    if (state.showHint && bj.phase === 'playing' && bj.playerHands[bj.activeHandIdx]) {
      const h = bj.playerHands[bj.activeHandIdx];
      const canDbl = h.cards.length === 2 && state.bankroll >= h.bet;
      const canSpl =
        E.canSplitCards(h.cards) && bj.playerHands.length < 4 && state.bankroll >= h.bet;
      const canSur = h.cards.length === 2 && !h.isSplit;
      const rec = E.getBasicStrategyHint(h.cards, bj.dealerCards[0], {
        canDouble: canDbl,
        canSplit: canSpl,
        canSurrender: canSur,
        isSplitHand: h.isSplit,
      });
      if (rec) {
        hintPill.textContent = `Basic Strategy: ${rec.label} (${rec.reason})`;
        hintPill.classList.remove('hidden');
      } else {
        hintPill.classList.add('hidden');
      }
    } else {
      hintPill.classList.add('hidden');
    }

    // Insurance bar
    const insBar = document.getElementById('bj-insurance-bar');
    if (bj.phase === 'insurance') {
      const insCost = Math.floor((bj.playerHands[0].bet / 2) * 100) / 100;
      document.getElementById('bj-ins-detail').textContent =
        `Cost ${fmtMoney(insCost)} • Pays 2:1 (7.69% house edge)`;
      document.getElementById('bj-ins-yes').disabled = state.bankroll < insCost;
      insBar.classList.remove('hidden');
    } else {
      insBar.classList.add('hidden');
    }

    // Control docks
    const betDock = document.getElementById('bj-bet-controls');
    const playDock = document.getElementById('bj-play-controls');
    if (bj.phase === 'betting' || bj.phase === 'done') {
      betDock.classList.remove('hidden');
      playDock.classList.add('hidden');
      document.getElementById('bj-bet-amount').textContent = fmtMoney(bj.pendingBet);
      document.getElementById('bj-deal-btn').disabled = bj.pendingBet < MIN_BET;
      document.getElementById('bj-rebet').disabled =
        state.lastBjBet < MIN_BET || state.bankroll < state.lastBjBet || bj.pendingBet > 0;
    } else {
      betDock.classList.add('hidden');
      playDock.classList.remove('hidden');
      const h = bj.playerHands[bj.activeHandIdx];
      const playing = bj.phase === 'playing' && !!h;
      document.getElementById('bj-hit-btn').disabled = !playing;
      document.getElementById('bj-stand-btn').disabled = !playing;
      document.getElementById('bj-double-btn').disabled =
        !playing || h.cards.length !== 2 || state.bankroll < h.bet;
      document.getElementById('bj-split-btn').disabled =
        !playing || !E.canSplitCards(h.cards) || bj.playerHands.length >= 4 || state.bankroll < h.bet;
      document.getElementById('bj-surrender-btn').disabled =
        !playing || h.cards.length !== 2 || h.isSplit;
    }
  }

  function bjCheckReshuffle() {
    if (bj.shoe.length <= E.CUT_CARD_REMAINING) {
      bj.shoe = E.createShoe(E.NUM_DECKS);
      showToast('Cut card reached — shoe reshuffled');
    }
  }

  function bjStartDeal() {
    if (bj.pendingBet < MIN_BET || bj.pendingBet > state.bankroll) return;
    bjCheckReshuffle();

    const bet = bj.pendingBet;
    state.lastBjBet = bet;
    state.bankroll -= bet;
    bj.pendingBet = 0;
    bj.insuranceBet = 0;
    bj.bannerText = '';
    bj.bannerClass = '';
    bj.dealerHoleHidden = true;

    const pCards = [bj.shoe.pop(), bj.shoe.pop()];
    bj.dealerCards = [bj.shoe.pop(), bj.shoe.pop()];
    bj.playerHands = [
      { cards: pCards, bet, isSplit: false, isSplitAce: false, surrendered: false, outcome: null, profit: 0 },
    ];
    bj.activeHandIdx = 0;
    A.card();

    const dUp = bj.dealerCards[0];
    const pVal = E.handValue(pCards);

    // If dealer shows Ace, offer Insurance before peeking
    if (dUp.rank === 'A') {
      bj.phase = 'insurance';
      renderBlackjack();
      return;
    }

    // Dealer peeks on 10-value up-card
    if (E.cardPoint(dUp) === 10 && E.handValue(bj.dealerCards).isBlackjack) {
      bj.dealerHoleHidden = false;
      bjSettleAll();
      return;
    }

    if (pVal.isBlackjack) {
      bj.dealerHoleHidden = false;
      bjSettleAll();
      return;
    }

    bj.phase = 'playing';
    renderBlackjack();
  }

  function bjResolveInsurance(buy) {
    if (bj.phase !== 'insurance') return;
    if (buy) {
      const cost = Math.floor((bj.playerHands[0].bet / 2) * 100) / 100;
      if (state.bankroll >= cost) {
        state.bankroll -= cost;
        bj.insuranceBet = cost;
        state.stats.totalWagered += cost;
        A.chip();
      }
    }

    const dVal = E.handValue(bj.dealerCards);
    if (dVal.isBlackjack) {
      bj.dealerHoleHidden = false;
      let insNote = '';
      if (bj.insuranceBet > 0) {
        const insReturn = bj.insuranceBet * 3;
        state.bankroll += insReturn;
        state.stats.totalReturned += insReturn;
        insNote = ` (Ins. +${fmtMoney(bj.insuranceBet * 2)})`;
      }
      bjSettleAll(insNote);
      return;
    }

    if (bj.insuranceBet > 0) {
      showToast('No dealer Blackjack — insurance lost');
    }

    if (E.handValue(bj.playerHands[0].cards).isBlackjack) {
      bj.dealerHoleHidden = false;
      bjSettleAll();
      return;
    }

    bj.phase = 'playing';
    renderBlackjack();
  }

  function bjAdvanceHand() {
    bj.activeHandIdx++;
    while (bj.activeHandIdx < bj.playerHands.length) {
      const h = bj.playerHands[bj.activeHandIdx];
      if (h.isSplitAce || E.handValue(h.cards).total >= 21 || h.surrendered) {
        bj.activeHandIdx++;
      } else {
        break;
      }
    }

    if (bj.activeHandIdx >= bj.playerHands.length) {
      bjDealerTurn();
    } else {
      renderBlackjack();
    }
  }

  function bjHit() {
    if (bj.phase !== 'playing') return;
    const h = bj.playerHands[bj.activeHandIdx];
    h.cards.push(bj.shoe.pop());
    A.card();
    const val = E.handValue(h.cards);
    if (val.isBust || val.total === 21) {
      if (val.isBust) A.bust();
      bjAdvanceHand();
    } else {
      renderBlackjack();
    }
  }

  function bjStand() {
    if (bj.phase !== 'playing') return;
    bjAdvanceHand();
  }

  function bjDouble() {
    if (bj.phase !== 'playing') return;
    const h = bj.playerHands[bj.activeHandIdx];
    if (h.cards.length !== 2 || state.bankroll < h.bet) return;
    state.bankroll -= h.bet;
    h.bet *= 2;
    h.cards.push(bj.shoe.pop());
    A.chip();
    A.card();
    if (E.handValue(h.cards).isBust) {
      A.bust();
    }
    bjAdvanceHand();
  }

  function bjSplit() {
    if (bj.phase !== 'playing') return;
    const h = bj.playerHands[bj.activeHandIdx];
    if (!E.canSplitCards(h.cards) || bj.playerHands.length >= 4 || state.bankroll < h.bet) return;

    state.bankroll -= h.bet;
    A.chip();
    const isAce = h.cards[0].rank === 'A';
    const secondCard = h.cards.pop();
    h.isSplit = true;
    h.isSplitAce = isAce;
    h.cards.push(bj.shoe.pop());

    const newHand = {
      cards: [secondCard, bj.shoe.pop()],
      bet: h.bet,
      isSplit: true,
      isSplitAce: isAce,
      surrendered: false,
      outcome: null,
      profit: 0,
    };
    bj.playerHands.splice(bj.activeHandIdx + 1, 0, newHand);
    A.card();

    if (isAce) {
      // Split Aces receive one card each and automatically stand
      bjAdvanceHand();
    } else {
      renderBlackjack();
    }
  }

  function bjSurrender() {
    if (bj.phase !== 'playing') return;
    const h = bj.playerHands[bj.activeHandIdx];
    if (h.cards.length !== 2 || h.isSplit) return;
    h.surrendered = true;
    bjAdvanceHand();
  }

  function bjDealerTurn() {
    bj.dealerHoleHidden = false;
    const anyLive = bj.playerHands.some(
      (h) => !h.surrendered && !E.handValue(h.cards).isBust
    );
    if (anyLive) {
      E.playDealerHand(bj.dealerCards, bj.shoe);
    }
    bjSettleAll();
  }

  function bjSettleAll(extraNote = '') {
    const dVal = E.handValue(bj.dealerCards);
    let totalWagered = 0;
    let totalReturned = 0;
    let anyBJ = false;

    bj.playerHands.forEach((h) => {
      totalWagered += h.bet;
      const res = E.settleBlackjackHand(h, dVal);
      h.outcome = res.outcome;
      h.profit = res.profit;
      totalReturned += res.returned;
      state.bankroll += res.returned;

      state.stats.bjHands += 1;
      state.stats.totalWagered += h.bet;
      state.stats.totalReturned += res.returned;

      if (res.outcome === 'blackjack') {
        anyBJ = true;
        state.stats.bjBlackjacks += 1;
        state.stats.bjWins += 1;
        state.stats.currentStreak += 1;
      } else if (res.outcome === 'win') {
        state.stats.bjWins += 1;
        state.stats.currentStreak += 1;
      } else if (res.outcome === 'push') {
        state.stats.bjPushes += 1;
      } else if (res.outcome === 'surrender') {
        state.stats.bjSurrenders += 1;
        state.stats.currentStreak = 0;
      } else {
        state.stats.bjLosses += 1;
        state.stats.currentStreak = 0;
      }

      if (state.stats.currentStreak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.currentStreak;
      }
    });

    const net = totalReturned - totalWagered;
    if (anyBJ && net > 0) {
      bj.bannerText = `BLACKJACK! +${fmtMoney(net)}${extraNote}`;
      bj.bannerClass = 'win';
      A.blackjack();
    } else if (net > 0) {
      bj.bannerText = `WIN +${fmtMoney(net)}${extraNote}`;
      bj.bannerClass = 'win';
      A.win();
    } else if (net === 0) {
      bj.bannerText = `PUSH${extraNote}`;
      bj.bannerClass = 'push';
      A.push();
    } else {
      const label = bj.playerHands.every((h) => h.surrendered)
        ? 'SURRENDER'
        : bj.playerHands.every((h) => h.outcome === 'bust')
          ? 'BUST'
          : 'DEALER WINS';
      bj.bannerText = `${label} ${fmtMoney(net)}${extraNote}`;
      bj.bannerClass = 'lose';
      A.bust();
    }

    bj.phase = 'done';
    saveState();
    renderBlackjack();
    checkAutoRefill(false);
  }

  // Blackjack listeners
  document.getElementById('bj-hint-toggle').addEventListener('click', () => {
    state.showHint = !state.showHint;
    saveState();
    renderBlackjack();
  });

  document.querySelectorAll('#bj-chip-rack .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (bj.phase !== 'betting' && bj.phase !== 'done') return;
      if (bj.phase === 'done') {
        bj.phase = 'betting';
        bj.dealerCards = [];
        bj.playerHands = [];
        bj.bannerText = '';
      }
      const val = Number(chip.dataset.val);
      if (bj.pendingBet + val > state.bankroll) {
        showToast('Not enough chips for that chip value');
        return;
      }
      bj.pendingBet += val;
      A.chip();
      renderBlackjack();
    });
  });

  document.getElementById('bj-clear-bet').addEventListener('click', () => {
    if (bj.phase !== 'betting' && bj.phase !== 'done') return;
    bj.pendingBet = 0;
    renderBlackjack();
  });

  document.getElementById('bj-rebet').addEventListener('click', () => {
    if (bj.phase !== 'betting' && bj.phase !== 'done') return;
    if (state.lastBjBet < MIN_BET || state.bankroll < state.lastBjBet) return;
    bj.phase = 'betting';
    bj.dealerCards = [];
    bj.playerHands = [];
    bj.bannerText = '';
    bj.pendingBet = state.lastBjBet;
    A.chip();
    renderBlackjack();
  });

  document.getElementById('bj-deal-btn').addEventListener('click', bjStartDeal);
  document.getElementById('bj-hit-btn').addEventListener('click', bjHit);
  document.getElementById('bj-stand-btn').addEventListener('click', bjStand);
  document.getElementById('bj-double-btn').addEventListener('click', bjDouble);
  document.getElementById('bj-split-btn').addEventListener('click', bjSplit);
  document.getElementById('bj-surrender-btn').addEventListener('click', bjSurrender);
  document.getElementById('bj-ins-yes').addEventListener('click', () => bjResolveInsurance(true));
  document.getElementById('bj-ins-no').addEventListener('click', () => bjResolveInsurance(false));

  // =========================================================================
  // EUROPEAN ROULETTE CONTROLLER
  // =========================================================================
  let rl = {
    selectedChip: 5,
    bets: [], // [{ type, value, amount }]
    spinning: false,
    lastResult: null,
  };

  let wheelAngle = 0;
  let ballAngle = -Math.PI / 2;
  let ballRadiusRatio = 0.86;
  const wheelCanvas = document.getElementById('rl-wheel');
  const wheelCtx = wheelCanvas.getContext('2d');

  function buildRouletteBoard() {
    const grid = document.getElementById('rl-numbers-grid');
    grid.innerHTML = '';
    for (let n = 1; n <= 36; n++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const color = E.rouletteColor(n);
      btn.className = 'rl-cell ' + (color === 'red' ? 'rl-red-bg' : 'rl-black-bg');
      btn.dataset.type = 'straight';
      btn.dataset.val = String(n);
      btn.innerHTML = `<span>${n}</span>`;
      grid.appendChild(btn);
    }

    document.querySelectorAll('#rl-board .rl-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        if (rl.spinning) return;
        const type = cell.dataset.type;
        const rawVal = cell.dataset.val;
        const value = type === 'straight' || type === 'dozen' || type === 'column' ? Number(rawVal) : rawVal;
        rlPlaceBet(type, value);
      });
    });
  }

  function rlTotalBet() {
    return rl.bets.reduce((sum, b) => sum + b.amount, 0);
  }

  function rlPlaceBet(type, value) {
    if (rl.selectedChip > state.bankroll) {
      showToast('Not enough chips remaining');
      return;
    }
    state.bankroll -= rl.selectedChip;
    rl.bets.push({ type, value, amount: rl.selectedChip });
    A.chip();
    renderRoulette();
  }

  function rlUndo() {
    if (rl.spinning || rl.bets.length === 0) return;
    const last = rl.bets.pop();
    state.bankroll += last.amount;
    renderRoulette();
  }

  function rlClear() {
    if (rl.spinning || rl.bets.length === 0) return;
    state.bankroll += rlTotalBet();
    rl.bets = [];
    renderRoulette();
  }

  function rlRebet() {
    if (rl.spinning || state.lastRlBets.length === 0) return;
    const needed = state.lastRlBets.reduce((s, b) => s + b.amount, 0);
    if (needed > state.bankroll) {
      showToast('Not enough chips to rebet');
      return;
    }
    state.bankroll -= needed;
    rl.bets = state.lastRlBets.map((b) => ({ ...b }));
    A.chip();
    renderRoulette();
  }

  function drawRouletteWheel(angle) {
    const w = wheelCanvas.width;
    const h = wheelCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const outerR = w / 2 - 4;
    const slotR = outerR - 12;
    const innerR = outerR - 50;
    const slice = (Math.PI * 2) / 37;

    wheelCtx.clearRect(0, 0, w, h);

    // Outer mahogany/gold rim
    wheelCtx.beginPath();
    wheelCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    wheelCtx.fillStyle = '#2B1B10';
    wheelCtx.fill();
    wheelCtx.lineWidth = 3;
    wheelCtx.strokeStyle = '#D4AF37';
    wheelCtx.stroke();

    // Pockets
    for (let i = 0; i < 37; i++) {
      const num = E.ROULETTE_WHEEL[i];
      const start = angle + i * slice - slice / 2 - Math.PI / 2;
      const end = start + slice;

      wheelCtx.beginPath();
      wheelCtx.moveTo(cx, cy);
      wheelCtx.arc(cx, cy, slotR, start, end);
      wheelCtx.closePath();

      const col = E.rouletteColor(num);
      wheelCtx.fillStyle = col === 'green' ? '#15803D' : col === 'red' ? '#B91C1C' : '#16191D';
      wheelCtx.fill();
      wheelCtx.lineWidth = 1;
      wheelCtx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
      wheelCtx.stroke();

      // Number label
      const mid = start + slice / 2;
      wheelCtx.save();
      wheelCtx.translate(cx + Math.cos(mid) * (slotR - 16), cy + Math.sin(mid) * (slotR - 16));
      wheelCtx.rotate(mid + Math.PI / 2);
      wheelCtx.fillStyle = '#FFFFFF';
      wheelCtx.font = 'bold 9.5px sans-serif';
      wheelCtx.textAlign = 'center';
      wheelCtx.textBaseline = 'middle';
      wheelCtx.fillText(String(num), 0, 0);
      wheelCtx.restore();
    }

    // Inner brass hub
    wheelCtx.beginPath();
    wheelCtx.arc(cx, cy, innerR, 0, Math.PI * 2);
    wheelCtx.fillStyle = '#0D261B';
    wheelCtx.fill();
    wheelCtx.lineWidth = 2;
    wheelCtx.strokeStyle = '#D4AF37';
    wheelCtx.stroke();

    // Spinning ball
    const bx = cx + Math.cos(ballAngle) * (slotR * ballRadiusRatio);
    const by = cy + Math.sin(ballAngle) * (slotR * ballRadiusRatio);
    wheelCtx.beginPath();
    wheelCtx.arc(bx, by, 5.5, 0, Math.PI * 2);
    wheelCtx.fillStyle = '#FAF9F6';
    wheelCtx.fill();
    wheelCtx.strokeStyle = 'rgba(0,0,0,0.45)';
    wheelCtx.lineWidth = 1;
    wheelCtx.stroke();
  }

  function rlSpin() {
    if (rl.spinning || rl.bets.length === 0) return;
    rl.spinning = true;
    state.lastRlBets = rl.bets.map((b) => ({ ...b }));
    document.getElementById('rl-status').textContent = 'Spinning...';
    renderRoulette();

    // Determine fair CSPRNG result FIRST — animation deterministically lands on it
    const result = E.spinRoulette();
    const targetIdx = E.ROULETTE_WHEEL.indexOf(result);
    const slice = (Math.PI * 2) / 37;

    // Align target pocket under top pointer (-PI/2)
    const startWheelAngle = wheelAngle;
    const baseTargetAngle = -targetIdx * slice;
    const spins = 5;
    let delta = (baseTargetAngle - startWheelAngle) % (Math.PI * 2);
    if (delta < 0) delta += Math.PI * 2;
    const endWheelAngle = startWheelAngle + spins * Math.PI * 2 + delta;

    const duration = 2700;
    const startTime = performance.now();
    let lastTickBucket = -1;

    function frame(now) {
      const t = Math.min(1, (now - startTime) / duration);
      // Cubic ease-out
      const ease = 1 - Math.pow(1 - t, 3);
      wheelAngle = startWheelAngle + (endWheelAngle - startWheelAngle) * ease;

      // Ball travels opposite direction then settles into top pocket
      ballAngle = -Math.PI / 2 - (1 - ease) * Math.PI * 10;
      ballRadiusRatio = t < 0.72 ? 0.9 : 0.9 - ((t - 0.72) / 0.28) * 0.2;

      const tickBucket = Math.floor((wheelAngle / slice) % 37);
      if (tickBucket !== lastTickBucket && t < 0.94) {
        lastTickBucket = tickBucket;
        A.tick();
      }

      drawRouletteWheel(wheelAngle);

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        ballAngle = -Math.PI / 2;
        ballRadiusRatio = 0.7;
        drawRouletteWheel(wheelAngle);
        A.ballDrop();
        rlFinishSpin(result);
      }
    }

    requestAnimationFrame(frame);
  }

  function rlFinishSpin(result) {
    const settlement = E.settleRouletteBets(rl.bets, result, state.laPartage);
    state.bankroll += settlement.totalReturned;
    state.stats.totalWagered += settlement.totalWagered;
    state.stats.totalReturned += settlement.totalReturned;
    state.stats.rlSpins += 1;
    state.stats.rlWagered += settlement.totalWagered;
    state.stats.rlReturned += settlement.totalReturned;
    state.stats.rlLaPartageSaves += settlement.laPartageCount;

    if (settlement.netProfit > 0) {
      state.stats.currentStreak += 1;
      if (state.stats.currentStreak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.currentStreak;
      }
      A.win();
      document.getElementById('rl-status').textContent =
        `${result} ${settlement.color.toUpperCase()} — WIN +${fmtMoney(settlement.netProfit)}`;
    } else if (settlement.netProfit === 0) {
      A.push();
      document.getElementById('rl-status').textContent =
        `${result} ${settlement.color.toUpperCase()} — EVEN`;
    } else {
      state.stats.currentStreak = 0;
      const lpNote = settlement.laPartageCount > 0 ? ' (La Partage ½ back)' : '';
      document.getElementById('rl-status').textContent =
        `${result} ${settlement.color.toUpperCase()} — ${fmtMoney(settlement.netProfit)}${lpNote}`;
    }

    state.rlHistory.unshift({ num: result, color: settlement.color });
    if (state.rlHistory.length > 12) state.rlHistory.pop();

    rl.lastResult = { num: result, color: settlement.color };
    rl.bets = [];
    rl.spinning = false;
    saveState();
    renderRoulette();

    // Flash winning cell on the board
    const winCell = document.querySelector(`#rl-board .rl-cell[data-type="straight"][data-val="${result}"]`);
    if (winCell) {
      winCell.classList.add('win-flash');
      setTimeout(() => winCell.classList.remove('win-flash'), 1600);
    }

    checkAutoRefill(false);
  }

  function renderRoulette() {
    updateBankrollUI();

    const lpToggle = document.getElementById('rl-lapartage-toggle');
    lpToggle.textContent = state.laPartage ? 'La Partage: ON' : 'La Partage: OFF';
    lpToggle.classList.toggle('on', state.laPartage);
    document.getElementById('rl-edge-info').textContent = state.laPartage
      ? 'Single Zero • Even-money 1.35% edge'
      : 'Single Zero • 2.70% edge';

    // Result badge inside wheel center
    const badge = document.getElementById('rl-result-badge');
    if (rl.lastResult) {
      badge.textContent = String(rl.lastResult.num);
      badge.className = 'wheel-center-result ' + rl.lastResult.color;
    } else {
      badge.textContent = '—';
      badge.className = 'wheel-center-result';
    }

    // History strip
    const histEl = document.getElementById('rl-history');
    histEl.innerHTML = '';
    state.rlHistory.forEach((item) => {
      const dot = document.createElement('span');
      dot.className = 'hist-dot ' + item.color;
      dot.textContent = String(item.num);
      histEl.appendChild(dot);
    });

    // Aggregate bets per board cell for chip badge display
    const totals = {};
    rl.bets.forEach((b) => {
      const key = b.type + ':' + b.value;
      totals[key] = (totals[key] || 0) + b.amount;
    });

    document.querySelectorAll('#rl-board .rl-cell').forEach((cell) => {
      const old = cell.querySelector('.cell-chip');
      if (old) old.remove();
      const key = cell.dataset.type + ':' + cell.dataset.val;
      if (totals[key]) {
        const chip = document.createElement('span');
        chip.className = 'cell-chip';
        chip.textContent = fmtChipShort(totals[key]);
        cell.appendChild(chip);
      }
    });

    const total = rlTotalBet();
    document.getElementById('rl-bet-amount').textContent = fmtMoney(total);
    document.getElementById('rl-spin-btn').disabled = rl.spinning || total === 0;
    document.getElementById('rl-undo-btn').disabled = rl.spinning || rl.bets.length === 0;
    document.getElementById('rl-clear-btn').disabled = rl.spinning || rl.bets.length === 0;
    document.getElementById('rl-rebet-btn').disabled =
      rl.spinning || state.lastRlBets.length === 0 || rl.bets.length > 0;
  }

  // Roulette listeners
  document.getElementById('rl-lapartage-toggle').addEventListener('click', () => {
    state.laPartage = !state.laPartage;
    saveState();
    renderRoulette();
  });

  document.querySelectorAll('#rl-chip-rack .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#rl-chip-rack .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      rl.selectedChip = Number(chip.dataset.val);
      A.chip();
    });
  });

  document.getElementById('rl-undo-btn').addEventListener('click', rlUndo);
  document.getElementById('rl-clear-btn').addEventListener('click', rlClear);
  document.getElementById('rl-rebet-btn').addEventListener('click', rlRebet);
  document.getElementById('rl-spin-btn').addEventListener('click', rlSpin);

  // =========================================================================
  // SWEET BONANZA CONTROLLER (built on slot-framework)
  // =========================================================================
  const SB = window.SweetBonanza;
  const SB_BETS = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
  let sbGame = SB.createSweetBonanza();

  let sb = {
    betIdx: 2, // default $1.00
    ante: false,
    busy: false,
    inFreeSpins: false,
    fsLeft: 0,
    roundWin: 0,
    grid: null,
  };

  function sbSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function sbBaseBet() {
    return SB_BETS[sb.betIdx];
  }

  function sbEffectiveSpinCost() {
    return sb.ante ? sbBaseBet() * 1.25 : sbBaseBet();
  }

  function sbTiming() {
    if (state.sbTurbo) {
      return {
        reelDropDur: 160,
        reelStagger: 16,
        rowStagger: 6,
        settleInitial: 220,
        winHighlight: 210,
        popDur: 110,
        fallDur: 150,
        fallStagger: 12,
        settleAfterFall: 170,
        noWinPause: 90,
        bombReveal: 560,
        fsTrigger: 700,
        fsBetween: 160,
        fsRetrigger: 650,
        bonusComplete: 420,
      };
    }
    return {
      reelDropDur: 440,
      reelStagger: 65,
      rowStagger: 22,
      settleInitial: 760,
      winHighlight: 680,
      popDur: 300,
      fallDur: 400,
      fallStagger: 35,
      settleAfterFall: 520,
      noWinPause: 260,
      bombReveal: 1700,
      fsTrigger: 1600,
      fsBetween: 620,
      fsRetrigger: 1450,
      bonusComplete: 950,
    };
  }

  /**
   * Compute how many rows each cell in the NEW grid fell after `prevWinPositions` popped.
   * Matches the exact tumble refill logic in sweet-bonanza.js:
   * surviving cells drop down to fill popped slots; new cells enter from above the top.
   */
  function sbComputeDropDistances(prevWinPositions) {
    const dropMap = Array.from({ length: 6 }, () => new Array(5).fill(0));
    const newSet = new Set();
    if (!prevWinPositions || prevWinPositions.length === 0) return { dropMap, newSet };

    const removed = new Set(prevWinPositions.map((p) => `${p.reel}:${p.row}`));
    for (let reel = 0; reel < 6; reel++) {
      const survivors = [];
      for (let row = 0; row < 5; row++) {
        if (!removed.has(`${reel}:${row}`)) {
          survivors.push(row);
        }
      }
      const newCount = 5 - survivors.length;
      for (let newRow = 0; newRow < 5; newRow++) {
        if (newRow < newCount) {
          dropMap[reel][newRow] = newCount; // drops in from above top edge
          newSet.add(`${reel}:${newRow}`);
        } else {
          const oldRow = survivors[newRow - newCount];
          dropMap[reel][newRow] = newRow - oldRow; // 0 if nothing popped below it
        }
      }
    }
    return { dropMap, newSet };
  }

  function sbRenderGrid(grid, opts = {}) {
    const {
      winPositions = [],
      popPositions = [],
      mode = 'static', // 'static' | 'initial' | 'tumble' | 'bomb'
      prevWinPositions = null,
    } = Array.isArray(opts) ? { winPositions: opts } : opts;

    const T = sbTiming();
    const container = document.getElementById('sb-grid');
    container.innerHTML = '';
    const winSet = new Set(winPositions.map((p) => `${p.reel}:${p.row}`));
    const popSet = new Set(popPositions.map((p) => `${p.reel}:${p.row}`));
    const { dropMap, newSet } =
      mode === 'tumble' ? sbComputeDropDistances(prevWinPositions) : { dropMap: null, newSet: new Set() };

    // Render row-major (5 rows × 6 columns) for CSS Grid
    for (let row = 0; row < 5; row++) {
      for (let reel = 0; reel < 6; reel++) {
        const cell = grid[reel]?.[row] || { sym: 'BANANA', mult: 0 };
        const meta = SB.SYMBOLS[cell.sym] || SB.SYMBOLS.BANANA;
        const el = document.createElement('div');
        const key = `${reel}:${row}`;
        let cls = 'sb-cell';

        if (mode === 'initial') {
          cls += ' reel-drop';
          el.style.setProperty('--sb-dur', `${T.reelDropDur}ms`);
          // Bottom rows land slightly earlier inside each staggered column
          const delay = reel * T.reelStagger + (4 - row) * T.rowStagger;
          el.style.setProperty('--sb-delay', `${delay}ms`);
        } else if (mode === 'tumble' && dropMap && dropMap[reel][row] > 0) {
          const dist = dropMap[reel][row];
          cls += ' gravity-fall';
          el.style.setProperty('--drop-dist', String(dist));
          el.style.setProperty('--drop-opacity', newSet.has(key) ? '0' : '1');
          el.style.setProperty('--sb-dur', `${Math.min(540, T.fallDur + dist * 35)}ms`);
          el.style.setProperty('--sb-delay', `${reel * T.fallStagger}ms`);
        }

        if (popSet.has(key)) {
          cls += ' win-pop';
          el.style.setProperty('--sb-dur', `${T.popDur}ms`);
        } else if (winSet.has(key)) {
          cls += ' win-hit';
        }

        if (cell.sym === 'SCATTER') cls += ' scatter-cell';
        if (cell.sym === 'BOMB') {
          cls += ' bomb-cell';
          if (mode === 'bomb') cls += ' bomb-activate';
        }

        el.className = cls;
        el.innerHTML = `<span>${meta.icon}</span>`;
        if (cell.sym === 'BOMB' && cell.mult > 0) {
          const badge = document.createElement('span');
          badge.className = 'sb-bomb-badge';
          badge.textContent = `${cell.mult}×`;
          el.appendChild(badge);
        }
        container.appendChild(el);
      }
    }
  }

  function sbShowBanner(text, durationMs = 1300) {
    const el = document.getElementById('sb-banner');
    el.textContent = text;
    el.classList.remove('hidden');
    if (durationMs > 0) {
      setTimeout(() => el.classList.add('hidden'), durationMs);
    }
  }

  function renderBonanzaControls() {
    const base = sbBaseBet();
    const cost = sbEffectiveSpinCost();
    const buyCost = base * 100;

    document.getElementById('sb-bet-label').textContent = sb.ante ? 'ANTE BET' : 'BET';
    document.getElementById('sb-bet-value').textContent = fmtMoney(cost);
    document.getElementById('sb-buy-cost').textContent = fmtMoney(buyCost);

    const turboBtn = document.getElementById('sb-turbo-toggle');
    turboBtn.textContent = state.sbTurbo ? '⚡ Turbo: ON' : '⚡ Turbo: OFF';
    turboBtn.classList.toggle('on', state.sbTurbo);

    const anteBtn = document.getElementById('sb-ante-toggle');
    anteBtn.textContent = sb.ante ? 'Ante +25%: ON' : 'Ante +25%: OFF';
    anteBtn.classList.toggle('on', sb.ante);
    anteBtn.disabled = sb.busy || sb.inFreeSpins;

    document.getElementById('sb-bet-minus').disabled = sb.busy || sb.inFreeSpins || sb.betIdx === 0;
    document.getElementById('sb-bet-plus').disabled =
      sb.busy || sb.inFreeSpins || sb.betIdx === SB_BETS.length - 1;
    document.getElementById('sb-buy-btn').disabled =
      sb.busy || sb.inFreeSpins || sb.ante || state.bankroll < buyCost;
    document.getElementById('sb-spin-btn').disabled =
      sb.busy || sb.inFreeSpins || state.bankroll < cost;

    const fsPill = document.getElementById('sb-fs-pill');
    if (sb.inFreeSpins) {
      fsPill.classList.remove('hidden');
      document.getElementById('sb-fs-left').textContent = String(sb.fsLeft);
    } else {
      fsPill.classList.add('hidden');
    }
  }

  async function sbPlaySpinResult(res, statusPrefix = '') {
    const multBadge = document.getElementById('sb-mult-badge');
    multBadge.classList.add('hidden');
    const tumbleInfo = document.getElementById('sb-tumble-info');
    let runningMultWin = 0;
    let prevWinPos = null;

    for (let i = 0; i < res.steps.length; i++) {
      const T = sbTiming();
      const step = res.steps[i];
      const winPos = [];
      step.wins.forEach((w) => winPos.push(...w.positions));

      if (i === 0) {
        sbRenderGrid(step.grid, { mode: 'initial' });
        A.card();
        await sbSleep(T.settleInitial);
      } else {
        sbRenderGrid(step.grid, { mode: 'tumble', prevWinPositions: prevWinPos });
        A.card();
        await sbSleep(T.settleAfterFall);
      }

      if (step.stepWin <= 0) {
        if (i === 0) {
          document.getElementById('sb-status').textContent = statusPrefix || 'No match — spin again';
          await sbSleep(T.noWinPause);
        }
        break;
      }

      // 1) Highlight winning cluster clearly
      sbRenderGrid(step.grid, { winPositions: winPos, mode: 'static' });
      runningMultWin += step.stepWin;

      const summary = step.wins
        .map((w) => `${w.count}× ${SB.SYMBOLS[w.symbol].icon}`)
        .join('  ');
      tumbleInfo.textContent = `${summary} (+${fmtMoney(step.stepWin * res.baseBet)})`;
      document.getElementById('sb-status').textContent =
        `Tumble win: ${fmtMoney(runningMultWin * res.baseBet)}`;
      A.chip();
      await sbSleep(T.winHighlight);

      // 2) Pop/explode winning symbols while surviving symbols hold steady
      sbRenderGrid(step.grid, { popPositions: winPos, mode: 'static' });
      await sbSleep(sbTiming().popDur);

      prevWinPos = winPos;
    }

    const T = sbTiming();
    sb.grid = res.finalGrid;

    if (res.bombMult > 0 && res.rawWinMult > 0) {
      sbRenderGrid(res.finalGrid, { mode: 'bomb' });
      multBadge.textContent = `×${res.bombMult}`;
      multBadge.classList.remove('hidden');
      A.blackjack();
      sbShowBanner(`BOMBS ×${res.bombMult}! +${fmtMoney(res.payout)}`, T.bombReveal);
      document.getElementById('sb-status').textContent =
        `${fmtMoney(res.rawWinMult * res.baseBet)} × ${res.bombMult} = ${fmtMoney(res.payout)}`;
      await sbSleep(T.bombReveal);
      sbRenderGrid(res.finalGrid, { mode: 'static' });
    } else if (res.payout > 0) {
      sbRenderGrid(res.finalGrid, { mode: 'static' });
      if (res.multiplierWin >= 10) A.blackjack();
      else A.win();
      document.getElementById('sb-status').textContent = `WIN ${fmtMoney(res.payout)}`;
    } else {
      sbRenderGrid(res.finalGrid, { mode: 'static' });
      tumbleInfo.textContent = '4+ 🍭 = 10 Free Spins (3+ retriggers +5)';
    }

    if (res.scatterWinMult > 0) {
      tumbleInfo.textContent = `${res.scatterCount}× 🍭 Scatter pay +${fmtMoney(res.scatterWinMult * res.baseBet)}`;
    }
  }

  async function sbStartRound(buyBonus = false) {
    if (sb.busy) return;
    const baseBet = sbBaseBet();
    const cost = buyBonus ? baseBet * 100 : sbEffectiveSpinCost();
    if (state.bankroll < cost) {
      showToast('Not enough chips');
      return;
    }

    sb.busy = true;
    sb.roundWin = 0;
    state.bankroll -= cost;
    state.stats.totalWagered += cost;
    state.stats.sbWagered += cost;
    state.stats.sbSpins += 1;
    updateBankrollUI();
    renderBonanzaControls();

    const first = sbGame.spin({ bet: baseBet, ante: sb.ante, buyBonus });
    await sbPlaySpinResult(first);

    state.bankroll += first.payout;
    state.stats.totalReturned += first.payout;
    state.stats.sbReturned += first.payout;
    sb.roundWin += first.payout;
    updateBankrollUI();

    if (first.triggeredBonus) {
      state.stats.sbBonuses += 1;
      sb.inFreeSpins = true;
      sb.fsLeft = first.freeSpinsAwarded;
      renderBonanzaControls();
      A.blackjack();
      const tStart = sbTiming().fsTrigger;
      sbShowBanner(`🎉 ${sb.fsLeft} FREE SPINS!`, tStart);
      await sbSleep(tStart + 50);

      let capped = first.capped;
      while (sb.fsLeft > 0 && !capped) {
        sb.fsLeft -= 1;
        renderBonanzaControls();
        const fs = sbGame.spin({ bet: baseBet, isFreeSpin: true });
        await sbPlaySpinResult(fs, `Free Spin • Bonus total: ${fmtMoney(sb.roundWin)}`);

        state.bankroll += fs.payout;
        state.stats.totalReturned += fs.payout;
        state.stats.sbReturned += fs.payout;
        sb.roundWin += fs.payout;
        if (fs.capped) capped = true;
        updateBankrollUI();

        if (fs.retriggered) {
          sb.fsLeft += fs.freeSpinsAwarded;
          renderBonanzaControls();
          A.blackjack();
          const tRetrig = sbTiming().fsRetrigger;
          sbShowBanner(`🍭 +${fs.freeSpinsAwarded} FREE SPINS!`, tRetrig);
          await sbSleep(tRetrig + 50);
        } else {
          await sbSleep(sbTiming().fsBetween);
        }
      }

      sb.inFreeSpins = false;
      const tDone = sbTiming().bonusComplete;
      sbShowBanner(`BONUS WIN: ${fmtMoney(sb.roundWin)}`, tDone + 700);
      document.getElementById('sb-status').textContent = `Bonus complete: +${fmtMoney(sb.roundWin)}`;
      await sbSleep(tDone);
    }

    if (sb.roundWin > 0) {
      state.stats.currentStreak += 1;
      if (state.stats.currentStreak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.currentStreak;
      }
    } else {
      state.stats.currentStreak = 0;
    }

    sb.busy = false;
    saveState();
    renderBonanzaControls();
    checkAutoRefill(false);
  }

  document.getElementById('sb-turbo-toggle').addEventListener('click', () => {
    state.sbTurbo = !state.sbTurbo;
    A.chip();
    saveState();
    renderBonanzaControls();
    showToast(state.sbTurbo ? '⚡ Turbo spins enabled' : 'Normal spin speed');
  });
  document.getElementById('sb-ante-toggle').addEventListener('click', () => {
    if (sb.busy || sb.inFreeSpins) return;
    sb.ante = !sb.ante;
    A.chip();
    renderBonanzaControls();
  });
  document.getElementById('sb-bet-minus').addEventListener('click', () => {
    if (sb.busy || sb.inFreeSpins || sb.betIdx === 0) return;
    sb.betIdx--;
    A.chip();
    renderBonanzaControls();
  });
  document.getElementById('sb-bet-plus').addEventListener('click', () => {
    if (sb.busy || sb.inFreeSpins || sb.betIdx >= SB_BETS.length - 1) return;
    sb.betIdx++;
    A.chip();
    renderBonanzaControls();
  });
  document.getElementById('sb-spin-btn').addEventListener('click', () => sbStartRound(false));
  document.getElementById('sb-buy-btn').addEventListener('click', () => sbStartRound(true));

  // =========================================================================
  // STATS & ODDS CONTROLLER
  // =========================================================================
  function renderStats() {
    const s = state.stats;
    const net = s.totalReturned - s.totalWagered;
    const netEl = document.getElementById('st-net');
    netEl.textContent = (net > 0 ? '+' : '') + fmtMoney(net);
    netEl.className = 'stat-value ' + (net > 0 ? 'pos' : net < 0 ? 'neg' : '');

    document.getElementById('st-rtp').textContent =
      s.totalWagered > 0 ? ((s.totalReturned / s.totalWagered) * 100).toFixed(2) + '%' : '—';
    document.getElementById('st-wagered').textContent = fmtMoney(s.totalWagered);
    document.getElementById('st-peak').textContent = fmtMoney(s.peakBankroll);
    document.getElementById('st-refills').textContent = String(s.refills);
    document.getElementById('st-streak').textContent = String(s.bestStreak);

    document.getElementById('st-bj-hands').textContent = String(s.bjHands);
    document.getElementById('st-bj-wins').textContent = String(s.bjWins);
    document.getElementById('st-bj-bjs').textContent = String(s.bjBlackjacks);
    document.getElementById('st-bj-pushes').textContent = String(s.bjPushes);
    document.getElementById('st-bj-losses').textContent = String(s.bjLosses);
    document.getElementById('st-bj-surr').textContent = String(s.bjSurrenders);

    document.getElementById('st-rl-spins').textContent = String(s.rlSpins);
    document.getElementById('st-rl-rtp').textContent =
      s.rlWagered > 0 ? ((s.rlReturned / s.rlWagered) * 100).toFixed(2) + '%' : '—';
    document.getElementById('st-rl-lp').textContent = String(s.rlLaPartageSaves);

    document.getElementById('st-sb-spins').textContent = String(s.sbSpins);
    document.getElementById('st-sb-rtp').textContent =
      s.sbWagered > 0 ? ((s.sbReturned / s.sbWagered) * 100).toFixed(2) + '%' : '—';
    document.getElementById('st-sb-bonuses').textContent = String(s.sbBonuses);
  }

  document.getElementById('st-refill-btn').addEventListener('click', () => {
    if (bj.phase === 'playing' || bj.phase === 'insurance' || rl.spinning || sb.busy) {
      showToast('Finish your current round first');
      return;
    }
    state.bankroll = STARTING_BANKROLL;
    bj.pendingBet = 0;
    rl.bets = [];
    saveState();
    updateBankrollUI();
    renderBlackjack();
    renderRoulette();
    renderBonanzaControls();
    renderStats();
    A.refill();
    showToast('Bankroll reset to $1,000');
  });

  document.getElementById('st-reset-all-btn').addEventListener('click', () => {
    if (bj.phase === 'playing' || bj.phase === 'insurance' || rl.spinning || sb.busy) {
      showToast('Finish your current round first');
      return;
    }
    state.bankroll = STARTING_BANKROLL;
    state.rlHistory = [];
    state.lastRlBets = [];
    state.stats = defaultStats();
    bj.pendingBet = 0;
    rl.bets = [];
    saveState();
    updateBankrollUI();
    renderBlackjack();
    renderRoulette();
    renderBonanzaControls();
    renderStats();
    showToast('All stats cleared');
  });

  // =========================================================================
  // INIT
  // =========================================================================
  loadState();
  updateSoundIcon();
  buildRouletteBoard();
  renderBlackjack();
  renderRoulette();
  drawRouletteWheel(wheelAngle);
  // Seed initial pretty Bonanza board
  sb.grid = sbGame.spin({ bet: 1 }).finalGrid;
  sbRenderGrid(sb.grid, [], false);
  renderBonanzaControls();
  renderStats();
  checkAutoRefill(false);
})();
