import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSeededRng } = require('./core/rng.js');
const { createSweetBonanza } = require('./presets/sweet-bonanza.js');

const SPINS = Number(process.argv[2]) || 40000;
const game = createSweetBonanza();
const rng = createSeededRng(1337);

let totalWagered = 0;
let baseReturned = 0;
let bonusReturned = 0;
let hits = 0;
let triggers = 0;
let maxWin = 0;

for (let i = 0; i < SPINS; i++) {
  const res = game.spin({ bet: 1, rng });
  totalWagered += res.wager;
  baseReturned += res.payout;
  if (res.payout > 0) hits++;

  let roundWin = res.multiplierWin;
  if (res.triggeredBonus) {
    triggers++;
    let remaining = res.freeSpinsAwarded;
    while (remaining > 0 && roundWin < game.MAX_WIN_CAP) {
      remaining--;
      const fs = game.spin({ bet: 1, isFreeSpin: true, rng });
      const added = Math.min(fs.multiplierWin, game.MAX_WIN_CAP - roundWin);
      roundWin += added;
      bonusReturned += added;
      if (fs.retriggered) remaining += fs.freeSpinsAwarded;
    }
  }
  if (roundWin > maxWin) maxWin = roundWin;
}

const baseRtp = (baseReturned / totalWagered) * 100;
const bonusRtp = (bonusReturned / totalWagered) * 100;
const totalRtp = baseRtp + bonusRtp;

console.log(`Sweet Bonanza Full Simulation (${SPINS.toLocaleString()} base spins + full free spins)`);
console.log(`  Base Game RTP:   ${baseRtp.toFixed(2)}%`);
console.log(`  Free Spins RTP:  ${bonusRtp.toFixed(2)}%`);
console.log(`  TOTAL RTP:       ${totalRtp.toFixed(2)}%  (Real Sweet Bonanza target: ~96.48%)`);
console.log(`  Hit Rate:        ${((hits / SPINS) * 100).toFixed(2)}%`);
console.log(`  Bonus Trigger:   ${triggers > 0 ? `1 in ${Math.round(SPINS / triggers)}` : 'none'}`);
console.log(`  Max Round Win:   ${maxWin.toFixed(2)}x`);
