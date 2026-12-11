'use strict';

const {copyFileSync, mkdirSync} = require('node:fs');
const {dirname, resolve} = require('node:path');
const {buildSync} = require('esbuild');

const root = resolve(__dirname, '..');
const output = resolve(root, 'src/physics/vendor');
mkdirSync(output, {recursive: true});
buildSync({
  absWorkingDir: root,
  entryPoints: ['scripts/cannon-entry.mjs'],
  outfile: resolve(output, 'cannon.js'),
  bundle: true,
  minify: true,
  target: 'es2018',
  format: 'iife',
  globalName: 'PingpongCannon',
  banner: {js: '/*! Generated from cannon-es. See cannon-es.LICENSE for its MIT license. */'},
  footer: {js: 'if (typeof module !== "undefined" && module.exports) module.exports = PingpongCannon;'}
});
copyFileSync(resolve(dirname(require.resolve('cannon-es')), '..', 'LICENSE'), resolve(output, 'cannon-es.LICENSE'));
