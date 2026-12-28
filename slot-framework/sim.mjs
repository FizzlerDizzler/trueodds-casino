import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSeededRng } = require('./core/rng.js');
const { createPragmaticTumbleSlot } = require('./presets/pragmatic-tumble.js');
const { createNolimitWaysSlot } = require('./presets/nolimit-ways.js');

const SPINS = Number(process.argv[2]) || 50000;

function runSim(slot, spins, seed = 42) {
  const rng = createSeededRng(seed);
  let totalBet = 0;
  let totalWon = 0;
  let hits = 0;
  let bonusTriggers = 0;
  let maxWin = 0;
  let modifierEvents = 0;

  for (let i = 0; i < spins; i++) {
    const res = slot.spin({ bet: 1, rng });
    totalBet += res.bet;
    totalWon += res.payout;
    if (res.payout > 0) hits++;
    if (res.triggeredBonus) bonusTriggers++;
    if (res.multiplierWin > maxWin) maxWin = res.multiplierWin;
    modifierEvents += res.events.length;
  }

  return {
    name: slot.config.name,
    style: slot.config.providerStyle,
    spins,
    baseRtp: ((totalWon / totalBet) * 100).toFixed(2) + '%',
    hitRate: ((hits / spins) * 100).toFixed(2) + '%',
    bonusFreq: bonusTriggers > 0 ? `1 in ${Math.round(spins / bonusTriggers)}` : 'none',
    maxWin: maxWin.toFixed(2) + 'x',
    modifierEvents,
  };
}

console.log(`Running ${SPINS.toLocaleString()} base-game spins per preset...\n`);
for (const slot of [createPragmaticTumbleSlot(), createNolimitWaysSlot()]) {
  const report = runSim(slot, SPINS);
  console.log(`[${report.style}] ${report.name}`);
  console.log(`  Base RTP:        ${report.baseRtp}  (tune weights/paytable to hit target 96%–97%)`);
  console.log(`  Hit Rate:        ${report.hitRate}`);
  console.log(`  Bonus Trigger:   ${report.bonusFreq}`);
  console.log(`  Max Base Win:    ${report.maxWin}`);
  console.log(`  Modifier Events: ${report.modifierEvents.toLocaleString()}\n`);
}
