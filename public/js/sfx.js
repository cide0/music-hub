/*
 * Small synthesised sounds, through the wallet's audio context and limiter
 * like the coins: a tone that sweeps and dies away, a burst of filtered
 * noise, a chord of little bells. Shared by the Store, the unboxing and the
 * Daily Spin - and the Pressing items' own sound (item).
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  var wallet = MusicHub.wallet;

  /** A tone from `from` to `to` Hz, striking at `peak` and dying away over `decay` s. */
  function tone(ctx, at, from, to, peak, decay, type) {
    var osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + decay);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    osc.connect(gain).connect(wallet.audioOutput());
    osc.start(at);
    osc.stop(at + decay + 0.02);
  }

  /** `length` s of noise through a `type` filter, optionally sweeping to `sweepTo` Hz. */
  function noise(ctx, at, length, type, frequency, q, peak, attack, sweepTo) {
    var buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * length)), ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    var source = ctx.createBufferSource();
    source.buffer = buffer;
    var filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, at);
    if (sweepTo) {
      filter.frequency.exponentialRampToValueAtTime(sweepTo, at + length);
    }
    filter.Q.value = q;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + (attack || 0.003));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(wallet.audioOutput());
    source.start(at);
    source.stop(at + length + 0.01);
  }

  /** A bright chord of little bells, rising. */
  function chime(ctx, at, notes, peak) {
    notes.forEach(function (frequency, index) {
      var start = at + index * 0.07;
      tone(ctx, start, frequency, frequency, peak, 1.1);
      tone(ctx, start, frequency * 2.76, frequency * 2.76, peak * 0.3, 0.5);
    });
  }

  /**
   * Plays `sounds[name]` (a function of ctx, start time and level) `delay`
   * seconds from now - nothing without Web Audio. A sound that fails is
   * only logged, so it never stops what it was played along with.
   */
  function play(sounds, name, delay, level) {
    var ctx = wallet.audioContext();
    if (!ctx) {
      return;
    }
    try {
      sounds[name](ctx, ctx.currentTime + (delay || 0), level === undefined ? 1 : level);
    } catch (err) {
      console.warn('Could not play the sound "' + name + '"', err);
    }
  }

  /** A music-box note: a sine and its twin a hair sharp, with a faint bright overtone. */
  function musicBox(ctx, at, frequency, peak, decay) {
    tone(ctx, at, frequency, frequency, peak, decay);
    tone(ctx, at, frequency * 1.006, frequency * 1.006, peak * 0.55, decay * 0.85);
    tone(ctx, at, frequency * 3.01, frequency * 3.01, peak * 0.12, decay * 0.3);
  }

  /**
   * A Pressing item arriving (vinyl-parts.js), on every source alike. As
   * the card leaves: a soft vinyl pop - a needle dropping into a groove,
   * with a breath of crackle - and an airy whoosh rising with the flight.
   * As it lands, `flightMs` later (default 1300; 0 for no flight): a warm
   * two-note bell, root then fifth, a little detuned like a music box. A
   * shard (`shard: true`) adds a third, higher note and a glittering
   * shimmer tail. Returns the audio-clock times { at, landAt } it was set
   * for, or null with Sound effects off (or no Web Audio).
   */
  function item(options) {
    var ctx = wallet.audioContext();
    if (!ctx) {
      return null;
    }
    var shard = !!(options && options.shard);
    var flight = options && typeof options.flightMs === 'number' ? Math.max(0, options.flightMs) / 1000 : 1.3;
    var at = ctx.currentTime + 0.01;
    var landAt = at + flight;
    try {
      // The needle's drop: a soft low thump with its click.
      tone(ctx, at, 170, 55, 0.24, 0.12);
      noise(ctx, at, 0.018, 'highpass', 2600, 0.7, 0.16, 0.001);
      // A breath of crackle.
      for (var i = 0; i < 6; i += 1) {
        noise(ctx, at + 0.02 + Math.random() * 0.24, 0.006 + Math.random() * 0.006, 'highpass', 1800 + Math.random() * 2500,
          0.8, 0.05 + Math.random() * 0.06, 0.001);
      }
      if (flight > 0.2) {
        // The air rising with the flight.
        noise(ctx, at + 0.04, flight * 0.95, 'bandpass', 450, 1.4, 0.07, flight * 0.6, 3800);
      }
      // Landing: root, then the fifth.
      var root = 784;
      musicBox(ctx, landAt, root, 0.085, 1.1);
      musicBox(ctx, landAt + 0.11, root * 1.5, 0.075, 1.2);
      if (shard) {
        // A third note an octave up, and a glittering shimmer tail.
        musicBox(ctx, landAt + 0.22, root * 2, 0.07, 1.3);
        for (var j = 0; j < 12; j += 1) {
          var note = [3136, 3520, 3951, 4699, 5274][Math.floor(Math.random() * 5)];
          tone(ctx, landAt + 0.28 + j * 0.06 + Math.random() * 0.03, note, note, 0.018 * (1 - j / 14), 0.3);
        }
        noise(ctx, landAt + 0.25, 0.9, 'highpass', 6500, 0.7, 0.025, 0.08);
      }
    } catch (err) {
      console.warn('Could not play the item sound', err);
      return null;
    }
    return { at: at, landAt: landAt };
  }

  MusicHub.sfx = {
    tone: tone,
    noise: noise,
    chime: chime,
    play: play,
    item: item,
  };
})(window.MusicHub);
