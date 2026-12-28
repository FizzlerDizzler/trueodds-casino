const { createSlot } = require('../core/engine.js');
const { multiplierOrbsModifier } = require('../core/modifiers.js');

/**
 * Pragmatic Play-style preset (inspired by Gates of Olympus / Sweet Bonanza).
 * - 6x5 grid, Scatter Pays (8+ anywhere), Tumble/Cascade
 * - Random Multiplier Orbs (2x–100x) summed and applied to total tumble win
 * - 4+ Scatters trigger 15 Free Spins
 */
const pragmaticTumbleConfig = {
  id: 'pragmatic-tumble-demo',
  providerStyle: 'Pragmatic Play',
  name: 'Olympus Demo (6x5 Scatter Pays)',
  reels: 6,
  rows: 5,
  evaluation: 'scatterPays',
  tumble: true,
  maxTumbles: 20,
  maxWin: 5000,
  scatters: ['S'],
  specials: ['ORB'],
  freeSpins: {
    triggerCount: 4,
    award: 15,
    buyCost: 100, // 100x bet bonus buy config
  },
  // Weighted symbol drops per cell
  weights: [
    { value: 'L1', weight: 22 },
    { value: 'L2', weight: 20 },
    { value: 'L3', weight: 18 },
    { value: 'L4', weight: 15 },
    { value: 'H1', weight: 9 },
    { value: 'H2', weight: 7 },
    { value: 'H3', weight: 5 },
    { value: 'S', weight: 2.2 },
    { value: 'ORB', weight: 1.8 },
  ],
  // Paytable: payout in multiples of total bet by count threshold
  paytable: {
    L1: { 8: 0.25, 10: 0.75, 12: 2.0 },
    L2: { 8: 0.4, 10: 1.0, 12: 4.0 },
    L3: { 8: 0.5, 10: 1.25, 12: 5.0 },
    L4: { 8: 0.8, 10: 2.0, 12: 8.0 },
    H1: { 8: 1.5, 10: 5.0, 12: 12.0 },
    H2: { 8: 2.5, 10: 10.0, 12: 25.0 },
    H3: { 8: 10.0, 10: 25.0, 12: 50.0 },
  },
  modifiers: [
    multiplierOrbsModifier({
      marker: 'ORB',
      applyTo: 'totalWin',
    }),
  ],
};

function createPragmaticTumbleSlot() {
  return createSlot(pragmaticTumbleConfig);
}

module.exports = { pragmaticTumbleConfig, createPragmaticTumbleSlot };
