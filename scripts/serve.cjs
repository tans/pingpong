'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const pages = Object.freeze({
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/detect': ['detect.html', 'text/html'],
  '/paddle': ['paddle.html', 'text/html'],
  '/history': ['history.html', 'text/html'],
  '/src/engine.js': ['src/engine.js', 'text/javascript'],
  '/src/physics/vendor/cannon.js': ['src/physics/vendor/cannon.js', 'text/javascript'],
  '/src/physics/court.js': ['src/physics/court.js', 'text/javascript'],
  '/src/canvas.js': ['src/canvas.js', 'text/javascript'],
  '/src/hardware/paddle-orientation.js': ['src/hardware/paddle-orientation.js', 'text/javascript'],
  '/src/hardware/wt9011dcl.js': ['src/hardware/wt9011dcl.js', 'text/javascript'],
  '/src/hardware/browser-ble.js': ['src/hardware/browser-ble.js', 'text/javascript'],
  '/src/hardware/paddle-session.js': ['src/hardware/paddle-session.js', 'text/javascript'],
  '/src/hardware/motion-records.js': ['src/hardware/motion-records.js', 'text/javascript'],
  '/src/sound.js': ['src/sound.js', 'text/javascript'],
  '/src/browser.js': ['src/browser.js', 'text/javascript'],
  '/src/tools/ui.css': ['src/tools/ui.css', 'text/css'],
  '/src/tools/detect.js': ['src/tools/detect.js', 'text/javascript'],
  '/src/tools/motion-storage.js': ['src/tools/motion-storage.js', 'text/javascript'],
  '/src/tools/history.js': ['src/tools/history.js', 'text/javascript'],
  '/src/tools/paddle-pose.js': ['src/tools/paddle-pose.js', 'text/javascript'],
  '/src/tools/paddle-view.js': ['src/tools/paddle-view.js', 'text/javascript']
});
const port = Number(process.env.PORT || 4173);
http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  const file = Object.hasOwn(pages, url) ? pages[url] : null;
  if (!file || req.method !== 'GET') { res.writeHead(404).end('Not found'); return; }
  fs.readFile(path.resolve(__dirname, '..', file[0]), (error, bytes) => {
    if (error) { res.writeHead(500).end('Read failed'); return; }
    res.writeHead(200, {'Content-Type': file[1] + '; charset=utf-8'}).end(bytes);
  });
}).listen(port, '127.0.0.1', () => console.log('Pingpong: http://127.0.0.1:' + port));
