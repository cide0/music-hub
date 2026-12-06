/*
 * The Pressing page (/pressing): where the items earned around the app
 * (vinyl-parts.js grant()) are built into records.
 *
 * Left, the mold: the record as it's built (vinyl.js renderCustom, with
 * the blank Test Pressing label), still; Remix and Clear; its name; Press
 * vinyl; and the recipe - everything placed, top layer first, to select,
 * turn, move up or down its stack, or send back. Right, a panel with two
 * tabs: the parts shelf (the category tabs - New first - with Trade up
 * beside them, the search, a tile per item) and Your pressings. Trading
 * up turns five spare bases, patterns or effects into one random shard.
 *
 * The half-built record is the draft, stored in store.pressing.draft as it
 * changes ({ name, recipe }, name null while it's the automatic one), so
 * it survives a reload or a switch of device; the parts in it count as in
 * use on the shelf. The New labels (store.pressing.fresh) are cleared
 * when the page is left, or a tile's as soon as one of its copies goes in
 * the mold.
 *
 * Press vinyl (PRESS_PRICE coins, at least one part from the shelf) takes
 * the parts and the coins, stores the record in store.pressing.pressings
 * ({ id, name, recipe, pressedAt }) and empties the draft - one `store`
 * write - then plays the press on the mold itself, the result (Keep for
 * later, Press onto an album) under it in place of the tools until the
 * record is kept - also by going on building. Your pressings lists those
 * records (rename, Press onto an album); a click on one loads it into the
 * mold (`editing`): its parts locked, new ones added on top, Press vinyl
 * updating the same record. Nothing about that is stored until it's
 * pressed, so the added parts are back on the shelf once it's left - and
 * the stored new-vinyl draft is never touched meanwhile.
 *
 * Press onto an album (pressOntoAlbum) picks an album from the album
 * history (unbox.js pickAlbum) and moves the record, in one write, from
 * store.pressing.pressings into store.vinyls as a custom record (`custom:
 * true`, its `pressingId`, recipe and album); the cover drops onto its
 * label in the onto dialog. Removed from the Collection, it comes back
 * (wallet.js removeVinyl).
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  // Must stay in sync with the price in views/pressing.ejs (button and
  // first-paint check).
  var PRESS_PRICE = 500;
  // The most parts from the shelf one record holds, of any kinds (a base
  // counts unless it's Standard Black).
  var MAX_PARTS = 6;
  var SLOT_OF = { base: 'base', pattern: 'patterns', shard: 'shards', effect: 'effects' };
  var KIND_OF = { patterns: 'pattern', shards: 'shard', effects: 'effect' };
  var CATEGORIES = [
    { kind: 'base', label: 'Bases', one: 'base', many: 'bases' },
    { kind: 'pattern', label: 'Patterns', one: 'pattern', many: 'patterns' },
    { kind: 'effect', label: 'Effects', one: 'effect', many: 'effects' },
    { kind: 'shard', label: 'Shards', one: 'shard', many: 'shards' },
  ];
  // The shelf's tabs: New (every item new on this visit, whatever its
  // kind) and then the categories.
  var NEW_TAB = { kind: 'new', label: 'New', one: 'new item', many: 'new items' };
  var TABS = [NEW_TAB].concat(CATEGORIES);
  var NAME_MAX = 40;
  // Turning: dragging snaps to this (Shift: free), the ⟲ / ⟳ buttons turn
  // by STEP, an arrow key by KEY_STEP (Shift: STEP); a tick at every STEP.
  var SNAP = 5;
  var STEP = 15;
  var KEY_STEP = 5;
  // The record's edge in the mold's outline (viewBox 0-100), just inside it.
  var RIM = 49.6;
  // Trading up: this many spare copies make one new item.
  var TRADE_SIZE = 5;
  // Dragging a tile: on touch only after holding it this long (so a swipe
  // scrolls), with a mouse or pen once it's moved this far.
  var HOLD_MS = 350;
  var DRAG_PX = 6;
  var TOUCH_SLOP_PX = 10;
  // Typing the name or turning by keys is saved after this pause.
  var SAVE_DELAY_MS = 400;

  var parts = MusicHub.vinylParts;
  var wallet = MusicHub.wallet;
  var vinyl = MusicHub.vinyl;
  var STANDARD = parts.STANDARD_BLACK;

  var els = {};

  // The record in the mold: { name: string | null, recipe }. Normally the
  // new-vinyl draft; while a pressed record is loaded (`editing`), that
  // record - its entries marked `locked: true`, in memory only - with the
  // new parts added to it, and name null for the record's own.
  var draft = { name: null, recipe: emptyRecipe() };
  // A pressed record loaded into the mold to add parts to: { id, name } or null.
  var editing = null;
  // The press is playing on the mold (nothing else may change meanwhile).
  var pressBusy = false;
  // The record on the mold spinning (the Spin button) - still at first, every visit.
  var spinning = false;
  // The record in the press on the mold, from the press until it's kept
  // or pressed onto an album: { id, name, recipe, updated }.
  var pressed = null;
  // Your pressings: a card per record id ({ node, record, sig, ... }) and
  // the touch screens' spotlight.
  var cards = {};
  // Deleted records' cards still tearing apart: Your pressings waits to
  // close the gap until they're gone (deletePressing).
  var tearingCards = 0;
  // Whether the mold's name is being typed (its heading turned into a field).
  var naming = false;
  var spotlight = null;
  // Your pressings' search, as typed.
  var pressingsQuery = '';
  var offscreen = null;
  var NO_HOVER = window.matchMedia && window.matchMedia('(hover: none)').matches;
  // The part selected on the mold / in the recipe: { slot, index } or null.
  var selected = null;
  // The layers hidden on the mold for now (their eye shut in the recipe):
  // the draft's own entries, in memory only - never saved, and pressed
  // like any other.
  var hiddenLayers = [];
  // The panel's tab ('shelf' | 'pressings') and the shelf's - for this visit only.
  var panel = 'shelf';
  var category = 'base';
  var query = '';
  /*
   * The New labels. `visitNew`: the copies new on this visit, by id (the
   * tags shown, and what sorts first); `placed`: ids whose tag went as a
   * copy was put in the mold; `ack`: the copies in store.pressing.fresh
   * this page has shown, taken off it when the page is left.
   */
  var visitNew = {};
  var placed = {};
  var ack = {};
  // The trade-up while it's open: { slots: [ids] }; `trading` while it plays.
  var trade = null;
  var trading = false;
  // A shelf tile per item id, kept (with its drawn preview) for the visit.
  var tiles = {};
  // The shelf's tiles come in pages as it scrolls: how many of the list are
  // shown, for which list (tab, search or trade-up), and the observer that
  // asks for the next page once the tiles near the end come into view.
  var SHELF_PAGE = 60;
  var shelfShown = SHELF_PAGE;
  var shelfListKey = '';
  var moreObserver = null;
  // Which tiles are on screen right now: only their previews animate.
  var visibleObserver = null;
  var previewObserver = null;
  var saveTimer = 0;
  // A click straight after a drag isn't a tap.
  var swallowClick = false;

  /* ----------------------------------------------------------- helpers */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = text;
    }
    return node;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  function format(count) {
    return Number(count).toLocaleString('en-US');
  }

  function plural(count, one, many) {
    return format(count) + ' ' + (count === 1 ? one : many);
  }

  function sound(name, a, b) {
    var sounds = MusicHub.sfx && MusicHub.sfx.pressing;
    if (sounds && sounds[name]) {
      sounds[name](a, b);
    }
  }

  function newSeed() {
    return Math.random().toString(36).slice(2, 10);
  }

  function normalAngle(angle) {
    var value = Math.round(Number(angle) * 10) / 10 % 360;
    return value < 0 ? value + 360 : value;
  }

  function emptyRecipe() {
    return { base: STANDARD, patterns: [], shards: [], effects: [], order: [] };
  }

  /**
   * The layers over the base, bottom first: [{ slot, entry }] - in the
   * recipe's `order`, any part over any other (vinyl.layerOrder).
   */
  function layerList(recipe) {
    return vinyl.layerOrder(recipe).map(function (at) {
      return { slot: at.slot, entry: recipe[at.slot][at.index] };
    });
  }

  /** `recipe`'s lists and `order` rebuilt from `list` ([{ slot, entry }], bottom first). */
  function setLayers(recipe, list) {
    recipe.patterns = [];
    recipe.shards = [];
    recipe.effects = [];
    recipe.order = [];
    list.forEach(function (layer) {
      recipe[layer.slot].push(layer.entry);
      recipe.order.push(layer.slot);
    });
  }

  /**
   * The top layer selected (on opening the page): the last one placed
   * over the base, else the base itself unless it's Standard Black.
   */
  function selectTop() {
    var list = layerList(draft.recipe);
    if (list.length) {
      selected = locate(list[list.length - 1].entry);
    } else {
      selected = draft.recipe.base !== STANDARD ? { slot: 'base', index: 0 } : null;
    }
  }

  /** Where `entry` sits in the draft now, as { slot, index } - or null. */
  function locate(entry) {
    var found = null;
    ['patterns', 'shards', 'effects'].some(function (slot) {
      var index = draft.recipe[slot].indexOf(entry);
      if (index !== -1) {
        found = { slot: slot, index: index };
      }
      return !!found;
    });
    return found;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /** Whether the mold holds nothing from the shelf (Standard Black alone). */
  function isEmpty(recipe) {
    return recipe.base === STANDARD && !recipe.patterns.length && !recipe.shards.length && !recipe.effects.length;
  }

  /**
   * How many copies of each item `recipe` uses, by id (Standard Black not
   * counted). `newOnly`: only the parts added to a pressed record - not
   * its locked ones, nor its base.
   */
  function inUse(recipe, newOnly) {
    var use = {};
    function count(id) {
      use[id] = (use[id] || 0) + 1;
    }
    if (recipe.base && recipe.base !== STANDARD && !newOnly) {
      count(recipe.base);
    }
    ['patterns', 'shards', 'effects'].forEach(function (slot) {
      recipe[slot].forEach(function (entry) {
        if (!(newOnly && entry.locked)) {
          count(entry.part);
        }
      });
    });
    return use;
  }

  /** The shelf's copies the mold holds: all of the draft's, or the parts added to a pressed record. */
  function moldUse() {
    return inUse(draft.recipe, !!editing);
  }

  /** The copies the stored new-vinyl draft holds (it keeps them while a pressed record is loaded). */
  function homeUse(pressing) {
    return inUse(cleanDraft(pressing.draft, pressing.parts).recipe);
  }

  /**
   * Every copy in use, by id: the mold's - and, while a pressed record is
   * loaded, the stored new-vinyl draft's too.
   */
  function used(pressing) {
    var use = moldUse();
    if (editing) {
      var home = homeUse(pressing || wallet.pressing());
      Object.keys(home).forEach(function (id) {
        use[id] = (use[id] || 0) + home[id];
      });
    }
    return use;
  }

  /** Whether the mold holds a part added to the loaded pressed record. */
  function hasNewParts() {
    return Object.keys(moldUse()).length > 0;
  }

  /** A part of a pressed record (and its base): can't be removed, turned or moved. */
  function isLocked(slot, entry) {
    return slot === 'base' ? !!editing : !!(entry && entry.locked);
  }

  /** Whether the part at `slot` can be turned: any but the base, unless it's locked. */
  function canTurn(slot, entry) {
    return turnable(slot) && !isLocked(slot, entry);
  }

  /** `recipe` as it's stored: a copy without the in-memory `locked` marks. */
  function plainRecipe(recipe) {
    var copy = clone(recipe);
    ['patterns', 'shards', 'effects'].forEach(function (slot) {
      copy[slot].forEach(function (entry) {
        delete entry.locked;
      });
    });
    return copy;
  }

  /** A pressed record's recipe for the mold: every entry of it locked. */
  function lockedRecipe(recipe) {
    var copy = emptyRecipe();
    copy.base = recipe.base || STANDARD;
    layerList(recipe).forEach(function (layer) {
      var entry = layer.entry;
      if (!entry || typeof entry.part !== 'string') {
        return;
      }
      copy[layer.slot].push({
        part: entry.part,
        seed: typeof entry.seed === 'string' && entry.seed ? entry.seed : entry.part,
        angle: normalAngle(Number(entry.angle) || 0),
        locked: true,
      });
      copy.order.push(layer.slot);
    });
    return copy;
  }

  function entryAt(slot, index) {
    if (slot === 'base') {
      return { part: draft.recipe.base };
    }
    return draft.recipe[slot] && draft.recipe[slot][index] ? draft.recipe[slot][index] : null;
  }

  function turnable(slot) {
    return slot === 'patterns' || slot === 'shards' || slot === 'effects';
  }

  function selectedEntry() {
    return selected ? entryAt(selected.slot, selected.index) : null;
  }

  /* ------------------------------------------------------------- draft */

  /**
   * A stored draft made safe: known parts of the right kind in each slot,
   * within the limits (MAX_PARTS layers over the base), the same effect only once, and
   * no more copies than `owned` holds (the rest dropped, from the top down).
   */
  function cleanDraft(stored, owned) {
    var recipe = emptyRecipe();
    var source = stored && stored.recipe && typeof stored.recipe === 'object' ? stored.recipe : {};
    var use = {};
    function take(id) {
      if ((use[id] || 0) >= (owned[id] || 0)) {
        return false;
      }
      use[id] = (use[id] || 0) + 1;
      return true;
    }
    var base = parts.item(source.base);
    if (base && base.kind === 'base' && !base.standard && take(base.id)) {
      recipe.base = base.id;
    }
    // Bottom layer first, in the stored order.
    layerList(source).forEach(function (layer) {
      var slot = layer.slot;
      var entry = layer.entry;
      var item = entry && parts.item(entry.part);
      if (!item || item.kind !== KIND_OF[slot] || layerCount(recipe) >= MAX_PARTS) {
        return;
      }
      if (slot === 'effects' && recipe.effects.some(function (other) { return other.part === item.id; })) {
        return;
      }
      if (!take(item.id)) {
        return;
      }
      recipe[slot].push({
        part: item.id,
        seed: typeof entry.seed === 'string' && entry.seed ? entry.seed : newSeed(),
        angle: normalAngle(Number(entry.angle) || 0),
      });
      recipe.order.push(slot);
    });
    var name = stored && typeof stored.name === 'string' && stored.name.trim() ? stored.name.slice(0, NAME_MAX) : null;
    return { name: name, recipe: recipe };
  }

  /**
   * Stores the draft now - with `also(pressing)`, more to change in the
   * same `store` write (a tile's New label going).
   */
  function saveDraft(also) {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    // Every change to the mold passes here: a step for Undo.
    commit();
    // A pressed record in the mold is never stored as the draft: the
    // new-vinyl draft stays as it was (only `also` is written).
    if (editing && !also) {
      return;
    }
    var stored = isEmpty(draft.recipe) && !draft.name ? null : clone(draft);
    wallet.updatePressing(function (pressing) {
      if (!editing) {
        pressing.draft = stored;
      }
      if (also) {
        also(pressing);
      }
      return true;
    });
  }

  /**
   * Stores the draft after a short pause (typing, turning by keys) - one
   * Undo step for the lot. A pressed record in the mold isn't stored, but
   * its step is still taken then (saveDraft).
   */
  function saveSoon() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      saveDraft();
    }, SAVE_DELAY_MS);
    // A change on its way: nothing to redo any more, and it can be undone already.
    redoStack = [];
    renderHistory();
  }

  /* ----------------------------------------------------- undo / redo */

  /*
   * The record in the mold as it was before each change (and after each
   * one undone), to step back and forth through: { draft, hidden, key }
   * snapshots - `hidden` the seeds of the layers hidden then, `key` the
   * draft as JSON to tell a change. In memory only, for the record in the
   * mold: it starts over once that record is pressed, or another one is
   * loaded or taken off (resetHistory).
   */
  var HISTORY_MAX = 100;
  var undoStack = [];
  var redoStack = [];
  var current = null;

  function snapshot() {
    return {
      draft: clone(draft),
      hidden: hiddenLayers.map(function (entry) { return entry.seed; }),
      key: JSON.stringify(draft),
    };
  }

  /** The mold as it is now becomes the start: nothing to undo or redo. */
  function resetHistory() {
    undoStack = [];
    redoStack = [];
    current = snapshot();
    renderHistory();
  }

  /** The mold changed without being a step of its own (parts gone elsewhere): the step it's at follows. */
  function rebaseHistory() {
    current = snapshot();
  }

  /** A change to the mold since the last step: the state before it goes on the undo stack. */
  function commit() {
    if (!current) {
      return;
    }
    var key = JSON.stringify(draft);
    if (key === current.key) {
      return;
    }
    undoStack.push(current);
    if (undoStack.length > HISTORY_MAX) {
      undoStack.shift();
    }
    redoStack = [];
    current = snapshot();
    renderHistory();
  }

  function canStep() {
    return !pressBusy && !trading;
  }

  /** The Undo and Redo buttons: enabled when there's a step to take. */
  function renderHistory() {
    if (!els.undo) {
      return;
    }
    els.undo.disabled = !canStep() || !(undoStack.length || saveTimer);
    els.redo.disabled = !canStep() || !redoStack.length;
  }

  /**
   * Puts `step` in the mold - within what the shelf holds now (parts
   * traded away or pressed since stay out) - and selects what it brought
   * back or changed, else what was selected, if it's still there.
   */
  function restore(step) {
    var pressing = wallet.pressing();
    var before = {};
    layerList(draft.recipe).forEach(function (layer) {
      before[layer.entry.seed + '|' + layer.entry.part + '|' + layer.entry.angle] = true;
    });
    var baseBefore = draft.recipe.base;
    var selectedSeed = selectedEntry() && selected.slot !== 'base' ? selectedEntry().seed : null;
    var hiddenSeeds = hiddenLayers.map(function (entry) { return entry.seed; }).concat(step.hidden);
    if (editing) {
      draft = clone(step.draft);
      cleanEditing(pressing);
    } else {
      draft = cleanDraft(step.draft, pressing.parts);
    }
    var list = layerList(draft.recipe);
    hiddenLayers = list.map(function (layer) { return layer.entry; }).filter(function (entry) {
      return hiddenSeeds.indexOf(entry.seed) !== -1;
    });
    var changed = list.filter(function (layer) {
      return !before[layer.entry.seed + '|' + layer.entry.part + '|' + layer.entry.angle];
    }).pop();
    var kept = list.filter(function (layer) { return layer.entry.seed === selectedSeed; })[0];
    if (changed) {
      selected = locate(changed.entry);
    } else if (draft.recipe.base !== baseBefore && draft.recipe.base !== STANDARD) {
      selected = { slot: 'base', index: 0 };
    } else if (kept) {
      selected = locate(kept.entry);
    } else {
      selected = null;
    }
  }

  /** One step back (`back`) or forward through the mold's changes. */
  function stepHistory(back) {
    if (!canStep()) {
      return;
    }
    settlePress();
    finishNaming(true);
    // A turn by keys still waiting to be stored is a step of its own first.
    if (saveTimer) {
      saveDraft();
    }
    var from = back ? undoStack : redoStack;
    if (!from.length) {
      return;
    }
    var step = from.pop();
    (back ? redoStack : undoStack).push(current);
    restore(step);
    current = snapshot();
    saveDraft();
    if (trade && !trading) {
      fitTrade(wallet.pressing());
    }
    sound(back ? 'unclack' : 'clack');
    renderAll();
    renderHistory();
    status(back ? 'Undone' : 'Redone');
  }

  function undo() {
    stepHistory(true);
  }

  function redo() {
    stepHistory(false);
  }

  /** Ctrl+Z (⌘Z) undoes, Ctrl+Shift+Z or Ctrl+Y redoes - not while typing. */
  function onHistoryKey(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) {
      return;
    }
    var key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') {
      return;
    }
    var target = event.target;
    if (target.closest && target.closest('input, textarea, select, [contenteditable="true"], dialog')) {
      return;
    }
    if (document.querySelector('dialog[open]')) {
      return;
    }
    event.preventDefault();
    if (key === 'z' && !event.shiftKey) {
      undo();
    } else {
      redo();
    }
  }

  /* -------------------------------------------------------------- name */

  /** "Teal Translucent With Gold Marble & 4 Shards": the record's name from its parts. */
  function autoName(recipe) {
    if (isEmpty(recipe)) {
      return '';
    }
    var base = recipe.base === STANDARD ? 'Black' : parts.item(recipe.base).name;
    function names(slot) {
      var out = [];
      recipe[slot].forEach(function (entry) {
        var name = parts.item(entry.part).name;
        if (out.indexOf(name) === -1) {
          out.push(name);
        }
      });
      return out;
    }
    var shards = recipe.shards.length ? [plural(recipe.shards.length, 'Shard', 'Shards')] : [];
    var patterns = names('patterns');
    var effects = names('effects');
    function build(list) {
      if (!list.length) {
        return base;
      }
      var head = list.slice(0, -1);
      return base + ' With ' + (head.length ? head.join(', ') + ' & ' : '') + list[list.length - 1];
    }
    var name = build(patterns.concat(effects, shards));
    // Too long: the patterns, then the effects, counted rather than named.
    if (name.length > NAME_MAX && patterns.length > 1) {
      patterns = [plural(recipe.patterns.length, 'Pattern', 'Patterns')];
      name = build(patterns.concat(effects, shards));
    }
    if (name.length > NAME_MAX && effects.length) {
      effects = [plural(recipe.effects.length, 'Effect', 'Effects')];
      name = build(patterns.concat(effects, shards));
    }
    if (name.length > NAME_MAX) {
      // Still too long: every part counted together.
      var count = recipe.patterns.length + recipe.shards.length + recipe.effects.length;
      name = build([plural(count, 'Part', 'Parts')]);
    }
    if (name.length > NAME_MAX) {
      name = name.slice(0, NAME_MAX + 1).replace(/\s+\S*$/, '');
    }
    return name;
  }

  /** The name a record is pressed with when none was typed: the automatic one - or the loaded pressed record's own. */
  function currentAuto() {
    return editing ? editing.name : autoName(draft.recipe);
  }

  /* -------------------------------------------------------------- mold */

  /** The record in the mold, drawn afresh from the draft. */
  function isHidden(entry) {
    return hiddenLayers.indexOf(entry) !== -1;
  }

  /**
   * The record on the mold: the draft without its hidden layers - each
   * layer that's drawn still tagged with its place in the whole draft
   * (`data-layer`), so selecting and turning find it as before.
   */
  function moldRecord(recipe) {
    hiddenLayers = hiddenLayers.filter(function (entry) {
      return !!locate(entry);
    });
    if (!hiddenLayers.length) {
      return vinyl.renderCustom(recipe);
    }
    var shown = Object.assign({}, recipe);
    var keys = {};
    var count = { patterns: 0, shards: 0, effects: 0 };
    var visible = layerList(recipe).filter(function (layer) {
      return !isHidden(layer.entry);
    });
    visible.forEach(function (layer) {
      keys[layer.slot + ':' + count[layer.slot]] = layer.slot + ':' + recipe[layer.slot].indexOf(layer.entry);
      count[layer.slot] += 1;
    });
    setLayers(shown, visible);
    var record = vinyl.renderCustom(shown);
    Array.prototype.forEach.call(record.querySelectorAll('[data-layer]'), function (node) {
      node.dataset.layer = keys[node.dataset.layer];
    });
    return record;
  }

  /** Hides the layer at `slot` / `index` on the mold, or shows it again. */
  function toggleHidden(slot, index) {
    var entry = entryAt(slot, index);
    if (!entry || slot === 'base') {
      return;
    }
    var hide = !isHidden(entry);
    if (hide) {
      hiddenLayers.push(entry);
    } else {
      hiddenLayers.splice(hiddenLayers.indexOf(entry), 1);
    }
    sound(hide ? 'unclack' : 'clack');
    renderMold();
    var row = els.recipe.querySelector('[data-slot="' + slot + '"][data-index="' + index + '"]');
    if (row) {
      paintHidden(row, entry);
    }
    status(parts.item(entry.part).name + (hide ? ' hidden on the mold' : ' shown again'));
  }

  // The record coasting back upright after a stop: { disc, timer }, or null.
  var settling = null;

  /** The coast cut short: the record as it rests (upright), its turn back on its animation. */
  function endSettle() {
    if (!settling) {
      return;
    }
    window.clearTimeout(settling.timer);
    settling.disc.style.removeProperty('animation');
    settling.disc.style.removeProperty('transform');
    settling.disc.style.removeProperty('transition');
    settling = null;
    els.mold.classList.remove('mold--settling');
  }

  /**
   * A stop: the record turns on from where it is to its next full turn,
   * slowing down, so it rests upright as it was before it spun - its
   * animation then starts over from there, still.
   */
  function settleSpin() {
    var disc = els.moldRecord.querySelector('.vinyl__disc');
    var matrix = disc && window.getComputedStyle(disc).transform;
    var values = matrix && matrix !== 'none' ? matrix.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number) : null;
    if (!values) {
      return;
    }
    var at = Math.atan2(values[1], values[0]) * 180 / Math.PI;
    at = (at + 360) % 360;
    var left = 360 - at;
    // A quarter-turn or more takes its time; a nudge is quick.
    var seconds = Math.max(0.25, (left / 360) * 1.2);
    disc.style.animation = 'none';
    disc.style.transform = 'rotate(' + at.toFixed(2) + 'deg)';
    void disc.offsetWidth;
    disc.style.transition = 'transform ' + seconds.toFixed(2) + 's cubic-bezier(0.2, 0.6, 0.3, 1)';
    disc.style.transform = 'rotate(360deg)';
    els.mold.classList.add('mold--settling');
    settling = { disc: disc, timer: window.setTimeout(endSettle, seconds * 1000 + 50) };
  }

  /**
   * The record on the mold spinning or still (.mold--spinning in
   * style.css), and the button saying which (.mold__spin--on) - like the
   * wheel exclusives' preview, but a stop turns it back upright.
   */
  function toggleSpin() {
    spinning = !spinning;
    endSettle();
    if (!spinning) {
      settleSpin();
    }
    els.mold.classList.toggle('mold--spinning', spinning);
    els.spin.classList.toggle('mold__spin--on', spinning);
    var label = spinning ? 'Stop spinning' : 'Spin';
    els.spin.setAttribute('aria-label', label);
    els.spin.title = label;
  }

  function renderMold() {
    // A new record on the mold starts upright anyway.
    endSettle();
    var recipe = draft.recipe;
    var record = moldRecord(recipe);
    // Standing still - only what a part's own drawing animates (lava, smoke) moves.
    vinyl.setPlaying(record, !reducedMotion());
    els.moldRecord.replaceChildren(record);
    var empty = !editing && isEmpty(recipe);
    els.mold.classList.toggle('mold--empty', empty);
    els.mold.classList.toggle('mold--editing', !!editing);
    // Remix only rolls what isn't pressed yet; Clear only takes that off.
    els.remix.disabled = pressBusy || !['patterns', 'shards', 'effects'].some(function (slot) {
      return recipe[slot].some(function (entry) {
        return !entry.locked;
      });
    });
    // On a pressed record the trash bin takes it off the mold.
    els.clear.disabled = pressBusy || (!editing && empty);
    var clearLabel = editing ? 'Take off the mold' : 'Clear';
    els.clear.setAttribute('aria-label', clearLabel);
    els.clear.title = clearLabel;
    renderSelection();
    renderHeading();
    renderHistory();
  }

  /**
   * The mold's heading: the record's name - the new vinyl's own, else "New
   * vinyl"; a loaded pressed record's; the one in the press while it's on
   * the mold. A click on it renames it (startNaming).
   */
  function renderHeading() {
    var name = pressed ? pressed.name : editing ? editing.name : draft.name;
    els.moldNameText.textContent = name || 'New vinyl';
    els.moldName.classList.toggle('mold__name--unnamed', !name);
    els.moldName.setAttribute('aria-label', name ? 'Rename ' + name : 'Name your vinyl');
  }

  /* ------------------------------------------------------------ naming */

  /**
   * Naming: the heading turns into a field in its place, the name selected
   * (empty for an unnamed new vinyl, its automatic name as the hint).
   * Enter or leaving it keeps what's typed, Escape leaves it as it was.
   */
  function startNaming() {
    if (naming || pressBusy) {
      return;
    }
    settlePress();
    naming = true;
    var name = editing ? editing.name : draft.name;
    els.moldNameField.value = name || '';
    els.moldNameField.placeholder = editing ? editing.name : autoName(draft.recipe) || 'Name your vinyl';
    els.moldTitle.hidden = true;
    els.moldNameField.hidden = false;
    els.moldNameField.focus();
    els.moldNameField.select();
  }

  /**
   * The field back into the heading - with `save`, the typed name kept: the
   * new vinyl's in its draft (empty: unnamed again, "New vinyl"), a loaded
   * pressed record renamed in Your pressings straight away (empty: no
   * change). Options: `focus` (the heading again), `noSave` (the draft
   * stored by the caller).
   */
  function finishNaming(save, options) {
    if (!naming) {
      return;
    }
    naming = false;
    var value = els.moldNameField.value.trim().slice(0, NAME_MAX);
    els.moldNameField.hidden = true;
    els.moldTitle.hidden = false;
    if (save) {
      if (editing) {
        if (value && value !== editing.name) {
          renamePressing(editing.id, value);
        }
      } else if ((value || null) !== draft.name) {
        draft.name = value || null;
        if (!(options && options.noSave)) {
          saveDraft();
        }
        status(value ? 'Named ' + value : 'Name cleared');
      }
    }
    renderHeading();
    if (options && options.focus) {
      els.moldName.focus();
    }
  }

  /** Renames the pressed record `id` in Your pressings. */
  function renamePressing(id, name) {
    var done = wallet.updatePressing(function (pressing) {
      var record = findPressing(id, pressing);
      if (!record) {
        return false;
      }
      record.name = name;
      return true;
    });
    if (done) {
      if (editing && editing.id === id) {
        editing.name = name;
      }
      status('Renamed to ' + name);
    }
    renderPressings();
  }

  /** The layer of the part at `slot` / `index` in the mold's record (any but the base). */
  function layerOf(slot, index) {
    if (!turnable(slot)) {
      return null;
    }
    return els.moldRecord.querySelector('.vinyl__disc > [data-layer="' + slot + ':' + index + '"]');
  }

  function svg(tag, attributes) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attributes || {}).forEach(function (name) {
      node.setAttribute(name, attributes[name]);
    });
    return node;
  }

  /**
   * The selected part outlined on the mold: a shard's own outline, the
   * whole record's edge for anything else (turning with the part).
   */
  function renderSelection() {
    var overlay = els.overlay;
    overlay.replaceChildren();
    // An empty mold (only Standard Black) has no recipe card to select, and
    // its own dashed ring already outlines it - Standard Black placed again,
    // or the last part taken off with the base selected, selects nothing.
    if (selected && !editing && isEmpty(draft.recipe)) {
      selected = null;
    }
    var entry = selectedEntry();
    var turns = !!(entry && canTurn(selected.slot, entry));
    var pull = pullable();
    els.mold.classList.toggle('mold--turnable', turns);
    els.mold.classList.toggle('mold--pullable', !!pull);
    // On a touch screen, dragging round the mold turns the selected part
    // (or pulls it off) - the top layer selected by itself included - rather
    // than scrolling the page; with nothing to grab, the finger scrolls.
    els.mold.classList.toggle('mold--grip', !!(pull && pull.id));
    if (!entry) {
      return;
    }
    var angle = entry.angle || 0;
    var group = svg('g', { class: 'mold__selection', transform: 'rotate(' + angle + ' 50 50)' });
    var seam = selected.slot === 'shards' && layerOf('shards', selected.index);
    var outline = seam && seam.querySelector('.vinyl__seam polygon');
    if (outline) {
      // A shard's shape runs past the rim (the record's round edge cuts
      // it), so its outline is what's left on the record: its own lines
      // cut off at the rim, and the rim between them - the shape clipped
      // to the disc, and the rim clipped to the shape.
      var points = outline.getAttribute('points');
      var defs = svg('defs', {});
      var disc = svg('clipPath', { id: 'mold-clip-disc' });
      disc.appendChild(svg('circle', { cx: 50, cy: 50, r: RIM }));
      var shape = svg('clipPath', { id: 'mold-clip-shard' });
      shape.appendChild(svg('polygon', { points: points }));
      defs.appendChild(disc);
      defs.appendChild(shape);
      group.appendChild(defs);
      group.appendChild(svg('polygon', {
        class: 'mold__outline', points: points, 'clip-path': 'url(#mold-clip-disc)', 'vector-effect': 'non-scaling-stroke',
      }));
      group.appendChild(svg('circle', {
        class: 'mold__outline', cx: 50, cy: 50, r: RIM, 'clip-path': 'url(#mold-clip-shard)', 'vector-effect': 'non-scaling-stroke',
      }));
    } else {
      group.appendChild(svg('circle', { class: 'mold__outline', cx: 50, cy: 50, r: RIM, 'vector-effect': 'non-scaling-stroke' }));
    }
    overlay.appendChild(group);
  }

  /** Shows the selected part at `angle` without redrawing the record (while it turns). */
  function showAngle(angle) {
    var layer = layerOf(selected.slot, selected.index);
    if (layer) {
      layer.style.transform = 'rotate(' + angle.toFixed(1) + 'deg)';
    }
    var group = els.overlay.querySelector('.mold__selection');
    if (group) {
      group.setAttribute('transform', 'rotate(' + angle + ' 50 50)');
    }
  }

  function select(slot, index, options) {
    selected = slot ? { slot: slot, index: index } : null;
    renderSelection();
    markSelected();
    if (selected && options && options.focusRow) {
      var row = els.recipe.querySelector('[data-slot="' + slot + '"][data-index="' + index + '"] .recipe-row__select');
      if (row) {
        row.focus();
      }
    }
  }

  var messageTimer = 0;

  /**
   * A drop refused: the mold (or `node`) shakes and two buzzes - nothing
   * shown, why only read out to screen readers.
   */
  function refuse(text, node) {
    sound('refused');
    status(text);
    var target = node || els.mold;
    if (!reducedMotion()) {
      target.classList.remove('is-shaking');
      // Restarted even when it's still shaking from the last one.
      void target.offsetWidth;
      target.classList.add('is-shaking');
      window.clearTimeout(messageTimer);
      messageTimer = window.setTimeout(function () {
        target.classList.remove('is-shaking');
      }, 450);
    }
  }

  function status(text) {
    els.status.textContent = '';
    window.setTimeout(function () {
      els.status.textContent = text;
    }, 40);
  }

  /** What's left of `id` on the shelf, with the draft's copies taken out. */
  function leftOf(id, pressing, use) {
    return id === STANDARD ? Infinity : (pressing.parts[id] || 0) - (use[id] || 0);
  }

  /**
   * Puts one copy of `id` in the mold, by the slot rules: a base replaces
   * the one there (back to the shelf) and never counts; MAX_PARTS layers
   * over it, of any kinds, refused past that (a buzz and a shake, no text); the same effect only once. Its
   * seed is rolled now; it goes on top of every layer and is selected.
   */
  function add(id, tile) {
    var item = parts.item(id);
    if (!item || trading || pressBusy) {
      return;
    }
    settlePress();
    var pressing = wallet.pressing();
    var recipe = draft.recipe;
    var slot = SLOT_OF[item.kind];
    if (slot === 'base' && editing) {
      refuse('A pressed record keeps its base', tile);
      return;
    }
    // Nothing left (its tile isn't clickable then): nothing happens.
    if (leftOf(id, pressing, used(pressing)) <= 0) {
      return;
    }
    // The base never counts: a new one only swaps the one there.
    if (slot !== 'base' && layerCount(recipe) >= MAX_PARTS) {
      refuse(MAX_PARTS + ' layers max');
      return;
    }
    if (slot === 'base') {
      recipe.base = id;
    } else {
      if (slot === 'effects' && recipe.effects.some(function (entry) { return entry.part === id; })) {
        refuse(item.name + ' is on already - the same effect can’t go on twice');
        return;
      }
      // On top of everything.
      recipe[slot].push({ part: id, seed: newSeed(), angle: 0 });
      recipe.order.push(slot);
    }
    selected = { slot: slot, index: slot === 'base' ? 0 : recipe[slot].length - 1 };
    // The tile's New label goes with its first copy placed, in the same write.
    if (!item.standard) {
      placed[id] = true;
      delete ack[id];
    }
    saveDraft(function (stored) {
      delete stored.fresh[id];
    });
    sound('clack');
    renderMold();
    renderRecipe();
    renderPress();
    renderShelf();
    status(item.name + ' added to the mold');
    if (!reducedMotion()) {
      els.mold.classList.remove('is-seating');
      void els.mold.offsetWidth;
      els.mold.classList.add('is-seating');
    }
  }

  /**
   * What's selected once the layer at `at` in `list` (bottom first; -1 the
   * base) comes off: the nearest one under it that can come off too, else
   * the base (not Standard Black), else the nearest over it - an entry,
   * 'base' or null. So taking them off one after another empties the mold.
   */
  function nextAfter(list, at) {
    function free(layer) {
      return !isLocked(layer.slot, layer.entry);
    }
    for (var down = at - 1; down >= 0; down -= 1) {
      if (free(list[down])) {
        return list[down].entry;
      }
    }
    if (at !== -1 && draft.recipe.base !== STANDARD && !isLocked('base')) {
      return 'base';
    }
    for (var up = at + 1; up < list.length; up += 1) {
      if (free(list[up])) {
        return list[up].entry;
      }
    }
    return null;
  }

  /** Sends the part at `slot` / `index` back to the shelf (a base: Standard Black again). */
  function removeAt(slot, index) {
    var entry = entryAt(slot, index);
    if (!entry || isLocked(slot, entry)) {
      return;
    }
    var name = parts.item(entry.part).name;
    var before = layerList(draft.recipe);
    var next = nextAfter(before, slot === 'base' ? -1 : before.findIndex(function (layer) {
      return layer.entry === entry;
    }));
    if (slot === 'base') {
      draft.recipe.base = STANDARD;
    } else {
      setLayers(draft.recipe, before.filter(function (layer) {
        return layer.entry !== entry;
      }));
    }
    // The next one down is picked, ready to go the same way.
    selected = next === 'base' ? { slot: 'base', index: 0 } : next ? locate(next) : null;
    saveDraft();
    sound('unclack');
    renderAll();
    status(name + ' back on the shelf');
  }

  /**
   * The layers put in `list`'s order ([{ slot, entry }], bottom first) -
   * after a drag on `entry`'s handle, or an arrow key on it. Any part can
   * lie over any other; only the base stays at the bottom.
   */
  function reorder(list, entry) {
    var before = layerList(draft.recipe);
    var same = list.length === before.length && list.every(function (layer, i) {
      return layer.entry === before[i].entry;
    });
    if (same) {
      renderRecipe();
      return;
    }
    var from = before.findIndex(function (layer) { return layer.entry === entry; });
    var to = list.findIndex(function (layer) { return layer.entry === entry; });
    setLayers(draft.recipe, list);
    selected = locate(entry);
    saveDraft();
    sound('clack');
    renderMold();
    renderRecipe();
    var at = selected && els.recipe.querySelector('[data-slot="' + selected.slot + '"][data-index="' + selected.index + '"]');
    var focus = at && at.querySelector('.recipe-row__select');
    if (focus) {
      focus.focus();
    }
    status(parts.item(entry.part).name + (to > from ? ' moved up' : ' moved down') + ', ' + ordinal(list.length - to) + ' layer from the top');
  }

  function ordinal(n) {
    return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][n - 1] || n + 'th';
  }

  /* ------------------------------------------- the recipe: dragging */

  // A recipe card held to drag it to another layer: { pointer, row, x, y,
  // grab, horizontal, touch, armed, started, hold }. A mouse drags it once
  // it moves DRAG_PX; a finger only after holding it HOLD_MS (moved before
  // that, it was a swipe and the page scrolls). Let go without a drag, it
  // was a click: the card is selected as usual.
  var sorting = null;

  function axis(rect, horizontal) {
    return horizontal ? { start: rect.left, size: rect.width } : { start: rect.top, size: rect.height };
  }

  /** The cards that can change places, top layer first: all but the base's. */
  function layerRows() {
    return Array.prototype.filter.call(els.recipe.children, function (row) {
      return row.dataset.slot !== 'base';
    });
  }

  function rowEntry(row) {
    return draft.recipe[row.dataset.slot][Number(row.dataset.index)];
  }

  function onCardDown(event) {
    var row = event.target.closest('.recipe-row--movable');
    // The ×, lock, eye and ⟲ / ⟳ stay buttons; the rest of the card drags.
    if (!row || event.target.closest('.recipe-row__action, .recipe-row__lock, .recipe-row__layer') || trading || sorting
      || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    var touch = event.pointerType === 'touch';
    sorting = {
      pointer: event.pointerId,
      row: row,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      horizontal: window.getComputedStyle(els.recipe).flexDirection === 'row',
      touch: touch,
      armed: !touch,
      started: false,
      hold: 0,
    };
    if (touch) {
      sorting.hold = window.setTimeout(function () {
        if (!sorting) {
          return;
        }
        sorting.armed = true;
        if (navigator.vibrate) {
          navigator.vibrate(12);
        }
        startSort();
      }, HOLD_MS);
    }
    window.addEventListener('pointermove', onCardMove);
    window.addEventListener('pointerup', onCardUp);
    window.addEventListener('pointercancel', onCardUp);
  }

  function startSort() {
    var row = sorting.row;
    var pos = sorting.horizontal ? sorting.lastX : sorting.lastY;
    sorting.started = true;
    sorting.grab = (sorting.horizontal ? sorting.x : sorting.y) - axis(row.getBoundingClientRect(), sorting.horizontal).start;
    row.classList.add('recipe-row--dragging');
    document.documentElement.classList.add('is-sorting-layers');
    followPointer(pos);
  }

  /** The held card under the pointer, changing places with a neighbour once it passes its middle. */
  function followPointer(pointer) {
    var row = sorting.row;
    var horizontal = sorting.horizontal;
    var pos = pointer - sorting.grab;
    var rows = layerRows();
    var at = rows.indexOf(row);
    var size = axis(row.getBoundingClientRect(), horizontal).size;
    var before = rows[at - 1];
    var after = rows[at + 1];
    if (before) {
      var b = axis(before.getBoundingClientRect(), horizontal);
      if (pos < b.start + b.size / 2) {
        els.recipe.insertBefore(row, before);
      }
    }
    if (after && row.nextElementSibling === after) {
      var a = axis(after.getBoundingClientRect(), horizontal);
      if (pos + size > a.start + a.size / 2) {
        els.recipe.insertBefore(row, after.nextElementSibling);
      }
    }
    // It follows the pointer from wherever it sits in the list now.
    row.style.translate = '0 0';
    var shift = Math.round(pos - axis(row.getBoundingClientRect(), horizontal).start);
    row.style.translate = horizontal ? shift + 'px 0' : '0 ' + shift + 'px';
  }

  function onCardMove(event) {
    if (!sorting || event.pointerId !== sorting.pointer) {
      return;
    }
    sorting.lastX = event.clientX;
    sorting.lastY = event.clientY;
    var moved = Math.hypot(event.clientX - sorting.x, event.clientY - sorting.y);
    if (!sorting.armed) {
      if (moved > TOUCH_SLOP_PX) {
        endSort();
      }
      return;
    }
    if (!sorting.started) {
      if (moved < DRAG_PX) {
        return;
      }
      startSort();
    }
    event.preventDefault();
    followPointer(sorting.horizontal ? event.clientX : event.clientY);
  }

  function onCardUp(event) {
    if (!sorting || event.pointerId !== sorting.pointer) {
      return;
    }
    var done = sorting;
    endSort();
    if (!done.started) {
      return;
    }
    // The click that follows the drag doesn't select the card.
    swallowRecipeClick = true;
    window.setTimeout(function () {
      swallowRecipeClick = false;
    }, 0);
    if (event.type === 'pointercancel' || !done.row.isConnected) {
      renderRecipe();
      return;
    }
    // The cards show the top layer first; the layers go bottom first.
    var list = layerRows().map(function (row) {
      return { slot: row.dataset.slot, entry: rowEntry(row) };
    }).reverse();
    reorder(list, rowEntry(done.row));
  }

  function endSort() {
    if (!sorting) {
      return;
    }
    window.clearTimeout(sorting.hold);
    window.removeEventListener('pointermove', onCardMove);
    window.removeEventListener('pointerup', onCardUp);
    window.removeEventListener('pointercancel', onCardUp);
    sorting.row.classList.remove('recipe-row--dragging');
    document.documentElement.classList.remove('is-sorting-layers');
    sorting = null;
  }

  var swallowRecipeClick = false;

  /** Alt + an arrow key on a card: ← / ↑ a layer up, → / ↓ a layer down. */
  function onMoveKey(event) {
    var row = event.target.closest('.recipe-row--movable');
    var by = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[event.key];
    if (!row || !by || !event.altKey || trading) {
      return false;
    }
    event.preventDefault();
    var entry = rowEntry(row);
    var list = layerList(draft.recipe);
    var from = list.findIndex(function (layer) { return layer.entry === entry; });
    var to = from + by;
    if (from !== -1 && to >= 0 && to < list.length) {
      var moved = list.splice(from, 1)[0];
      list.splice(to, 0, moved);
      reorder(list, entry);
    }
    return true;
  }

  /** Ticks for every multiple of STEP passed between two angles. */
  function ticksBetween(from, to) {
    var a = Math.floor(from / STEP);
    var b = Math.floor(to / STEP);
    return Math.min(4, Math.abs(b - a));
  }

  /** Turns the selected part (a pattern or shard) by `by` degrees, clockwise. */
  function turnSelected(by, options) {
    var entry = selectedEntry();
    if (!entry || !canTurn(selected.slot, entry)) {
      return;
    }
    var raw = (entry.angle || 0) + by;
    if (ticksBetween(entry.angle || 0, raw)) {
      sound('tick');
    }
    entry.angle = normalAngle(raw);
    showAngle(entry.angle);
    updateRow(selected.slot, selected.index);
    if (options && options.now) {
      saveDraft();
    } else {
      saveSoon();
    }
  }

  /** Remix: every pattern's, shard's and effect's seed rolled again (a pressed record's own stay). */
  function remix() {
    ['patterns', 'shards', 'effects'].forEach(function (slot) {
      draft.recipe[slot].forEach(function (entry) {
        if (!entry.locked) {
          entry.seed = newSeed();
        }
      });
    });
    saveDraft();
    sound('dice');
    renderMold();
    renderRecipe();
    status('Remixed');
  }

  /**
   * A card's own remix: only that pattern's, shard's or effect's seed
   * rolled again - the row updated in place, so its button keeps focus.
   */
  function remixAt(slot, index) {
    var entry = entryAt(slot, index);
    if (!entry || !turnable(slot) || isLocked(slot, entry)) {
      return;
    }
    entry.seed = newSeed();
    saveDraft();
    sound('dice');
    renderMold();
    updateRow(slot, index);
    status(parts.item(entry.part).name + ' remixed');
  }

  /**
   * Clear: everything back to the shelf, the name back to the automatic
   * one - or a pressed record taken off the mold (the parts added to it
   * back on the shelf), the new vinyl back in it.
   */
  function clearMold() {
    if (editing) {
      var id = editing.id;
      var ghost = moldGhost();
      sound('unclack');
      exitEditing();
      flyHome(ghost, recordHome(id));
      return;
    }
    draft = { name: null, recipe: emptyRecipe() };
    selected = null;
    saveDraft();
    sound('unclack');
    renderAll();
    status('Everything is back on the shelf');
  }

  /* ----------------------------------------------- the mold: pointer */

  function moldCircle() {
    var rect = els.moldRecord.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, r: rect.width / 2 };
  }

  function overMold(x, y) {
    var circle = moldCircle();
    var dx = x - circle.x;
    var dy = y - circle.y;
    return Math.sqrt(dx * dx + dy * dy) <= circle.r * 1.04;
  }

  /** The pointer's angle round the mold's middle, clockwise from the top. */
  function angleAt(x, y) {
    var circle = moldCircle();
    return Math.atan2(x - circle.x, circle.y - y) * 180 / Math.PI;
  }

  // Where the mold was last tapped: tapping the same spot again goes a layer deeper.
  var lastTap = null;

  /**
   * A tap on the mold selects what's there: the shards under it, top one
   * first, then the layers covering the whole record, top down, then the
   * base - the first of them, or, tapping the same spot again, the next
   * one down (past the last: nothing).
   */
  function selectAt(x, y) {
    if (!overMold(x, y)) {
      return;
    }
    var keys = [];
    document.elementsFromPoint(x, y).forEach(function (hit) {
      var layer = hit.closest && hit.closest('.vinyl__shard[data-layer]');
      if (layer && els.moldRecord.contains(layer) && keys.indexOf(layer.dataset.layer) === -1) {
        keys.push(layer.dataset.layer);
      }
    });
    vinyl.layerOrder(draft.recipe).reverse().forEach(function (at) {
      if (at.slot !== 'shards') {
        keys.push(at.slot + ':' + at.index);
      }
    });
    if (draft.recipe.base !== STANDARD) {
      keys.push('base:0');
    }
    var again = lastTap && Math.abs(lastTap.x - x) < 12 && Math.abs(lastTap.y - y) < 12;
    lastTap = { x: x, y: y };
    var at = again && selected ? keys.indexOf(selected.slot + ':' + selected.index) : -1;
    var next = keys[at + 1];
    if (!next) {
      select(null);
      return;
    }
    var split = next.indexOf(':');
    select(next.slice(0, split), Number(next.slice(split + 1)));
  }

  /*
   * Dragging off the mold: the selected part, if it can go back to the
   * shelf, or - on a pressed record with no such part selected - the whole
   * record. Past the rim it leaves the mold as a ghost under the pointer
   * (faded where it was); let go there and it's gone - the part back on
   * the shelf, the pressed record off the mold. Back over the mold, it
   * turns again.
   */
  // How far from the middle, in the mold's radius, a drag takes it off.
  var PULL_OUT = 1.1;

  /** What a drag off the mold takes: { slot, index, id } (a part), { whole: true } or null. */
  function pullable() {
    if (pressBusy || trading) {
      return null;
    }
    var entry = selectedEntry();
    if (entry && entry.part !== STANDARD && !isLocked(selected.slot, entry)) {
      return { slot: selected.slot, index: selected.index, id: entry.part };
    }
    return editing ? { whole: true } : null;
  }

  function outsideMold(x, y) {
    var circle = moldCircle();
    return Math.hypot(x - circle.x, y - circle.y) > circle.r * PULL_OUT;
  }

  /** What's being pulled, on the mold: the part's layer, or the whole record. */
  function pulledNode(pull) {
    return pull.whole ? els.moldRecord : pull.slot === 'base' ? null : layerOf(pull.slot, pull.index);
  }

  function showPull(x, y) {
    if (!turn.ghost) {
      var pull = turn.pull;
      var ghost = el('div', 'part-ghost' + (pull.id && parts.isShard(pull.id) ? ' part-ghost--shard' : '')
        + (pull.whole ? ' part-ghost--record' : ''));
      ghost.setAttribute('aria-hidden', 'true');
      var record = pull.whole ? vinyl.renderCustom(draft.recipe) : vinyl.renderPart(pull.id);
      vinyl.setPlaying(record, false);
      ghost.appendChild(record);
      document.body.appendChild(ghost);
      turn.ghost = ghost;
      var node = pulledNode(pull);
      if (node) {
        node.classList.add('is-pulled');
      }
      els.overlay.classList.add('is-pulled');
      els.mold.classList.add('is-pulling');
      document.documentElement.classList.add('is-dragging-part');
    }
    turn.ghost.style.transform = 'translate(' + x + 'px, ' + y + 'px) translate(-50%, -50%)';
  }

  /**
   * The mold as it was, the ghost gone - or, `dropped` off the mold,
   * returned to fly home (null with reduced motion: gone at once).
   */
  function hidePull(done, dropped) {
    var ghost = done.ghost;
    done.ghost = null;
    if (!ghost) {
      return null;
    }
    var node = pulledNode(done.pull);
    if (node) {
      node.classList.remove('is-pulled');
    }
    els.overlay.classList.remove('is-pulled');
    els.mold.classList.remove('is-pulling');
    document.documentElement.classList.remove('is-dragging-part');
    if (dropped && !reducedMotion()) {
      return ghost;
    }
    ghost.remove();
    return null;
  }

  /* Flying home: what left the mold lands where it went - a part on its
     shelf tile, a pressed record on its Your pressings card - or, when
     that isn't in view, on the tab it's under. */

  /** Whether `node` shows on the screen (and inside `within`, a scroll box). */
  function inView(node, within) {
    if (!node || !node.isConnected) {
      return false;
    }
    var box = node.getBoundingClientRect();
    if (!box.width || box.bottom < 0 || box.top > window.innerHeight) {
      return false;
    }
    if (within) {
      var area = within.getBoundingClientRect();
      var middle = box.top + box.height / 2;
      return middle >= area.top && middle <= area.bottom;
    }
    return true;
  }

  /** A pop on `node`, restarted if it's still popping. */
  function pop(node, name) {
    if (!node || reducedMotion()) {
      return;
    }
    node.classList.remove(name);
    void node.offsetWidth;
    node.classList.add(name);
  }

  /** Where the part `id` lands: { node, land }. */
  function partHome(id) {
    var tile = tiles[id] && tiles[id].node;
    if (panel === 'shelf' && !trade && inView(tile, els.grid)) {
      return { node: tile.querySelector('.part-tile__preview'), land: function () { pop(tile, 'part-tile--arrived'); } };
    }
    var item = parts.item(id);
    var tab = item && els.shelfTabs.querySelector('[data-kind="' + item.kind + '"]');
    if (panel === 'shelf' && !trade && inView(tab)) {
      return { node: tab, land: function () { pop(tab, 'panel-tabs__tab--pop'); } };
    }
    return { node: els.tabShelf, land: function () { pop(els.tabShelf, 'panel-tabs__tab--pop'); } };
  }

  /** Where the pressed record `id` lands: { node, land }. */
  function recordHome(id) {
    var card = cards[id] && cards[id].node;
    if (panel === 'pressings' && inView(card, els.panelPressings)) {
      return {
        node: card.querySelector('.pressing-card__record'),
        land: function () { pop(card, 'pressing-card--highlight'); },
      };
    }
    return { node: els.tabPressings, land: popTab };
  }

  /**
   * `ghost` (a fixed .part-ghost) flies on a short arc from where it is to
   * `home.node`, shrinking to its size, and lands with a click.
   */
  function flyHome(ghost, home) {
    if (!ghost) {
      return;
    }
    if (!home || !home.node) {
      ghost.remove();
      return;
    }
    var from = ghost.getBoundingClientRect();
    var start = centreOf(from);
    var size = Math.max(1, from.width);
    var duration = 520;
    var spin = ghost.classList.contains('part-ghost--record') ? 360 : 0;
    var begun = null;
    function frame(now) {
      begun = begun === null ? now : begun;
      var t = Math.min(1, (now - begun) / duration);
      var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(2 - 2 * t, 2) / 2;
      // The target followed as it moves (the page scrolling, a tab popping).
      var box = home.node.getBoundingClientRect();
      var goal = centreOf(box);
      var lift = { x: (start.x + goal.x) / 2, y: Math.min(start.y, goal.y) - 70 };
      var x = (1 - e) * (1 - e) * start.x + 2 * (1 - e) * e * lift.x + e * e * goal.x;
      var y = (1 - e) * (1 - e) * start.y + 2 * (1 - e) * e * lift.y + e * e * goal.y;
      var end = Math.max(0.15, Math.min(1.2, Math.min(box.width, box.height) / size));
      var scale = 1 + (end - 1) * e;
      ghost.style.transform = 'translate(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px) translate(-50%, -50%) '
        + 'scale(' + scale.toFixed(3) + ') rotate(' + (spin * e).toFixed(0) + 'deg)';
      ghost.style.opacity = t > 0.9 ? String(Math.max(0, (1 - t) / 0.1)) : '1';
      if (t < 1) {
        window.requestAnimationFrame(frame);
        return;
      }
      ghost.remove();
      sound('land');
      if (home.land) {
        home.land();
      }
    }
    window.requestAnimationFrame(frame);
  }

  /** A ghost of the whole record in the mold, lying where it is - to fly it home. */
  function moldGhost() {
    if (reducedMotion()) {
      return null;
    }
    var box = els.moldRecord.getBoundingClientRect();
    var ghost = el('div', 'part-ghost part-ghost--record');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = box.width + 'px';
    ghost.style.height = box.width + 'px';
    var record = vinyl.renderCustom(draft.recipe);
    vinyl.setPlaying(record, false);
    ghost.appendChild(record);
    document.body.appendChild(ghost);
    var middle = centreOf(box);
    ghost.style.transform = 'translate(' + middle.x + 'px, ' + middle.y + 'px) translate(-50%, -50%)';
    return ghost;
  }

  var turn = null;

  function onMoldDown(event) {
    if (event.button !== 0 || trading) {
      return;
    }
    var entry = selectedEntry();
    var pull = event.pointerType !== 'touch' || els.mold.classList.contains('mold--grip') ? pullable() : null;
    turn = {
      pull: pull,
      ghost: null,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      turning: false,
      can: !!(entry && canTurn(selected.slot, entry))
        && (event.pointerType !== 'touch' || els.mold.classList.contains('mold--grip')),
      from: entry && entry.angle ? entry.angle : 0,
      // Where it was before this drag (`from` moves when a pull comes back).
      start: entry && entry.angle ? entry.angle : 0,
      at: angleAt(event.clientX, event.clientY),
      angle: entry && entry.angle ? entry.angle : 0,
    };
    if ((turn.can || turn.pull) && overMold(event.clientX, event.clientY)) {
      els.mold.setPointerCapture(event.pointerId);
    } else {
      turn.pull = null;
    }
  }

  function onMoldMove(event) {
    if (!turn || event.pointerId !== turn.pointer) {
      return;
    }
    if (turn.pull && outsideMold(event.clientX, event.clientY)) {
      showPull(event.clientX, event.clientY);
      return;
    }
    if (turn.ghost) {
      // Back over the mold: it turns again from here.
      hidePull(turn, false);
      turn.at = angleAt(event.clientX, event.clientY);
      turn.from = turn.angle;
    }
    if (!turn.turning) {
      if (!turn.can || Math.hypot(event.clientX - turn.x, event.clientY - turn.y) < 4) {
        return;
      }
      turn.turning = true;
      els.mold.classList.add('is-turning');
    }
    var delta = angleAt(event.clientX, event.clientY) - turn.at;
    var raw = turn.from + delta;
    var angle = normalAngle(event.shiftKey ? raw : Math.round(raw / SNAP) * SNAP);
    if (angle === turn.angle) {
      return;
    }
    // A tick for each 15° passed, the short way round.
    var step = ((angle - turn.angle + 540) % 360) - 180;
    if (ticksBetween(turn.angle, turn.angle + step)) {
      sound('tick');
    }
    turn.angle = angle;
    showAngle(angle);
  }

  function onMoldUp(event) {
    if (!turn || event.pointerId !== turn.pointer) {
      return;
    }
    var done = turn;
    turn = null;
    els.mold.classList.remove('is-turning');
    if (done.ghost) {
      var off = event.type === 'pointerup';
      var ghost = hidePull(done, off);
      swallowMoldClick();
      if (!off) {
        if (done.turning) {
          showAngle(done.start);
        }
      } else if (done.pull.whole) {
        var id = editing.id;
        sound('unclack');
        exitEditing();
        flyHome(ghost, recordHome(id));
      } else {
        removeAt(done.pull.slot, done.pull.index);
        flyHome(ghost, partHome(done.pull.id));
      }
      return;
    }
    if (done.turning) {
      var entry = selectedEntry();
      if (entry) {
        entry.angle = done.angle;
        saveDraft();
        updateRow(selected.slot, selected.index);
      }
      return;
    }
    if (event.type === 'pointerup') {
      selectAt(event.clientX, event.clientY);
      // On phones the recipe opens with it, for the ⟲ / ⟳ in its row.
      if (selected && PHONE.matches) {
        openRecipe(true);
      }
    }
  }

  function onMoldCancel(event) {
    if (!turn || event.pointerId !== turn.pointer) {
      return;
    }
    var done = turn;
    turn = null;
    els.mold.classList.remove('is-turning');
    hidePull(done, false);
    if (done.turning) {
      showAngle(done.start);
    }
  }

  /** A pull ending outside the mold mustn't count as a click on what's under it. */
  function swallowMoldClick() {
    var swallow = function (event) {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener('click', swallow, true);
    window.setTimeout(function () {
      window.removeEventListener('click', swallow, true);
    }, 0);
  }

  /** Arrow keys turn the selected part; Escape lets go of it. */
  function onTurnKey(event) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      var entry = selectedEntry();
      if (!entry || !canTurn(selected.slot, entry)) {
        return;
      }
      event.preventDefault();
      var by = event.shiftKey ? STEP : KEY_STEP;
      turnSelected(event.key === 'ArrowLeft' ? -by : by);
    } else if (event.key === 'Escape' && selected && !trade) {
      select(null);
    }
  }

  /* ------------------------------------------------------------ recipe */

  function slotLabel(slot) {
    return { base: 'Base', patterns: 'Pattern', shards: 'Shard', effects: 'Effect' }[slot];
  }

  function iconButton(label, path, extra) {
    var button = el('button', 'icon-button recipe-row__action');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
      + 'stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
    Object.keys(extra || {}).forEach(function (name) {
      button.setAttribute(name, extra[name]);
    });
    return button;
  }

  var ICONS = {
    left: '<path d="M3 12a9 9 0 1 0 3-6.7" /><polyline points="3 3 3 8 8 8" />',
    right: '<path d="M21 12a9 9 0 1 1-3-6.7" /><polyline points="21 3 21 8 16 8" />',
    remove: '<line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />',
    // The dice, as on the mold's Remix button.
    remix: '<rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1.2" fill="currentColor" />'
      + '<circle cx="16" cy="8" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" />'
      + '<circle cx="8" cy="16" r="1.2" fill="currentColor" /><circle cx="16" cy="16" r="1.2" fill="currentColor" />',
  };

  function rowPreview(slot, entry) {
    var holder = el('span', 'recipe-row__preview');
    holder.setAttribute('aria-hidden', 'true');
    var record = vinyl.renderPart(entry.part, { seed: entry.seed, angle: entry.angle || 0 });
    vinyl.setPlaying(record, false);
    holder.appendChild(record);
    return holder;
  }

  function rowMeta(slot, entry) {
    return slotLabel(slot) + (turnable(slot) ? ' · ' + Math.round(entry.angle || 0) + '°' : '')
      + (isLocked(slot, entry) ? ' · Pressed' : editing ? ' · New' : '');
  }

  /** A row's eye shut (its layer hidden on the mold) or open, and the card dimmed with it. */
  function paintHidden(row, entry) {
    var hidden = isHidden(entry);
    var name = parts.item(entry.part).name;
    var badge = row.querySelector('.recipe-row__layer');
    row.classList.toggle('recipe-row--hidden', hidden);
    // A toggle: its name stays, pressed while hidden; the tooltip says what a click does.
    badge.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    badge.setAttribute('aria-label', 'Layer ' + badge.textContent + ', hide ' + name + ' on the mold');
    badge.title = (hidden ? 'Show ' : 'Hide ') + name + ' on the mold';
  }

  /**
   * One row of the recipe: its layer (1 the top one, none on the base),
   * preview, name, and what can be done with it.
   */
  function recipeRow(slot, index, layer) {
    var entry = entryAt(slot, index);
    var item = parts.item(entry.part);
    var row = el('li', 'recipe-row' + (item.group === 'shard' ? ' recipe-row--shard' : '')
      + (slot === 'base' ? ' recipe-row--base' : ''));
    row.dataset.slot = slot;
    row.dataset.index = String(index);
    // The base's corner stays empty (its badge kept, unseen, so a phone's
    // rows still line up). A layer's number turns into an eye under the
    // pointer: a click hides the layer on the mold for now, or shows it.
    var badge;
    if (slot === 'base') {
      badge = el('span', 'recipe-row__layer');
      badge.setAttribute('aria-hidden', 'true');
    } else {
      badge = el('button', 'recipe-row__layer');
      badge.type = 'button';
      badge.setAttribute('data-hide', '');
      badge.appendChild(el('span', 'recipe-row__number', String(layer)));
      badge.insertAdjacentHTML('beforeend', '<svg class="recipe-row__eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<g class="recipe-row__eye-open"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />'
        + '<circle cx="12" cy="12" r="3" /></g>'
        + '<g class="recipe-row__eye-shut"><path d="M2 10s3.6 6 10 6 10-6 10-6" />'
        + '<line x1="5" y1="13.5" x2="3.5" y2="16" /><line x1="12" y1="16" x2="12" y2="19" />'
        + '<line x1="19" y1="13.5" x2="20.5" y2="16" /></g></svg>');
    }
    row.appendChild(badge);
    var isSelected = !!(selected && selected.slot === slot && selected.index === index);
    row.classList.toggle('recipe-row--selected', isSelected);

    var pick = el('button', 'recipe-row__select');
    pick.type = 'button';
    pick.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    // The whole name on hover, where a narrow card cuts it short.
    pick.title = item.name;
    pick.appendChild(rowPreview(slot, entry));
    var text = el('span', 'recipe-row__text');
    text.appendChild(el('span', 'recipe-row__name', item.name));
    text.appendChild(el('span', 'recipe-row__meta', rowMeta(slot, entry)));
    pick.appendChild(text);
    pick.setAttribute('aria-label', item.name + ', ' + rowMeta(slot, entry).replace(/ ·/g, ','));
    row.appendChild(pick);
    if (slot !== 'base') {
      paintHidden(row, entry);
    }

    // Turn and move (on phones only shown in the selected row, on a line of
    // their own), then the ×.
    var tools = el('div', 'recipe-row__tools');
    var actions = el('div', 'recipe-row__actions');
    if (isLocked(slot, entry)) {
      // Pressed: a lock where the turn, move and remove buttons would be.
      var lock = el('span', 'recipe-row__lock');
      lock.setAttribute('role', 'img');
      lock.setAttribute('aria-label', 'Pressed, locked');
      lock.title = 'Pressed - it stays as it is';
      lock.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
        + 'stroke-linejoin="round" aria-hidden="true">' + ICONS.lock + '</svg>';
      actions.appendChild(lock);
      row.classList.add('recipe-row--locked');
      row.appendChild(actions);
      return row;
    }
    if (turnable(slot)) {
      // ⟲, its own remix, ⟳.
      tools.appendChild(iconButton('Turn ' + item.name + ' left', ICONS.left, { 'data-turn': '-1' }));
      tools.appendChild(iconButton('Remix ' + item.name, ICONS.remix, { 'data-remix': '' }));
      tools.appendChild(iconButton('Turn ' + item.name + ' right', ICONS.right, { 'data-turn': '1' }));
    }
    // The whole card drags to another layer - where there's another part
    // to change places with.
    if (slot !== 'base' && draft.recipe.order.length > 1) {
      row.classList.add('recipe-row--movable');
      pick.setAttribute('aria-describedby', 'recipe-move-help');
    }
    if (!item.standard) {
      actions.appendChild(iconButton('Send ' + item.name + ' back to the shelf', ICONS.remove, { 'data-remove': '' }));
    }
    if (tools.children.length) {
      row.appendChild(tools);
    }
    row.appendChild(actions);
    return row;
  }

  /**
   * The recipe: everything placed, top layer first, the base last - on
   * wide screens side by side, numbered. Its
   * title counts the layers over the base against MAX_PARTS.
   */
  function renderRecipe() {
    var recipe = draft.recipe;
    var rows = [];
    vinyl.layerOrder(recipe).reverse().forEach(function (at) {
      rows.push(recipeRow(at.slot, at.index, rows.length + 1));
    });
    var empty = !editing && isEmpty(recipe);
    if (!empty) {
      rows.push(recipeRow('base', 0));
    }
    els.recipe.replaceChildren.apply(els.recipe, rows);
    els.recipeEmpty.hidden = !empty;
    // Nothing in the mold: no recipe at all.
    els.recipeSection.hidden = empty;
    var count = layerCount(recipe);
    // A record pressed before the limit may hold more than MAX_PARTS.
    els.recipeTitle.textContent = empty ? 'Recipe'
      : 'Recipe · ' + (count > MAX_PARTS ? plural(count, 'layer', 'layers') : count + ' of ' + MAX_PARTS + ' layers');
    els.recipeToggleText.textContent = els.recipeTitle.textContent;
  }

  /* On phones the recipe is one line ("Recipe · 7 layers") that opens on a tap. */
  var PHONE = window.matchMedia ? window.matchMedia('(max-width: 900px)') : { matches: false };

  function openRecipe(open) {
    els.recipeSection.classList.toggle('recipe--open', open);
    els.recipeToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  /** The selected row marked (and only it), without rebuilding the list. */
  function markSelected() {
    Array.prototype.forEach.call(els.recipe.children, function (row) {
      var on = !!(selected && row.dataset.slot === selected.slot && Number(row.dataset.index) === selected.index);
      row.classList.toggle('recipe-row--selected', on);
      row.querySelector('.recipe-row__select').setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /** One row brought up to date after turning (its preview and angle), without rebuilding the rest. */
  function updateRow(slot, index) {
    var row = els.recipe.querySelector('[data-slot="' + slot + '"][data-index="' + index + '"]');
    var entry = entryAt(slot, index);
    if (!row || !entry) {
      return;
    }
    var preview = row.querySelector('.recipe-row__preview');
    preview.replaceWith(rowPreview(slot, entry));
    row.querySelector('.recipe-row__meta').textContent = rowMeta(slot, entry);
    var item = parts.item(entry.part);
    row.querySelector('.recipe-row__select').setAttribute('aria-label', item.name + ', ' + rowMeta(slot, entry).replace(/ ·/g, ','));
  }

  function onRecipeClick(event) {
    var row = event.target.closest('.recipe-row');
    if (!row || trading || swallowRecipeClick) {
      return;
    }
    var slot = row.dataset.slot;
    var index = Number(row.dataset.index);
    var button = event.target.closest('button');
    if (!button) {
      return;
    }
    if (button.hasAttribute('data-remove')) {
      removeAt(slot, index);
      return;
    }
    if (button.hasAttribute('data-hide')) {
      toggleHidden(slot, index);
      return;
    }
    if (button.hasAttribute('data-remix')) {
      remixAt(slot, index);
      return;
    }
    if (button.dataset.turn) {
      if (!selected || selected.slot !== slot || selected.index !== index) {
        select(slot, index);
      }
      turnSelected(Number(button.dataset.turn) * STEP, { now: true });
      return;
    }
    // The row itself: selects it, or lets go of it when it's selected.
    if (selected && selected.slot === slot && selected.index === index) {
      select(null);
    } else {
      select(slot, index);
    }
  }

  /* ------------------------------------------------------------- press */

  /**
   * Press vinyl: needs a part from the shelf and PRESS_PRICE coins - on a
   * loaded pressed record, a part added to it. Its label is always "Press
   * vinyl for", updating a pressed record too.
   */
  function renderPress() {
    var short = wallet.balance() < PRESS_PRICE;
    els.press.classList.toggle('press--short', short);
    els.pressShort.hidden = !short;
    els.pressButton.disabled = short || (editing ? !hasNewParts() : isEmpty(draft.recipe)) || trading || pressBusy || !!pressed;
    // The phones' copy stuck to the bottom of the screen, in step with it.
    els.pressDock.classList.toggle('press--short', short);
    els.pressDockButton.disabled = els.pressButton.disabled;
    renderHistory();
  }

  /*
   * On phones, Press vinyl stays in view while building: the copy in the
   * dock shows whenever the button itself is off the screen (or under the
   * sticky navbar), checked as the page scrolls or changes size.
   */
  function watchPressButton() {
    var navbar = document.querySelector('.navbar');
    var queued = false;
    function update() {
      queued = false;
      var show = false;
      if (PHONE.matches && els.pressButton.offsetParent) {
        var rect = els.pressButton.getBoundingClientRect();
        var top = navbar ? navbar.getBoundingClientRect().bottom : 0;
        show = rect.top < top || rect.bottom > window.innerHeight;
      }
      if (els.pressDock.hidden === show) {
        els.pressDock.hidden = !show;
        document.documentElement.classList.toggle('has-press-dock', show);
      }
    }
    function queue() {
      if (!queued) {
        queued = true;
        window.requestAnimationFrame(update);
      }
    }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    if (PHONE.addEventListener) {
      PHONE.addEventListener('change', queue);
    }
    // The page's height changes under it too (the recipe opening, the panel's tabs).
    if (window.ResizeObserver) {
      new ResizeObserver(queue).observe(document.body);
    }
    update();
  }

  /**
   * A new pressing's id: "p_" and a few random letters, not used yet - by
   * Your pressings nor by a custom record on an album (which takes its id
   * back to Your pressings when it leaves the Collection).
   */
  function newPressingId(pressing, state) {
    var id;
    do {
      id = 'p_' + Math.random().toString(36).slice(2, 8);
    } while (pressing.pressings.some(function (record) { return record.id === id; })
      || state.vinyls.some(function (vinyl) { return vinyl.pressingId === id; }));
    return id;
  }

  /** How many parts a record is made of (its base unless it's Standard Black). */
  /** The layers over the base - what MAX_PARTS limits (the base is swapped, never added). */
  function layerCount(recipe) {
    return (recipe.patterns || []).length + (recipe.shards || []).length + (recipe.effects || []).length;
  }

  function partCount(recipe) {
    return (recipe.base && recipe.base !== STANDARD ? 1 : 0)
      + (recipe.patterns || []).length + (recipe.shards || []).length + (recipe.effects || []).length;
  }

  /**
   * Presses the record in the mold: its parts from the shelf (on a loaded
   * pressed record, the ones added to it) and PRESS_PRICE coins are taken,
   * and the record stored in Your pressings - a new one, or the loaded one
   * updated in place (same id, pressed date and name, the recipe grown) -
   * with the new-vinyl draft emptied after a
   * new one, all in one `store` write, before the animation even starts:
   * a reload mid-press loses nothing. The mold then empties for the next
   * record, or stays on the updated one.
   */
  function press() {
    if (els.pressButton.disabled || pressBusy) {
      return;
    }
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    var recipe = plainRecipe(draft.recipe);
    var take = moldUse();
    var typed = draft.name && draft.name.trim() ? draft.name.trim().slice(0, NAME_MAX) : null;
    var name = typed || currentAuto() || 'Test Pressing';
    var was = { draft: draft, editing: editing, selected: selected };
    var record = null;
    // The mold as it'll be afterwards, set before the write so the change
    // it announces finds it already so.
    if (editing) {
      editing = { id: editing.id, name: name };
      draft = { name: null, recipe: lockedRecipe(recipe) };
    } else {
      draft = { name: null, recipe: emptyRecipe() };
    }
    selected = null;
    var done = wallet.updatePressing(function (pressing, state) {
      if (state.credits < PRESS_PRICE) {
        return false;
      }
      var home = was.editing ? homeUse(pressing) : {};
      var enough = Object.keys(take).every(function (id) {
        return (pressing.parts[id] || 0) - (home[id] || 0) >= take[id];
      });
      if (!enough) {
        return false;
      }
      var index = -1;
      if (was.editing) {
        index = pressing.pressings.findIndex(function (entry) {
          return entry.id === was.editing.id;
        });
        if (index === -1) {
          return false;
        }
      }
      Object.keys(take).forEach(function (id) {
        pressing.parts[id] -= take[id];
        if (pressing.parts[id] <= 0) {
          delete pressing.parts[id];
        }
        if (pressing.fresh[id]) {
          pressing.fresh[id] = Math.min(pressing.fresh[id], pressing.parts[id] || 0);
          if (!pressing.fresh[id]) {
            delete pressing.fresh[id];
          }
        }
      });
      state.credits -= PRESS_PRICE;
      if (was.editing) {
        var old = pressing.pressings[index];
        record = { id: old.id, name: name, recipe: recipe, pressedAt: old.pressedAt };
        pressing.pressings[index] = record;
      } else {
        record = { id: newPressingId(pressing, state), name: name, recipe: recipe, pressedAt: new Date().toISOString() };
        pressing.pressings.push(record);
        pressing.draft = null;
      }
      return true;
    });
    if (!done) {
      draft = was.draft;
      editing = was.editing;
      selected = was.selected;
      renderAll();
      refuse(wallet.balance() < PRESS_PRICE ? 'Not enough coins' : 'Those parts aren’t on your shelf any more');
      return;
    }
    // Pressed: the parts and coins are spent, so there's no going back past it.
    resetHistory();
    wallet.countDown();
    renderAll();
    status((was.editing ? 'Pressed again: ' : 'Pressed: ') + name);
    playPress({
      record: record,
      updated: !!was.editing,
      // What melts into the puck: the parts taken, sliding in - and the
      // record as it lay in the mold.
      melt: Object.keys(take).reduce(function (list, id) {
        for (var i = 0; i < take[id]; i += 1) {
          list.push(id);
        }
        return list;
      }, []),
      shown: recipe,
    });
  }

  /* ---------------------------------------------- press, on the mold */

  // The press's steps, in ms (about 10 s, slow enough to take in; the trim
  // slowest, the blade taking its time round the hot record).
  var PRESS_MS = { puck: 1500, stamp: 1400, pressure: 2300, trim: 3000, cool: 1900 };
  // How long the ram takes to come down from the top of the page onto the
  // puck, within the stamp - slow to start, heavy at the end.
  var DROP_MS = 640;
  // The trim, as parts of PRESS_MS.trim (in step with sfx.js's whirr and
  // clatter): the arm cuts once round from CUT_FROM to CUT_TO, then the
  // loose flash ring drops.
  var CUT_FROM = 0.3;
  var CUT_TO = 0.85;
  // The flash ring's pieces, each coming loose as the knife passes it.
  var FLASH_PIECES = 48;
  // The record's edge, where the knife cuts, in the flash's -60..60.
  var EDGE_R = 50;

  /** A point `r` from the middle at `angle` (0 at the top, clockwise), in the flash's units. */
  function polar(angle, r) {
    return (Math.sin(angle) * r).toFixed(2) + ' ' + (-Math.cos(angle) * r).toFixed(2);
  }

  /**
   * The flash: the ragged ring of excess vinyl round the record's edge,
   * as FLASH_PIECES paths in -60..60 (neighbours sharing their ragged
   * corners), each with the angle where it ends - clockwise from the top,
   * the way the knife goes.
   */
  function flashPieces() {
    var steps = FLASH_PIECES * 2;
    var outer = [];
    for (var i = 0; i < steps; i += 1) {
      outer.push(51.2 + Math.random() * 3.5 + (i % 3 === 0 ? Math.random() * 2 : 0));
    }
    var pieces = [];
    for (var p = 0; p < FLASH_PIECES; p += 1) {
      var a0 = (p * 2) / steps * Math.PI * 2;
      var a1 = (p * 2 + 1) / steps * Math.PI * 2;
      var a2 = (p * 2 + 2) / steps * Math.PI * 2;
      var d = 'M' + polar(a0, outer[p * 2]) + ' L' + polar(a1, outer[p * 2 + 1]) + ' L' + polar(a2, outer[(p * 2 + 2) % steps])
        // A hair past each end, so no seam shows between neighbours.
        + ' L' + polar(a2 + 0.004, EDGE_R) + ' A' + EDGE_R + ' ' + EDGE_R + ' 0 0 0 ' + polar(a0 - 0.004, EDGE_R) + ' Z';
      pieces.push({ d: d, mid: a1, end: a2 });
    }
    return pieces;
  }

  // The press's camera, as in style.css's .press-machine: its height
  // above the mold, how far in front of it it stands, and how high the
  // ram's rod reaches above the plate's face (its flange and rod).
  var CAMERA = { height: 1200, before: 1600, rodTop: 436 };

  /**
   * The plate's transform `z` px above the mold (the ram coming down,
   * going up), its parts in 3D with it.
   */
  function plateAt(z) {
    return 'translate(-50%, -50%) translateZ(' + z.toFixed(1) + 'px)';
  }

  /**
   * How high above the mold the plate starts and ends: high enough that
   * the camera sees it clear of the top of the screen - lower than the
   * camera, its rod's top end and all.
   */
  function rammedUp() {
    var rect = els.pressDisc.getBoundingClientRect();
    // Its middle's way down the screen, and its radius, with room to spare.
    var below = rect.top + rect.height / 2 + 60;
    var radius = els.pressPlate.offsetWidth / 2;
    // Seen from the camera, `z` up, its middle rises before * z / (height - z)
    // and it grows by height / (height - z): clear of the top once
    // z > height * (below + radius) / (before + below).
    var clear = CAMERA.height * (below + radius) / (CAMERA.before + below);
    return Math.min(clear, CAMERA.height - CAMERA.rodTop - 150);
  }

  function animate(node, frames, options) {
    var animation = node.animate(frames, Object.assign({ fill: 'forwards' }, options));
    return animation.finished.catch(function () {});
  }

  // The mold shaking as the plate lands (cancelled with the rest).
  var pressShake = null;

  /** The press on the mold back to its start: plate up, nothing hot, no result. */
  function resetPressStage() {
    [els.pressPlate, els.pressPuck, els.pressDisc, els.pressHeat, els.pressSheen, els.pressFlash, els.pressKerf,
      els.pressBlade, els.pressGlow, els.pressNeedle].forEach(function (node) {
      node.getAnimations().forEach(function (animation) {
        animation.cancel();
      });
    });
    if (pressShake) {
      pressShake.cancel();
      pressShake = null;
    }
    els.pressMelt.replaceChildren();
    els.pressSteamLeft.replaceChildren();
    els.pressSteamRight.replaceChildren();
    els.pressDisc.style.opacity = '';
    els.pressHeat.style.opacity = '0';
    els.pressFlash.style.opacity = '0';
    els.pressFlashRing.replaceChildren();
    els.mold.classList.remove('mold--pressed', 'mold--press-still');
  }

  /** Steam hissing out at both sides of the plate. */
  function steam() {
    [[els.pressSteamLeft, -1], [els.pressSteamRight, 1]].forEach(function (jet) {
      for (var i = 0; i < 5; i += 1) {
        var puff = el('span', 'press-machine__puff');
        jet[0].appendChild(puff);
        var reach = 60 + Math.random() * 50;
        var rise = -10 - Math.random() * 30;
        animate(puff, [
          { transform: 'translate(0, 0) scale(0.3)', opacity: 0.95 },
          { transform: 'translate(' + (jet[1] * reach).toFixed(0) + 'px, ' + rise.toFixed(0) + 'px) scale(' + (1.4 + Math.random()).toFixed(2) + ')', opacity: 0 },
        ], { duration: 950 + Math.random() * 350, delay: i * 100, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }).then(puff.remove.bind(puff));
      }
    });
  }

  /** The press, step by step (see the plan's Press animation), with its sounds. */
  function animatePress(info) {
    var size = els.pressDisc.getBoundingClientRect().width || 200;
    var steps = Promise.resolve();
    function then(fn) {
      steps = steps.then(fn);
    }

    // 1. The puck: the parts slide in to the middle and melt, with the
    // record as it lay in the mold, into a glowing puck.
    then(function () {
      sound('puck', PRESS_MS.puck / 1000);
      els.pressDisc.style.opacity = '0';
      var old = el('div', 'press-machine__old');
      var oldRecord = vinyl.renderCustom(info.shown);
      vinyl.setPlaying(oldRecord, !reducedMotion());
      old.appendChild(oldRecord);
      els.pressMelt.appendChild(old);
      animate(old, [
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, filter: 'brightness(1)' },
        { transform: 'translate(-50%, -50%) scale(0.35)', opacity: 0, filter: 'brightness(1.8)' },
      ], { duration: PRESS_MS.puck, easing: 'ease-in' });
      var shown = info.melt.slice(0, 19);
      shown.forEach(function (id, index) {
        var bit = el('div', 'press-machine__part' + (parts.isShard(id) ? ' press-machine__part--shard' : ''));
        var preview = vinyl.renderPart(id);
        vinyl.setPlaying(preview, false);
        bit.appendChild(preview);
        els.pressMelt.appendChild(bit);
        var angle = (index / shown.length) * Math.PI * 2 + 0.4;
        var reach = size * (0.62 + (index % 2) * 0.12);
        var x = Math.sin(angle) * reach;
        var y = -Math.cos(angle) * reach;
        animate(bit, [
          { transform: 'translate(calc(-50% + ' + x.toFixed(0) + 'px), calc(-50% + ' + y.toFixed(0) + 'px)) scale(1)', opacity: 0 },
          { transform: 'translate(calc(-50% + ' + (x * 0.8).toFixed(0) + 'px), calc(-50% + ' + (y * 0.8).toFixed(0) + 'px)) scale(0.95)', opacity: 1, offset: 0.25 },
          { transform: 'translate(-50%, -50%) scale(0.25)', opacity: 0, filter: 'sepia(1) saturate(4) hue-rotate(-20deg) brightness(1.4)' },
        ], { duration: PRESS_MS.puck - 60, delay: Math.min(60, index * 6), easing: 'cubic-bezier(0.55, 0, 0.75, 0.4)' });
      });
      animate(els.pressPuck, [
        { transform: 'translate(-50%, -50%) scale(0.1)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(0.5)', opacity: 1, offset: 0.4 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      ], { duration: PRESS_MS.puck, easing: 'ease-out' });
      return wait(PRESS_MS.puck);
    });

    // 2. The stamp: the steel plate comes down on its ram from the top of
    // the page and slams onto the puck - thud, shake, steam.
    then(function () {
      els.pressMelt.replaceChildren();
      // The blow when it has truly landed: on a busy page an animation can
      // start a frame or two late, and a timer would stamp in mid-air.
      return animate(els.pressPlate, [
        { transform: plateAt(rammedUp()), visibility: 'visible' },
        { transform: plateAt(0), visibility: 'visible' },
      ], { duration: DROP_MS, easing: 'cubic-bezier(0.55, 0, 0.9, 0.55)' }).then(function () {
        sound('stamp');
        animate(els.pressPuck, [
          { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
          { transform: 'translate(-50%, -50%) scale(2.6, 2.4)', opacity: 0 },
        ], { duration: 120, easing: 'ease-out' });
        els.pressDisc.style.opacity = '1';
        els.pressHeat.style.opacity = '0.92';
        pressShake = els.mold.animate([
          { translate: '0 0' }, { translate: '-3px 2px' }, { translate: '3px -2px' }, { translate: '-2px 1px' },
          { translate: '2px 0' }, { translate: '0 0' },
        ], { duration: 280, easing: 'linear' });
        // The ram gives a little under the blow, and settles.
        animate(els.pressPlate, [
          { transform: plateAt(0), visibility: 'visible' },
          { transform: plateAt(5), visibility: 'visible', offset: 0.35 },
          { transform: plateAt(0), visibility: 'visible' },
        ], { duration: 220, easing: 'ease-out' });
        steam();
        return wait(PRESS_MS.stamp - DROP_MS);
      });
    });

    // 3. Pressure: the gauge sweeps up to the red; the glow under the plate pulses.
    then(function () {
      sound('pressure', PRESS_MS.pressure / 1000);
      animate(els.pressNeedle, [
        { transform: 'rotate(-120deg)' },
        { transform: 'rotate(92deg)', offset: 0.85 },
        { transform: 'rotate(106deg)' },
      ], { duration: PRESS_MS.pressure, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
      animate(els.pressGlow, [
        { opacity: 0.35 }, { opacity: 1 }, { opacity: 0.5 }, { opacity: 1 }, { opacity: 0.6 }, { opacity: 1 },
      ], { duration: PRESS_MS.pressure, easing: 'ease-in-out' });
      return wait(PRESS_MS.pressure);
    });

    // 4. Lift and trim: the ram pulls the plate back up off the hot record
    // and out of the top of the page, the trimming arm swings in and its
    // knife cuts once round the record's edge - the flash coming loose
    // piece by piece behind it, a dark cut line and a few hot sparks - then
    // the loose ring drops away.
    then(function () {
      sound('trim', PRESS_MS.trim / 1000);
      var pieces = flashPieces();
      var nodes = pieces.map(function (piece) {
        var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', piece.d);
        path.setAttribute('class', 'press-machine__flash-piece');
        els.pressFlashRing.appendChild(path);
        return path;
      });
      els.pressFlash.style.opacity = '1';
      // Gone before the rising plate grows out over it (it's drawn over the plate).
      animate(els.pressGlow, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
      animate(els.pressNeedle, [{ transform: 'rotate(106deg)' }, { transform: 'rotate(-120deg)' }],
        { duration: 1000, easing: 'ease-in-out' });
      animate(els.pressPlate, [
        { transform: plateAt(0), visibility: 'visible' },
        { transform: plateAt(rammedUp()), visibility: 'visible' },
      ], { duration: 650, easing: 'cubic-bezier(0.45, 0, 0.7, 1)' });

      var cutAt = PRESS_MS.trim * CUT_FROM;
      var cutMs = PRESS_MS.trim * (CUT_TO - CUT_FROM);
      var swing = 160;
      // The arm swings in onto the edge at the top, goes once round at an
      // even speed, and swings away.
      animate(els.pressBlade, [
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(1.12)', opacity: 0 },
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1 },
      ], { duration: swing, delay: cutAt - swing, easing: 'ease-out' });
      animate(els.pressBlade, [
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1 },
        { transform: 'translate(-50%, -50%) rotate(360deg) scale(1)', opacity: 1 },
      ], { duration: cutMs, delay: cutAt, easing: 'linear' });
      animate(els.pressBlade, [
        { transform: 'translate(-50%, -50%) rotate(360deg) scale(1)', opacity: 1 },
        { transform: 'translate(-50%, -50%) rotate(368deg) scale(1.12)', opacity: 0 },
      ], { duration: swing, delay: cutAt + cutMs, easing: 'ease-in' });
      // The cut line, drawn behind the knife.
      animate(els.pressKerf, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        { duration: cutMs, delay: cutAt, easing: 'linear' });
      // Each piece comes loose as the knife passes its end: it shifts a
      // little out from the record, cooling darker.
      pieces.forEach(function (piece, index) {
        var dx = Math.sin(piece.mid) * 1.6;
        var dy = -Math.cos(piece.mid) * 1.6;
        animate(nodes[index], [
          { transform: 'translate(0px, 0px)', fill: 'var(--press-hot)' },
          { transform: 'translate(' + dx.toFixed(2) + 'px, ' + dy.toFixed(2) + 'px)',
            fill: 'color-mix(in srgb, var(--press-hot) 72%, var(--color-black))' },
        ], { duration: 180, delay: cutAt + piece.end / (Math.PI * 2) * cutMs, easing: 'ease-out' });
      });
      // Sparks flicking off the knife, backwards along the cut and out.
      var radius = size / 2;
      for (var i = 0; i < 36; i += 1) {
        var turn = (i + Math.random()) / 36;
        var angle = turn * Math.PI * 2;
        var spark = el('span', 'press-machine__spark');
        els.pressMelt.appendChild(spark);
        var x = Math.sin(angle) * radius;
        var y = -Math.cos(angle) * radius;
        // Backwards along the circle (against the knife), and outwards.
        var back = 10 + Math.random() * 14;
        var out = 6 + Math.random() * 12;
        var tx = x - Math.cos(angle) * back + Math.sin(angle) * out;
        var ty = y - Math.sin(angle) * back - Math.cos(angle) * out;
        animate(spark, [
          { transform: 'translate(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px) scale(1)', opacity: 1 },
          { transform: 'translate(' + tx.toFixed(1) + 'px, ' + ty.toFixed(1) + 'px) scale(0.3)', opacity: 0 },
        ], { duration: 260 + Math.random() * 160, delay: cutAt + turn * cutMs, easing: 'ease-out' })
          .then(spark.remove.bind(spark));
      }
      // The loose ring drops off, shrinking as it falls away from the
      // camera - never past the bottom of the page, which would grow it
      // and show its scrollbar for a moment.
      var ring = els.pressFlash.getBoundingClientRect();
      var turn = 24 * Math.PI / 180;
      var shrink = 0.8;
      // How far the turned, shrunk ring reaches below its own box.
      var spread = ring.height / 2 * (shrink * (Math.cos(turn) + Math.sin(turn)) - 1);
      var room = document.documentElement.scrollHeight - window.scrollY - ring.bottom - spread - 8;
      var fall = Math.max(0, Math.min(size * 1.3, room));
      animate(els.pressFlash, [
        { transform: 'translate(-50%, -50%) translateY(0) rotate(0deg) scale(1)', opacity: 1 },
        { transform: 'translate(-50%, -50%) translateY(' + fall.toFixed(0) + 'px) rotate(24deg) scale(' + shrink + ')', opacity: 0 },
      ], { duration: 750, delay: PRESS_MS.trim * CUT_TO + 40, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' });
      return wait(PRESS_MS.trim);
    });

    // 5. Cool: the heat fades into the record's own colours, a ping, the sheen sweeps across.
    then(function () {
      sound('cool');
      animate(els.pressHeat, [{ opacity: 0.92 }, { opacity: 0 }], { duration: PRESS_MS.cool * 0.75, easing: 'ease-out' });
      animate(els.pressSheen, [
        { transform: 'translateX(-110%)', opacity: 0 },
        { transform: 'translateX(-40%)', opacity: 1, offset: 0.3 },
        { transform: 'translateX(110%)', opacity: 0 },
      ], { duration: 950, delay: 450, easing: 'ease-in-out' });
      return wait(PRESS_MS.cool);
    });
    return steps.then(function () {
      els.pressFlash.style.opacity = '0';
      // What's done is back at rest, out of sight (the heat stays faded
      // by its animation): the flash ring, fallen and turned, would
      // otherwise still reach past the screen's side.
      els.pressFlashRing.replaceChildren();
      [els.pressFlash, els.pressKerf, els.pressBlade, els.pressPlate, els.pressPuck, els.pressGlow, els.pressNeedle,
        els.pressSheen].forEach(function (node) {
        node.getAnimations().forEach(function (animation) {
          animation.cancel();
        });
      });
    });
  }

  /**
   * The press on the mold for `info.record` (just stored): the animation -
   * or, with reduced motion, straight to the result with only the final
   * ping - then the record spinning slowly in the mold, its name in the
   * heading, and under it, in place of the tools, Keep for later and
   * Press onto an album.
   */
  function playPress(info) {
    var record = info.record;
    pressed = { id: record.id, name: record.name, recipe: record.recipe, updated: info.updated };
    pressBusy = true;
    renderHistory();
    resetPressStage();
    var disc = vinyl.renderCustom(record.recipe);
    disc.style.setProperty('--vinyl-spin', '5.4s');
    vinyl.setPlaying(disc, false);
    els.pressRecord.replaceChildren(disc);
    var glow = vinyl.glowColorsAny({ custom: true, recipe: record.recipe });
    els.mold.style.setProperty('--record-glow', glow.glow);
    els.mold.style.setProperty('--record-accent', glow.accent);
    els.mold.classList.add('mold--pressing');
    renderMold();
    renderPress();
    // On phones Press vinyl can be the dock's, the mold far off the screen.
    if (PHONE.matches) {
      centreMold();
    }

    var still = reducedMotion() || !document.body.animate;
    var run;
    if (still) {
      // The mold cross-fades straight to the result, with only the ping.
      els.mold.classList.add('mold--press-still');
      els.pressDisc.style.opacity = '1';
      sound('ping');
      run = Promise.resolve();
    } else {
      run = animatePress(info);
    }
    run.then(function () {
      if (!pressed || pressed.id !== record.id) {
        return;
      }
      pressBusy = false;
      renderHistory();
      els.mold.classList.add('mold--pressed');
      vinyl.setPlaying(disc, !reducedMotion());
      // Its focus went with the disabled Press button: on to what's next.
      var active = document.activeElement;
      var refocus = !active || active === document.body || els.press.contains(active) || els.pressDock.contains(active);
      els.press.hidden = true;
      els.pressResult.hidden = false;
      if (refocus) {
        els.pressOnto.focus({ preventScroll: true });
      }
      renderMold();
      renderPress();
    });
  }

  /**
   * The mold scrolled to the middle of the screen under the navbar (its
   * top under the navbar, if it's taller than that), so the press plays
   * in view - the ram measures where it comes down from only after the
   * puck, by which time the scroll is done.
   */
  function centreMold() {
    var navbar = document.querySelector('.navbar');
    var top = navbar ? Math.max(0, navbar.getBoundingClientRect().bottom) : 0;
    var rect = els.mold.getBoundingClientRect();
    var room = window.innerHeight - top;
    var by = rect.top - top - Math.max(0, (room - rect.height) / 2);
    if (Math.abs(by) > 2) {
      window.scrollBy({ top: by, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  /** The press off the mold: it shows what it holds again, the tools back under it. */
  function endPress() {
    pressed = null;
    vinyl.setPlaying(els.pressRecord, false);
    els.pressRecord.replaceChildren();
    resetPressStage();
    els.mold.classList.remove('mold--pressing');
    els.pressResult.hidden = true;
    els.press.hidden = false;
    renderMold();
    renderPress();
  }

  /**
   * Keep for later (and Escape, or going on building): the record flies
   * out of the mold to the Your pressings tab, whose count goes up as it
   * lands, and the mold is back to what it holds.
   */
  function keepForLater() {
    if (pressBusy || !pressed) {
      return;
    }
    var refocus = els.pressResult.contains(document.activeElement);
    var from = els.pressDisc.getBoundingClientRect();
    var recipe = pressed.recipe;
    endPress();
    flyToTab(recipe, from).then(function () {
      popTab();
    });
    if (refocus) {
      focusAfterPress();
    }
  }

  /** The mold used again while a pressed record still lies in it: that one kept for later first. */
  function settlePress() {
    if (pressed && !pressBusy) {
      keepForLater();
    }
  }

  function focusAfterPress() {
    (els.pressButton.disabled ? els.mold : els.pressButton).focus({ preventScroll: true });
  }

  /** The Your pressings tab hops as a record lands on it. */
  function popTab() {
    if (reducedMotion()) {
      return;
    }
    els.tabPressings.classList.remove('panel-tabs__tab--pop');
    void els.tabPressings.offsetWidth;
    els.tabPressings.classList.add('panel-tabs__tab--pop');
  }

  function centreOf(rect) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  /**
   * A pressed record (`recipe`) flying from `from` (a rect) to the Your
   * pressings tab, along the coins' path, shrinking as it goes. Resolves
   * as it lands (at once with reduced motion).
   */
  function flyToTab(recipe, from) {
    if (reducedMotion() || !from || !from.width) {
      return Promise.resolve();
    }
    var tab = els.tabPressings;
    var box = tab.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      // On phones the panel is under the mold: brought into view first.
      tab.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    var flyer = el('div', 'press-flyer');
    flyer.setAttribute('aria-hidden', 'true');
    flyer.style.width = from.width + 'px';
    flyer.style.height = from.width + 'px';
    var record = vinyl.renderCustom(recipe);
    vinyl.setPlaying(record, false);
    flyer.appendChild(record);
    document.body.appendChild(flyer);
    var start = centreOf(from);
    var goal = centreOf(tab.getBoundingClientRect());
    var path = wallet.flightPath(start, goal, 50);
    var duration = 1000;
    var end = 36 / from.width;
    return new Promise(function (resolve) {
      var begun = null;
      function frame(now) {
        begun = begun === null ? now : begun;
        var t = Math.min(1, (now - begun) / duration);
        var moved = centreOf(tab.getBoundingClientRect());
        path.to.x = moved.x;
        path.to.y = moved.y;
        var at = wallet.flightAt(path, t);
        var scale = at.burst ? 1 - (1 - 0.7) * at.progress : 0.7 - (0.7 - end) * at.progress;
        flyer.style.transform = 'translate(' + (at.x - from.width / 2).toFixed(1) + 'px, ' + (at.y - from.width / 2).toFixed(1) + 'px) '
          + 'scale(' + scale.toFixed(3) + ') rotate(' + (t * 540).toFixed(0) + 'deg)';
        flyer.style.opacity = t > 0.94 ? String(Math.max(0, (1 - t) / 0.06)) : '1';
        if (t < 1) {
          window.requestAnimationFrame(frame);
          return;
        }
        flyer.remove();
        sound('land');
        resolve();
      }
      window.requestAnimationFrame(frame);
    });
  }

  /* --------------------------------------------------- onto an album */

  // The cover's drop, in ms: a moment to see the blank label, the fall,
  // and how long after it lands the result comes in.
  var ONTO_MS = { before: 350, drop: 640, after: 520 };
  // How far into the drop the cover touches down (the thunk and the flash).
  var ONTO_LAND = 0.84;
  // The album picker is open, or the cover is dropping, for a record.
  var ontoBusy = false;

  /**
   * Press onto an album - from the press's result or a Your pressings card
   * - for the pressed record `id`: the shared album picker (the album
   * history, newest first, searchable; an empty one points to Albums).
   * Closed without an album, the record stays in Your pressings. Once one
   * is picked, in one `store` write, the record leaves Your pressings and
   * joins the collection like an unboxed one - { format: its name, family:
   * 'Custom', custom: true, pressingId, recipe, unboxedAt, album, pressedAt }
   * - and the cover drops onto its blank label (playOnto). A record loaded
   * into the mold falls back to the new vinyl as it goes (cleanEditing).
   */
  function pressOntoAlbum(id) {
    if (pressBusy || trading || ontoBusy) {
      return;
    }
    var record = findPressing(id);
    if (!record) {
      return;
    }
    if (pressed) {
      // The one in the press leaves the mold; another is kept for later.
      if (pressed.id === id) {
        endPress();
      } else {
        keepForLater();
      }
    }
    if (naming) {
      finishNaming(true);
    }
    showPanel('pressings');
    renderPressings();
    ontoBusy = true;
    MusicHub.unbox.pickAlbum({
      hint: 'Your ' + record.name + ' is pressed for one of the albums in your album history - its cover goes on the sleeve and the record’s label.',
    }).then(function (album) {
      if (!album) {
        ontoBusy = false;
        highlightCard(id);
        return;
      }
      var entry = null;
      var done = wallet.updatePressing(function (pressing, state) {
        var index = pressing.pressings.findIndex(function (stored) {
          return stored.id === id;
        });
        if (index === -1) {
          return false;
        }
        var stored = pressing.pressings.splice(index, 1)[0];
        entry = {
          format: String(stored.name || 'Test Pressing'),
          family: 'Custom',
          custom: true,
          pressingId: stored.id,
          recipe: stored.recipe,
          unboxedAt: new Date().toISOString(),
          album: {
            id: album.id,
            name: album.name,
            artist: album.artist,
            imageUrl: album.imageUrl || null,
            spotifyUrl: album.spotifyUrl || null,
          },
        };
        // Kept, so the record comes back from the Collection exactly as pressed.
        if (typeof stored.pressedAt === 'string') {
          entry.pressedAt = stored.pressedAt;
        }
        state.vinyls.push(entry);
        return true;
      });
      if (!done) {
        ontoBusy = false;
        status('That record isn’t in Your pressings any more');
        return;
      }
      status(entry.format + ' pressed onto ' + album.name + ' and added to your collection');
      playOnto(entry);
    });
  }

  /** `entry`'s record in the onto dialog: still its blank Test Pressing label. */
  function resetOnto() {
    [els.ontoCover, els.ontoFlash, els.ontoRecord].forEach(function (node) {
      node.getAnimations().forEach(function (animation) {
        animation.cancel();
      });
    });
    els.ontoCover.style.opacity = '';
    els.ontoFlash.style.opacity = '';
    els.ontoResult.hidden = true;
  }

  /** The record's Test Pressing label swapped for the album's cover (the app's logo without one). */
  function coverLabel(record, imageUrl) {
    var old = record.querySelector('.vinyl__label');
    var label = el('div', 'vinyl__label');
    if (imageUrl) {
      label.style.backgroundImage = 'url(' + JSON.stringify(imageUrl) + ')';
    } else {
      record.classList.add('vinyl--house');
    }
    if (old) {
      old.replaceWith(label);
    }
  }

  /**
   * The record just pressed onto an album (`entry`, already stored): it
   * spins in the onto dialog with its blank label, the album's cover drops
   * onto the label - square, rounding as it falls - with a thunk and a
   * short flash, and the label is the cover from then on. Then "Added to
   * collection", the name, the album and View collection (the Collection's
   * Custom filter). The X is greyed out until it has landed. With reduced
   * motion, the record shows with its cover straight away.
   */
  function playOnto(entry) {
    var imageUrl = entry.album.imageUrl;
    resetOnto();
    els.ontoClose.disabled = true;
    var colors = vinyl.glowColorsAny(entry);
    els.ontoDialog.style.setProperty('--record-glow', colors.glow);
    els.ontoDialog.style.setProperty('--record-accent', colors.accent);
    els.ontoName.textContent = entry.format;
    els.ontoAlbum.textContent = entry.album.name + ' — ' + entry.album.artist;
    els.ontoAlbum.title = els.ontoAlbum.textContent;
    els.ontoCover.classList.toggle('onto-stage__cover--house', !imageUrl);
    els.ontoCover.style.backgroundImage = imageUrl ? 'url(' + JSON.stringify(imageUrl) + ')' : '';
    var record = vinyl.renderCustom(entry.recipe);
    vinyl.setPlaying(record, true);
    els.ontoRecord.replaceChildren(record);
    els.ontoDialog.showModal();

    var run;
    if (reducedMotion() || !document.body.animate) {
      coverLabel(record, imageUrl);
      sound('onto');
      run = Promise.resolve();
    } else {
      run = wait(ONTO_MS.before).then(function () {
        return dropCover(record, imageUrl);
      });
    }
    run.then(function () {
      ontoBusy = false;
      els.ontoClose.disabled = false;
      els.ontoResult.hidden = false;
      els.ontoCollection.focus();
    });
  }

  /** The cover falling onto the label; resolves a moment after it has landed. */
  function dropCover(record, imageUrl) {
    var cover = els.ontoCover;
    var land = ONTO_MS.drop * ONTO_LAND;
    animate(cover, [
      { opacity: 0, transform: 'translateY(-160%) scale(2.5) rotate(-16deg)', borderRadius: '6%' },
      { opacity: 1, offset: 0.22 },
      { opacity: 1, transform: 'translateY(0) scale(1.08) rotate(0deg)', borderRadius: '50%', offset: ONTO_LAND },
      { opacity: 1, transform: 'none', borderRadius: '50%' },
    ], { duration: ONTO_MS.drop, easing: 'cubic-bezier(0.5, 0, 0.8, 0.4)' });
    return wait(land).then(function () {
      sound('onto');
      animate(els.ontoFlash, [
        { opacity: 1, transform: 'scale(0.7)' },
        { opacity: 0.85, transform: 'scale(1.8)', offset: 0.35 },
        { opacity: 0, transform: 'scale(2.6)' },
      ], { duration: 520, easing: 'ease-out', fill: 'none' });
      animate(els.ontoRecord, [
        { transform: 'scale(1)' },
        { transform: 'scale(0.95)', offset: 0.35 },
        { transform: 'scale(1)' },
      ], { duration: 320, easing: 'ease-out', fill: 'none' });
      return wait(ONTO_MS.drop - land);
    }).then(function () {
      // The label is the cover now, turning with the record.
      coverLabel(record, imageUrl);
      return animate(cover, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out' });
    }).then(function () {
      return wait(ONTO_MS.after);
    });
  }

  /** Closes the onto dialog once the cover has landed (the X, Escape, a click outside). */
  function closeOnto() {
    if (ontoBusy || !els.ontoDialog.open) {
      return;
    }
    vinyl.setPlaying(els.ontoRecord, false);
    els.ontoDialog.close();
  }

  /** Press onto an album from the press's result: the press leaves the mold first (no flight). */
  function pressResultOnto() {
    if (pressBusy || !pressed) {
      return;
    }
    var id = pressed.id;
    endPress();
    pressOntoAlbum(id);
  }

  /* ------------------------------------------------------------- shelf */

  function categoryOf(kind) {
    return TABS.filter(function (entry) {
      return entry.kind === kind;
    })[0];
  }

  /** The New copies of `id` still tagged on this visit. */
  function newCount(id) {
    return placed[id] ? 0 : visitNew[id] || 0;
  }

  /** Whether `item` matches the search (every word of it, anywhere in the item's words). */
  function matches(item, words) {
    if (!words.length) {
      return true;
    }
    var text = item.words.join(' ');
    return words.every(function (word) {
      return text.indexOf(word) !== -1;
    });
  }

  function queryWords() {
    return query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  }

  /** The items on the shelf (held, or Standard Black), by category. */
  function shelfItems(pressing) {
    var byKind = { base: [], pattern: [], effect: [], shard: [] };
    Object.keys(pressing.parts).forEach(function (id) {
      var item = parts.item(id);
      if (item && !item.standard) {
        byKind[item.kind].push(item);
      }
    });
    return byKind;
  }

  /** New first, then by category, then catalog order. */
  function sortItems(list) {
    var rank = CATEGORIES.map(function (cat) { return cat.kind; });
    return list.sort(function (a, b) {
      var newA = visitNew[a.id] ? 1 : 0;
      var newB = visitNew[b.id] ? 1 : 0;
      return (newB - newA) || (rank.indexOf(a.kind) - rank.indexOf(b.kind)) || (a.order - b.order);
    });
  }

  /**
   * A shelf tile, made once per item and kept - its preview drawn while it's
   * near the screen and dropped again once it's gone (see watchPreviews).
   */
  function tileFor(item) {
    if (tiles[item.id]) {
      return tiles[item.id];
    }
    var node = el('button', 'part-tile' + (item.group === 'shard' ? ' part-tile--shard' : ''));
    node.type = 'button';
    node.dataset.id = item.id;
    node.title = item.name;
    var preview = el('span', 'part-tile__preview');
    preview.setAttribute('aria-hidden', 'true');
    node.appendChild(preview);
    var tag = el('span', 'part-tile__tag');
    tag.setAttribute('aria-hidden', 'true');
    tag.hidden = true;
    node.appendChild(tag);
    node.appendChild(el('span', 'part-tile__name', item.name));
    var count = el('span', 'part-tile__count');
    count.setAttribute('aria-hidden', 'true');
    node.appendChild(count);
    var tile = { node: node, preview: preview, tag: tag, count: count, drawn: false, record: null, visible: false };
    tiles[item.id] = tile;
    if (previewObserver) {
      previewObserver.observe(node);
      visibleObserver.observe(node);
    } else {
      drawPreview(tile, item.id);
    }
    return tile;
  }

  function drawPreview(tile, id) {
    if (tile.drawn) {
      return;
    }
    tile.drawn = true;
    tile.record = vinyl.renderPart(id);
    tile.preview.appendChild(tile.record);
    playPreview(tile);
  }

  /** A drawn preview animating while its tile is on screen, held still (.vinyl-offscreen) otherwise. */
  function playPreview(tile) {
    var on = tile.visible || !visibleObserver;
    tile.preview.classList.toggle('vinyl-offscreen', !on);
    if (tile.record) {
      vinyl.setPlaying(tile.record, on && !reducedMotion());
    }
  }

  function undrawPreview(tile) {
    if (!tile.drawn) {
      return;
    }
    tile.drawn = false;
    tile.record = null;
    tile.preview.replaceChildren();
  }

  /**
   * Draws a tile's preview as it nears the screen and drops it once it's
   * gone. Kept, every preview scrolled past held its animations (thousands,
   * with all the shards), and each one, even paused, slowed every frame
   * after; drawing one again costs next to nothing.
   */
  function watchPreviews() {
    if (!window.IntersectionObserver) {
      return;
    }
    shelfObservers();
    // Across 900px the shelf starts or stops scrolling in a box of its own.
    if (PHONE.addEventListener) {
      PHONE.addEventListener('change', function () {
        shelfObservers();
        renderShelf();
      });
    }
  }

  /**
   * The previews' and the next page's observers, measured against what
   * scrolls the shelf - the grid's own box on wide screens, the page on
   * phones - so their margins reach past its edges: a preview stays drawn a
   * few rows either side, rather than drawn and dropped with every row.
   */
  function shelfObservers() {
    var root = PHONE.matches ? null : els.grid;
    if (previewObserver) {
      previewObserver.disconnect();
    }
    previewObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var id = entry.target.dataset.id;
        var tile = tiles[id];
        if (!tile) {
          return;
        }
        if (entry.isIntersecting) {
          drawPreview(tile, id);
        } else {
          undrawPreview(tile);
        }
      });
    }, { root: root, rootMargin: '400px 0px' });
    // Animating only on screen: a few rows' worth of drawn previews, each
    // shard's glitter with dozens of animations, all running, cost every frame.
    if (visibleObserver) {
      visibleObserver.disconnect();
    }
    visibleObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var tile = tiles[entry.target.dataset.id];
        if (tile) {
          tile.visible = entry.isIntersecting;
          playPreview(tile);
        }
      });
    }, { root: root });
    Object.keys(tiles).forEach(function (id) {
      previewObserver.observe(tiles[id].node);
      visibleObserver.observe(tiles[id].node);
    });
    // The next page of tiles, once the ones near the end of the shown ones come close.
    if (moreObserver) {
      moreObserver.disconnect();
    }
    moreObserver = new IntersectionObserver(function (entries) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) {
        moreObserver.disconnect();
        shelfShown += SHELF_PAGE;
        renderShelf();
      }
    }, { root: root, rootMargin: '600px 0px' });
  }

  /** A tile's counts, New tag and label, as they stand. */
  function paintTile(tile, item, pressing, use) {
    var owned = item.standard ? Infinity : pressing.parts[item.id] || 0;
    var left = leftOf(item.id, pressing, use);
    var text = '';
    var spoken = '';
    if (trade) {
      left = spareOf(item.id, pressing, use) - chosen(item.id);
      text = '×' + left + ' spare';
      spoken = plural(left, 'spare copy', 'spare copies');
    } else if (item.standard) {
      spoken = 'always there';
    } else if (use[item.id]) {
      text = '×' + left + ' left';
      spoken = left + ' left, ' + use[item.id] + ' in the mold';
    } else {
      text = owned > 1 ? '×' + owned : '';
      spoken = plural(owned, 'copy', 'copies');
    }
    tile.count.textContent = text;
    tile.node.classList.toggle('part-tile--out', left <= 0);
    tile.node.setAttribute('aria-disabled', left <= 0 && (trade || !takeOffCopy(item.id)) ? 'true' : 'false');
    var fresh = trade ? 0 : newCount(item.id);
    tile.tag.hidden = !fresh;
    tile.tag.textContent = fresh > 1 ? '×' + fresh + ' new' : 'New';
    tile.node.setAttribute('aria-label', item.name + ', ' + spoken + (fresh ? ', new' : ''));
  }

  /**
   * The tabs, their names only. New is greyed out while nothing is new -
   * unless it's the open tab (its last new item just went in the mold),
   * so the shelf doesn't jump away; once left, it's greyed out.
   */
  function renderCategoryTabs(pressing) {
    var anyNew = Object.keys(visitNew).some(function (id) {
      var item = parts.item(id);
      return newCount(id) > 0 && item && !item.standard && pressing.parts[id];
    });
    TABS.forEach(function (cat) {
      var button = els.shelfTabs.querySelector('[data-kind="' + cat.kind + '"]');
      if (!button) {
        button = el('button', 'filter-button shelf__tab');
        button.type = 'button';
        button.setAttribute('role', 'tab');
        button.dataset.kind = cat.kind;
        button.id = 'shelf-tab-' + cat.kind;
        button.setAttribute('aria-controls', 'shelf-grid');
        els.shelfTabs.appendChild(button);
      }
      var active = cat.kind === category;
      button.classList.toggle('filter-button--active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
      button.disabled = cat.kind === NEW_TAB.kind && !anyNew && !active;
      button.textContent = cat.label;
    });
    els.grid.setAttribute('aria-labelledby', 'shelf-tab-' + category);
  }

  /** The shelf as it stands: tabs, counts, tiles - or the trade-up's spares. */
  function renderShelf() {
    var pressing = wallet.pressing();
    var use = used(pressing);
    var byKind = shelfItems(pressing);
    var words = queryWords();
    var anyItems = Object.keys(pressing.parts).length > 0;

    var spares = totalSpare(pressing, use);
    els.tradeOpen.disabled = spares < TRADE_SIZE || trading;
    els.tradeNeeds.hidden = spares >= TRADE_SIZE;

    renderCategoryTabs(pressing);

    var list;
    if (trade) {
      // Every item with a spare copy, whatever its category.
      list = [];
      CATEGORIES.forEach(function (cat) {
        byKind[cat.kind].forEach(function (item) {
          if (spareOf(item.id, pressing, use) > 0) {
            list.push(item);
          }
        });
      });
      list.sort(function (a, b) {
        return a.order - b.order;
      });
    } else if (category === NEW_TAB.kind) {
      // Everything new on this visit, whatever its kind.
      list = [];
      CATEGORIES.forEach(function (cat) {
        byKind[cat.kind].forEach(function (item) {
          if (matches(item, words) && newCount(item.id) > 0) {
            list.push(item);
          }
        });
      });
      sortItems(list);
    } else {
      list = sortItems(byKind[category].filter(function (item) {
        return matches(item, words);
      }));
      if (category === 'base' && matches(parts.item(STANDARD), words)) {
        list.unshift(parts.item(STANDARD));
      }
    }
    // A different list (tab, search, trade-up) starts over at its first page.
    var listKey = trade ? 'trade' : category + '|' + words.join(' ');
    if (listKey !== shelfListKey) {
      shelfListKey = listKey;
      shelfShown = SHELF_PAGE;
    }
    var nodes = list.slice(0, shelfShown).map(function (item) {
      var tile = tileFor(item);
      paintTile(tile, item, pressing, use);
      return tile.node;
    });
    // Only what changed place moves. Taking them all out and back took the
    // tile just clicked out too, and Chrome scrolled the shelf (by a row or
    // so) when the focused element went - every pick jumped it.
    var keep = new Set(nodes);
    Array.prototype.slice.call(els.grid.children).forEach(function (child) {
      if (!keep.has(child)) {
        child.remove();
      }
    });
    nodes.forEach(function (node, index) {
      var at = els.grid.children[index];
      if (at !== node) {
        els.grid.insertBefore(node, at || null);
      }
    });
    // More to come: watched for from a few rows before the end of the shown ones.
    if (moreObserver) {
      moreObserver.disconnect();
      if (list.length > nodes.length) {
        moreObserver.observe(nodes[Math.max(0, nodes.length - 15)]);
      }
    } else if (list.length > nodes.length) {
      shelfShown = list.length;
      renderShelf();
      return;
    }

    els.empty.hidden = anyItems || !!trade || !!words.length;
    var cat = categoryOf(category);
    var noMatch = '';
    if (!trade && !list.length) {
      noMatch = words.length ? 'No ' + cat.many + ' match “' + query.trim() + '”.'
        : category === NEW_TAB.kind ? 'Nothing new right now.'
          : anyItems ? 'No ' + cat.many + ' yet.' : '';
    }
    els.noMatch.textContent = noMatch;
    els.noMatch.hidden = !noMatch;
  }

  /** Arrow keys, Home and End move between the tabs that can be opened. */
  function onShelfTabsKey(event) {
    var kinds = TABS.map(function (cat) { return cat.kind; }).filter(function (kind) {
      return !els.shelfTabs.querySelector('[data-kind="' + kind + '"]').disabled;
    });
    var index = kinds.indexOf(category);
    var next = index;
    if (event.key === 'ArrowRight') {
      next = (index + 1) % kinds.length;
    } else if (event.key === 'ArrowLeft') {
      next = (index - 1 + kinds.length) % kinds.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = kinds.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    showCategory(kinds[next]);
    els.shelfTabs.querySelector('[data-kind="' + category + '"]').focus();
  }

  function showCategory(kind) {
    category = kind;
    renderShelf();
    els.grid.scrollTop = 0;
  }

  /* ---------------------------------------------------- dragging tiles */

  var drag = null;

  function onTileDown(event) {
    var tile = event.target.closest('.part-tile');
    // Nothing left of it: it can't be picked up.
    if (!tile || tile.classList.contains('part-tile--out') || trade || trading
      || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    var touch = event.pointerType === 'touch';
    drag = {
      id: tile.dataset.id,
      tile: tile,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      touch: touch,
      armed: !touch,
      started: false,
      ghost: null,
      hold: 0,
    };
    if (touch) {
      // Held still: picked up. Moved first: it was a swipe, the page scrolls.
      drag.hold = window.setTimeout(function () {
        if (!drag) {
          return;
        }
        drag.armed = true;
        drag.tile.classList.add('part-tile--held');
        if (navigator.vibrate) {
          navigator.vibrate(12);
        }
        startDrag(drag.lastX, drag.lastY);
      }, HOLD_MS);
    }
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  }

  function startDrag(x, y) {
    drag.started = true;
    var ghost = el('div', 'part-ghost' + (parts.isShard(drag.id) ? ' part-ghost--shard' : ''));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.appendChild(vinyl.renderPart(drag.id));
    if (drag.touch) {
      // The tile cuts long names short: picked up by a long press, the
      // full name shows above the finger.
      ghost.appendChild(el('span', 'part-ghost__name', parts.item(drag.id).name));
    }
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    document.documentElement.classList.add('is-dragging-part');
    moveGhost(x, y);
  }

  function moveGhost(x, y) {
    drag.ghost.style.transform = 'translate(' + x + 'px, ' + y + 'px) translate(-50%, -50%)';
    var label = drag.ghost.querySelector('.part-ghost__name');
    if (label) {
      // Kept on the screen near its edges.
      var half = label.offsetWidth / 2;
      var room = document.documentElement.clientWidth;
      var left = x - half;
      var shift = Math.max(8, Math.min(left, room - 8 - half * 2)) - left;
      label.style.translate = 'calc(-50% + ' + Math.round(shift) + 'px) 0';
    }
    els.mold.classList.toggle('mold--over', overMold(x, y));
  }

  function onDragMove(event) {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    var moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (!drag.armed) {
      if (moved > TOUCH_SLOP_PX) {
        endDrag();
      }
      return;
    }
    if (!drag.started) {
      if (moved < DRAG_PX) {
        return;
      }
      startDrag(event.clientX, event.clientY);
    }
    event.preventDefault();
    moveGhost(event.clientX, event.clientY);
  }

  function onDragEnd(event) {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    var done = drag;
    var dropped = done.started && event.type === 'pointerup' && overMold(event.clientX, event.clientY);
    if (done.started) {
      // The click that follows the drag isn't a tap on the tile.
      swallowClick = true;
      window.setTimeout(function () {
        swallowClick = false;
      }, 0);
    }
    endDrag(dropped);
    if (dropped) {
      add(done.id, done.tile);
    }
  }

  function endDrag(dropped) {
    if (!drag) {
      return;
    }
    window.clearTimeout(drag.hold);
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    drag.tile.classList.remove('part-tile--held');
    els.mold.classList.remove('mold--over');
    document.documentElement.classList.remove('is-dragging-part');
    var ghost = drag.ghost;
    if (ghost) {
      if (dropped || reducedMotion() || !ghost.animate) {
        ghost.remove();
      } else {
        // Not on the mold: it fades back to the shelf.
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' }).onfinish = ghost.remove.bind(ghost);
      }
    }
    drag = null;
  }

  // Once a tile is picked up on a touch screen, the finger moves it rather than the page.
  document.addEventListener('touchmove', function (event) {
    if ((drag && drag.armed) || (sorting && sorting.armed)) {
      event.preventDefault();
    }
  }, { passive: false });

  function onTileClick(event) {
    var tile = event.target.closest('.part-tile');
    if (!tile) {
      return;
    }
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    // Nothing left of it: a click takes a copy back off the mold (and the
    // tile pops, as one landing on the shelf does) - or, with none there to
    // take off, does nothing: no sound, no message.
    if (tile.classList.contains('part-tile--out')) {
      var at = !trade && !trading && !pressBusy ? takeOffCopy(tile.dataset.id) : null;
      if (at) {
        removeAt(at.slot, at.index);
        partHome(tile.dataset.id).land();
      }
      return;
    }
    if (trade) {
      tradeAdd(tile.dataset.id, tile);
      return;
    }
    add(tile.dataset.id, tile);
  }

  /**
   * The copy of `id` a click on its greyed-out tile takes off the mold, as
   * { slot, index }: the selected one if it's that part, else the topmost
   * - never a locked one (a pressed record's own). Null with none to take.
   */
  function takeOffCopy(id) {
    var entry = selectedEntry();
    if (entry && entry.part === id && !isLocked(selected.slot, entry)) {
      return { slot: selected.slot, index: selected.index };
    }
    var list = layerList(draft.recipe);
    for (var i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].entry.part === id && !isLocked(list[i].slot, list[i].entry)) {
        return locate(list[i].entry);
      }
    }
    return draft.recipe.base === id && !isLocked('base') ? { slot: 'base', index: 0 } : null;
  }

  /* ---------------------------------------------------------- trade up */

  /**
   * Copies of `id` beyond its first, not counting the draft's - what can
   * be traded up. Shards never are: they're what trading up gives.
   */
  function spareOf(id, pressing, use) {
    if (id === STANDARD || parts.isShard(id)) {
      return 0;
    }
    return Math.max(0, (pressing.parts[id] || 0) - (use[id] || 0) - 1);
  }

  function totalSpare(pressing, use) {
    return Object.keys(pressing.parts).reduce(function (sum, id) {
      return sum + (parts.item(id) ? spareOf(id, pressing, use) : 0);
    }, 0);
  }

  /** How many copies of `id` sit in the trade-up's slots. */
  function chosen(id) {
    return trade ? trade.slots.filter(function (slot) { return slot === id; }).length : 0;
  }

  function openTrade() {
    if (trading) {
      return;
    }
    trade = { slots: [] };
    els.trade.hidden = false;
    els.shelfTabs.hidden = true;
    els.toolbar.hidden = true;
    els.panelShelf.classList.add('shelf--trading');
    renderTrade();
    renderShelf();
    els.tradeAuto.focus();
  }

  function closeTrade() {
    if (trading) {
      return;
    }
    trade = null;
    els.trade.hidden = true;
    els.shelfTabs.hidden = false;
    els.toolbar.hidden = false;
    els.panelShelf.classList.remove('shelf--trading');
    renderShelf();
    els.tradeOpen.focus();
  }

  function renderTrade() {
    if (!trade) {
      return;
    }
    var slots = [];
    for (var i = 0; i < TRADE_SIZE; i += 1) {
      var id = trade.slots[i];
      var li = el('li', 'trade__slot-item');
      var button = el('button', 'trade__slot' + (id ? ' trade__slot--filled' : '') + (id && parts.isShard(id) ? ' trade__slot--shard' : ''));
      button.type = 'button';
      button.dataset.index = String(i);
      if (id) {
        var name = parts.item(id).name;
        button.setAttribute('aria-label', 'Take back ' + name);
        button.title = name;
        var preview = el('span', 'trade__slot-preview');
        var record = vinyl.renderPart(id);
        vinyl.setPlaying(record, false);
        preview.appendChild(record);
        button.appendChild(preview);
      } else {
        button.setAttribute('aria-label', 'Empty slot ' + (i + 1));
        button.disabled = true;
      }
      li.appendChild(button);
      slots.push(li);
    }
    els.tradeSlots.replaceChildren.apply(els.tradeSlots, slots);
    els.tradeGo.disabled = trading || trade.slots.length < TRADE_SIZE;
    els.tradeAuto.disabled = trading || trade.slots.length >= TRADE_SIZE;
    els.tradeCancel.disabled = trading;
  }

  /** One spare copy of `id` into the next slot. */
  function tradeAdd(id, tile) {
    if (!trade || trading) {
      return;
    }
    var pressing = wallet.pressing();
    if (trade.slots.length >= TRADE_SIZE) {
      refuse('The five slots are full', tile);
      return;
    }
    // No spare left (its tile isn't clickable then): nothing happens.
    if (spareOf(id, pressing, used(pressing)) - chosen(id) <= 0) {
      return;
    }
    trade.slots.push(id);
    sound('slot', trade.slots.length - 1);
    status(parts.item(id).name + ' in slot ' + trade.slots.length);
    renderTrade();
    renderShelf();
  }

  function tradeTakeBack(index) {
    if (!trade || trading || !trade.slots[index]) {
      return;
    }
    var id = trade.slots.splice(index, 1)[0];
    sound('slot', trade.slots.length, true);
    status(parts.item(id).name + ' taken back');
    renderTrade();
    renderShelf();
    var next = els.tradeSlots.querySelector('.trade__slot--filled') || els.tradeAuto;
    next.focus();
  }

  /** Fills the empty slots, from the most-duplicated items first. */
  function autoFill() {
    if (!trade || trading) {
      return;
    }
    var pressing = wallet.pressing();
    var use = used(pressing);
    var room = {};
    Object.keys(pressing.parts).forEach(function (id) {
      var item = parts.item(id);
      if (item) {
        room[id] = spareOf(id, pressing, use) - chosen(id);
      }
    });
    var added = 0;
    while (trade.slots.length < TRADE_SIZE) {
      var best = null;
      Object.keys(room).forEach(function (id) {
        if (room[id] > 0 && (!best || room[id] > room[best]
          || (room[id] === room[best] && parts.item(id).order < parts.item(best).order))) {
          best = id;
        }
      });
      if (!best) {
        break;
      }
      room[best] -= 1;
      trade.slots.push(best);
      added += 1;
    }
    // The rising clicks, one after another.
    for (var i = 0; i < added; i += 1) {
      window.setTimeout(sound.bind(null, 'slot', trade.slots.length - added + i), i * 70);
    }
    renderTrade();
    renderShelf();
    if (!els.tradeGo.disabled) {
      els.tradeGo.focus();
    }
  }

  /**
   * Trade up: the five copies leave and a random shard arrives in one
   * `store` write, then the five spin together into a glowing ball in the
   * middle slot, it bursts into the new item, and that flies to the Parts
   * shelf tab - the trade-up stays open, on the same tab, for the next one.
   */
  function tradeUp() {
    if (!trade || trading || trade.slots.length < TRADE_SIZE) {
      return;
    }
    var slots = trade.slots.slice();
    var result = parts.shards[Math.floor(Math.random() * parts.shards.length)].id;
    // Playing from here: the write's own change doesn't touch the slots.
    trading = true;
    trade.slots = [];
    var done = wallet.updatePressing(function (pressing) {
      var use = used(pressing);
      var need = {};
      slots.forEach(function (id) {
        need[id] = (need[id] || 0) + 1;
      });
      var ok = Object.keys(need).every(function (id) {
        return spareOf(id, pressing, use) >= need[id];
      });
      if (!ok) {
        return false;
      }
      Object.keys(need).forEach(function (id) {
        pressing.parts[id] -= need[id];
        if (pressing.parts[id] <= 0) {
          delete pressing.parts[id];
        }
        if (pressing.fresh[id]) {
          pressing.fresh[id] = Math.min(pressing.fresh[id], pressing.parts[id] || 0);
          if (!pressing.fresh[id]) {
            delete pressing.fresh[id];
          }
        }
      });
      parts.receive(pressing, result);
      return true;
    });
    if (!done) {
      trading = false;
      refuse('Those copies aren’t spare any more');
      renderTrade();
      renderShelf();
      return;
    }
    var item = parts.item(result);
    status('Traded up for ' + item.name + ', a shard');
    playTrade(slots, result).then(function (cardRect) {
      els.stage.querySelectorAll('.trade__fx').forEach(function (node) {
        node.remove();
      });
      trading = false;
      // Ready for the next one straight away: the slots empty, the spares counted again.
      renderAll();
      if (trade && !els.tradeAuto.disabled) {
        els.tradeAuto.focus({ preventScroll: true });
      }
      return flyToShelfTab(result, cardRect);
    });
  }

  function centreIn(node, box) {
    var rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top };
  }

  function frameLoop(duration, step) {
    return new Promise(function (resolve) {
      var start = null;
      function frame(now) {
        start = start === null ? now : start;
        var t = Math.min(1, (now - start) / duration);
        step(t);
        if (t < 1) {
          window.requestAnimationFrame(frame);
        } else {
          resolve();
        }
      }
      window.requestAnimationFrame(frame);
    });
  }

  /** The card the new item bursts into: purple glow, or gold with sparkles for a shard. */
  function resultCard(id) {
    var item = parts.item(id);
    var shard = item.group === 'shard';
    var card = el('div', 'trade__fx trade__result' + (shard ? ' trade__result--shard' : ''));
    card.setAttribute('aria-hidden', 'true');
    var preview = el('div', 'trade__result-preview');
    var record = vinyl.renderPart(id);
    preview.appendChild(record);
    card.appendChild(preview);
    if (shard) {
      for (var i = 0; i < 4; i += 1) {
        card.appendChild(el('span', 'item-flight__sparkle'));
      }
    }
    card.appendChild(el('p', 'trade__result-name', (shard ? 'Shard · ' : '') + item.name));
    return card;
  }

  /** The trade-up's animation (spin, fuse, burst, the result shown), with its sounds. */
  function playTrade(slots, result) {
    var stage = els.stage;
    // The slots emptied (their copies fly out of where they were).
    renderTrade();
    var box = stage.getBoundingClientRect();
    var buttons = Array.prototype.slice.call(els.tradeSlots.querySelectorAll('.trade__slot'));
    var middle = centreIn(buttons[Math.floor(TRADE_SIZE / 2)], box);
    var shard = parts.isShard(result);
    els.tradeGo.disabled = true;
    els.tradeAuto.disabled = true;
    els.tradeCancel.disabled = true;

    var card = resultCard(result);
    card.style.left = middle.x + 'px';
    card.style.top = middle.y + 'px';

    if (reducedMotion()) {
      // No spin: straight to the burst's sound and the new item.
      stage.appendChild(card);
      sound('burst', shard);
      return wait(1600).then(function () {
        return null;
      });
    }

    var SPIN_MS = 1300;
    var FUSE_MS = 340;
    var orbs = slots.map(function (id, index) {
      var from = centreIn(buttons[index], box);
      var orb = el('div', 'trade__fx trade__orb' + (parts.isShard(id) ? ' trade__orb--shard' : ''));
      orb.appendChild(vinyl.renderPart(id));
      stage.appendChild(orb);
      var dx = from.x - middle.x;
      var dy = from.y - middle.y;
      return {
        node: orb,
        r: Math.max(26, Math.sqrt(dx * dx + dy * dy)),
        a: dx || dy ? Math.atan2(dy, dx) : -Math.PI / 2,
      };
    });
    var ball = el('div', 'trade__fx trade__ball');
    ball.style.left = middle.x + 'px';
    ball.style.top = middle.y + 'px';
    stage.appendChild(ball);

    sound('spin', SPIN_MS / 1000);
    return frameLoop(SPIN_MS, function (t) {
      var ease = t * t;
      orbs.forEach(function (orb) {
        var radius = orb.r * (1 - ease);
        var angle = orb.a + Math.PI * 2 * 2.6 * ease;
        var x = middle.x + radius * Math.cos(angle);
        var y = middle.y + radius * Math.sin(angle);
        var scale = 1 - 0.65 * ease;
        orb.node.style.transform = 'translate(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px) translate(-50%, -50%) scale(' + scale.toFixed(3) + ') rotate(' + (ease * 540).toFixed(0) + 'deg)';
        orb.node.style.opacity = t > 0.85 ? String(Math.max(0, (1 - t) / 0.15)) : '1';
      });
      ball.style.opacity = String(Math.min(1, ease * 1.4));
      ball.style.transform = 'translate(-50%, -50%) scale(' + (0.3 + 0.9 * ease).toFixed(3) + ')';
    }).then(function () {
      orbs.forEach(function (orb) {
        orb.node.remove();
      });
      sound('fuse');
      return frameLoop(FUSE_MS, function (t) {
        // Sucked in, glowing brighter.
        ball.style.transform = 'translate(-50%, -50%) scale(' + (1.2 - 0.6 * t).toFixed(3) + ')';
        ball.style.filter = 'brightness(' + (1 + t).toFixed(2) + ')';
      });
    }).then(function () {
      sound('burst', shard);
      ball.classList.add('trade__ball--burst');
      var ring = el('div', 'trade__fx trade__ring' + (shard ? ' trade__ring--shard' : ''));
      ring.style.left = middle.x + 'px';
      ring.style.top = middle.y + 'px';
      stage.appendChild(ring);
      stage.appendChild(card);
      card.animate([
        { transform: 'translate(-50%, -50%) scale(0.3)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(1.12)', opacity: 1, offset: 0.6 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      ], { duration: 380, easing: 'ease-out' });
      return wait(1500).then(function () {
        // Where it is, for its drop onto the tile once the trade-up closes.
        return card.getBoundingClientRect();
      });
    });
  }

  /**
   * The new item's card flying from where it burst (`from`, a rect) to the
   * Parts shelf tab's name, shrinking away into it - gone with the landing
   * pop every flying item makes (the tab itself stays put).
   */
  function flyToShelfTab(id, from) {
    var tab = els.tabShelf;
    if (!from || reducedMotion() || !document.body.animate) {
      sound('land');
      return Promise.resolve();
    }
    var flyer = resultCard(id);
    flyer.classList.remove('trade__fx');
    flyer.classList.add('trade__flyer');
    flyer.style.left = (from.left + from.width / 2) + 'px';
    flyer.style.top = (from.top + from.height / 2) + 'px';
    document.body.appendChild(flyer);
    var to = tab.getBoundingClientRect();
    var dx = to.left + to.width / 2 - (from.left + from.width / 2);
    var dy = to.top + to.height / 2 - (from.top + from.height / 2);
    var scale = 28 / Math.max(1, from.width);
    return new Promise(function (resolve) {
      flyer.animate([
        { transform: 'translate(-50%, -50%)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px)) scale(' + scale.toFixed(3) + ')', opacity: 0.6 },
      ], { duration: 620, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' }).onfinish = function () {
        flyer.remove();
        sound('land');
        resolve();
      };
    });
  }

  /* -------------------------------------------------------- New labels */

  /**
   * Takes in the stored New labels: copies added to store.pressing.fresh
   * since this page last looked (arrived while it's open, here or in
   * another tab) become New on this visit.
   */
  function takeFresh(pressing) {
    Object.keys(pressing.fresh).forEach(function (id) {
      var stored = pressing.fresh[id];
      var seen = ack[id] || 0;
      if (stored > seen) {
        visitNew[id] = (visitNew[id] || 0) + stored - seen;
        delete placed[id];
      }
      ack[id] = stored;
    });
    Object.keys(ack).forEach(function (id) {
      if (!pressing.fresh[id]) {
        delete ack[id];
      }
    });
  }

  /**
   * The page is being left (or hidden): the New labels it has shown go -
   * new for exactly one visit - and a draft still waiting is stored, in
   * one write. Items arriving afterwards keep theirs.
   */
  function leave() {
    var shown = ack;
    ack = {};
    // A name still being typed is kept, in this same write.
    finishNaming(true, { noSave: true });
    window.clearTimeout(saveTimer);
    var waiting = saveTimer;
    saveTimer = 0;
    var stored = isEmpty(draft.recipe) && !draft.name ? null : clone(draft);
    wallet.updatePressing(function (pressing) {
      var changed = false;
      Object.keys(shown).forEach(function (id) {
        if (pressing.fresh[id]) {
          pressing.fresh[id] -= shown[id];
          if (pressing.fresh[id] <= 0) {
            delete pressing.fresh[id];
          }
          changed = true;
        }
      });
      if (waiting && !editing) {
        pressing.draft = stored;
        return true;
      }
      // A pressed record in the mold isn't stored: what was added to it
      // goes back to the shelf, the new-vinyl draft stays as it was.
      return changed;
    });
  }

  /* ------------------------------------------------------------- panel */

  function showPanel(name, focus) {
    panel = name;
    var shelf = name === 'shelf';
    els.tabShelf.setAttribute('aria-selected', shelf ? 'true' : 'false');
    els.tabPressings.setAttribute('aria-selected', shelf ? 'false' : 'true');
    els.tabShelf.tabIndex = shelf ? 0 : -1;
    els.tabPressings.tabIndex = shelf ? -1 : 0;
    els.panelShelf.hidden = !shelf;
    els.panelPressings.hidden = shelf;
    if (focus) {
      (shelf ? els.tabShelf : els.tabPressings).focus();
    }
  }

  /* ---------------------------------------------------- your pressings */

  function formatDate(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /** The pressed records, newest first. */
  function pressedRecords(pressing) {
    return pressing.pressings.slice().sort(function (a, b) {
      return String(b.pressedAt || '').localeCompare(String(a.pressedAt || ''));
    });
  }

  function findPressing(id, pressing) {
    return (pressing || wallet.pressing()).pressings.filter(function (record) {
      return record.id === id;
    })[0] || null;
  }

  /** A card's record starts spinning (hovered, focused, or crossing the screen's middle on touch). */
  function playCard(card) {
    card.node.classList.add('pressing-card--playing');
    vinyl.setPlaying(card.record, true);
  }

  function stopCard(card) {
    card.node.classList.remove('pressing-card--playing');
    vinyl.setPlaying(card.record, false);
  }

  /*
   * Touch screens' stand-in for hovering, as on the Collection: the card
   * crossing the middle of the screen spins its record.
   */
  function watchSpotlight(node) {
    if (!NO_HOVER || reducedMotion() || !window.IntersectionObserver) {
      return;
    }
    if (!spotlight) {
      spotlight = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var card = cards[entry.target.dataset.id];
          if (card) {
            (entry.isIntersecting ? playCard : stopCard)(card);
          }
        });
      }, { rootMargin: '-48% 0px -48% 0px' });
    }
    spotlight.observe(node);
  }

  /*
   * On phones the page itself scrolls the cards, and it can end before
   * the last one's middle reaches that spotlight: the list keeps just
   * enough room after it for that, measured again whenever the page
   * changes height (cards coming and going, the tabs, the press dock).
   */
  function watchSpotlightRoom() {
    if (!NO_HOVER || reducedMotion() || !window.IntersectionObserver) {
      return;
    }
    var queued = false;
    function update() {
      queued = false;
      var list = els.pressingsList;
      var last = list.lastElementChild;
      var room = 0;
      if (PHONE.matches && last && list.offsetParent) {
        var had = parseFloat(list.style.paddingBottom) || 0;
        var rect = last.getBoundingClientRect();
        var below = document.documentElement.scrollHeight - (window.scrollY + rect.top + rect.height / 2);
        room = Math.max(0, Math.ceil(had + window.innerHeight / 2 - below + 4));
      }
      list.style.paddingBottom = room ? room + 'px' : '';
    }
    function queue() {
      if (!queued) {
        queued = true;
        window.requestAnimationFrame(update);
      }
    }
    window.addEventListener('resize', queue);
    if (PHONE.addEventListener) {
      PHONE.addEventListener('change', queue);
    }
    if (window.ResizeObserver) {
      new ResizeObserver(queue).observe(document.body);
    }
    update();
  }

  /**
   * A card in Your pressings: the record with its Test Pressing label, its
   * pattern behind the text, the name, "Pressed <date> · 7 parts" and
   * Press onto album, and in the top-right corner the X that deletes it.
   * Anywhere else on it loads the record into the mold
   * (where its name is renamed, in the mold's heading).
   */
  function buildCard(record) {
    var node = el('article', 'pressing-card');
    node.dataset.id = record.id;
    var stage = el('div', 'pressing-card__record vinyl-stage');
    stage.setAttribute('aria-hidden', 'true');
    var disc = vinyl.renderCustom(record.recipe);
    vinyl.setPlaying(disc, false);
    stage.appendChild(disc);
    node.appendChild(stage);

    var body = el('div', 'pressing-card__body');
    body.appendChild(vinyl.backdropCustom(record.recipe));
    var title = el('h3', 'pressing-card__title');
    var open = el('button', 'pressing-card__open');
    open.type = 'button';
    title.appendChild(open);
    body.appendChild(title);
    var meta = el('p', 'pressing-card__meta');
    body.appendChild(meta);
    var actions = el('div', 'pressing-card__actions');
    var onto = el('button', 'button button--primary pressing-card__onto', 'Press onto album');
    onto.type = 'button';
    onto.dataset.action = 'onto';
    actions.appendChild(onto);
    body.appendChild(actions);
    node.appendChild(body);
    var remove = el('button', 'icon-button pressing-card__delete');
    remove.type = 'button';
    remove.dataset.action = 'delete';
    remove.title = 'Delete';
    remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
      + 'stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" />'
      + '<line x1="6" y1="6" x2="18" y2="18" /></svg>';
    node.appendChild(remove);

    var colors = vinyl.glowColorsAny({ custom: true, recipe: record.recipe });
    node.style.setProperty('--record-glow', colors.glow);
    node.style.setProperty('--record-accent', colors.accent);

    var card = {
      node: node, record: disc, open: open, meta: meta, onto: onto, remove: remove,
      sig: JSON.stringify([record.recipe, record.pressedAt]),
    };
    if (!NO_HOVER) {
      node.addEventListener('pointerenter', function (event) {
        if (event.pointerType !== 'touch') {
          playCard(card);
        }
      });
      node.addEventListener('pointerleave', function () {
        stopCard(card);
      });
      node.addEventListener('focusin', function () {
        playCard(card);
      });
      node.addEventListener('focusout', function (event) {
        if (!node.contains(event.relatedTarget)) {
          stopCard(card);
        }
      });
    }
    watchSpotlight(node);
    if (offscreen) {
      offscreen.observe(node);
    }
    return card;
  }

  /** A card's text brought up to date (its name can change without the card being rebuilt). */
  function paintCard(card, record) {
    card.name = record.name;
    card.open.textContent = record.name;
    card.open.setAttribute('aria-label', 'Add parts to ' + record.name);
    card.meta.textContent = 'Pressed ' + formatDate(record.pressedAt) + ' · ' + plural(partCount(record.recipe), 'part', 'parts');
    card.onto.setAttribute('aria-label', 'Press ' + record.name + ' onto an album');
    card.remove.setAttribute('aria-label', 'Delete ' + record.name);
    var current = !!(editing && editing.id === record.id);
    card.node.classList.toggle('pressing-card--editing', current);
    card.open.setAttribute('aria-current', current ? 'true' : 'false');
  }

  /**
   * Your pressings: a card per record, newest first (kept and only
   * repainted while the record doesn't change), and the line to the
   * custom vinyls already in the Collection. Held while a deleted record's
   * card tears apart, so its gap only closes once the halves are gone.
   */
  /** A name or search folded for matching: lower case, accents off. */
  function foldText(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  /** Whether the record's name holds every word of Your pressings' search. */
  function nameMatches(record) {
    var words = foldText(pressingsQuery).split(/\s+/).filter(Boolean);
    var name = foldText(record.name);
    return words.every(function (word) {
      return name.indexOf(word) !== -1;
    });
  }

  function renderPressings() {
    if (tearingCards) {
      return;
    }
    var pressing = wallet.pressing();
    var all = pressedRecords(pressing);
    var records = all.filter(nameMatches);
    els.pressingsEmpty.hidden = all.length > 0;
    // The search only once there's something to search (kept while it's in use).
    els.pressingsSearchBox.hidden = !all.length && !pressingsQuery;
    var noMatch = all.length && !records.length ? 'No pressings match “' + pressingsQuery.trim() + '”.' : '';
    els.pressingsNoMatch.textContent = noMatch;
    els.pressingsNoMatch.hidden = !noMatch;
    var keep = {};
    // Every record keeps its card (built once); only the matching ones are listed.
    all.forEach(function (record) {
      var card = cards[record.id];
      var sig = JSON.stringify([record.recipe, record.pressedAt]);
      if (card && card.sig !== sig) {
        dropCard(record.id);
        card = null;
      }
      if (!card) {
        card = buildCard(record);
        cards[record.id] = card;
      }
      paintCard(card, record);
      keep[record.id] = true;
    });
    var nodes = records.map(function (record) {
      return cards[record.id].node;
    });
    Object.keys(cards).forEach(function (id) {
      if (!keep[id]) {
        dropCard(id);
      }
    });
    var current = Array.prototype.slice.call(els.pressingsList.children);
    var same = current.length === nodes.length && current.every(function (node, index) {
      return node === nodes[index];
    });
    if (!same) {
      els.pressingsList.replaceChildren.apply(els.pressingsList, nodes);
    }
  }

  function dropCard(id) {
    var card = cards[id];
    if (!card) {
      return;
    }
    if (spotlight) {
      spotlight.unobserve(card.node);
    }
    if (offscreen) {
      offscreen.unobserve(card.node);
    }
    card.node.remove();
    delete cards[id];
  }

  /** The card of `id` lights up briefly and comes into view. */
  function highlightCard(id) {
    var card = cards[id];
    if (!card) {
      return;
    }
    card.node.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    card.node.classList.remove('pressing-card--highlight');
    void card.node.offsetWidth;
    card.node.classList.add('pressing-card--highlight');
    card.onto.focus({ preventScroll: true });
  }

  /** Asks, in the app's confirm dialog, before the pressed record `id` is deleted. */
  function confirmDelete(id) {
    var record = findPressing(id);
    if (!record || pressBusy || ontoBusy) {
      return;
    }
    MusicHub.confirmDialog.open({
      title: 'Delete ' + record.name + '?',
      text: 'The record is gone for good: the parts and coins it was pressed from aren’t given back, '
        + 'and this can’t be undone.',
      action: 'Delete',
    }).then(function (confirmed) {
      if (confirmed === true) {
        deletePressing(id);
      }
    });
  }

  /**
   * Deletes the pressed record `id` from Your pressings - stored straight
   * away, so leaving mid-tear loses nothing - and tears its card in two, as
   * the Collection tears a removed vinyl (tear.js). Lying in the press, it
   * leaves the mold; loaded into it, the mold falls back to the new vinyl
   * (cleanEditing).
   */
  function deletePressing(id) {
    if (pressBusy || ontoBusy) {
      return;
    }
    var record = findPressing(id);
    if (!record) {
      return;
    }
    if (naming) {
      finishNaming(true);
    }
    if (pressed && pressed.id === id) {
      endPress();
    }
    var card = cards[id];
    var torn = card && card.node.isConnected && MusicHub.tear
      ? MusicHub.tear.apart(card.node) : Promise.resolve();
    tearingCards += 1;
    var done = wallet.updatePressing(function (pressing) {
      var index = pressing.pressings.findIndex(function (stored) {
        return stored.id === id;
      });
      if (index === -1) {
        return false;
      }
      pressing.pressings.splice(index, 1);
      return true;
    });
    status(done ? record.name + ' deleted' : 'That record isn’t in Your pressings any more');
    torn.catch(function (err) {
      console.warn('Could not tear up the record', err);
    }).then(function () {
      tearingCards -= 1;
      renderPressings();
    });
  }

  /* --------------------------------------------- adding to a pressed one */

  /**
   * Loads the pressed record `id` into the mold to add parts to: all of it
   * locked, the heading its name. The new-vinyl draft stays stored
   * as it is (a pending save of it is made first).
   */
  function loadRecord(id) {
    if (pressBusy || trading) {
      return;
    }
    settlePress();
    var record = findPressing(id);
    if (!record) {
      return;
    }
    if (trade) {
      closeTrade();
    }
    if (!(editing && editing.id === id)) {
      finishNaming(true);
      if (!editing && saveTimer) {
        saveDraft();
      }
      editing = { id: id, name: record.name };
      draft = { name: null, recipe: lockedRecipe(record.recipe) };
      selected = null;
      resetHistory();
      renderAll();
      status('Editing ' + record.name + ': add parts from the shelf, then Press vinyl');
    }
    showMold();
  }

  /** A pressed record off the mold: back to the stored draft - the parts added to the record back on the shelf. */
  function exitEditing() {
    if (!editing || pressBusy) {
      return;
    }
    finishNaming(true);
    var pressing = wallet.pressing();
    editing = null;
    draft = cleanDraft(pressing.draft, pressing.parts);
    selected = null;
    resetHistory();
    renderAll();
    status('Taken off the mold - back to the new vinyl');
    els.moldTitle.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  /** The mold scrolled into view (on phones it's above the panel). */
  function showMold() {
    var rect = els.mold.getBoundingClientRect();
    if (rect.top < 0 || rect.top > window.innerHeight * 0.6) {
      els.moldTitle.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  /**
   * The loaded pressed record after a change elsewhere: gone (pressed onto
   * an album, all data cleared) - back to the new vinyl; otherwise its added
   * parts kept within what the shelf still holds beside the stored draft.
   * True when the mold changed.
   */
  function cleanEditing(pressing) {
    var record = findPressing(editing.id, pressing);
    if (!record) {
      editing = null;
      draft = cleanDraft(pressing.draft, pressing.parts);
      selected = null;
      return true;
    }
    editing.name = record.name;
    var home = homeUse(pressing);
    var use = {};
    var changed = false;
    ['patterns', 'shards', 'effects'].forEach(function (slot) {
      draft.recipe[slot] = draft.recipe[slot].filter(function (entry) {
        if (entry.locked) {
          return true;
        }
        use[entry.part] = (use[entry.part] || 0) + 1;
        if (use[entry.part] <= (pressing.parts[entry.part] || 0) - (home[entry.part] || 0)) {
          return true;
        }
        changed = true;
        return false;
      });
    });
    if (changed) {
      selected = null;
    }
    return changed;
  }

  function onPressingsClick(event) {
    var node = event.target.closest('.pressing-card');
    if (!node) {
      return;
    }
    var id = node.dataset.id;
    var button = event.target.closest('button');
    if (button && button.dataset.action === 'onto') {
      pressOntoAlbum(id);
      return;
    }
    if (button && button.dataset.action === 'delete') {
      confirmDelete(id);
      return;
    }
    loadRecord(id);
  }

  /* ------------------------------------------------------------ render */

  function renderAll() {
    renderMold();
    renderRecipe();
    renderPress();
    renderShelf();
    renderPressings();
    renderTrade();
  }

  /** The stored state changed (here, in another tab): counts again, the draft kept within what's held. */
  function onWalletChange() {
    var pressing = wallet.pressing();
    takeFresh(pressing);
    if (editing) {
      if (cleanEditing(pressing)) {
        // Gone from Your pressings: the new vinyl's own history starts over.
        if (editing) {
          rebaseHistory();
        } else {
          resetHistory();
        }
        renderMold();
        renderRecipe();
      }
      renderHeading();
    } else {
      var before = JSON.stringify(draft.recipe);
      var cleaned = cleanDraft(draft, pressing.parts);
      if (JSON.stringify(cleaned.recipe) !== before) {
        // Copies taken away elsewhere (a trade in another tab): the mold lets go of them.
        draft.recipe = cleaned.recipe;
        selected = null;
        rebaseHistory();
        renderMold();
        renderRecipe();
      }
    }
    renderPress();
    renderShelf();
    renderPressings();
    if (trade && !trading) {
      fitTrade(pressing);
    }
  }

  /** The trade-up's slots kept to the spare copies left (the mold took some back). */
  function fitTrade(pressing) {
    var use = used(pressing);
    var fits = {};
    trade.slots = trade.slots.filter(function (id) {
      fits[id] = (fits[id] || 0) + 1;
      return spareOf(id, pressing, use) >= fits[id];
    });
    renderTrade();
  }

  function onItems(event) {
    var ids = (event.detail && event.detail.ids) || [];
    window.setTimeout(function () {
      ids.forEach(function (id) {
        var tile = tiles[id] && tiles[id].node;
        if (tile && tile.isConnected && !reducedMotion()) {
          tile.classList.remove('part-tile--arrived');
          void tile.offsetWidth;
          tile.classList.add('part-tile--arrived');
        }
      });
    }, 0);
  }

  function bind() {
    els.mold.addEventListener('pointerdown', onMoldDown);
    els.mold.addEventListener('pointermove', onMoldMove);
    els.mold.addEventListener('pointerup', onMoldUp);
    els.mold.addEventListener('pointercancel', onMoldCancel);
    els.mold.addEventListener('keydown', onTurnKey);
    els.recipe.addEventListener('keydown', function (event) {
      if (event.target.closest('.recipe-row__select') && !onMoveKey(event)) {
        onTurnKey(event);
      }
    });
    els.recipe.addEventListener('click', onRecipeClick);
    els.recipe.addEventListener('pointerdown', onCardDown);
    els.remix.addEventListener('click', remix);
    els.spin.addEventListener('click', toggleSpin);
    els.clear.addEventListener('click', clearMold);
    els.undo.addEventListener('click', undo);
    els.redo.addEventListener('click', redo);
    document.addEventListener('keydown', onHistoryKey);

    els.moldName.addEventListener('click', startNaming);
    els.moldNameField.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        finishNaming(true, { focus: true });
      } else if (event.key === 'Escape') {
        // Only the naming is left, not the selection, the trade-up or a dialog.
        event.preventDefault();
        event.stopPropagation();
        finishNaming(false, { focus: true });
      }
    });
    els.moldNameField.addEventListener('blur', function () {
      finishNaming(true);
    });
    els.pressButton.addEventListener('click', press);
    els.pressDockButton.addEventListener('click', press);
    els.recipeToggle.addEventListener('click', function () {
      openRecipe(!els.recipeSection.classList.contains('recipe--open'));
    });

    // The press on the mold: the mold and the recipe wait while it plays;
    // afterwards, used again, they keep the record for later first.
    [els.mold, els.recipeSection].forEach(function (node) {
      ['pointerdown', 'keydown', 'click'].forEach(function (type) {
        node.addEventListener(type, function (event) {
          if ((type === 'keydown' && /^(Tab|Shift|Control|Alt|Meta)$/.test(event.key))
            || event.target.closest('.recipe__toggle')) {
            return;
          }
          if (pressBusy) {
            event.preventDefault();
            event.stopImmediatePropagation();
          } else if (type !== 'click') {
            settlePress();
          }
        }, true);
      });
    });
    els.pressKeep.addEventListener('click', keepForLater);
    els.pressOnto.addEventListener('click', pressResultOnto);
    // The onto dialog: nothing closes it while the cover drops.
    els.ontoDialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      closeOnto();
    });
    els.ontoDialog.addEventListener('close', function () {
      resetOnto();
      els.ontoRecord.replaceChildren();
      els.tabPressings.focus({ preventScroll: true });
    });

    els.pressingsList.addEventListener('click', onPressingsClick);
    [els.tabShelf, els.tabPressings].forEach(function (tab) {
      tab.addEventListener('click', function () {
        showPanel(tab === els.tabShelf ? 'shelf' : 'pressings');
      });
      tab.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          var next = event.key === 'Home' ? 'shelf' : event.key === 'End' ? 'pressings'
            : panel === 'shelf' ? 'pressings' : 'shelf';
          showPanel(next, true);
        }
      });
    });

    els.shelfTabs.addEventListener('click', function (event) {
      var tab = event.target.closest('[data-kind]');
      if (tab) {
        showCategory(tab.dataset.kind);
      }
    });
    els.shelfTabs.addEventListener('keydown', onShelfTabsKey);
    els.search.addEventListener('input', function () {
      query = els.search.value;
      els.searchClear.hidden = !query;
      renderShelf();
    });
    els.pressingsSearch.addEventListener('input', function () {
      pressingsQuery = els.pressingsSearch.value;
      els.pressingsSearchClear.hidden = !pressingsQuery;
      renderPressings();
    });
    els.pressingsSearchClear.addEventListener('click', function () {
      pressingsQuery = '';
      els.pressingsSearch.value = '';
      els.pressingsSearchClear.hidden = true;
      renderPressings();
      els.pressingsSearch.focus();
    });
    els.searchClear.addEventListener('click', function () {
      query = '';
      els.search.value = '';
      els.searchClear.hidden = true;
      renderShelf();
      els.search.focus();
    });
    els.grid.addEventListener('pointerdown', onTileDown);
    els.grid.addEventListener('click', onTileClick);
    els.grid.addEventListener('contextmenu', function (event) {
      // A long press picks a tile up rather than opening the menu.
      if (event.target.closest('.part-tile') && drag && drag.touch) {
        event.preventDefault();
      }
    });

    els.tradeOpen.addEventListener('click', openTrade);
    els.tradeCancel.addEventListener('click', closeTrade);
    els.tradeAuto.addEventListener('click', autoFill);
    els.tradeGo.addEventListener('click', tradeUp);
    els.tradeSlots.addEventListener('click', function (event) {
      var slot = event.target.closest('.trade__slot--filled');
      if (slot) {
        tradeTakeBack(Number(slot.dataset.index));
      }
    });
    document.addEventListener('keydown', function (event) {
      // Escape keeps the record out of the press for later.
      if (event.key === 'Escape' && pressed && !pressBusy && !event.defaultPrevented
        && !document.querySelector('dialog[open]')) {
        keepForLater();
        return;
      }
      if (event.key === 'Escape' && trade && !trading && !event.defaultPrevented) {
        if (document.querySelector('dialog[open]')) {
          return;
        }
        closeTrade();
      }
    });

    document.addEventListener('musichub:walletchange', onWalletChange);
    document.addEventListener('musichub:items', onItems);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        leave();
      }
    });
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) {
        // Back from the cache: a new visit, with what's new now.
        visitNew = {};
        placed = {};
        ack = {};
        takeFresh(wallet.pressing());
        renderShelf();
      }
    });
  }

  MusicHub.sync.ready(function () {
    var root = document.querySelector('.pressing');
    if (!root) {
      return;
    }
    [
      ['mold', 'mold'], ['moldRecord', 'mold-record'], ['overlay', 'mold-overlay'],
      ['status', 'mold-status'], ['remix', 'mold-remix'], ['clear', 'mold-clear'], ['spin', 'mold-spin'],
      ['undo', 'mold-undo'], ['redo', 'mold-redo'],
      ['moldName', 'mold-name'], ['moldNameText', 'mold-name-text'], ['moldNameField', 'mold-name-field'],
      ['press', 'press'], ['pressButton', 'press-button'], ['pressShort', 'press-short'],
      ['recipe', 'recipe-list'], ['recipeEmpty', 'recipe-empty'], ['recipeTitle', 'recipe-title'],
      ['recipeSection', 'recipe'], ['recipeToggle', 'recipe-toggle'], ['recipeToggleText', 'recipe-toggle-text'],
      ['pressDock', 'press-dock'], ['pressDockButton', 'press-dock-button'],
      ['tabShelf', 'tab-shelf'], ['tabPressings', 'tab-pressings'], ['panelShelf', 'panel-shelf'],
      ['panelPressings', 'panel-pressings'], ['pressingsEmpty', 'pressings-empty'],
      ['pressingsSearchBox', 'pressings-search-box'], ['pressingsSearch', 'pressings-search'],
      ['pressingsSearchClear', 'pressings-search-clear'], ['pressingsNoMatch', 'pressings-no-match'],
      ['shelfTabs', 'shelf-tabs'], ['toolbar', 'shelf-toolbar'], ['search', 'shelf-search'],
      ['searchClear', 'shelf-search-clear'],
      ['tradeOpen', 'trade-open'], ['tradeNeeds', 'trade-needs'], ['trade', 'trade'], ['stage', 'trade-stage'],
      ['tradeSlots', 'trade-slots'], ['tradeAuto', 'trade-auto'], ['tradeCancel', 'trade-cancel'], ['tradeGo', 'trade-go'],
      ['empty', 'shelf-empty'], ['noMatch', 'shelf-no-match'], ['grid', 'shelf-grid'],
      ['moldTitle', 'mold-title'],
      ['pressingsList', 'pressings-list'],
      ['pressMelt', 'press-melt'], ['pressDisc', 'press-disc'], ['pressRecord', 'press-record'], ['pressHeat', 'press-heat'],
      ['pressSheen', 'press-sheen'], ['pressFlash', 'press-flash'], ['pressFlashRing', 'press-flash-ring'],
      ['pressKerf', 'press-kerf'],
      ['pressPuck', 'press-puck'], ['pressBlade', 'press-blade'], ['pressGlow', 'press-glow'], ['pressPlate', 'press-plate'],
      ['pressSteamLeft', 'press-steam-left'], ['pressSteamRight', 'press-steam-right'], ['pressNeedle', 'press-needle'],
      ['pressResult', 'press-result'], ['pressKeep', 'press-keep'], ['pressOnto', 'press-onto'],
      ['ontoDialog', 'onto-dialog'], ['ontoClose', 'onto-close'], ['ontoRecord', 'onto-record'],
      ['ontoCover', 'onto-cover'], ['ontoFlash', 'onto-flash'], ['ontoResult', 'onto-result'],
      ['ontoName', 'onto-name'], ['ontoAlbum', 'onto-album'], ['ontoCollection', 'onto-collection'],
    ].forEach(function (pair) {
      els[pair[0]] = document.getElementById(pair[1]);
    });

    var pressing = wallet.pressing();
    var stored = pressing.draft;
    draft = cleanDraft(stored, pressing.parts);
    if (stored && JSON.stringify(draft.recipe) !== JSON.stringify(stored.recipe)) {
      // Parts it held are gone (traded away elsewhere): stored as it is now.
      saveDraft();
    }
    takeFresh(pressing);
    // The page opens on New when something is, else on the bases.
    var anyNew = Object.keys(visitNew).some(function (id) {
      var item = parts.item(id);
      return item && !item.standard && pressing.parts[id];
    });
    category = anyNew ? NEW_TAB.kind : 'base';

    watchPreviews();
    // Your pressings' records hold their animations while scrolled away.
    offscreen = vinyl.pauseOffscreen([]);
    bind();
    showPanel('shelf');
    selectTop();
    resetHistory();
    renderAll();
    watchPressButton();
    watchSpotlightRoom();
  });

  MusicHub.pressing = {
    PRESS_PRICE: PRESS_PRICE,
    draft: function () {
      return clone(draft);
    },
    render: function () {
      renderAll();
    },
    // Press onto an album: the album picker for the pressed record `id`, then into the Collection.
    pressOntoAlbum: function (id) {
      pressOntoAlbum(id);
    },
    // The pressed record loaded into the mold ({ id, name }), or null.
    editing: function () {
      return editing ? { id: editing.id, name: editing.name } : null;
    },
    // A pressed record flying from `from` (a DOMRect) to the Your pressings tab.
    flyToTab: flyToTab,
  };
})(window.MusicHub);
