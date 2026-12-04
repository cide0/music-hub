/*
 * Small synthesised sounds, through the wallet's audio context and limiter
 * like the coins: a tone that sweeps and dies away, a burst of filtered
 * noise, a chord of little bells. Shared by the Store, the unboxing and the
 * Daily Spin - the Pressing items' own sound (item) and the Pressing
 * page's mold, trade-up and record press (pressing).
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
   * The item sound's landing: a warm two-note bell, root then fifth, a
   * little detuned like a music box - a shard adds a third, higher note and
   * a glittering shimmer tail.
   */
  function landingChime(ctx, at, shard) {
    var root = 784;
    musicBox(ctx, at, root, 0.085, 1.1);
    musicBox(ctx, at + 0.11, root * 1.5, 0.075, 1.2);
    if (shard) {
      musicBox(ctx, at + 0.22, root * 2, 0.07, 1.3);
      for (var j = 0; j < 12; j += 1) {
        var note = [3136, 3520, 3951, 4699, 5274][Math.floor(Math.random() * 5)];
        tone(ctx, at + 0.28 + j * 0.06 + Math.random() * 0.03, note, note, 0.018 * (1 - j / 14), 0.3);
      }
      noise(ctx, at + 0.25, 0.9, 'highpass', 6500, 0.7, 0.025, 0.08);
    }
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
      landingChime(ctx, landAt, shard);
    } catch (err) {
      console.warn('Could not play the item sound', err);
      return null;
    }
    return { at: at, landAt: landAt };
  }

  /* ------------------------------------------------- the Pressing page */

  /*
   * The Pressing page's own sounds (pressing.js): the mold's - a part
   * seating, a drop refused, the tick of turning, Remix's dice - the
   * trade-up's steps and the record press's. Each gets its context from
   * the wallet, so Sound effects off plays nothing; each that fails is
   * only logged.
   */
  function run(name, fn) {
    var ctx = wallet.audioContext();
    if (!ctx) {
      return;
    }
    try {
      fn(ctx, ctx.currentTime + 0.005);
    } catch (err) {
      console.warn('Could not play the sound "' + name + '"', err);
    }
  }

  /** A sustained oscillator gliding from `from` to `to` Hz over `length` s, swelling to `peak`. */
  function glide(ctx, at, from, to, length, peak, type, lowpass) {
    var osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + length * 0.85);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    var last = osc;
    if (lowpass) {
      var filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpass[0], at);
      filter.frequency.exponentialRampToValueAtTime(lowpass[1], at + length);
      last = last.connect(filter);
    }
    last.connect(gain).connect(wallet.audioOutput());
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  /**
   * Noise like noise(), panned: `pan` -1 (left) to 1 (right), or an array
   * of positions it sweeps through over its length.
   */
  function pannedNoise(ctx, at, length, type, frequency, q, peak, attack, pan, sweepTo) {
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
    var last = source.connect(filter).connect(gain);
    // Without a panner (older browsers) it plays in the middle.
    if (ctx.createStereoPanner) {
      var panner = ctx.createStereoPanner();
      if (Array.isArray(pan)) {
        panner.pan.setValueCurveAtTime(new Float32Array(pan), at, length);
      } else {
        panner.pan.value = pan || 0;
      }
      last = last.connect(panner);
    }
    last.connect(wallet.audioOutput());
    source.start(at);
    source.stop(at + length + 0.01);
  }

  /** The bright ping of a pressed record cooling into its colours. */
  function pressPing(ctx, at) {
    tone(ctx, at, 1975, 1975, 0.09, 1.3);
    tone(ctx, at, 2963, 2963, 0.035, 0.8);
    tone(ctx, at, 5925, 5925, 0.012, 0.35);
  }

  var pressing = {
    /** A part dropped into the mold: a soft clack, like a puzzle piece seating. */
    clack: function () {
      run('clack', function (ctx, at) {
        noise(ctx, at, 0.035, 'bandpass', 2100, 2.2, 0.22, 0.001);
        tone(ctx, at, 330, 170, 0.16, 0.07, 'triangle');
        // The piece settling a hair later.
        noise(ctx, at + 0.032, 0.025, 'bandpass', 1500, 2.5, 0.09, 0.001);
        tone(ctx, at + 0.032, 240, 150, 0.06, 0.05, 'triangle');
      });
    },
    /** A part sent back to the shelf: the clack, lifted out. */
    unclack: function () {
      run('unclack', function (ctx, at) {
        noise(ctx, at, 0.03, 'bandpass', 1600, 2.2, 0.12, 0.001);
        tone(ctx, at, 200, 300, 0.09, 0.06, 'triangle');
      });
    },
    /** A drop refused: two short low buzzes, with the shake. */
    refused: function () {
      run('refused', function (ctx, at) {
        [0, 0.15].forEach(function (offset) {
          var osc = ctx.createOscillator();
          osc.type = 'square';
          osc.frequency.setValueAtTime(116, at + offset);
          var filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 900;
          var gain = ctx.createGain();
          gain.gain.setValueAtTime(0.0001, at + offset);
          gain.gain.exponentialRampToValueAtTime(0.07, at + offset + 0.008);
          gain.gain.setValueAtTime(0.07, at + offset + 0.085);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + offset + 0.11);
          osc.connect(filter).connect(gain).connect(wallet.audioOutput());
          osc.start(at + offset);
          osc.stop(at + offset + 0.13);
        });
      });
    },
    /**
     * Turning a part, at every 15° passed: a dial's detent - a short dry
     * click with a soft knock under it, a touch different every time so a
     * run of them doesn't sound mechanical.
     */
    tick: function () {
      run('tick', function (ctx, at) {
        var vary = 0.92 + Math.random() * 0.16;
        noise(ctx, at, 0.01, 'bandpass', 3400 * vary, 1.2, 0.08, 0.0008);
        noise(ctx, at, 0.018, 'lowpass', 1100 * vary, 0.7, 0.045, 0.001);
        tone(ctx, at, 190 * vary, 150 * vary, 0.03, 0.028, 'sine');
      });
    },
    /**
     * Remix: two dice shaken in a cup and thrown. Two shakes - each a
     * hollow thock of the cup with the dice clacking against it - then
     * the dice hit the table and bounce, quicker and quieter, till they
     * settle. Every clack a short bright tick with a little wooden tok,
     * each die its own pitch, the timing a bit different every time.
     */
    dice: function () {
      run('dice', function (ctx, at) {
        var dice = [2700 * (0.94 + Math.random() * 0.12), 3500 * (0.94 + Math.random() * 0.12)];
        function clack(when, level, die) {
          var pitch = dice[die] * (0.96 + Math.random() * 0.08);
          noise(ctx, when, 0.009 + Math.random() * 0.006, 'bandpass', pitch, 5, 0.45 * level, 0.0005);
          tone(ctx, when, pitch * 0.55, pitch * 0.53, 0.1 * level, 0.022);
        }
        // The shakes: the cup's hollow body, the dice rattling inside it.
        [0, 0.13].forEach(function (shake, s) {
          var start = at + shake;
          noise(ctx, start, 0.05, 'lowpass', 520, 1, 0.16, 0.004);
          for (var i = 0; i < 5; i += 1) {
            clack(start + 0.006 + i * 0.012 + Math.random() * 0.008, (0.55 - i * 0.07) * (s ? 0.9 : 1), i % 2);
          }
        });
        // The throw: a thud on the table, then the bounces, closing up.
        var land = at + 0.3;
        noise(ctx, land, 0.04, 'lowpass', 260, 1, 0.14, 0.002);
        var gap = 0.075;
        var t = land;
        for (var b = 0; b < 6; b += 1) {
          var level = 0.9 * Math.pow(0.72, b);
          clack(t, level, 0);
          clack(t + 0.012 + Math.random() * 0.02, level * 0.85, 1);
          t += gap * (0.9 + Math.random() * 0.2);
          gap *= 0.68;
        }
      });
    },
    /**
     * A copy put in trade-up slot `step` (0-4): a soft click, one step
     * higher for each slot filled; `falling` (taken back) plays it falling.
     */
    slot: function (step, falling) {
      run('slot', function (ctx, at) {
        var pitch = 523 * Math.pow(2, (Math.max(0, Math.min(4, step)) * 2) / 12);
        noise(ctx, at, 0.02, 'bandpass', 2400, 2, 0.1, 0.001);
        if (falling) {
          tone(ctx, at, pitch * 1.06, pitch * 0.8, 0.1, 0.12, 'triangle');
        } else {
          tone(ctx, at, pitch * 0.94, pitch, 0.1, 0.12, 'triangle');
          tone(ctx, at, pitch * 2, pitch * 2, 0.025, 0.06);
        }
      });
    },
    /**
     * The trade-up's spin, `length` s: a whir gliding up as the five items
     * circle faster, with a crackle of energy getting denser.
     */
    spin: function (length) {
      run('spin', function (ctx, at) {
        var span = Math.max(0.3, length || 1.3);
        glide(ctx, at, 70, 420, span, 0.08, 'sawtooth', [400, 2600]);
        glide(ctx, at, 140, 840, span, 0.03, 'triangle');
        noise(ctx, at, span, 'bandpass', 500, 1.2, 0.05, span * 0.8, 3200);
        for (var i = 0; i < 26; i += 1) {
          var t = Math.sqrt(Math.random());
          noise(ctx, at + t * span, 0.005 + Math.random() * 0.006, 'highpass', 2500 + Math.random() * 4000, 0.8, 0.03 + t * 0.06, 0.001);
        }
      });
    },
    /** The five fusing: a short reversed swell, sucked into the glowing ball. */
    fuse: function () {
      run('fuse', function (ctx, at) {
        var length = 0.34;
        var buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * length), ctx.sampleRate);
        var data = buffer.getChannelData(0);
        for (var i = 0; i < data.length; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
        var source = ctx.createBufferSource();
        source.buffer = buffer;
        var filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.6;
        filter.frequency.setValueAtTime(300, at);
        filter.frequency.exponentialRampToValueAtTime(3800, at + length);
        var gain = ctx.createGain();
        // Swelling up, then cut off dead: a sound played backwards.
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.2, at + length);
        gain.gain.linearRampToValueAtTime(0.0001, at + length + 0.012);
        source.connect(filter).connect(gain).connect(wallet.audioOutput());
        source.start(at);
        source.stop(at + length + 0.02);
        glide(ctx, at, 180, 900, length, 0.06, 'sine');
      });
    },
    /** The burst into the new item: a bright pop, then the item sound's landing chime. */
    burst: function (shard) {
      run('burst', function (ctx, at) {
        tone(ctx, at, 1200, 140, 0.22, 0.09, 'sine');
        noise(ctx, at, 0.05, 'highpass', 1800, 0.7, 0.2, 0.001);
        landingChime(ctx, at + 0.07, !!shard);
      });
    },

    /*
     * The record press (pressing.js), one sound per step of its animation,
     * each played as its step starts.
     */

    /** The puck, `length` s: a low hum rising in pitch, with a soft sizzle as the parts melt in. */
    puck: function (length) {
      run('puck', function (ctx, at) {
        var span = Math.max(0.3, length || 0.6);
        glide(ctx, at, 55, 130, span + 0.15, 0.14, 'sawtooth', [220, 900]);
        glide(ctx, at, 110, 260, span + 0.15, 0.05, 'sine');
        noise(ctx, at, span + 0.1, 'highpass', 3800, 0.7, 0.035, span * 0.7);
        for (var i = 0; i < 14; i += 1) {
          noise(ctx, at + Math.random() * span, 0.006 + Math.random() * 0.01, 'highpass', 2600 + Math.random() * 3000,
            0.8, 0.02 + Math.random() * 0.04, 0.001);
        }
      });
    },
    /** The stamp: a deep thud with a short low boom, then steam hissing out left and right with the jets. */
    stamp: function () {
      run('stamp', function (ctx, at) {
        tone(ctx, at, 95, 32, 0.55, 0.45);
        tone(ctx, at, 190, 60, 0.18, 0.12, 'triangle');
        noise(ctx, at, 0.07, 'lowpass', 1200, 0.7, 0.32, 0.001);
        noise(ctx, at, 0.6, 'lowpass', 160, 0.9, 0.3, 0.01, 60);
        // The two jets, each on its own side.
        pannedNoise(ctx, at + 0.06, 0.75, 'bandpass', 3400, 0.7, 0.1, 0.03, -0.85, 5200);
        pannedNoise(ctx, at + 0.09, 0.72, 'bandpass', 3000, 0.7, 0.1, 0.03, 0.85, 5000);
      });
    },
    /** Pressure, `length` s: a tightening metal creak, the gauge ticking faster as its needle climbs. */
    pressure: function (length) {
      run('pressure', function (ctx, at) {
        var span = Math.max(0.3, length || 0.8);
        // The creak: a rough low tone through a narrow band, rising and tightening.
        var osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(48, at);
        osc.frequency.exponentialRampToValueAtTime(88, at + span);
        var band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.Q.value = 9;
        band.frequency.setValueAtTime(520, at);
        band.frequency.exponentialRampToValueAtTime(1100, at + span);
        var gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.09, at + span * 0.3);
        gain.gain.setValueAtTime(0.09, at + span * 0.8);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + span);
        osc.connect(band).connect(gain).connect(wallet.audioOutput());
        osc.start(at);
        osc.stop(at + span + 0.02);
        // The gauge's ticks, closer and closer together.
        var when = 0;
        var gap = 0.16;
        while (when < span - 0.02) {
          tone(ctx, at + when, 2300, 1900, 0.05, 0.022, 'square');
          when += gap;
          gap = Math.max(0.035, gap * 0.8);
        }
      });
    },
    /**
     * Lift and trim, `length` s: a hydraulic hiss as the plate lifts, the
     * blade's whirr sweeping once round (panned with it), a light clatter
     * as the flash ring drops.
     */
    trim: function (length) {
      run('trim', function (ctx, at) {
        var span = Math.max(0.5, length || 1);
        noise(ctx, at, 0.45, 'bandpass', 1500, 0.8, 0.12, 0.02, 500);
        tone(ctx, at, 70, 110, 0.08, 0.35, 'sine');
        // The blade going once round: left, behind, right and back.
        var whirrAt = at + span * 0.3;
        var whirr = span * 0.55;
        var round = [];
        for (var i = 0; i <= 16; i += 1) {
          round.push(Math.sin(i / 16 * Math.PI * 2) * 0.8);
        }
        pannedNoise(ctx, whirrAt, whirr, 'bandpass', 2400, 5, 0.12, whirr * 0.25, round, 3400);
        glide(ctx, whirrAt, 300, 420, whirr, 0.025, 'sawtooth', [900, 1600]);
        // The ring dropping off: a few light knocks, settling.
        var dropAt = at + span * 0.85;
        for (var j = 0; j < 6; j += 1) {
          var when = dropAt + j * 0.05 + Math.random() * 0.03;
          noise(ctx, when, 0.025, 'bandpass', 1800 + Math.random() * 1600, 3, 0.09 * (1 - j / 7), 0.001);
          tone(ctx, when, 600 + Math.random() * 300, 380, 0.03 * (1 - j / 7), 0.04, 'triangle');
        }
      });
    },
    /** Cool: a fading water sizzle, a bright ping as the colours come back, a soft shimmer with the sheen. */
    cool: function () {
      run('cool', function (ctx, at) {
        noise(ctx, at, 0.7, 'highpass', 4200, 0.7, 0.07, 0.01);
        for (var i = 0; i < 10; i += 1) {
          noise(ctx, at + Math.random() * 0.45, 0.008, 'highpass', 3000 + Math.random() * 3000, 0.8, 0.025, 0.001);
        }
        pressPing(ctx, at + 0.35);
        [2637, 3136, 3951, 4699].forEach(function (note, index) {
          tone(ctx, at + 0.45 + index * 0.07, note, note, 0.014, 0.5);
        });
        noise(ctx, at + 0.45, 0.55, 'highpass', 7000, 0.7, 0.018, 0.15);
      });
    },
    /** Only the press's final ping (with reduced motion, as the animation is skipped). */
    ping: function () {
      run('ping', function (ctx, at) {
        pressPing(ctx, at);
      });
    },
    /**
     * A pressed record landing on the Your pressings tab - or on the
     * navbar's Pressing tab, back from the Collection: a soft, low pop.
     */
    land: function () {
      run('land', function (ctx, at) {
        tone(ctx, at, 260, 120, 0.12, 0.09, 'sine');
        noise(ctx, at, 0.02, 'bandpass', 1400, 2, 0.06, 0.001);
      });
    },
    /**
     * Press onto an album: the cover landing on the record's blank label -
     * a dull thunk (a low knock, muffled cardboard), then a short sparkle
     * with the flash.
     */
    onto: function () {
      run('onto', function (ctx, at) {
        tone(ctx, at, 150, 58, 0.42, 0.22);
        noise(ctx, at, 0.07, 'lowpass', 650, 0.7, 0.3, 0.002);
        tone(ctx, at + 0.01, 420, 260, 0.05, 0.06, 'triangle');
        [3136, 3951, 4699, 5274].forEach(function (note, index) {
          tone(ctx, at + 0.09 + index * 0.045 + Math.random() * 0.015, note, note, 0.02, 0.28);
        });
        noise(ctx, at + 0.08, 0.32, 'highpass', 6500, 0.7, 0.022, 0.04);
      });
    },
  };

  MusicHub.sfx = {
    tone: tone,
    noise: noise,
    chime: chime,
    play: play,
    item: item,
    pressing: pressing,
  };
})(window.MusicHub);
