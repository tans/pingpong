(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('../hardware/paddle-orientation'));
  else root.PingpongPaddlePose = make(root.PingpongOrientation);
})(globalThis, function (attitude) {
  'use strict';

  const {fromEuler, fromMotion, apply, bladeNormal, referenceFor} = attitude;
  const vector = ({x, y, z}) => [x, y, z];
  const length = values => Math.hypot(...values);
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

  function trackPose() {
    let frameTime, since, gravitySamples, gravityTotal, gravity, reference;
    let quietFor, velocity, position;

    function clearStillness() {
      since = null;
      gravitySamples = 0;
      gravityTotal = [0, 0, 0];
    }

    function reset() {
      reference = null;
      frameTime = null;
      quietFor = 0;
      velocity = [0, 0, 0];
      position = [0, 0, 0];
      clearStillness();
    }

    function sample(motion, time) {
      const gap = frameTime === null ? 0 : time - frameTime;
      frameTime = time;
      const continuous = gap >= 0 && gap <= 350;
      if (!continuous) {
        velocity = [0, 0, 0];
        clearStillness();
      }
      const turn = fromMotion(motion);
      const acceleration = apply(turn, vector(motion.accelerationG));
      const rotating = length(vector(motion.angularVelocityDps)) > 18;

      if (!reference) {
        if (Math.abs(bladeNormal(turn)[2]) > 0.60) {
          clearStillness();
          return {state: 'upright'};
        }
        if (rotating || Math.abs(length(acceleration) - 1) > 0.15) {
          clearStillness();
          return {state: 'still'};
        }
        since ??= time;
        gravitySamples++;
        acceleration.forEach((value, index) => { gravityTotal[index] += value; });
        if (time - since < 450) return {state: 'still'};

        reference = referenceFor(turn);
        gravity = gravityTotal.map(value => value / gravitySamples);
      }

      const dt = continuous ? Math.min(gap, 200) / 1000 : 0;
      const linear = reference.inView(acceleration.map((value, index) => value - gravity[index]));
      const magnitude = length(linear);
      const moving = magnitude > 0.085;
      quietFor = rotating || moving ? 0 : quietFor + dt;
      // With no external reference, keep only short, bounded movement and bleed off drift.
      for (let i = 0; i < position.length; i++) {
        const force = moving ? clamp(linear[i], 2) * 9.81 : 0;
        velocity[i] = quietFor > 0.2 ? 0 : clamp((velocity[i] + force * dt) * Math.exp(-dt / 0.36), 1.25);
        position[i] = clamp((position[i] + velocity[i] * dt) * Math.exp(-dt / 0.85), 0.32);
      }
      return {state: 'ready', orientation: reference.rotation(turn), offset: position.map(value => value / 0.32)};
    }

    reset();
    return {sample, reset};
  }

  function matrixCss([[a, b, c], [d, e, f], [g, h, i]]) {
    // CSS stores columns and its Y axis points down.
    return 'matrix3d(' + [a, -d, g, 0, -b, e, -h, 0, c, -f, i, 0, 0, 0, 0, 1].join(',') + ')';
  }

  return {rotation: fromEuler, trackPose, matrixCss};
});
