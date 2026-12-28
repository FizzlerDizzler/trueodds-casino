const { createSlot } = require('../core/engine.js');
const { xWaysModifier, xNudgeWildModifier } = require('../core/modifiers.js');

/**
 * Nolimit City-style preset (inspired by Tombstone / Punk Rocker / San Quentin).
 * - 5x3 grid, Ways-to-Win (243 base ways, expands dynamically with xWays)
 * - xWays mystery expanding symbols (size 2–4)
 * - xNudge Wild reels with additive/multiplicative nudge multipliers
 * - Extreme volatility cap (25,000x)
 */
const nolimitWaysConfig = {
  id: 'nolimit-ways-demo',
  providerStyle: 'Nolimit City',
  name: 'Outlaw xWays Demo (5x3 Ways)',
  reels: 5,
  rows: 3,
  evaluation: 'ways',
  tumble: false,
  maxWin: 25000,
  wilds: ['W'],
  scatters: ['S'],
  freeSpins: {
    triggerCount: 3,
    award: 10,
    buyCost: 80, // 80x bet bonus buy config
  },
  weights: [
    { value: '10', weight: 22 },
    { value: 'J', weight: 20 },
    { value: 'Q', weight: 18 },
    { value: 'K', weight: 14 },
    { value: 'A', weight: 11 },
    { value: 'H1', weight: 5.5 },
    { value: 'H2', weight: 3.5 },
    { value: 'W', weight: 1.5 },
    { value: 'XWAYS', weight: 1.5 },
    { value: 'XNUDGE', weight: 0.8 },
    { value: 'S', weight: 2.2 },
  ],
  // Paytable: payout per single way (multiplied by ways & wild multipliers)
  paytable: {
    '10': { 3: 0.05, 4: 0.12, 5: 0.4 },
    J: { 3: 0.06, 4: 0.15, 5: 0.5 },
    Q: { 3: 0.08, 4: 0.2, 5: 0.7 },
    K: { 3: 0.1, 4: 0.3, 5: 1.0 },
    A: { 3: 0.15, 4: 0.45, 5: 1.5 },
    H1: { 3: 0.4, 4: 1.2, 5: 4.0 },
    H2: { 3: 0.8, 4: 2.5, 5: 10.0 },
  },
  modifiers: [
    xWaysModifier({
      marker: 'XWAYS',
      revealSymbols: ['10', 'J', 'Q', 'K', 'A', 'H1', 'H2'],
    }),
    xNudgeWildModifier({
      wildMarker: 'XNUDGE',
      wildSym: 'W',
    }),
  ],
};

function createNolimitWaysSlot() {
  return createSlot(nolimitWaysConfig);
}

module.exports = { nolimitWaysConfig, createNolimitWaysSlot };
