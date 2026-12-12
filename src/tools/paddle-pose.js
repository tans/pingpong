(function (root, make) {
  root.PingpongPaddlePose = make();
})(globalThis, function () {
  'use strict';

  function matrixCss([[a, b, c], [d, e, f], [g, h, i]]) {
    // CSS stores columns and its Y axis points down.
    return 'matrix3d(' + [a, -d, g, 0, -b, e, -h, 0, c, -f, i, 0, 0, 0, 0, 1].join(',') + ')';
  }

  return {matrixCss};
});
