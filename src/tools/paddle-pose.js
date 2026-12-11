(function (root) {
  'use strict';

  const worldUp = [0, 0, 1];
  const vector = ({x, y, z}) => [x, y, z];
  const length = values => Math.hypot(...values);
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const transpose = matrix => [0, 1, 2].map(index => matrix.map(row => row[index]));
  const apply = (matrix, [x, y, z]) => matrix.map(row => row[0] * x + row[1] * y + row[2] * z);
  const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];

  // WitMotion reports body-to-world intrinsic Z-Y-X Euler angles.
  function rotation(angles) {
    const [x, y, z] = vector(angles).map(value => value * Math.PI / 180);
    const cx = Math.cos(x), cy = Math.cos(y), cz = Math.cos(z);
    const sx = Math.sin(x), sy = Math.sin(y), sz = Math.sin(z);
    return [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx]
    ];
  }

  function trackPose() {
    let frameTime, since, gravitySamples, gravityTotal, reference;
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
      const turn = rotation(motion.eulerDeg);
      const acceleration = apply(turn, vector(motion.accelerationG));
      const rotating = length(vector(motion.angularVelocityDps)) > 18;

      if (!reference) {
        const worldToSensor = transpose(turn);
        const normal = worldToSensor[2];
        if (Math.abs(normal[2]) > 0.60) {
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

        // The sensor lies flat on the blade. Gravity supplies the handle-up direction
        // even when the sensor was mounted with an in-plane rotation.
        const side = cross(worldUp, normal);
        const sideLength = length(side);
        const right = side.map(value => value / sideLength);
        reference = {
          view: [right, worldUp, cross(right, worldUp)],
          bladeAxes: [right, cross(normal, right), normal].map(axis => apply(worldToSensor, axis)),
          gravity: gravityTotal.map(value => value / gravitySamples)
        };
      }

      const {view, bladeAxes, gravity} = reference;
      const orientation = transpose(bladeAxes.map(axis => apply(view, apply(turn, axis))));
      const dt = continuous ? Math.min(gap, 200) / 1000 : 0;
      const linear = apply(view, acceleration.map((value, index) => value - gravity[index]));
      const magnitude = length(linear);
      const moving = magnitude > 0.085;
      quietFor = rotating || moving ? 0 : quietFor + dt;
      // With no external reference, keep only short, bounded movement and bleed off drift.
      for (let i = 0; i < position.length; i++) {
        const force = moving ? clamp(linear[i], 2) * 9.81 : 0;
        velocity[i] = quietFor > 0.2 ? 0 : clamp((velocity[i] + force * dt) * Math.exp(-dt / 0.36), 1.25);
        position[i] = clamp((position[i] + velocity[i] * dt) * Math.exp(-dt / 0.85), 0.32);
      }
      return {state: 'ready', orientation, offset: position.map(value => value / 0.32)};
    }

    reset();
    return {sample, reset};
  }

  const api = {rotation, trackPose};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PingpongPaddlePose = api;
})(globalThis);
