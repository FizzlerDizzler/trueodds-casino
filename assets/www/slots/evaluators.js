(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SlotEvaluators = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isWild(cell, config) {
    return cell && config.wilds && config.wilds.includes(cell.sym);
  }

  function isScatter(cell, config) {
    return cell && config.scatters && config.scatters.includes(cell.sym);
  }

  function cellWays(cell) {
    return cell && typeof cell.size === 'number' ? cell.size : 1;
  }

  function cellMult(cell) {
    return cell && typeof cell.mult === 'number' ? cell.mult : 1;
  }

  /**
   * Classic Paylines evaluator (e.g., 5x3, 10–50 fixed lines).
   * line = array of row indices of length `reels`, e.g. [1, 1, 1, 1, 1].
   */
  function evaluatePaylines(grid, config) {
    const wins = [];
    const lines = config.paylines || [];
    const paytable = config.paytable || {};

    lines.forEach((line, lineIdx) => {
      const cells = line.map((row, reel) => grid[reel]?.[row]);
      if (!cells[0] || isScatter(cells[0], config)) return;

      // Determine target symbol (first non-wild)
      let target = null;
      for (const c of cells) {
        if (!c || isScatter(c, config)) break;
        if (!isWild(c, config)) {
          target = c.sym;
          break;
        }
      }
      if (!target) target = config.wilds?.[0];

      let count = 0;
      let mult = 1;
      const positions = [];
      for (let r = 0; r < cells.length; r++) {
        const c = cells[r];
        if (!c) break;
        if (c.sym === target || isWild(c, config)) {
          count++;
          if (isWild(c, config)) mult *= cellMult(c);
          positions.push({ reel: r, row: line[r] });
        } else {
          break;
        }
      }

      const payout = paytable[target]?.[count];
      if (payout > 0) {
        wins.push({
          type: 'payline',
          lineIndex: lineIdx,
          symbol: target,
          count,
          mult,
          payout: payout * mult,
          positions,
        });
      }
    });

    return wins;
  }

  /**
   * Ways-to-Win evaluator (Nolimit City, Megaways, etc.).
   * Supports stacked/split cell heights (`cell.size`) and wild multipliers (`cell.mult`).
   */
  function evaluateWays(grid, config) {
    const wins = [];
    const paytable = config.paytable || {};
    const numReels = grid.length;
    if (numReels === 0) return wins;

    const firstReel = grid[0];
    const candidates = new Set();
    for (const c of firstReel) {
      if (c && !isScatter(c, config) && !isWild(c, config)) {
        candidates.add(c.sym);
      }
    }

    for (const sym of candidates) {
      if (!paytable[sym]) continue;
      let consecutive = 0;
      let ways = 1;
      let wildMult = 1;
      const positions = [];

      for (let r = 0; r < numReels; r++) {
        let reelWays = 0;
        let reelMult = 0;
        let hasWild = false;
        const reelPos = [];

        for (let row = 0; row < grid[r].length; row++) {
          const c = grid[r][row];
          if (!c) continue;
          if (c.sym === sym || isWild(c, config)) {
            reelWays += cellWays(c);
            reelPos.push({ reel: r, row });
            if (isWild(c, config)) {
              hasWild = true;
              reelMult += cellMult(c);
            }
          }
        }

        if (reelWays > 0) {
          consecutive++;
          ways *= reelWays;
          if (hasWild) wildMult *= Math.max(1, reelMult);
          positions.push(...reelPos);
        } else {
          break;
        }
      }

      const basePayout = paytable[sym][consecutive];
      if (basePayout > 0) {
        wins.push({
          type: 'ways',
          symbol: sym,
          count: consecutive,
          ways,
          mult: wildMult,
          payout: basePayout * ways * wildMult,
          positions,
        });
      }
    }

    return wins;
  }

  /**
   * Scatter-Pays / Pay-Anywhere evaluator (Pragmatic Play Gates / Sweet Bonanza style).
   * Counts total matching symbols across the entire grid; pays by count bracket.
   */
  function evaluateScatterPays(grid, config) {
    const wins = [];
    const paytable = config.paytable || {};
    const buckets = {};

    for (let r = 0; r < grid.length; r++) {
      for (let row = 0; row < grid[r].length; row++) {
        const c = grid[r][row];
        if (!c || isScatter(c, config) || (config.specials && config.specials.includes(c.sym))) {
          continue;
        }
        if (!buckets[c.sym]) buckets[c.sym] = [];
        buckets[c.sym].push({ reel: r, row });
      }
    }

    for (const [sym, positions] of Object.entries(buckets)) {
      const table = paytable[sym];
      if (!table) continue;
      // Match the highest threshold <= positions.length (e.g. 8, 10, 12)
      const thresholds = Object.keys(table)
        .map(Number)
        .filter((k) => positions.length >= k)
        .sort((a, b) => b - a);
      if (thresholds.length > 0) {
        const payout = table[thresholds[0]];
        if (payout > 0) {
          wins.push({
            type: 'scatter-pays',
            symbol: sym,
            count: positions.length,
            payout,
            positions,
          });
        }
      }
    }

    return wins;
  }

  function countScatters(grid, config) {
    const positions = [];
    for (let r = 0; r < grid.length; r++) {
      for (let row = 0; row < grid[r].length; row++) {
        if (isScatter(grid[r][row], config)) {
          positions.push({ reel: r, row });
        }
      }
    }
    return { count: positions.length, positions };
  }

  return {
    paylines: evaluatePaylines,
    ways: evaluateWays,
    scatterPays: evaluateScatterPays,
    countScatters,
  };
});
