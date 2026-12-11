(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make;
  else root.PingpongSound = make;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (createContext) {
  'use strict';
  let context;

  function unlock() {
    try {
      if (!context) context = createContext();
      if (context.state === 'suspended' && context.resume) {
        const resume = context.resume();
        if (resume) resume.catch(() => {});
      }
    } catch (_) {
      context = null;
    }
  }

  function contact(surface, strength) {
    if (!context || context.state === 'suspended') return;
    try {
      const now = context.currentTime;
      const paddle = surface === 'paddle';
      const net = surface === 'net';
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = paddle ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(paddle ? 790 : net ? 320 : 1180, now);
      oscillator.frequency.exponentialRampToValueAtTime(paddle ? 285 : net ? 160 : 680, now + 0.036);
      gain.gain.setValueAtTime((paddle ? 0.16 : net ? 0.055 : 0.095) * (0.55 + strength * 0.45), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = function () { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now);
      oscillator.stop(now + 0.075);
    } catch (_) {
      context = null;
    }
  }

  return {unlock, contact};
});
