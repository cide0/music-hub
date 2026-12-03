/*
 * The Pressing page's parts catalog: every item a drop can hand out - the
 * bases, patterns and effects a custom record is built from (700 parts,
 * all equally common) and the broken shards of Mystery Vinyl records (3,000,
 * all equally rare) - plus Standard Black, the base that is always there and
 * never an item. vinyl.js draws all of them (renderCustom / renderPart) from
 * their ids alone; this file names, orders and rolls them.
 *
 * Part ids spell out what they are, `<kind>:<type>:<colour or source>`, so
 * a part never needs this file to be drawn and duplicates stack under one
 * id. Colours are vinyl.js's colour keys (the --vinyl-* tokens: 'teal',
 * 'sky' = Baby Blue, 'rose' = Dusty Rose, 'rosegold', 'hotpink', 'forest',
 * 'cokebottle', ...):
 *
 *   base:solid:<colour>         the 43 solid colours        "Teal"
 *   base:translucent:<colour>   22 tints, clear, cokebottle "Turquoise Translucent", "Clear"
 *   base:metallic:<colour>      18                          "Cobalt Metallic"
 *   base:pearl:<colour>         20                          "Dusty Rose Pearl"
 *   base:neon:<colour>          11                          "Neon Coral"
 *   base:ice:black              Black Ice
 *   base:glow:glow              Glow In The Dark
 *   base:standard:black         Standard Black - STANDARD_BLACK, not an item
 *   pattern:<type>:<colour>     12 types x 43 solid colours "Coral Marble"
 *     type: marble, swirl, splatter, split (Half), core, stripe (Stripes),
 *     smash, burst (Starburst), smoke, peppermint, lava, galaxy
 *   pattern:<type>:rainbow      marble, swirl, splatter, stripe, smash,
 *                               lava, burst                 "Rainbow Swirl"
 *   effect:glitter:plain        white sparkle               "Glitter"
 *   effect:glitter:<colour>     the 43 solid colours        "Rose Gold Glitter"
 *   effect:sheen:metallic|pearl|gloss                       "Metallic Sheen", "Pearl Sheen", "Clear Gloss"
 *   effect:neon:<colour>        the 11 neon colours         "Neon Coral Glow"
 *   effect:coat:glow            the glow in the dark        "Glow Coat"
 *   shard:<shape>:<source>      10 shapes x 300 records     "Quarter wedge of Black & White Marble"
 *     shape: half, third, quarter, sixth, eighth (wedges), outer (Outer
 *     ring half), inner (Inner ring), crack (Lightning crack), bite,
 *     splinter; source: a Mystery Vinyl format, exactly as vinyl-catalog.js
 *     words it (SOURCES below, a fixed list).
 *
 * A recipe (what a custom record is made of, drawn by
 * MusicHub.vinyl.renderCustom):
 *
 *   {
 *     base:     'base:translucent:teal',                     // one base id
 *     patterns: [{ part: 'pattern:marble:gold', angle: 40, seed: 'k3j9x2' }],  // up to 3, bottom first
 *     shards:   [{ part: 'shard:quarter:Black & White Marble', angle: 90, seed: '...' }], // up to 12, bottom first
 *     effects:  [{ part: 'effect:glitter:silver', seed: '...' }],            // up to 3
 *   }
 *
 * `angle` is in degrees, clockwise; `seed` any string - the marbling,
 * splatter, glitter and break edges come from it, so the same recipe always
 * draws the same record.
 *
 * Public API (MusicHub.vinylParts):
 *   bases, patterns, effects, shards   the items of each kind, in catalog order
 *   parts                              bases + patterns + effects (700)
 *   all                                parts + shards (3,700)
 *   counts                             { bases, patterns, effects, parts, shards, total }
 *   shapes                             the 10 shard shapes [{ id, name }]
 *   sources                            the 300 shard source records [{ format, family }]
 *   item(id)                           the catalog entry for an id (Standard Black
 *                                      included), or null for an unknown id
 *   roll(random?)                      a random item id: a shard SHARD_ODDS of the
 *                                      time, else a part, uniform within each group.
 *                                      `random` defaults to Math.random.
 *   SHARD_ODDS                         0.05
 *   STANDARD_BLACK                     'base:standard:black'
 *   isShard(id)                        whether the id is a shard
 *
 * Earning (store.pressing, wallet.js loadPressing / updatePressing):
 *   grant(source, key, options)        hands out one rolled item - see grant()
 *                                      below; returns its id, or null when
 *                                      `key` had already paid out
 *   receive(pressing, id)              adds one copy to a wallet state's
 *                                      pressing (inside a wallet update), for
 *                                      a write that does more (the wheel)
 *   show(ids, options)                 the flight of items already stored
 *   flyRecord(node, from)              a custom record flying home to the
 *                                      Pressing tab (out of the Collection):
 *                                      no chime, no badge
 *   renderBadge(), clearBadge()        the navbar's Pressing badge
 *   'musichub:items' event             on document, { source, ids }, as items
 *                                      arrive (before their flight)
 * Every item is also announced in a polite live region, and the one-off
 * backfill (an item per album already rated) runs in MusicHub.sync.ready.
 *
 * A catalog entry: { id, kind ('base' | 'pattern' | 'effect' | 'shard'),
 * group ('part' | 'shard'), type, color (colour key, 'rainbow' / 'plain', or
 * for a shard its source format), name, family (shelf wording: 'Solid',
 * 'Translucent', 'Marble', 'Glitter', 'Sheen', 'Neon Glow', ..., for a shard
 * its source's catalog family), order (its place in `all`, the shelf's
 * catalog order: by kind, then type, then the catalog's colour order;
 * shards by source record, then shape), words (lower-case search words:
 * name, colour, family) }, and for a shard also `shape` and `source`.
 * Standard Black's entry has `standard: true` and order -1; it is in none of
 * the lists.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  // The catalog's colours, in its order (vinyl-catalog.js COLOR_NAMES).
  var COLOR_NAMES = {
    black: 'Black', white: 'White', cream: 'Cream', grey: 'Grey', silver: 'Silver',
    gold: 'Gold', bronze: 'Bronze', red: 'Red', oxblood: 'Oxblood', orange: 'Orange',
    yellow: 'Yellow', green: 'Green', lime: 'Lime', mint: 'Mint', olive: 'Olive',
    teal: 'Teal', blue: 'Blue', navy: 'Navy', sky: 'Baby Blue', purple: 'Purple',
    lilac: 'Lilac', pink: 'Pink', magenta: 'Magenta', brown: 'Brown',
    coral: 'Coral', peach: 'Peach', amber: 'Amber', butter: 'Butter', rust: 'Rust',
    rosegold: 'Rose Gold', tan: 'Tan', forest: 'Forest Green', emerald: 'Emerald', sage: 'Sage',
    turquoise: 'Turquoise', petrol: 'Petrol', cobalt: 'Cobalt', periwinkle: 'Periwinkle',
    indigo: 'Indigo', plum: 'Plum', hotpink: 'Hot Pink', rose: 'Dusty Rose', charcoal: 'Charcoal',
    clear: 'Clear', cokebottle: 'Coke Bottle Clear',
  };
  var COLOR_ORDER = Object.keys(COLOR_NAMES);
  // The 43 solid colours: everything but the two only ever see-through.
  var SOLID = COLOR_ORDER.filter(function (color) {
    return color !== 'clear' && color !== 'cokebottle';
  });
  var TINTS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'magenta', 'sky', 'oxblood', 'lime',
    'amber', 'emerald', 'turquoise', 'cobalt', 'hotpink', 'rose', 'plum', 'coral', 'petrol', 'periwinkle'];
  var METALLICS = ['red', 'blue', 'purple', 'pink', 'green', 'teal', 'black', 'magenta', 'orange', 'navy',
    'emerald', 'cobalt', 'hotpink', 'turquoise', 'plum', 'charcoal', 'coral', 'indigo'];
  var PEARLS = ['white', 'cream', 'pink', 'lilac', 'sky', 'mint', 'blue', 'purple', 'navy', 'black', 'teal', 'red',
    'rose', 'coral', 'peach', 'turquoise', 'plum', 'emerald', 'periwinkle', 'butter'];
  var NEONS = ['pink', 'lime', 'yellow', 'orange', 'magenta', 'blue', 'purple', 'teal', 'coral', 'turquoise', 'amber'];

  var SHARD_ODDS = 0.05;
  var STANDARD_BLACK = 'base:standard:black';

  function colorName(color) {
    return COLOR_NAMES[color];
  }

  // [type, family wording, colours, name of one]
  var BASE_TYPES = [
    ['solid', 'Solid', SOLID, function (c) { return colorName(c); }],
    ['translucent', 'Translucent', TINTS.concat('clear', 'cokebottle'), function (c) {
      return c === 'clear' || c === 'cokebottle' ? colorName(c) : colorName(c) + ' Translucent';
    }],
    ['metallic', 'Metallic', METALLICS, function (c) { return colorName(c) + ' Metallic'; }],
    ['pearl', 'Pearl', PEARLS, function (c) { return colorName(c) + ' Pearl'; }],
    ['neon', 'Neon', NEONS, function (c) { return 'Neon ' + colorName(c); }],
    ['ice', 'Black Ice', ['black'], function () { return 'Black Ice'; }],
    ['glow', 'Glow In The Dark', ['glow'], function () { return 'Glow In The Dark'; }],
  ];

  // [type, the word in its name]: the catalog's two-colour patterns.
  var PATTERN_TYPES = [
    ['marble', 'Marble'], ['swirl', 'Swirl'], ['splatter', 'Splatter'], ['split', 'Half'],
    ['core', 'Core'], ['stripe', 'Stripes'], ['smash', 'Smash'], ['burst', 'Starburst'],
    ['smoke', 'Smoke'], ['peppermint', 'Peppermint'], ['lava', 'Lava'], ['galaxy', 'Galaxy'],
  ];
  // The catalog's rainbow ones, in the order PATTERN_TYPES has them.
  var RAINBOW_TYPES = ['marble', 'swirl', 'splatter', 'stripe', 'smash', 'burst', 'lava'];

  var SHAPES = [
    { id: 'half', name: 'Half wedge' },
    { id: 'third', name: 'Third wedge' },
    { id: 'quarter', name: 'Quarter wedge' },
    { id: 'sixth', name: 'Sixth wedge' },
    { id: 'eighth', name: 'Eighth wedge' },
    { id: 'outer', name: 'Outer ring half' },
    { id: 'inner', name: 'Inner ring' },
    { id: 'crack', name: 'Lightning crack' },
    { id: 'bite', name: 'Bite' },
    { id: 'splinter', name: 'Splinter' },
  ];

  /*
   * The 300 records shards are broken from, named record by record (or
   * from the explicit lists here), in vinyl-catalog.js's wording - so the
   * catalog growing never changes them. No picture discs, zoetropes,
   * liquid-filled records or wheel exclusives.
   */
  var CLASSIC_PAIRS = [['black', 'white'], ['white', 'black'], ['black', 'red'], ['black', 'gold'], ['red', 'white'],
    ['blue', 'white'], ['purple', 'pink'], ['teal', 'orange'], ['turquoise', 'coral']];
  var GLITTER_RECORDS = ['black', 'clear', 'purple', 'navy', 'pink', 'red', 'teal', 'white', 'emerald', 'cobalt', 'plum', 'charcoal'];
  var SOURCE_FAMILIES = [
    ['Solid', SOLID.map(colorName)],
    ['Glitter', GLITTER_RECORDS.reduce(function (out, c) {
      return out.concat(['Gold', 'Silver', 'Rose Gold'].map(function (glitter) {
        return colorName(c) + ' With ' + glitter + ' Glitter';
      }));
    }, [])],
    ['Translucent', TINTS.map(function (c) { return colorName(c) + ' Translucent'; }).concat('Clear', 'Coke Bottle Clear')],
    ['Lava Lamp', ['Lava'].concat(TINTS.map(function (c) { return colorName(c) + ' Lava'; }),
      'Black & Orange Lava', 'Navy & Lime Lava', 'Plum & Hot Pink Lava')],
    ['Pearlescent', PEARLS.map(function (c) { return colorName(c) + ' Pearl'; })],
    ['Metallic', METALLICS.map(function (c) { return colorName(c) + ' Metallic'; })],
    ['Smoke', ['Smoke'].concat(['blue', 'purple', 'red', 'green', 'teal', 'orange', 'pink', 'navy',
      'emerald', 'cobalt', 'plum', 'amber', 'charcoal'].map(function (c) { return colorName(c) + ' Smoke'; }))],
    ['Peppermint', ['Peppermint'].concat(['green', 'blue', 'purple', 'pink', 'orange', 'teal', 'magenta',
      'emerald', 'cobalt', 'hotpink', 'coral', 'turquoise'].map(function (c) { return colorName(c) + ' Peppermint'; }))],
    ['Neon', NEONS.map(function (c) { return 'Neon ' + colorName(c); })],
    ['Rainbow', ['Rainbow', 'Rainbow Swirl', 'Rainbow Splatter', 'Rainbow Stripe', 'Rainbow Marble', 'Rainbow Smash',
      'Rainbow Lava', 'Rainbow Starburst', 'White With Rainbow Splatter', 'Black With Rainbow Splatter', 'Clear With Rainbow Splatter']],
    ['Galaxy', ['Galaxy', 'Purple & Black Galaxy', 'Navy & Purple Galaxy', 'Black & Blue Galaxy', 'Navy & Pink Galaxy',
      'Black & Teal Galaxy', 'Indigo & Plum Galaxy', 'Plum & Hot Pink Galaxy', 'Charcoal & Turquoise Galaxy',
      'Cobalt & Periwinkle Galaxy']],
    ['Glow In The Dark', ['Glow In The Dark']],
    ['Marble', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Marble'; })],
    ['Swirl', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Swirl'; })],
    ['Splatter', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' With ' + colorName(p[1]) + ' Splatter'; })],
    ['Colour Smash', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Smash'; })],
    ['Starburst', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Starburst'; }).concat('Sunburst')],
    ['Half & Half', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Half And Half'; })],
    ['Stripes', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' & ' + colorName(p[1]) + ' Stripe'; })],
    ['Colour In Colour', CLASSIC_PAIRS.map(function (p) { return colorName(p[0]) + ' In ' + colorName(p[1]); })],
  ];
  var SOURCES = SOURCE_FAMILIES.reduce(function (out, family) {
    return out.concat(family[1].map(function (format) {
      return { format: format, family: family[0] };
    }));
  }, []);

  function words() {
    var out = [];
    Array.prototype.forEach.call(arguments, function (text) {
      String(text || '').toLowerCase().split(/[^a-z0-9]+/).forEach(function (word) {
        if (word && word !== 'of' && out.indexOf(word) === -1) {
          out.push(word);
        }
      });
    });
    return out;
  }

  function entry(kind, type, color, name, family, extra) {
    var item = {
      id: kind + ':' + type + ':' + color,
      kind: kind,
      group: kind === 'shard' ? 'shard' : 'part',
      type: type,
      color: color,
      name: name,
      family: family,
      words: words(name, colorName(color), family, kind === 'shard' ? 'shard' : kind),
    };
    return Object.assign(item, extra || {});
  }

  var BASES = [];
  BASE_TYPES.forEach(function (type) {
    type[2].forEach(function (color) {
      BASES.push(entry('base', type[0], color, type[3](color), type[1]));
    });
  });

  var PATTERNS = [];
  PATTERN_TYPES.forEach(function (type) {
    SOLID.forEach(function (color) {
      PATTERNS.push(entry('pattern', type[0], color, colorName(color) + ' ' + type[1], type[1]));
    });
  });
  PATTERN_TYPES.forEach(function (type) {
    if (RAINBOW_TYPES.indexOf(type[0]) !== -1) {
      PATTERNS.push(entry('pattern', type[0], 'rainbow', 'Rainbow ' + type[1], type[1], { words: words('Rainbow ' + type[1], 'pattern multicolour') }));
    }
  });

  var EFFECTS = [entry('effect', 'glitter', 'plain', 'Glitter', 'Glitter', { words: words('Glitter', 'plain white sparkle effect') })];
  SOLID.forEach(function (color) {
    EFFECTS.push(entry('effect', 'glitter', color, colorName(color) + ' Glitter', 'Glitter'));
  });
  [['metallic', 'Metallic Sheen', 'brushed metal'], ['pearl', 'Pearl Sheen', 'pearlescent'], ['gloss', 'Clear Gloss', 'translucent see through light']]
    .forEach(function (sheen) {
      EFFECTS.push(entry('effect', 'sheen', sheen[0], sheen[1], 'Sheen', { words: words(sheen[1], 'sheen effect', sheen[2]) }));
    });
  NEONS.forEach(function (color) {
    EFFECTS.push(entry('effect', 'neon', color, 'Neon ' + colorName(color) + ' Glow', 'Neon Glow'));
  });
  EFFECTS.push(entry('effect', 'coat', 'glow', 'Glow Coat', 'Glow Coat', { words: words('Glow Coat', 'glow in the dark effect') }));

  var SHARDS = [];
  SOURCES.forEach(function (source) {
    SHAPES.forEach(function (shape) {
      SHARDS.push(entry('shard', shape.id, source.format, shape.name + ' of ' + source.format, source.family, {
        shape: shape.id,
        source: source.format,
        words: words(shape.name + ' of ' + source.format, source.family, 'shard'),
      }));
    });
  });

  // Catalog order: by kind (in the order above), then type, then colour.
  function byColor(list) {
    var types = [];
    list.forEach(function (item) {
      if (types.indexOf(item.type) === -1) {
        types.push(item.type);
      }
    });
    return list.slice().sort(function (a, b) {
      return (types.indexOf(a.type) - types.indexOf(b.type))
        || (rank(a.color) - rank(b.color));
    });
  }

  function rank(color) {
    var index = COLOR_ORDER.indexOf(color);
    // 'plain' glitter first, 'rainbow' after every colour.
    return color === 'plain' ? -1 : index === -1 ? COLOR_ORDER.length : index;
  }

  BASES = byColor(BASES);
  PATTERNS = byColor(PATTERNS);
  EFFECTS = byColor(EFFECTS);

  var PARTS = BASES.concat(PATTERNS, EFFECTS);
  var ALL = PARTS.concat(SHARDS);
  var BY_ID = {};
  ALL.forEach(function (item, index) {
    item.order = index;
    BY_ID[item.id] = item;
  });

  var STANDARD = {
    id: STANDARD_BLACK, kind: 'base', group: 'part', type: 'standard', color: 'black',
    name: 'Standard Black', family: 'Solid', order: -1, standard: true,
    words: words('Standard Black', 'solid base'),
  };

  function item(id) {
    if (id === STANDARD_BLACK) {
      return STANDARD;
    }
    return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null;
  }

  function roll(random) {
    var next = random || Math.random;
    var group = next() < SHARD_ODDS ? SHARDS : PARTS;
    return group[Math.min(group.length - 1, Math.floor(next() * group.length))].id;
  }

  /* ------------------------------------------------------------ earning */

  /*
   * Items are handed out by grant(): stored straight away (with the key of
   * what they were for, in the same `store` write), then a small card -
   * the item's mini preview, glowing purple for a part or gold with
   * sparkles for a shard - bursts out of where it was earned and flies
   * along the coins' path (wallet.js) to the navbar's Pressing tab (the
   * hamburger button on phones), with the item sound (sfx.js). The tab's
   * badge counts the items received since the Pressing page was last
   * opened (store.pressing.unseen; drawn before the first paint by the
   * navbar's inline script) and counts up as each card lands.
   */
  var PRESSING_PATH = '/pressing';
  var HISTORY_KEY = 'albumSuggesterHistory';
  // Settings' "Item sound while playing an album": on unless turned off.
  var LISTEN_ITEM_SOUND_SETTING = 'listenItemSound';
  var ITEM_FLY_MS = 1300;
  // A stream of items (the backfill) flies at most this many cards; the
  // badge counts the rest.
  var MAX_STREAM_CARDS = 10;
  var STREAM_GAP_MS = 190;
  // With coins from the same action, the item sets off as they land.
  var COINS_LEAD_MS = 1000;
  // The backfill's card stays up this long, the items streaming out of it.
  var SUMMARY_MS = 2600;

  // Items stored but not landed yet: the badge shows what's stored minus these.
  var pending = 0;
  // Flights take turns: items from different sources at once fly one after another.
  var queue = Promise.resolve();

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  function onPressingPage() {
    return window.location.pathname === PRESSING_PATH;
  }

  /**
   * Adds one copy of item `id` to `pressing` (a wallet state's, inside a
   * wallet update): on the shelf, New, among those ever received - and on
   * the navbar's badge, unless the Pressing page is what's open, where it
   * lands straight on the shelf.
   */
  function receive(pressing, id) {
    pressing.parts[id] = (pressing.parts[id] || 0) + 1;
    pressing.fresh[id] = (pressing.fresh[id] || 0) + 1;
    if (pressing.received.indexOf(id) === -1) {
      pressing.received.push(id);
    }
    if (!onPressingPage()) {
      pressing.unseen += 1;
    }
  }

  /**
   * Hands out one item, for `source` ('rating', 'concert', 'setlist',
   * 'listen', 'wheel'). `key` ("part:album:<spotifyAlbumId>", ...) makes it
   * once only: already in store.rewarded, nothing happens; else the key is
   * added in the same write as the item. A null key has no limit.
   * Options: `from` (an element or {x, y} the card bursts out of - the
   * middle of the screen when it's gone or off-screen; or a function
   * giving one when the card sets off), `item` (an id
   * already rolled, e.g. the wheel's), `change(pressing, state)` (more to
   * change in the same write; false calls it all off), `after` (a promise
   * - coins from the same action - the card waits for, as they land),
   * `layer` (where it flies instead of the page, over an open modal),
   * `delay` (ms), `silent`. Returns the item's id, or null when nothing was
   * given.
   */
  function grant(source, key, options) {
    options = options || {};
    var given = options.item ? item(options.item) : null;
    var id = given && !given.standard ? given.id : roll();
    var granted = MusicHub.wallet.updatePressing(function (pressing, state) {
      if (key && state.rewarded.indexOf(key) !== -1) {
        return false;
      }
      if (options.change && options.change(pressing, state) === false) {
        return false;
      }
      if (key) {
        state.rewarded.push(key);
      }
      receive(pressing, id);
      return true;
    });
    if (!granted) {
      return null;
    }
    show([id], Object.assign({}, options, { source: source }));
    return id;
  }

  /* --------------------------------------------------------------- badge */

  function badgeText(count) {
    return count > 99 ? '99+' : String(count);
  }

  /** The number on the badge: what's stored, less what's still flying; none on the Pressing page. */
  function badgeCount() {
    return onPressingPage() ? 0 : Math.max(0, MusicHub.wallet.pressing().unseen - pending);
  }

  /** Shows `count` (default: badgeCount()) on every badge - the tab's, the hamburger's, a lifted copy's. */
  function renderBadge(count) {
    var value = typeof count === 'number' ? count : badgeCount();
    Array.prototype.forEach.call(document.querySelectorAll('[data-pressing-badge]'), function (node) {
      node.textContent = badgeText(value);
      node.hidden = value <= 0;
    });
  }

  /** The Pressing page has been opened: nothing unseen any more. */
  function clearBadge() {
    MusicHub.wallet.updatePressing(function (pressing) {
      if (!pressing.unseen) {
        return false;
      }
      pressing.unseen = 0;
      return true;
    });
    renderBadge(0);
  }

  /** A little hop of what the items fly to (and its badge) as one lands. */
  function bump(target) {
    if (reducedMotion() || !target || !target.animate) {
      return;
    }
    if (target.itemHop && target.itemHop.playState === 'running') {
      return;
    }
    target.itemHop = target.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }],
      { duration: 260, easing: 'ease-out' },
    );
  }

  /* ---------------------------------------------------------- announcing */

  var liveRegion = null;

  /** Says `text` to screen readers, politely. */
  function announce(text) {
    if (!liveRegion) {
      liveRegion = document.createElement('div');
      liveRegion.className = 'visually-hidden';
      liveRegion.id = 'item-announcer';
      liveRegion.setAttribute('role', 'status');
      liveRegion.setAttribute('aria-live', 'polite');
      document.body.appendChild(liveRegion);
    }
    // Emptied first, so the same words twice running are still read out.
    liveRegion.textContent = '';
    window.setTimeout(function () {
      liveRegion.textContent = text;
    }, 60);
  }

  /* -------------------------------------------------------------- flight */

  /** What the items fly to: the Pressing tab where it's shown, else the hamburger button. */
  function target() {
    var nodes = document.querySelectorAll('[data-pressing-target]');
    for (var i = 0; i < nodes.length; i += 1) {
      var rect = nodes[i].getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return nodes[i];
      }
    }
    return null;
  }

  /**
   * The middle of `node` - kept within the tab strip when it's the
   * Pressing tab scrolled out of it - as {x, y}.
   */
  function goalOf(node) {
    var rect = node.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var strip = node.closest('.navbar__tabs');
    if (strip) {
      var bounds = strip.getBoundingClientRect();
      x = Math.max(bounds.left + 12, Math.min(bounds.right - 12, x));
    }
    return { x: x, y: rect.top + rect.height / 2 };
  }

  /**
   * Where a card sets off: `from`'s middle while it's on screen, else the
   * middle of the screen. `from` may be a function giving the element (or
   * point) when the card sets off, for one drawn afresh meanwhile.
   */
  function startOf(from) {
    var middle = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (typeof from === 'function') {
      from = from();
    }
    if (from && typeof from.getBoundingClientRect === 'function') {
      if (!from.isConnected) {
        return middle;
      }
      var rect = from.getBoundingClientRect();
      var onScreen = (rect.width > 0 || rect.height > 0)
        && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
      return onScreen ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : middle;
    }
    if (from && typeof from.x === 'number' && typeof from.y === 'number') {
      return { x: from.x, y: from.y };
    }
    return middle;
  }

  /** `layer` while it can still be flown in: there, and (a popover) still shown. */
  function usableLayer(layer) {
    if (!layer || !layer.isConnected) {
      return null;
    }
    if (layer.hasAttribute('popover') && !layer.matches(':popover-open')) {
      return null;
    }
    return layer;
  }

  /**
   * Under an open modal (the Wheel of Fortune) the navbar sits beneath its
   * backdrop, so a copy of what the items fly to - with its badge - goes in
   * `layer` right over it. Returns the function that lets it go again.
   */
  function liftTarget(layer, node) {
    var rect = node.getBoundingClientRect();
    var copy = node.cloneNode(true);
    copy.removeAttribute('id');
    copy.removeAttribute('href');
    copy.removeAttribute('data-pressing-target');
    Array.prototype.forEach.call(copy.querySelectorAll('[id]'), function (child) {
      child.removeAttribute('id');
    });
    copy.setAttribute('aria-hidden', 'true');
    copy.classList.add('item-target--lifted');
    copy.style.left = rect.left + 'px';
    copy.style.top = rect.top + 'px';
    copy.style.width = rect.width + 'px';
    copy.style.height = rect.height + 'px';
    layer.appendChild(copy);
    if (copy.animate) {
      copy.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    }
    return function () {
      if (!copy.animate) {
        copy.remove();
        return;
      }
      copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 600, easing: 'ease-in', fill: 'forwards' })
        .onfinish = copy.remove.bind(copy);
    };
  }

  function isShard(id) {
    var entry = item(id);
    return !!(entry && entry.group === 'shard');
  }

  /** The flying card: the item's mini preview, glowing - gold, with sparkles, for a shard. */
  function card(id) {
    var shard = isShard(id);
    var node = document.createElement('div');
    node.className = 'item-flight' + (shard ? ' item-flight--shard' : '');
    node.setAttribute('aria-hidden', 'true');
    var preview = document.createElement('div');
    preview.className = 'item-flight__preview';
    if (MusicHub.vinyl && MusicHub.vinyl.renderPart) {
      preview.appendChild(MusicHub.vinyl.renderPart(id));
    }
    node.appendChild(preview);
    if (shard) {
      for (var i = 0; i < 4; i += 1) {
        node.appendChild(Object.assign(document.createElement('span'), { className: 'item-flight__sparkle' }));
      }
    }
    return node;
  }

  /** The item's name rising out of where it was earned, like the coins' "+50". */
  function floatName(id, at, layer) {
    var entry = item(id);
    if (!entry) {
      return;
    }
    var label = document.createElement('div');
    label.className = 'item-float' + (entry.group === 'shard' ? ' item-float--shard' : '');
    label.setAttribute('aria-hidden', 'true');
    label.textContent = '+ ' + entry.name;
    label.style.left = at.x + 'px';
    label.style.top = at.y + 'px';
    (layer || document.body).appendChild(label);
    label.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -30%) scale(0.6)' },
        { opacity: 1, transform: 'translate(-50%, -90%) scale(1.05)', offset: 0.18 },
        { opacity: 1, transform: 'translate(-50%, -130%) scale(1)', offset: 0.75 },
        { opacity: 0, transform: 'translate(-50%, -170%) scale(1)' },
      ],
      { duration: 1900, easing: 'ease-out' },
    ).onfinish = label.remove.bind(label);
  }

  /** The backfill's card in the middle of the screen: "12 items from albums you've already rated". */
  function summaryCard(text, at, layer) {
    var node = document.createElement('div');
    node.className = 'item-summary';
    node.setAttribute('aria-hidden', 'true');
    node.textContent = text;
    node.style.left = at.x + 'px';
    node.style.top = at.y + 'px';
    (layer || document.body).appendChild(node);
    node.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.7)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1.04)', offset: 0.1 },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.16 },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.85 },
        { opacity: 0, transform: 'translate(-50%, -60%) scale(0.96)' },
      ],
      { duration: SUMMARY_MS, easing: 'ease-out' },
    ).onfinish = node.remove.bind(node);
  }

  /** Whether the Collection's Play view is open (its record player, `data-play-view`). */
  function inPlayView() {
    return !!document.querySelector('[data-play-view]:not([hidden])');
  }

  /** No item sound: asked for, or in the Play view with Settings' "Item sound while playing an album" off. */
  function quiet(options) {
    return !!options.silent
      || (inPlayView() && MusicHub.storage.getSetting(LISTEN_ITEM_SOUND_SETTING, true) === false);
  }

  function itemSound(id, flightMs, silent) {
    if (!silent && MusicHub.sfx && MusicHub.sfx.item) {
      MusicHub.sfx.item({ shard: isShard(id), flightMs: flightMs });
    }
  }

  /**
   * One card's flight from `from` to `goal` (whose `node` it follows as
   * it moves), shrinking as it nears. Resolves as it lands.
   */
  function flyCard(id, from, goal, layer) {
    var wallet = MusicHub.wallet;
    var node = card(id);
    (layer || document.body).appendChild(node);
    var path = wallet.flightPath(from, goal, 70 + Math.random() * 60);
    var duration = ITEM_FLY_MS + Math.random() * 200;
    var turn = (Math.random() < 0.5 ? -1 : 1) * (200 + Math.random() * 160);
    return new Promise(function (resolve) {
      var start = null;
      function frame(now) {
        start = start === null ? now : start;
        var t = Math.min(1, (now - start) / duration);
        if (goal.node && goal.node.isConnected) {
          var rect = goal.node.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            var moved = goalOf(goal.node);
            goal.x = moved.x;
            goal.y = moved.y;
          }
        }
        var at = wallet.flightAt(path, t);
        var scale = at.burst
          ? 0.35 + 0.75 * (1 - Math.pow(1 - at.progress, 2))
          : 1.1 - 0.85 * at.progress;
        node.style.transform = 'translate(' + at.x.toFixed(1) + 'px, ' + at.y.toFixed(1) + 'px) translate(-50%, -50%) '
          + 'scale(' + scale.toFixed(3) + ') rotate(' + (turn * t).toFixed(1) + 'deg)';
        node.style.opacity = t < 0.06 ? String(t / 0.06) : t > 0.94 ? String(Math.max(0, (1 - t) / 0.06)) : '1';
        if (t < 1) {
          window.requestAnimationFrame(frame);
          return;
        }
        node.remove();
        resolve();
      }
      window.requestAnimationFrame(frame);
    });
  }

  /**
   * A custom record going home to the Pressing page - removed from the
   * Collection, back to Your pressings: `node` (the record, fixed at
   * `from`, a DOMRect - e.g. a .press-flyer) flies along the items' path
   * to the navbar's Pressing tab (the hamburger button on phones),
   * shrinking and turning, and lands with a soft pop. No item chime and
   * nothing on the badge: it's no new item. `node` is gone once it lands;
   * resolves then - at once, without a flight, with reduced motion or
   * nowhere to fly to.
   */
  function flyRecord(node, from) {
    var to = target();
    if (reducedMotion() || !to || !from || !from.width) {
      node.remove();
      return Promise.resolve();
    }
    var wallet = MusicHub.wallet;
    var start = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
    var goal = goalOf(to);
    goal.node = to;
    var path = wallet.flightPath(start, goal, 60);
    var duration = ITEM_FLY_MS;
    var end = 26 / from.width;
    return new Promise(function (resolve) {
      var begun = null;
      function frame(now) {
        begun = begun === null ? now : begun;
        var t = Math.min(1, (now - begun) / duration);
        if (goal.node.isConnected) {
          var rect = goal.node.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            var moved = goalOf(goal.node);
            goal.x = moved.x;
            goal.y = moved.y;
          }
        }
        var at = wallet.flightAt(path, t);
        var scale = at.burst ? 1 - 0.25 * at.progress : 0.75 - (0.75 - end) * at.progress;
        node.style.transform = 'translate(' + (at.x - from.width / 2).toFixed(1) + 'px, ' + (at.y - from.height / 2).toFixed(1) + 'px) '
          + 'scale(' + scale.toFixed(3) + ') rotate(' + (t * 540).toFixed(0) + 'deg)';
        node.style.opacity = t > 0.94 ? String(Math.max(0, (1 - t) / 0.06)) : '1';
        if (t < 1) {
          window.requestAnimationFrame(frame);
          return;
        }
        node.remove();
        bump(to);
        if (MusicHub.sfx && MusicHub.sfx.pressing) {
          MusicHub.sfx.pressing.land();
        }
        resolve();
      }
      window.requestAnimationFrame(frame);
    });
  }

  /**
   * Shows `ids` (already stored) arriving: a card each - at most
   * MAX_STREAM_CARDS, the badge counting the rest - flying to the navbar,
   * each with the item sound. Options as grant()'s, plus `summary`: the
   * text of a card in the middle of the screen the items stream out of.
   * Queued behind any other items still flying. Resolves once all landed.
   */
  function show(ids, options) {
    options = options || {};
    if (!ids.length) {
      return Promise.resolve();
    }
    // Where it was earned, as it is now: the element may be hidden or gone
    // by the time the card sets off (a function is asked then instead).
    if (options.from && typeof options.from !== 'function') {
      options = Object.assign({}, options, { from: startOf(options.from) });
    }
    var counted = onPressingPage() ? 0 : ids.length;
    pending += counted;
    renderBadge();
    // For the Pressing page's shelf, to take them in while it's open.
    document.dispatchEvent(new CustomEvent('musichub:items', { detail: { source: options.source || null, ids: ids.slice() } }));
    var first = item(ids[0]);
    announce(options.summary
      ? options.summary
      : 'New item: ' + (first ? first.name : 'a part') + (first && first.group === 'shard' ? ' (a shard)' : ''));
    var lead = options.after
      ? Promise.race([Promise.resolve(options.after).catch(function () {}), wait(COINS_LEAD_MS)])
      : null;
    var run = queue.then(function () {
      return lead;
    }).then(function () {
      return options.delay ? wait(options.delay) : null;
    }).then(function () {
      return flyAll(ids, options, counted);
    }).catch(function (err) {
      console.warn('Could not show the item arriving', err);
      pending = Math.max(0, pending - counted);
      renderBadge();
    });
    queue = run;
    return run;
  }

  function flyAll(ids, options, counted) {
    var silent = quiet(options);
    var to = target();
    var layer = usableLayer(options.layer);
    var cards = ids.slice(0, MAX_STREAM_CARDS);
    // Each card lands its share of the badge's count; the last tops it up.
    var share = Math.floor(counted / cards.length);

    function landed(index) {
      pending = Math.max(0, pending - (index === cards.length - 1 ? counted - share * (cards.length - 1) : share));
      renderBadge();
    }

    if (reducedMotion() || !to || !document.body.animate) {
      // No flight: the badge just counts up (one chime).
      pending = Math.max(0, pending - counted);
      renderBadge();
      itemSound(ids[0], 0, silent);
      return Promise.resolve();
    }

    var from = startOf(options.from);
    var letGo = layer ? liftTarget(layer, to) : function () {};
    var goal = goalOf(to);
    goal.node = to;
    var offset = 0;
    if (options.summary) {
      summaryCard(options.summary, from, layer);
      offset = 450;
    } else if (cards.length === 1) {
      floatName(cards[0], from, layer);
    }
    return Promise.all(cards.map(function (id, index) {
      return wait(offset + index * STREAM_GAP_MS).then(function () {
        itemSound(id, ITEM_FLY_MS, silent);
        return flyCard(id, from, goal, layer);
      }).then(function () {
        landed(index);
        bump(to);
        Array.prototype.forEach.call(document.querySelectorAll('.item-target--lifted'), bump);
      });
    })).then(function () {
      letGo();
    });
  }

  /* ------------------------------------------------------------ backfill */

  /**
   * Albums rated before items existed: one item for each distinct album in
   * the history with a rating, once - every key and the `backfilled` flag
   * in one write - shown as a stream out of a single card.
   */
  function backfill() {
    if (MusicHub.wallet.pressing().backfilled) {
      return;
    }
    var stored = MusicHub.storage.read(HISTORY_KEY, null);
    var listened = stored && Array.isArray(stored.listened) ? stored.listened : [];
    var ids = [];
    var done = MusicHub.wallet.updatePressing(function (pressing, state) {
      if (pressing.backfilled) {
        return false;
      }
      pressing.backfilled = true;
      ids = [];
      listened.forEach(function (entry) {
        if (!entry || !entry.spotifyAlbumId || typeof entry.rating !== 'number') {
          return;
        }
        var key = 'part:album:' + entry.spotifyAlbumId;
        if (state.rewarded.indexOf(key) !== -1) {
          return;
        }
        state.rewarded.push(key);
        var id = roll();
        receive(pressing, id);
        ids.push(id);
      });
      return true;
    });
    if (done && ids.length) {
      show(ids, {
        source: 'backfill',
        summary: ids.length === 1
          ? '1 item from an album you’ve already rated'
          : ids.length + ' items from albums you’ve already rated',
      });
    }
  }

  // Another tab received or saw items.
  document.addEventListener('musichub:walletchange', function () {
    renderBadge();
  });
  window.addEventListener('storage', function (event) {
    if (event.key === 'store' || event.key === null) {
      renderBadge();
    }
  });

  MusicHub.sync.ready(function () {
    renderBadge();
    backfill();
  });

  MusicHub.vinylParts = {
    bases: BASES,
    patterns: PATTERNS,
    effects: EFFECTS,
    shards: SHARDS,
    parts: PARTS,
    all: ALL,
    counts: {
      bases: BASES.length,
      patterns: PATTERNS.length,
      effects: EFFECTS.length,
      parts: PARTS.length,
      shards: SHARDS.length,
      total: ALL.length,
    },
    shapes: SHAPES,
    sources: SOURCES,
    item: item,
    roll: roll,
    SHARD_ODDS: SHARD_ODDS,
    STANDARD_BLACK: STANDARD_BLACK,
    isShard: isShard,
    grant: grant,
    receive: receive,
    show: show,
    flyRecord: flyRecord,
    renderBadge: renderBadge,
    clearBadge: clearBadge,
    LISTEN_ITEM_SOUND_SETTING: LISTEN_ITEM_SOUND_SETTING,
  };
})(window.MusicHub);
