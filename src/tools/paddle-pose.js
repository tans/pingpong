(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('../hardware/paddle-orientation'));
  else root.PingpongPaddlePose = make(root.PingpongOrientation);
})(globalThis, function (attitude) {
  'use strict';

  const {fromEuler, trackPose} = attitude;

  function matrixCss([[a, b, c], [d, e, f], [g, h, i]]) {
    // CSS stores columns and its Y axis points down.
    return 'matrix3d(' + [a, -d, g, 0, -b, e, -h, 0, c, -f, i, 0, 0, 0, 0, 1].join(',') + ')';
  }

  return {rotation: fromEuler, trackPose, matrixCss};
});
