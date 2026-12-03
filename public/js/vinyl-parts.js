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
  };
})(window.MusicHub);
