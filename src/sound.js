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
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(paddle ? 365 : net ? 235 : 280, now);
      oscillator.frequency.exponentialRampToValueAtTime(paddle ? 303 : net ? 190 : 244, now + .035);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.linearRampToValueAtTime((paddle ? .092 : net ? .032 : .062) * (.56 + (strength || 0) * .44), now + .004);
      gain.gain.exponentialRampToValueAtTime(.0006, now + .073);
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
