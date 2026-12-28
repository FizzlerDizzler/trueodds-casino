(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rng.js'), require('./evaluators.js'));
  } else {
    root.SlotEngine = factory(root.SlotRNG, root.SlotEvaluators);
  }
})(typeof self !== 'undefined' ? self : this, function (SlotRNG, SlotEvaluators) {
  'use strict';

  function cloneCell(sym) {
    return { sym, size: 1, mult: 0 };
  }

  function sampleGrid(config, rng) {
    const grid = [];
    const rows = config.rows;
    const reels = config.reels;

    for (let r = 0; r < reels; r++) {
      const col = [];
      if (config.reelStrips && config.reelStrips[r]) {
        const strip = config.reelStrips[r];
        const start = rng.nextInt(strip.length);
        for (let row = 0; row < rows; row++) {
          col.push(cloneCell(strip[(start + row) % strip.length]));
        }
      } else {
        for (let row = 0; row < rows; row++) {
          col.push(cloneCell(SlotRNG.weightedPick(config.weights, rng)));
        }
      }
      grid.push(col);
    }
    return grid;
  }

  function tumbleGrid(grid, winningPositions, config, rng) {
    const removeSet = new Set(winningPositions.map((p) => `${p.reel}:${p.row}`));
    for (let r = 0; r < grid.length; r++) {
      const surviving = [];
      for (let row = 0; row < grid[r].length; row++) {
        if (!removeSet.has(`${r}:${row}`)) {
          surviving.push(grid[r][row]);
        }
      }
      while (surviving.length < config.rows) {
        const sym = config.reelStrips?.[r]
          ? config.reelStrips[r][rng.nextInt(config.reelStrips[r].length)]
          : SlotRNG.weightedPick(config.weights, rng);
        surviving.unshift(cloneCell(sym));
      }
      grid[r] = surviving;
    }
  }

  function createSlot(config) {
    const evaluator = SlotEvaluators[config.evaluation || 'paylines'];
    if (!evaluator) {
      throw new Error(`Unknown evaluation strategy: ${config.evaluation}`);
    }
    const modifiers = config.modifiers || [];
    const maxWinCap = config.maxWin || Infinity; // multiplier of bet, e.g. 5000 or 50000

    function runHook(hookName, ctx) {
      for (const mod of modifiers) {
        if (typeof mod[hookName] === 'function') {
          mod[hookName](ctx);
        }
      }
    }

    /**
     * Execute a single spin (including tumbles/cascades if config.tumble is true).
     * Returns a structured result ready for UI animation or RTP simulation.
     */
    function spin(options = {}) {
      const bet = options.bet || 1;
      const isFreeSpin = !!options.isFreeSpin;
      const rng = options.rng || SlotRNG.createSecureRng();
      const grid = sampleGrid(config, rng);
      const events = [];
      const steps = [];

      const ctx = {
        grid,
        bet,
        isFreeSpin,
        rng,
        events,
        totalWin: 0,
        multiplier: 0,
      };

      runHook('onAfterSpin', ctx);

      const maxTumbles = config.tumble ? config.maxTumbles || 25 : 1;
      for (let step = 0; step < maxTumbles; step++) {
        const wins = evaluator(ctx.grid, config);
        const stepWin = wins.reduce((sum, w) => sum + w.payout, 0);

        steps.push({
          step,
          wins,
          stepWin,
        });

        if (stepWin <= 0) break;
        ctx.totalWin += stepWin;

        if (config.tumble) {
          const allPos = [];
          for (const w of wins) allPos.push(...w.positions);
          tumbleGrid(ctx.grid, allPos, config, rng);
          runHook('onAfterTumble', ctx);
        }
      }

      runHook('onFinalizeSpin', ctx);

      // Apply max win cap (in multiples of bet)
      const capped = ctx.totalWin > maxWinCap;
      const finalMult = Math.min(ctx.totalWin, maxWinCap);
      const payout = finalMult * bet;

      // Check scatter bonus trigger
      const scatterInfo = SlotEvaluators.countScatters(ctx.grid, config);
      const triggerCount = config.freeSpins?.triggerCount || 0;
      const triggeredBonus = triggerCount > 0 && scatterInfo.count >= triggerCount;

      return {
        bet,
        isFreeSpin,
        multiplierWin: finalMult,
        payout,
        capped,
        appliedMultiplier: ctx.multiplier || 1,
        scatters: scatterInfo.count,
        triggeredBonus,
        freeSpinsAwarded: triggeredBonus ? config.freeSpins.award : 0,
        steps,
        events,
        finalGrid: ctx.grid,
      };
    }

    return { config, spin };
  }

  return { createSlot, sampleGrid };
});
