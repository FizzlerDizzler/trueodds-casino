(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rng.js'));
  } else {
    root.SlotModifiers = factory(root.SlotRNG);
  }
})(typeof self !== 'undefined' ? self : this, function (SlotRNG) {
  'use strict';

  /**
   * Nolimit City-style xWays modifier.
   * Replaces any `xwaysSymbol` cell with a randomly chosen paying symbol
   * expanded to `size` (e.g. 2–4), multiplying the number of ways on that reel.
   */
  function xWaysModifier(options = {}) {
    const marker = options.marker || 'XWAYS';
    const sizes = options.sizes || [
      { value: 2, weight: 60 },
      { value: 3, weight: 30 },
      { value: 4, weight: 10 },
    ];
    const pool = options.revealSymbols || ['A', 'K', 'Q', 'J', 'H1', 'H2'];

    return {
      name: 'xWays',
      onAfterSpin(ctx) {
        for (let r = 0; r < ctx.grid.length; r++) {
          for (let row = 0; row < ctx.grid[r].length; row++) {
            const cell = ctx.grid[r][row];
            if (cell && cell.sym === marker) {
              const revealed = pool[ctx.rng.nextInt(pool.length)];
              const size = SlotRNG.weightedPick(sizes, ctx.rng);
              ctx.grid[r][row] = { sym: revealed, size, mult: 1, tag: `xWays(${size})` };
              ctx.events.push({ type: 'xWays', reel: r, row, revealed, size });
            }
          }
        }
      },
    };
  }

  /**
   * Nolimit City-style xNudge Wild modifier.
   * Any `wildMarker` expands vertically to fill its reel with a multiplier equal to
   * its nudge distance (+1 base), mimicking classic xNudge wild stacks.
   */
  function xNudgeWildModifier(options = {}) {
    const marker = options.wildMarker || 'XNUDGE';
    const wildSym = options.wildSym || 'W';

    return {
      name: 'xNudge',
      onAfterSpin(ctx) {
        for (let r = 0; r < ctx.grid.length; r++) {
          const hitRow = ctx.grid[r].findIndex((c) => c && c.sym === marker);
          if (hitRow === -1) continue;
          const nudgeSteps = ctx.grid[r].length - 1;
          const mult = 1 + Math.max(0, ctx.rng.nextInt(nudgeSteps + 1));
          for (let row = 0; row < ctx.grid[r].length; row++) {
            ctx.grid[r][row] = { sym: wildSym, size: 1, mult, tag: `xNudge(${mult}x)` };
          }
          ctx.events.push({ type: 'xNudge', reel: r, fromRow: hitRow, mult });
        }
      },
    };
  }

  /**
   * Pragmatic Play-style multiplier orbs (e.g. Gates of Olympus / Sweet Bonanza).
   * Orbs land on the grid and sum together to multiply the spin's total tumble win.
   */
  function multiplierOrbsModifier(options = {}) {
    const marker = options.marker || 'ORB';
    const weights = options.weights || [
      { value: 2, weight: 40 },
      { value: 3, weight: 22 },
      { value: 5, weight: 16 },
      { value: 10, weight: 10 },
      { value: 25, weight: 6 },
      { value: 50, weight: 4 },
      { value: 100, weight: 2 },
    ];
    const applyTo = options.applyTo || 'totalWin'; // 'totalWin' | 'stepWin'

    return {
      name: 'multiplierOrbs',
      onAfterSpin(ctx) {
        // Assign random multiplier values to any orb markers on initial drop
        assignOrbs(ctx);
      },
      onAfterTumble(ctx) {
        assignOrbs(ctx);
      },
      onFinalizeSpin(ctx) {
        if (ctx.totalWin <= 0) return;
        let orbSum = 0;
        for (let r = 0; r < ctx.grid.length; r++) {
          for (let row = 0; row < ctx.grid[r].length; row++) {
            const c = ctx.grid[r][row];
            if (c && c.sym === marker && c.mult) {
              orbSum += c.mult;
            }
          }
        }
        if (orbSum > 0 && applyTo === 'totalWin') {
          ctx.multiplier = (ctx.multiplier || 0) + orbSum;
          ctx.totalWin *= ctx.multiplier;
          ctx.events.push({ type: 'multiplierOrbs', totalMult: ctx.multiplier });
        }
      },
    };

    function assignOrbs(ctx) {
      for (let r = 0; r < ctx.grid.length; r++) {
        for (let row = 0; row < ctx.grid[r].length; row++) {
          const c = ctx.grid[r][row];
          if (c && c.sym === marker && !c.mult) {
            const m = SlotRNG.weightedPick(weights, ctx.rng);
            c.mult = m;
            c.tag = `${m}x`;
            ctx.events.push({ type: 'orbLanded', reel: r, row, mult: m });
          }
        }
      }
    }
  }

  return {
    xWaysModifier,
    xNudgeWildModifier,
    multiplierOrbsModifier,
  };
});
