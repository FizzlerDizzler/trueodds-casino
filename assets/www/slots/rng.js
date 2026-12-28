(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SlotRNG = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Fast deterministic PRNG (Mulberry32) for reproducible RTP sims & replay seeds
  function createSeededRng(seed) {
    let a = seed >>> 0;
    return {
      nextFloat() {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      nextInt(bound) {
        if (bound <= 0) return 0;
        return Math.floor(this.nextFloat() * bound);
      },
    };
  }

  // Unbiased CSPRNG for real gameplay
  function createSecureRng() {
    const cryptoObj =
      (typeof globalThis !== 'undefined' && globalThis.crypto) ||
      (typeof require === 'function' ? require('crypto').webcrypto : null);

    function nextInt(bound) {
      if (bound <= 0) return 0;
      if (
        typeof window !== 'undefined' &&
        window.AndroidBridge &&
        typeof window.AndroidBridge.nextSecureInt === 'function'
      ) {
        return window.AndroidBridge.nextSecureInt(bound);
      }
      if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        const range = 0x100000000;
        const limit = range - (range % bound);
        const buf = new Uint32Array(1);
        let val;
        do {
          cryptoObj.getRandomValues(buf);
          val = buf[0];
        } while (val >= limit);
        return val % bound;
      }
      return Math.floor(Math.random() * bound);
    }

    return {
      nextInt,
      nextFloat() {
        return nextInt(0x1000000) / 0x1000000;
      },
    };
  }

  // Pick one item from [{ value, weight }, ...]
  function weightedPick(items, rng) {
    let total = 0;
    for (let i = 0; i < items.length; i++) total += items[i].weight;
    let roll = rng.nextFloat() * total;
    for (let i = 0; i < items.length; i++) {
      roll -= items[i].weight;
      if (roll <= 0) return items[i].value;
    }
    return items[items.length - 1].value;
  }

  return { createSeededRng, createSecureRng, weightedPick };
});
