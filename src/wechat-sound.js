'use strict';

module.exports = function createSound(wx) {
  const synth = require('./sound.js')(() => wx.createWebAudioContext());
  const players = new Map();
  const surfaces = ['paddle', 'opponent', 'table', 'net'];

  function discard(surface, player, error) {
    if (players.get(surface) !== player) return;
    players.delete(surface);
    console.warn('击球音效加载或播放失败', surface, error);
    player.destroy();
    synth.unlock();
  }

  // Reuse short local clips, including when BLE starts a match without a tap.
  function unlock() {
    if (typeof wx.createInnerAudioContext === 'function') {
      for (const surface of surfaces) {
        if (players.has(surface)) continue;
        try {
          const player = wx.createInnerAudioContext();
          players.set(surface, player);
          player.onError(error => discard(surface, player, error));
          player.src = 'src/audio/' + surface + '.mp3';
        } catch (error) {
          const player = players.get(surface);
          if (player) discard(surface, player, error);
          break;
        }
      }
    }
    if (players.size < surfaces.length) synth.unlock();
  }

  function contact(surface, strength, x) {
    const player = players.get(surface);
    if (player) {
      try {
        player.volume = Math.min(1, .56 + (strength || 0) * .44);
        player.play();
        return;
      } catch (error) {
        discard(surface, player, error);
      }
    }
    synth.contact(surface, strength, x);
  }

  unlock();
  if (typeof wx.onAudioInterruptionEnd === 'function') {
    wx.onAudioInterruptionEnd(() => {
      for (const player of players.values()) player.destroy();
      players.clear();
      unlock();
    });
  }
  return {unlock, contact};
};
