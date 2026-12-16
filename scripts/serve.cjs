'use strict';
const {spawn} = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const {homedir} = require('node:os');
const path = require('node:path');
const pages = Object.freeze({
  "/tracking.html": ["tracking.html","text/html"],
  "/src/tools/tracking.js": ["src/tools/tracking.js","text/javascript"],
  "/src/tools/marker.js": ["src/tools/marker.js","text/javascript"],
  "/paddle-lab.html": ["paddle-lab.html","text/html"],
  "/src/tools/paddle-lab.js": ["src/tools/paddle-lab.js","text/javascript"],
  "/src/hardware/motion-stream.js": ["src/hardware/motion-stream.js","text/javascript"],
  "/src/hardware/sample-clock.mjs": ["src/hardware/sample-clock.mjs","text/javascript"],
  "/src/hardware/telemetry-uploader.js": ["src/hardware/telemetry-uploader.js","text/javascript"],
  '/': ['index.html', 'text/html'],
  '/displacement': ['displacement.html', 'text/html'],
  '/displacement/': ['displacement.html', 'text/html'],
  '/src/hardware/displacement.js': ['src/hardware/displacement.js', 'text/javascript'],
  '/src/tools/displacement.js': ['src/tools/displacement.js', 'text/javascript'],
  '/index.html': ['index.html', 'text/html'],
  '/src/engine.js': ['src/engine.js', 'text/javascript'],
  '/src/physics/vendor/cannon.js': ['src/physics/vendor/cannon.js', 'text/javascript'],
  '/src/physics/court.js': ['src/physics/court.js', 'text/javascript'],
  '/src/canvas.js': ['src/canvas.js', 'text/javascript'],
  '/src/hardware/paddle-orientation.js': ['src/hardware/paddle-orientation.js', 'text/javascript'],
  '/src/hardware/wt9011dcl.js': ['src/hardware/wt9011dcl.js', 'text/javascript'],
  '/src/hardware/browser-ble.js': ['src/hardware/browser-ble.js', 'text/javascript'],
  '/src/hardware/paddle-session.js': ['src/hardware/paddle-session.js', 'text/javascript'],
  '/src/hardware/motion-records.js': ['src/hardware/motion-records.js', 'text/javascript'],
  '/src/hardware/live-trace.js': ['src/hardware/live-trace.js', 'text/javascript'],
  '/src/sound.js': ['src/sound.js', 'text/javascript'],
  '/src/browser.js': ['src/browser.js', 'text/javascript'],
  '/src/tools/ui.css': ['src/tools/ui.css', 'text/css'],
  '/src/tools/motion-storage.js': ['src/tools/motion-storage.js', 'text/javascript']
});
const desktop = process.argv.includes('--desktop');
if (desktop && process.platform !== 'darwin') {
  console.error('桌面模式需要 macOS 和 Google Chrome。');
  process.exit(1);
}

const host = '127.0.0.1';
const port = Number(process.env.PORT || (desktop ? 4174 : 4173));
const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  const file = Object.hasOwn(pages, url) ? pages[url] : null;
  if (!file || req.method !== 'GET') { res.writeHead(404).end('Not found'); return; }
  fs.readFile(path.resolve(__dirname, '..', file[0]), (error, bytes) => {
    if (error) { res.writeHead(500).end('Read failed'); return; }
    res.writeHead(200, {'Content-Type': file[1] + '; charset=utf-8'}).end(bytes);
  });
});

function openDesktop(url) {
  const home = homedir();
  const chrome = ['/Applications', path.join(home, 'Applications')]
    .map(directory => path.join(directory, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'))
    .find(file => fs.existsSync(file));
  if (!chrome) {
    console.error('找不到 Google Chrome，请将它安装到「应用程序」。');
    process.exitCode = 1;
    server.close();
    return;
  }

  const profile = path.join(home, 'Library', 'Application Support', 'Pingpong', 'Chrome');
  const browser = spawn(chrome, [
    '--user-data-dir=' + profile,
    '--enable-features=WebBluetoothNewPermissionsBackend',
    '--no-first-run',
    '--no-default-browser-check',
    '--app=' + url
  ], {stdio: 'ignore'});

  function quit() {
    browser.kill();
  }
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  browser.once('error', error => {
    console.error('无法启动 Google Chrome · ' + error.message);
    process.exitCode = 1;
  });
  browser.once('close', code => {
    process.off('SIGINT', quit);
    process.off('SIGTERM', quit);
    if (code && !process.exitCode) {
      console.error('Google Chrome 已退出 · ' + code);
      process.exitCode = 1;
    }
    server.close();
  });
}

server.listen(port, host, () => {
  const url = 'http://' + host + ':' + server.address().port;
  console.log('Pingpong: ' + url);
  if (desktop) openDesktop(url);
});
