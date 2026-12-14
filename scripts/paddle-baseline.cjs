// Frozen JS baseline from 5276bf4. Keep separate from live controls for paired replay.
(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make();
  else root.PingpongOrientation = make();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const worldUp = [0, 0, 1];
  const transpose = matrix => [0, 1, 2].map(index => matrix.map(row => row[index]));
  const apply = (matrix, [x, y, z]) => matrix.map(row => row[0] * x + row[1] * y + row[2] * z);
  const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const bladeNormal = rotation => rotation.map(row => row[2]);

  // The sensor's Euler output spells out the intrinsic Z-Y-X rotation.
  function fromEuler({x: roll, y: pitch, z: yaw}) {
    const [x, y, z] = [roll, pitch, yaw].map(value => value * Math.PI / 180);
    const cx = Math.cos(x), cy = Math.cos(y), cz = Math.cos(z);
    const sx = Math.sin(x), sy = Math.sin(y), sz = Math.sin(z);
    return [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx]
    ];
  }

  function fromMotion({quaternion, eulerDeg}) {
    if (!quaternion) return fromEuler(eulerDeg);
    const {w, x, y, z} = quaternion;
    return [
      [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
    ];
  }

  function referenceFor(neutral) {
    // The module lies flat against the blade. Use the blade and gravity rather than
    // the module's X/Y mounting angle to set the screen's horizontal and vertical axes.
    const sensorAxes = transpose(neutral);
    const [nx, ny] = sensorAxes[2];
    const side = Math.hypot(nx, ny) > 0.35 ? [-ny, nx, 0] : [...sensorAxes[0].slice(0, 2), 0];
    const right = side.map(axis => axis / Math.hypot(...side));
    const view = [right, worldUp, cross(right, worldUp)];
    const bladeAxes = view.map(axis => apply(sensorAxes, axis));
    const inView = world => apply(view, world);
    return {
      inView,
      rotation: turn => transpose(bladeAxes.map(axis => inView(apply(turn, axis))))
    };
  }

  function trackPose() {
    const limit = (n, max) => Math.max(-max, Math.min(n, max));
    let reference, firstUpright, previous, moving, velocity, position, lastRotation, prevAccel, restSince;

    function resetMotion() {
      previous = null;
      moving = false;
      lastRotation = prevAccel = restSince = null;
      velocity = [0, 0, 0];
      position = [0, 0, 0];
    }

    function reset() {
      reference = null;
      firstUpright = false;
      resetMotion();
    }

    function center(motion) {
      reference = referenceFor(fromMotion(motion));
      firstUpright = true;
      resetMotion();
    }

    function sample(motion, time) {
      const turn = fromMotion(motion);
      const upright = Math.abs(bladeNormal(turn)[2]) < 0.65;
      if (!reference || (!firstUpright && upright)) {
        reference = referenceFor(turn);
        firstUpright = upright;
        resetMotion();
      }
      const gap = previous === null ? 0 : time - previous;
      const interrupted = gap < 0 || gap > 180;
      if (interrupted) { velocity = [0,0,0]; moving = false; prevAccel = restSince = null; }
      // Integrate ordinary 10 Hz samples on their receive clock; never bridge a stall.
      const dt = interrupted ? 0 : Math.min(gap, 150) / 1000;
      previous = time;
      const {x, y, z} = motion.accelerationG;
      const [ax, ay, az] = apply(turn, [x, y, z]);
      const linear = reference.inView([ax, ay, az - 1]);
      const linearG = Math.hypot(...linear);
      const g = motion.angularVelocityDps;
      const rate = g ? Math.hypot(g.x,g.y,g.z) : Infinity;
      const nearOneG = Math.abs(Math.hypot(x,y,z) - 1) < .07;
      const nearlyUnchanged = prevAccel && Math.hypot(x-prevAccel[0],y-prevAccel[1],z-prevAccel[2]) < .028;
      restSince = rate < 5 && nearOneG && nearlyUnchanged ? restSince ?? time : null;
      prevAccel = [x,y,z];
      const still = restSince !== null && time - restSince >= 200;
      // An almost steady 1g sample whose attitude disagrees with gravity is not
      // evidence of sustained translation. Wait for a coherent sample.
      const uncertain = restSince !== null && time - restSince >= 300 && linearG > .18;
      moving = !still && !uncertain && linearG >= (moving ? .09 : .14);
      const beforeLimit = [];
      for (let i = 0; i < position.length; i++) {
        const component = linear[i], bound = i===2 ? .11 : .17;
        const force = moving ? Math.sign(component) * Math.min(.65, Math.max(0, Math.abs(component)-.09)) * 9.81 : 0;
        velocity[i] = still || uncertain ? 0 : limit((velocity[i] + force * dt * (i===2 ? .40 : .65)) *
          Math.exp(-dt / (moving ? .15 : .055)), .42);
        // Preserve a settled offset; only back away from the rail when evidence is untrustworthy.
        const bleed = uncertain || (still && Math.abs(position[i]) > bound*.88) ? Math.exp(-dt/.22) :
          moving ? Math.exp(-dt/.85) : 1;
        const next = (position[i] + velocity[i]*dt) * bleed;
        beforeLimit.push(next);
        position[i] = limit(next,bound);
        if (position[i] !== next && Math.sign(velocity[i]) === Math.sign(next)) velocity[i] = 0;
      }
      const rotation = reference.rotation(turn);
      // Hold tiny idle angular deviations, but use the current frame on real turns.
      const trace = lastRotation && rotation.reduce((sum,row,i)=>sum + row.reduce((v,a,j)=>v+a*lastRotation[i][j],0),0);
      if (!still || !lastRotation || (trace-1)/2 < Math.cos(3*Math.PI/180)) lastRotation = rotation;
      return {rotation:lastRotation, offset:position.map(value=>value/.32), linearG, diagnostic:{dtMs:dt*1000, linearG:linear, beforeLimit, still, uncertain}};
    }

    reset();
    return {sample, reset, center};
  }

  return {fromEuler, fromMotion, apply, bladeNormal, referenceFor, trackPose};
});
