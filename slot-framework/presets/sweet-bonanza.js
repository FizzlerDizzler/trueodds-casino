(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('../core/rng.js'),
      require('../core/evaluators.js'),
      require('../core/engine.js'),
      require('../core/modifiers.js')
    );
  } else {
    root.SweetBonanza = factory(
      root.SlotRNG,
      root.SlotEvaluators,
      root.SlotEngine,
      root.SlotModifiers
    );
  }
})(typeof self !== 'undefined' ? self : this, function (SlotRNG, SlotEvaluators, SlotEngine, SlotModifiers) {
  'use strict';

  const SYMBOLS = {
    BANANA: { id: 'BANANA', icon: '🍌', label: 'Banana', color: '#FACC15', tier: 'low' },
    GRAPE: { id: 'GRAPE', icon: '🍇', label: 'Grape', color: '#A855F7', tier: 'low' },
    MELON: { id: 'MELON', icon: '🍉', label: 'Melon', color: '#22C55E', tier: 'low' },
    PLUM: { id: 'PLUM', icon: '🍑', label: 'Plum', color: '#FB923C', tier: 'low' },
    APPLE: { id: 'APPLE', icon: '🍎', label: 'Apple', color: '#EF4444', tier: 'low' },
    BLUE: { id: 'BLUE', icon: '🔷', label: 'Blue Candy', color: '#38BDF8', tier: 'high' },
    GREEN: { id: 'GREEN', icon: '💚', label: 'Green Candy', color: '#4ADE80', tier: 'high' },
    PURPLE: { id: 'PURPLE', icon: '🟣', label: 'Purple Candy', color: '#C084FC', tier: 'high' },
    HEART: { id: 'HEART', icon: '💖', label: 'Heart Candy', color: '#F472B6', tier: 'high' },
    SCATTER: { id: 'SCATTER', icon: '🍭', label: 'Lollipop', color: '#FDE047', tier: 'scatter' },
    BOMB: { id: 'BOMB', icon: '💣', label: 'Multiplier', color: '#F97316', tier: 'bomb' },
  };

  // Authentic Sweet Bonanza scatter-pay table (multiples of base bet)
  const PAYTABLE = {
    BANANA: { 8: 0.25, 10: 0.75, 12: 2.0 },
    GRAPE: { 8: 0.4, 10: 0.9, 12: 4.0 },
    MELON: { 8: 0.5, 10: 1.0, 12: 5.0 },
    PLUM: { 8: 0.8, 10: 1.2, 12: 8.0 },
    APPLE: { 8: 1.0, 10: 1.5, 12: 10.0 },
    BLUE: { 8: 1.5, 10: 2.0, 12: 12.0 },
    GREEN: { 8: 2.0, 10: 5.0, 12: 15.0 },
    PURPLE: { 8: 2.5, 10: 10.0, 12: 25.0 },
    HEART: { 8: 10.0, 10: 25.0, 12: 50.0 },
  };

  const SCATTER_PAYS = {
    4: 3.0,
    5: 5.0,
    6: 100.0,
  };

  // Balanced symbol weights tuned via Monte Carlo sweep to ~96.5% total RTP
  const BASE_WEIGHTS = [
    { value: 'BANANA', weight: 21.7 },
    { value: 'GRAPE', weight: 20.1 },
    { value: 'MELON', weight: 16.5 },
    { value: 'PLUM', weight: 14.5 },
    { value: 'APPLE', weight: 13.0 },
    { value: 'BLUE', weight: 9.7 },
    { value: 'GREEN', weight: 7.2 },
    { value: 'PURPLE', weight: 4.7 },
    { value: 'HEART', weight: 2.3 },
    { value: 'SCATTER', weight: 2.3 },
  ];

  // Ante bet (+25% cost): increases scatter frequency roughly 2x
  const ANTE_WEIGHTS = BASE_WEIGHTS.map((w) =>
    w.value === 'SCATTER' ? { value: 'SCATTER', weight: 3.1 } : { ...w }
  );

  // Free Spins adds rainbow multiplier bombs
  const FREE_SPIN_WEIGHTS = [
    { value: 'BANANA', weight: 21.7 },
    { value: 'GRAPE', weight: 20.1 },
    { value: 'MELON', weight: 16.5 },
    { value: 'PLUM', weight: 14.5 },
    { value: 'APPLE', weight: 13.0 },
    { value: 'BLUE', weight: 9.7 },
    { value: 'GREEN', weight: 7.2 },
    { value: 'PURPLE', weight: 4.7 },
    { value: 'HEART', weight: 2.3 },
    { value: 'SCATTER', weight: 2.1 },
    { value: 'BOMB', weight: 4.8 },
  ];

  // Candy bomb multiplier distribution (2x–100x)
  const BOMB_MULT_WEIGHTS = [
    { value: 2, weight: 22 },
    { value: 3, weight: 18 },
    { value: 4, weight: 14 },
    { value: 5, weight: 12 },
    { value: 6, weight: 8 },
    { value: 8, weight: 6 },
    { value: 10, weight: 5.5 },
    { value: 15, weight: 4.0 },
    { value: 20, weight: 3.2 },
    { value: 25, weight: 2.8 },
    { value: 50, weight: 2.5 },
    { value: 100, weight: 2.0 },
  ];

  const MAX_WIN_CAP = 21100; // Authentic Sweet Bonanza 21,100x cap

  function cloneGrid(grid) {
    return grid.map((col) => col.map((cell) => ({ ...cell })));
  }

  function scatterPayout(count) {
    if (count >= 6) return SCATTER_PAYS[6];
    if (count === 5) return SCATTER_PAYS[5];
    if (count === 4) return SCATTER_PAYS[4];
    return 0;
  }

  function buildConfig(mode, weights) {
    const isFS = mode === 'free';
    return {
      id: `sweet-bonanza-${mode}`,
      providerStyle: 'Pragmatic Play',
      name: 'Sweet Bonanza',
      reels: 6,
      rows: 5,
      evaluation: 'scatterPays',
      tumble: true,
      maxTumbles: 25,
      maxWin: MAX_WIN_CAP,
      scatters: ['SCATTER'],
      specials: ['BOMB'],
      freeSpins: {
        triggerCount: isFS ? 3 : 4,
        award: isFS ? 5 : 10,
        buyCost: 100,
      },
      weights,
      paytable: PAYTABLE,
      modifiers: isFS
        ? [
            SlotModifiers.multiplierOrbsModifier({
              marker: 'BOMB',
              weights: BOMB_MULT_WEIGHTS,
              applyTo: 'totalWin',
            }),
          ]
        : [],
    };
  }

  function createSweetBonanza() {
    const baseSlot = SlotEngine.createSlot(buildConfig('base', BASE_WEIGHTS));
    const anteSlot = SlotEngine.createSlot(buildConfig('ante', ANTE_WEIGHTS));
    const freeSlot = SlotEngine.createSlot(buildConfig('free', FREE_SPIN_WEIGHTS));

    /**
     * Execute one spin with full tumble snapshots for smooth UI playback.
     */
    function spin(options = {}) {
      const baseBet = options.bet || 1;
      const isFreeSpin = !!options.isFreeSpin;
      const ante = !isFreeSpin && !!options.ante;
      const buyBonus = !isFreeSpin && !!options.buyBonus;
      const rng = options.rng || SlotRNG.createSecureRng();

      const slot = isFreeSpin ? freeSlot : ante ? anteSlot : baseSlot;
      const cfg = slot.config;
      const wager = isFreeSpin ? 0 : buyBonus ? baseBet * 100 : ante ? baseBet * 1.25 : baseBet;

      // Sample initial grid (for Bonus Buy, guarantee 4–6 scatters on unique cells)
      const grid = SlotEngine.sampleGrid(cfg, rng);
      if (buyBonus) {
        // Remove any accidental extra scatters first to stay clean
        for (let r = 0; r < cfg.reels; r++) {
          for (let row = 0; row < cfg.rows; row++) {
            if (grid[r][row].sym === 'SCATTER') {
              grid[r][row] = { sym: 'BANANA', size: 1, mult: 0 };
            }
          }
        }
        const targetScatters = SlotRNG.weightedPick(
          [
            { value: 4, weight: 82 },
            { value: 5, weight: 15 },
            { value: 6, weight: 3 },
          ],
          rng
        );
        const used = new Set();
        while (used.size < targetScatters) {
          const r = rng.nextInt(cfg.reels);
          const row = rng.nextInt(cfg.rows);
          const key = `${r}:${row}`;
          if (!used.has(key)) {
            used.add(key);
            grid[r][row] = { sym: 'SCATTER', size: 1, mult: 0 };
          }
        }
      }

      const events = [];
      const steps = [];
      let rawWinMult = 0;

      const ctx = {
        grid,
        bet: baseBet,
        isFreeSpin,
        rng,
        events,
        totalWin: 0,
        multiplier: 0,
      };

      // Assign bombs on initial drop during Free Spins
      for (const mod of cfg.modifiers) {
        if (typeof mod.onAfterSpin === 'function') mod.onAfterSpin(ctx);
      }

      // Tumble loop capturing snapshots for UI animation
      for (let step = 0; step < cfg.maxTumbles; step++) {
        const beforeGrid = cloneGrid(ctx.grid);
        const wins = SlotEvaluators.scatterPays(ctx.grid, cfg);
        const stepWin = wins.reduce((sum, w) => sum + w.payout, 0);

        steps.push({
          step,
          grid: beforeGrid,
          wins,
          stepWin,
        });

        if (stepWin <= 0) break;
        rawWinMult += stepWin;
        ctx.totalWin += stepWin;

        // Remove winning cells & drop new symbols from top
        const removeSet = new Set();
        for (const w of wins) {
          for (const p of w.positions) {
            removeSet.add(`${p.reel}:${p.row}`);
          }
        }
        for (let r = 0; r < cfg.reels; r++) {
          const surviving = [];
          for (let row = 0; row < cfg.rows; row++) {
            if (!removeSet.has(`${r}:${row}`)) {
              surviving.push(ctx.grid[r][row]);
            }
          }
          while (surviving.length < cfg.rows) {
            surviving.unshift({
              sym: SlotRNG.weightedPick(cfg.weights, rng),
              size: 1,
              mult: 0,
            });
          }
          ctx.grid[r] = surviving;
        }

        for (const mod of cfg.modifiers) {
          if (typeof mod.onAfterTumble === 'function') mod.onAfterTumble(ctx);
        }
      }

      // Apply Free Spins bomb multipliers if tumble sequence won anything
      let bombMult = 0;
      if (isFreeSpin && ctx.totalWin > 0) {
        for (const mod of cfg.modifiers) {
          if (typeof mod.onFinalizeSpin === 'function') mod.onFinalizeSpin(ctx);
        }
        bombMult = ctx.multiplier || 0;
      }

      // Count scatters on final settled grid
      const scatterInfo = SlotEvaluators.countScatters(ctx.grid, cfg);
      const scatterWinMult = scatterPayout(scatterInfo.count);
      const triggeredBonus = !isFreeSpin && scatterInfo.count >= 4;
      const retriggered = isFreeSpin && scatterInfo.count >= 3;
      const freeSpinsAwarded = triggeredBonus ? 10 : retriggered ? 5 : 0;

      const uncappedMult = ctx.totalWin + scatterWinMult;
      const capped = uncappedMult > MAX_WIN_CAP;
      const finalMult = Math.min(uncappedMult, MAX_WIN_CAP);
      const payout = finalMult * baseBet;

      return {
        baseBet,
        wager,
        isFreeSpin,
        ante,
        buyBonus,
        rawWinMult,
        bombMult,
        scatterCount: scatterInfo.count,
        scatterWinMult,
        multiplierWin: finalMult,
        payout,
        capped,
        triggeredBonus,
        retriggered,
        freeSpinsAwarded,
        steps,
        events,
        finalGrid: cloneGrid(ctx.grid),
      };
    }

    return {
      SYMBOLS,
      PAYTABLE,
      SCATTER_PAYS,
      MAX_WIN_CAP,
      spin,
    };
  }

  return {
    SYMBOLS,
    PAYTABLE,
    SCATTER_PAYS,
    MAX_WIN_CAP,
    createSweetBonanza,
  };
});
