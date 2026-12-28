# TrueOdds Casino

A lightweight, free-to-play, offline-only Android casino table game APK featuring **Blackjack** and **European Roulette** with true-to-life rules, unbiased cryptographic randomness, and live odds & statistics tracking.

## Features

### 1. Blackjack (6-Deck Shoe)
- **Rules**: 6-deck shoe (312 cards, cut card at 75% penetration), Dealer Stands on All 17 (`S17`), **3:2** natural Blackjack payout, Double Down & Double After Split (`DAS`), Split up to 4 hands (split Aces receive 1 card each and stand), Late Surrender (½ bet back), and optional Insurance (`2:1` payout, transparently labeled with its `7.69%` house edge).
- **Live Helpers**: Toggleable Basic Strategy hint pill (`Hint: ON/OFF`), shoe card count, and dealer bust probability by up-card.
- **Theoretical RTP**: `~99.57%` (`~0.43%` house edge) with basic strategy.

### 2. European Roulette (Single Zero)
- **Wheel**: Exact standard European single-zero clockwise pocket order (`0–36`) rendered on HTML5 Canvas with smooth deceleration physics landing deterministically on the pre-drawn CSPRNG pocket.
- **Bets**: Straight (`35:1`), Columns (`2:1`), Dozens (`2:1`), and Even-Money (`1:1` — Red/Black, Even/Odd, 1–18/19–36), with Undo, Clear, and Rebet.
- **La Partage Toggle**: Cuts the even-money house edge from `2.70%` down to `1.35%` by returning half your stake on `0`.
- **History**: Last 12 spins strip with an independence reminder (`1/37` per number on every spin).

### 3. Play-Money Bankroll & Odds/Stats
- Starts with `$1,000` in free play-money chips (`$5`, `$25`, `$100`, `$500`, `$1,000`).
- Auto-refills to `$1,000` when your balance drops below `$5` between rounds (tracked in stats).
- Persists state locally via Android `SharedPreferences` (with `localStorage` fallback in browsers).
- Live stats: Net P&L, Observed vs. Theoretical RTP, peak bankroll, refills used, win streaks, and per-game breakdowns.
- Offline-only (`VIBRATE` permission only, no internet access, no ads, no real-money wagering).

## Verification

Unit tests and Monte Carlo simulations live in `tests/verify_odds.mjs` and test `assets/www/engine.js` directly:

```bash
node tests/verify_odds.mjs
```

Recent results:
- **Roulette (100,000 spins)**: chi-square `38.15` (`df=36`), Red Standard RTP `97.16%` (theoretical `97.30%`), Red La Partage RTP `98.52%` (theoretical `98.65%`).
- **Blackjack (50,000 rounds, basic strategy)**: RTP `99.78%` (theoretical `~99.57%`), natural Blackjack rate `4.75%` (theoretical `~4.75%`).

## Building the APK

Requires Android SDK `build-tools/35.0.0`, `platforms/android-35`, and JDK 21 (no external Gradle/Maven downloads needed):

```bash
chmod +x build.sh
./build.sh
```

The signed APK is output to `build/out/TrueOddsCasino.apk` (v2 & v3 signed).
