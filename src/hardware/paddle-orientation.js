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
    const normal = sensorAxes[2];
    const side = cross(worldUp, normal);
    const sideLength = Math.hypot(...side);
    const right = sideLength > 0.1 ? side.map(axis => axis / sideLength) : sensorAxes[0];
    const view = [right, cross(normal, right), normal];
    const bladeAxes = view.map(axis => apply(sensorAxes, axis));
    const inView = world => apply(view, world);
    return {
      inView,
      rotation: turn => transpose(bladeAxes.map(axis => inView(apply(turn, axis))))
    };
  }

  return {fromEuler, fromMotion, apply, bladeNormal, referenceFor};
});
