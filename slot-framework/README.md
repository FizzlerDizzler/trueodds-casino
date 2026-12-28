# Slot Framework

A lightweight, zero-dependency JavaScript framework for prototyping and simulating modern video slots in the styles of **Pragmatic Play**, **Nolimit City**, and classic payline providers. Works identically in **Node.js**, browsers, and the Android `WebView`.

## Layout

```
slot-framework/
├── core/
│   ├── rng.js          # Seedable Mulberry32 PRNG (sims) + unbiased CSPRNG (live play)
│   ├── evaluators.js   # Pluggable win evaluators: paylines, ways, scatterPays
│   ├── modifiers.js    # Hook-based modifiers: xWays, xNudge, multiplierOrbs
│   └── engine.js       # Spin loop, tumble/cascade engine, maxWin cap, bonus trigger
├── presets/
│   ├── pragmatic-tumble.js  # 6x5 Scatter Pays + Tumble + Multiplier Orbs
│   └── nolimit-ways.js      # 5x3 Ways-to-Win + xWays + xNudge Wild
└── sim.mjs             # CLI Monte Carlo simulator (RTP, hit rate, bonus freq, max win)
```

## Quick Start

Run the built-in Monte Carlo simulator:

```bash
node slot-framework/sim.mjs 50000
```

## Creating a New Slot

Define a config object and pass it to `createSlot(config)`:

```js
const { createSlot } = require('./core/engine.js');
const { xWaysModifier } = require('./core/modifiers.js');

const mySlot = createSlot({
  id: 'my-slot',
  reels: 5,
  rows: 3,
  evaluation: 'ways', // 'paylines' | 'ways' | 'scatterPays'
  tumble: false,
  maxWin: 10000,
  wilds: ['W'],
  scatters: ['S'],
  freeSpins: { triggerCount: 3, award: 10 },
  weights: [/* { value, weight } */],
  paytable: {/* sym: { count: payoutMult } */},
  modifiers: [xWaysModifier()],
});

const result = mySlot.spin({ bet: 2 });
```

## Modifier Hooks

Any modifier can implement one or more lifecycle hooks:
- `onAfterSpin(ctx)` — runs right after the initial grid drops (e.g., `xWays`, `xNudge`, orb assignment).
- `onAfterTumble(ctx)` — runs after each winning cascade refills the grid.
- `onFinalizeSpin(ctx)` — runs after all tumbles complete (e.g., apply summed `multiplierOrbs` to `ctx.totalWin`).

## Next Steps (When Extending)
- Add a free-spins loop driver with persistent/global multipliers.
- Add `xSplit` or sticky wild modifiers in `core/modifiers.js`.
- Tune `weights` and `paytable` using `sim.mjs` until Base + Bonus RTP matches your target (e.g., `96.0%–96.5%`).
- Wire `result.steps` and `result.events` into a Canvas/DOM reel renderer.
