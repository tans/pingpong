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

  function contact(surface, strength, x = 0) {
    if (!context || context.state === 'suspended') return;
    try {
      const now = context.currentTime;
      const distant = surface === 'opponent';
      const paddle = surface === 'paddle';
      const net = surface === 'net';
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = net ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(distant ? 515 : paddle ? 365 : net ? 235 : 280, now);
      oscillator.frequency.exponentialRampToValueAtTime(distant ? 398 : paddle ? 303 : net ? 190 : 244, now + .035);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.linearRampToValueAtTime((distant ? .052 : paddle ? .092 : net ? .032 : .062) * (.56 + (strength || 0) * .44), now + .004);
      gain.gain.exponentialRampToValueAtTime(.0006, now + .073);
      oscillator.connect(gain);
      const pan = context.createStereoPanner?.();
      if (pan) {
        pan.pan.value = Math.max(-.6, Math.min(.6, x*.75));
        gain.connect(pan);
        pan.connect(context.destination);
      } else gain.connect(context.destination);
      oscillator.onended = function () {
        oscillator.disconnect();
        gain.disconnect();
        pan?.disconnect();
      };
      oscillator.start(now);
      oscillator.stop(now + 0.075);
    } catch (_) {
      context = null;
    }
  }

  return {unlock, contact};
});
