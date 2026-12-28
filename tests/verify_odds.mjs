import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../assets/www/engine.js');

console.log('=== 1. Unit Tests ===');

// Wheel integrity
assert.equal(E.ROULETTE_WHEEL.length, 37, 'Wheel must have 37 pockets');
assert.equal(new Set(E.ROULETTE_WHEEL).size, 37, 'Wheel pockets must be unique');
assert.equal(E.ROULETTE_RED.size, 18, 'Wheel must have 18 red pockets');
assert.equal(E.rouletteColor(0), 'green');
assert.equal(E.rouletteColor(32), 'red');
assert.equal(E.rouletteColor(15), 'black');

// Roulette payout unit tests
assert.deepEqual(E.evaluateRouletteBet({ type: 'straight', value: 17, amount: 10 }, 17), {
  won: true, laPartageRefund: false, returned: 360, profit: 350,
});
assert.deepEqual(E.evaluateRouletteBet({ type: 'red', value: 'red', amount: 100 }, 0, false), {
  won: false, laPartageRefund: false, returned: 0, profit: -100,
});
assert.deepEqual(E.evaluateRouletteBet({ type: 'red', value: 'red', amount: 100 }, 0, true), {
  won: false, laPartageRefund: true, returned: 50, profit: -50,
});
assert.deepEqual(E.evaluateRouletteBet({ type: 'dozen', value: 2, amount: 50 }, 13), {
  won: true, laPartageRefund: false, returned: 150, profit: 100,
});
assert.deepEqual(E.evaluateRouletteBet({ type: 'column', value: 3, amount: 50 }, 36), {
  won: true, laPartageRefund: false, returned: 150, profit: 100,
});

// Blackjack hand value unit tests
assert.deepEqual(E.handValue([{ rank: 'A', suit: 'spades' }, { rank: 'K', suit: 'hearts' }]), {
  total: 21, soft: true, isBlackjack: true, isBust: false,
});
assert.deepEqual(
  E.handValue([{ rank: 'A', suit: 'spades' }, { rank: 'A', suit: 'hearts' }, { rank: '9', suit: 'clubs' }]),
  { total: 21, soft: true, isBlackjack: false, isBust: false }
);
assert.deepEqual(
  E.handValue([{ rank: 'A', suit: 'spades' }, { rank: '9', suit: 'hearts' }, { rank: '5', suit: 'clubs' }]),
  { total: 15, soft: false, isBlackjack: false, isBust: false }
);

// Blackjack 3:2 payout unit test
const bjSettle = E.settleBlackjackHand(
  { cards: [{ rank: 'A', suit: 'spades' }, { rank: 'J', suit: 'diamonds' }], bet: 100, isSplit: false, surrendered: false },
  { total: 20, soft: false, isBlackjack: false, isBust: false }
);
assert.equal(bjSettle.outcome, 'blackjack');
assert.equal(bjSettle.returned, 250);
assert.equal(bjSettle.profit, 150);

// Split Blackjack pays 1:1 not 3:2
const splitBJ = E.settleBlackjackHand(
  { cards: [{ rank: 'A', suit: 'spades' }, { rank: '10', suit: 'diamonds' }], bet: 100, isSplit: true, surrendered: false },
  { total: 20, soft: false, isBlackjack: false, isBust: false }
);
assert.equal(splitBJ.outcome, 'win');
assert.equal(splitBJ.returned, 200);

console.log('All unit tests PASSED.\n');

console.log('=== 2. Roulette Monte Carlo (100,000 spins) ===');
const SPINS = 100000;
const counts = new Array(37).fill(0);
let redWagered = 0, redReturnedStd = 0, redReturnedLP = 0;
let straightWagered = 0, straightReturned = 0;

for (let i = 0; i < SPINS; i++) {
  const r = E.spinRoulette();
  counts[r]++;
  redWagered += 10;
  redReturnedStd += E.evaluateRouletteBet({ type: 'red', value: 'red', amount: 10 }, r, false).returned;
  redReturnedLP += E.evaluateRouletteBet({ type: 'red', value: 'red', amount: 10 }, r, true).returned;
  straightWagered += 10;
  straightReturned += E.evaluateRouletteBet({ type: 'straight', value: 17, amount: 10 }, r, false).returned;
}

const expected = SPINS / 37;
let chiSq = 0;
for (let i = 0; i < 37; i++) {
  chiSq += Math.pow(counts[i] - expected, 2) / expected;
}
// df = 36: reasonable chi-square range ~15..65 (p > 0.002)
console.log(`Chi-square uniformity (df=36): ${chiSq.toFixed(2)} (expected ~36)`);
console.log(`Red Standard RTP:   ${((redReturnedStd / redWagered) * 100).toFixed(2)}% (theoretical 97.30%)`);
console.log(`Red La Partage RTP: ${((redReturnedLP / redWagered) * 100).toFixed(2)}% (theoretical 98.65%)`);
console.log(`Straight 17 RTP:    ${((straightReturned / straightWagered) * 100).toFixed(2)}% (theoretical 97.30%)\n`);
assert.ok(chiSq < 75, `Chi-square too high: ${chiSq}`);

console.log('=== 3. Blackjack Monte Carlo (50,000 rounds, Basic Strategy) ===');
const ROUNDS = 50000;
let shoe = E.createShoe(E.NUM_DECKS);
let bjWagered = 0, bjReturned = 0, naturalBJs = 0;

for (let i = 0; i < ROUNDS; i++) {
  if (shoe.length <= E.CUT_CARD_REMAINING) {
    shoe = E.createShoe(E.NUM_DECKS);
  }
  const hands = [{ cards: [shoe.pop(), shoe.pop()], bet: 100, isSplit: false, isSplitAce: false, surrendered: false }];
  const dealerCards = [shoe.pop(), shoe.pop()];
  const dUp = dealerCards[0];
  const dValInitial = E.handValue(dealerCards);
  if (E.handValue(hands[0].cards).isBlackjack) naturalBJs++;

  // Dealer peeks on A or 10
  if (dValInitial.isBlackjack) {
    const res = E.settleBlackjackHand(hands[0], dValInitial);
    bjWagered += hands[0].bet;
    bjReturned += res.returned;
    continue;
  }

  for (let hIdx = 0; hIdx < hands.length; hIdx++) {
    const h = hands[hIdx];
    if (h.isSplitAce) continue;
    while (true) {
      const val = E.handValue(h.cards);
      if (val.isBust || val.total === 21) break;
      const canDouble = h.cards.length === 2;
      const canSplit = E.canSplitCards(h.cards) && hands.length < 4;
      const canSurrender = h.cards.length === 2 && !h.isSplit;
      const hint = E.getBasicStrategyHint(h.cards, dUp, { canDouble, canSplit, canSurrender, isSplitHand: h.isSplit });
      if (hint.action === 'R') {
        h.surrendered = true;
        break;
      } else if (hint.action === 'P') {
        const isAce = h.cards[0].rank === 'A';
        const c2 = h.cards.pop();
        h.isSplit = true;
        h.isSplitAce = isAce;
        h.cards.push(shoe.pop());
        hands.splice(hIdx + 1, 0, { cards: [c2, shoe.pop()], bet: h.bet, isSplit: true, isSplitAce: isAce, surrendered: false });
        if (isAce) break;
      } else if (hint.action === 'D') {
        h.bet *= 2;
        h.cards.push(shoe.pop());
        break;
      } else if (hint.action === 'H') {
        h.cards.push(shoe.pop());
      } else {
        break;
      }
    }
  }

  const anyLive = hands.some((h) => !h.surrendered && !E.handValue(h.cards).isBust);
  if (anyLive) E.playDealerHand(dealerCards, shoe);
  const dFinal = E.handValue(dealerCards);

  for (const h of hands) {
    const res = E.settleBlackjackHand(h, dFinal);
    bjWagered += h.bet;
    bjReturned += res.returned;
  }
}

const bjRtp = (bjReturned / bjWagered) * 100;
const bjRate = (naturalBJs / ROUNDS) * 100;
console.log(`Blackjack Basic Strategy RTP: ${bjRtp.toFixed(2)}% (theoretical ~99.57%)`);
console.log(`Natural Blackjack rate:       ${bjRate.toFixed(2)}% (theoretical ~4.75%)`);
assert.ok(bjRtp > 97.5 && bjRtp < 101.5, `Unexpected BJ RTP: ${bjRtp}`);
console.log('\nALL ODDS & MATH VERIFICATIONS PASSED.');
