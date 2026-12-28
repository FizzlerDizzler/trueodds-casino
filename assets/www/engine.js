(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CasinoEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Cryptographically secure unbiased integer in [0, bound)
  function secureRandomInt(bound) {
    if (bound <= 0) return 0;
    // Prefer Android Java SecureRandom bridge when inside the APK
    if (
      typeof window !== 'undefined' &&
      window.AndroidBridge &&
      typeof window.AndroidBridge.nextSecureInt === 'function'
    ) {
      return window.AndroidBridge.nextSecureInt(bound);
    }

    // Standard CSPRNG with rejection sampling to eliminate modulo bias
    const cryptoObj =
      (typeof globalThis !== 'undefined' && globalThis.crypto) ||
      (typeof require === 'function' ? require('crypto').webcrypto : null);

    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const range = 0x100000000; // 2^32
      const limit = range - (range % bound);
      const buf = new Uint32Array(1);
      let val;
      do {
        cryptoObj.getRandomValues(buf);
        val = buf[0];
      } while (val >= limit);
      return val % bound;
    }

    // Fallback (should not happen on modern Android WebView / Node / Browsers)
    return Math.floor(Math.random() * bound);
  }

  // Fisher-Yates unbiased shuffle
  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      const tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  // =========================================================================
  // BLACKJACK ENGINE (6-deck shoe, S17, 3:2, DAS, Split <= 4, Late Surrender)
  // =========================================================================
  const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const NUM_DECKS = 6;
  const CUT_CARD_REMAINING = 78; // 75% penetration (234 of 312 dealt)

  // S17 6-deck approximate dealer bust probability by up-card value
  const DEALER_BUST_PROB = {
    2: 35.3,
    3: 37.6,
    4: 40.3,
    5: 42.9,
    6: 42.1,
    7: 26.0,
    8: 23.9,
    9: 23.3,
    10: 21.4,
    11: 11.7,
  };

  function createShoe(numDecks = NUM_DECKS) {
    const cards = [];
    for (let d = 0; d < numDecks; d++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          cards.push({ rank, suit });
        }
      }
    }
    return shuffle(cards);
  }

  function cardPoint(card) {
    if (!card) return 0;
    if (card.rank === 'A') return 11;
    if (card.rank === 'K' || card.rank === 'Q' || card.rank === 'J') return 10;
    return Number(card.rank);
  }

  function handValue(cards) {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      if (c.rank === 'A') {
        total += 11;
        aces++;
      } else {
        total += cardPoint(c);
      }
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces--;
    }
    return {
      total,
      soft: aces > 0 && total <= 21,
      isBlackjack: cards.length === 2 && total === 21,
      isBust: total > 21,
    };
  }

  function canSplitCards(cards) {
    return cards.length === 2 && cardPoint(cards[0]) === cardPoint(cards[1]);
  }

  // Exact S17, 6-deck, DAS, Late Surrender basic strategy recommendation
  function getBasicStrategyHint(cards, dealerUpCard, opts = {}) {
    const { canDouble = false, canSplit = false, canSurrender = false, isSplitHand = false } = opts;
    if (!cards || cards.length < 2 || !dealerUpCard) return null;

    const val = handValue(cards);
    const d = cardPoint(dealerUpCard); // 2..11 (11 = Ace)

    // 1. Late Surrender checks (first 2 cards, not after split)
    if (canSurrender && !isSplitHand && cards.length === 2 && !val.soft) {
      if (val.total === 16 && (d === 9 || d === 10 || d === 11)) {
        return { action: 'R', label: 'Surrender', reason: 'Hard 16 vs ' + (d === 11 ? 'A' : d) };
      }
      if (val.total === 15 && d === 10) {
        return { action: 'R', label: 'Surrender', reason: 'Hard 15 vs 10' };
      }
    }

    // 2. Pair splitting (with DAS allowed)
    if (canSplit && canSplitCards(cards)) {
      const p = cardPoint(cards[0]);
      if (p === 11) return { action: 'P', label: 'Split Aces', reason: 'Always split A-A' };
      if (p === 8) return { action: 'P', label: 'Split 8s', reason: 'Always split 8-8' };
      if (p === 9 && d !== 7 && d !== 10 && d !== 11) {
        return { action: 'P', label: 'Split 9s', reason: '9-9 vs ' + d };
      }
      if (p === 7 && d <= 7) return { action: 'P', label: 'Split 7s', reason: '7-7 vs ' + d };
      if (p === 6 && d <= 6) return { action: 'P', label: 'Split 6s', reason: '6-6 vs ' + d };
      if (p === 4 && (d === 5 || d === 6)) {
        return { action: 'P', label: 'Split 4s', reason: '4-4 vs ' + d + ' (DAS)' };
      }
      if ((p === 3 || p === 2) && d <= 7) {
        return { action: 'P', label: 'Split ' + p + 's', reason: p + '-' + p + ' vs ' + d };
      }
    }

    // 3. Soft totals (hand contains an Ace counted as 11)
    if (val.soft) {
      const t = val.total;
      if (t >= 19) return { action: 'S', label: 'Stand', reason: 'Soft ' + t };
      if (t === 18) {
        if (d >= 3 && d <= 6 && canDouble) {
          return { action: 'D', label: 'Double', reason: 'Soft 18 vs ' + d };
        }
        if (d >= 9 || d === 11) {
          return { action: 'H', label: 'Hit', reason: 'Soft 18 vs ' + (d === 11 ? 'A' : d) };
        }
        return { action: 'S', label: 'Stand', reason: 'Soft 18 vs ' + d };
      }
      if (t === 17) {
        if (d >= 3 && d <= 6 && canDouble) {
          return { action: 'D', label: 'Double', reason: 'Soft 17 vs ' + d };
        }
        return { action: 'H', label: 'Hit', reason: 'Soft 17' };
      }
      if (t === 16 || t === 15) {
        if (d >= 4 && d <= 6 && canDouble) {
          return { action: 'D', label: 'Double', reason: 'Soft ' + t + ' vs ' + d };
        }
        return { action: 'H', label: 'Hit', reason: 'Soft ' + t };
      }
      if (t === 14 || t === 13) {
        if (d >= 5 && d <= 6 && canDouble) {
          return { action: 'D', label: 'Double', reason: 'Soft ' + t + ' vs ' + d };
        }
        return { action: 'H', label: 'Hit', reason: 'Soft ' + t };
      }
      return { action: 'H', label: 'Hit', reason: 'Soft ' + t };
    }

    // 4. Hard totals
    const t = val.total;
    if (t >= 17) return { action: 'S', label: 'Stand', reason: 'Hard ' + t };
    if (t >= 13 && t <= 16) {
      if (d <= 6) return { action: 'S', label: 'Stand', reason: 'Dealer weak (' + d + ')' };
      return { action: 'H', label: 'Hit', reason: 'Hard ' + t + ' vs ' + (d === 11 ? 'A' : d) };
    }
    if (t === 12) {
      if (d >= 4 && d <= 6) return { action: 'S', label: 'Stand', reason: 'Dealer weak (' + d + ')' };
      return { action: 'H', label: 'Hit', reason: 'Hard 12 vs ' + (d === 11 ? 'A' : d) };
    }
    if (t === 11) {
      if (canDouble && d !== 11) return { action: 'D', label: 'Double', reason: '11 vs ' + d };
      return { action: 'H', label: 'Hit', reason: '11 vs A (S17)' };
    }
    if (t === 10) {
      if (canDouble && d <= 9) return { action: 'D', label: 'Double', reason: '10 vs ' + d };
      return { action: 'H', label: 'Hit', reason: '10 vs ' + (d === 11 ? 'A' : d) };
    }
    if (t === 9) {
      if (canDouble && d >= 3 && d <= 6) return { action: 'D', label: 'Double', reason: '9 vs ' + d };
      return { action: 'H', label: 'Hit', reason: 'Hard 9' };
    }
    return { action: 'H', label: 'Hit', reason: 'Hard ' + t };
  }

  // Dealer draws until hard or soft 17+ (S17)
  function playDealerHand(dealerCards, shoe) {
    while (true) {
      const val = handValue(dealerCards);
      if (val.total >= 17) break;
      dealerCards.push(shoe.pop());
    }
    return dealerCards;
  }

  // Compute payout (total chips returned to player bankroll) for a single hand
  function settleBlackjackHand(playerHand, dealerVal) {
    const pVal = handValue(playerHand.cards);
    const bet = playerHand.bet;

    if (playerHand.surrendered) {
      return { outcome: 'surrender', returned: bet / 2, profit: -bet / 2 };
    }
    if (pVal.isBust) {
      return { outcome: 'bust', returned: 0, profit: -bet };
    }

    const pIsBJ = pVal.isBlackjack && !playerHand.isSplit;
    const dIsBJ = dealerVal.isBlackjack;

    if (pIsBJ && dIsBJ) {
      return { outcome: 'push', returned: bet, profit: 0 };
    }
    if (pIsBJ) {
      // True 3:2 Blackjack payout
      const profit = bet * 1.5;
      return { outcome: 'blackjack', returned: bet + profit, profit };
    }
    if (dIsBJ) {
      return { outcome: 'lose', returned: 0, profit: -bet };
    }
    if (dealerVal.isBust || pVal.total > dealerVal.total) {
      return { outcome: 'win', returned: bet * 2, profit: bet };
    }
    if (pVal.total < dealerVal.total) {
      return { outcome: 'lose', returned: 0, profit: -bet };
    }
    return { outcome: 'push', returned: bet, profit: 0 };
  }

  // =========================================================================
  // BLACKJACK SIDE BETS (6-deck standard Vegas/Evolution odds)
  // =========================================================================
  const SIDE_BET_ODDS = {
    perfectPairs: {
      perfect: { label: 'Perfect Pair', mult: 25 },
      colored: { label: 'Colored Pair', mult: 12 },
      mixed: { label: 'Mixed Pair', mult: 6 },
      houseEdge: 4.10,
      rtp: 95.90,
    },
    twentyOnePlus3: {
      suitedTrips: { label: 'Suited Trips', mult: 100 },
      straightFlush: { label: 'Straight Flush', mult: 40 },
      trips: { label: 'Three of a Kind', mult: 30 },
      straight: { label: 'Straight', mult: 10 },
      flush: { label: 'Flush', mult: 5 },
      houseEdge: 3.24,
      rtp: 96.76,
    },
  };

  function cardColor(card) {
    return card.suit === 'hearts' || card.suit === 'diamonds' ? 'red' : 'black';
  }

  function rankOrderValue(rank) {
    if (rank === 'A') return 14;
    if (rank === 'K') return 13;
    if (rank === 'Q') return 12;
    if (rank === 'J') return 11;
    return Number(rank);
  }

  // Perfect Pairs: evaluated on player's initial 2 cards
  function evaluatePerfectPairs(cards, bet = 0) {
    if (!cards || cards.length < 2 || bet <= 0) {
      return { won: false, type: null, label: null, mult: 0, returned: 0, profit: -bet };
    }
    const [c1, c2] = cards;
    if (c1.rank !== c2.rank) {
      return { won: false, type: null, label: null, mult: 0, returned: 0, profit: -bet };
    }
    let type = 'mixed';
    if (c1.suit === c2.suit) {
      type = 'perfect';
    } else if (cardColor(c1) === cardColor(c2)) {
      type = 'colored';
    }
    const info = SIDE_BET_ODDS.perfectPairs[type];
    const profit = bet * info.mult;
    return {
      won: true,
      type,
      label: info.label,
      mult: info.mult,
      returned: bet + profit,
      profit,
    };
  }

  // 21+3: evaluated on player's initial 2 cards + dealer's up-card
  function evaluate21Plus3(playerCards, dealerUpCard, bet = 0) {
    if (!playerCards || playerCards.length < 2 || !dealerUpCard || bet <= 0) {
      return { won: false, type: null, label: null, mult: 0, returned: 0, profit: -bet };
    }
    const trio = [playerCards[0], playerCards[1], dealerUpCard];
    const isFlush = trio[0].suit === trio[1].suit && trio[1].suit === trio[2].suit;
    const isTrips = trio[0].rank === trio[1].rank && trio[1].rank === trio[2].rank;

    const vals = trio.map((c) => rankOrderValue(c.rank)).sort((a, b) => a - b);
    const isRegularStraight = vals[0] + 1 === vals[1] && vals[1] + 1 === vals[2];
    const isWheelStraight = vals[0] === 2 && vals[1] === 3 && vals[2] === 14; // A-2-3
    const isStraight = isRegularStraight || isWheelStraight;

    let type = null;
    if (isTrips && isFlush) type = 'suitedTrips';
    else if (isStraight && isFlush) type = 'straightFlush';
    else if (isTrips) type = 'trips';
    else if (isStraight) type = 'straight';
    else if (isFlush) type = 'flush';

    if (!type) {
      return { won: false, type: null, label: null, mult: 0, returned: 0, profit: -bet };
    }
    const info = SIDE_BET_ODDS.twentyOnePlus3[type];
    const profit = bet * info.mult;
    return {
      won: true,
      type,
      label: info.label,
      mult: info.mult,
      returned: bet + profit,
      profit,
    };
  }

  // =========================================================================
  // EUROPEAN ROULETTE ENGINE (Single Zero 0..36, Optional La Partage)
  // =========================================================================
  const ROULETTE_WHEEL = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20,
    14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
  ];

  const ROULETTE_RED = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
  ]);

  function rouletteColor(num) {
    if (num === 0) return 'green';
    return ROULETTE_RED.has(num) ? 'red' : 'black';
  }

  function spinRoulette() {
    return secureRandomInt(37); // True uniform 0..36
  }

  function isEvenMoneyBet(bet) {
    return (
      bet.type === 'red' ||
      bet.type === 'black' ||
      bet.type === 'even' ||
      bet.type === 'odd' ||
      bet.type === 'low' ||
      bet.type === 'high'
    );
  }

  function evaluateRouletteBet(bet, result, laPartage = false) {
    const amount = bet.amount;
    let won = false;
    let payoutMult = 1;

    switch (bet.type) {
      case 'straight':
        won = result === bet.value;
        payoutMult = 35;
        break;
      case 'split':
        won = Array.isArray(bet.value) && bet.value.includes(result);
        payoutMult = 17;
        break;
      case 'street':
        won = Array.isArray(bet.value) && bet.value.includes(result);
        payoutMult = 11;
        break;
      case 'corner':
        won = Array.isArray(bet.value) && bet.value.includes(result);
        payoutMult = 8;
        break;
      case 'line':
        won = Array.isArray(bet.value) && bet.value.includes(result);
        payoutMult = 5;
        break;
      case 'dozen':
        if (result >= 1 && result <= 36) {
          const dz = Math.ceil(result / 12);
          won = dz === bet.value;
        }
        payoutMult = 2;
        break;
      case 'column':
        if (result >= 1 && result <= 36) {
          const col = ((result - 1) % 3) + 1;
          won = col === bet.value;
        }
        payoutMult = 2;
        break;
      case 'red':
        won = result !== 0 && ROULETTE_RED.has(result);
        payoutMult = 1;
        break;
      case 'black':
        won = result !== 0 && !ROULETTE_RED.has(result);
        payoutMult = 1;
        break;
      case 'even':
        won = result !== 0 && result % 2 === 0;
        payoutMult = 1;
        break;
      case 'odd':
        won = result !== 0 && result % 2 === 1;
        payoutMult = 1;
        break;
      case 'low':
        won = result >= 1 && result <= 18;
        payoutMult = 1;
        break;
      case 'high':
        won = result >= 19 && result <= 36;
        payoutMult = 1;
        break;
      default:
        won = false;
    }

    if (won) {
      const returned = amount + amount * payoutMult;
      return { won: true, laPartageRefund: false, returned, profit: amount * payoutMult };
    }

    if (result === 0 && laPartage && isEvenMoneyBet(bet)) {
      const refund = amount / 2;
      return { won: false, laPartageRefund: true, returned: refund, profit: -refund };
    }

    return { won: false, laPartageRefund: false, returned: 0, profit: -amount };
  }

  // Standard European French call bets (unit counts shown for 1x base chip)
  const ROULETTE_CALL_BETS = {
    voisins: {
      label: 'Voisins (9u)',
      units: 9,
      bets: [
        { type: 'street', value: [0, 2, 3], mult: 2 },
        { type: 'split', value: [4, 7], mult: 1 },
        { type: 'split', value: [12, 15], mult: 1 },
        { type: 'split', value: [18, 21], mult: 1 },
        { type: 'split', value: [19, 22], mult: 1 },
        { type: 'corner', value: [25, 26, 28, 29], mult: 2 },
        { type: 'split', value: [32, 35], mult: 1 },
      ],
    },
    tiers: {
      label: 'Tiers (6u)',
      units: 6,
      bets: [
        { type: 'split', value: [5, 8], mult: 1 },
        { type: 'split', value: [10, 11], mult: 1 },
        { type: 'split', value: [13, 16], mult: 1 },
        { type: 'split', value: [23, 24], mult: 1 },
        { type: 'split', value: [27, 30], mult: 1 },
        { type: 'split', value: [33, 36], mult: 1 },
      ],
    },
    orphelins: {
      label: 'Orphelins (5u)',
      units: 5,
      bets: [
        { type: 'straight', value: 1, mult: 1 },
        { type: 'split', value: [6, 9], mult: 1 },
        { type: 'split', value: [14, 17], mult: 1 },
        { type: 'split', value: [17, 20], mult: 1 },
        { type: 'split', value: [31, 34], mult: 1 },
      ],
    },
    zeroGame: {
      label: 'Zero Game (4u)',
      units: 4,
      bets: [
        { type: 'split', value: [0, 3], mult: 1 },
        { type: 'split', value: [12, 15], mult: 1 },
        { type: 'straight', value: 26, mult: 1 },
        { type: 'split', value: [32, 35], mult: 1 },
      ],
    },
  };

  function settleRouletteBets(bets, result, laPartage = false) {
    let totalWagered = 0;
    let totalReturned = 0;
    let laPartageCount = 0;

    for (const bet of bets) {
      totalWagered += bet.amount;
      const res = evaluateRouletteBet(bet, result, laPartage);
      totalReturned += res.returned;
      if (res.laPartageRefund) laPartageCount++;
    }

    return {
      result,
      color: rouletteColor(result),
      totalWagered,
      totalReturned,
      netProfit: totalReturned - totalWagered,
      laPartageCount,
    };
  }

  return {
    secureRandomInt,
    shuffle,
    SUITS,
    RANKS,
    NUM_DECKS,
    CUT_CARD_REMAINING,
    DEALER_BUST_PROB,
    SIDE_BET_ODDS,
    createShoe,
    cardPoint,
    cardColor,
    handValue,
    canSplitCards,
    getBasicStrategyHint,
    playDealerHand,
    settleBlackjackHand,
    evaluatePerfectPairs,
    evaluate21Plus3,
    ROULETTE_WHEEL,
    ROULETTE_RED,
    ROULETTE_CALL_BETS,
    rouletteColor,
    spinRoulette,
    isEvenMoneyBet,
    evaluateRouletteBet,
    settleRouletteBets,
  };
});
