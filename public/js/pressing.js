/*
 * The Pressing page (/pressing): where the items earned around the app
 * (vinyl-parts.js grant()) are built into records. Opening it clears the
 * navbar's badge of new items; while it's open, items arriving still fly to
 * its tab but don't count on the badge.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  function plural(count, one, many) {
    return count + ' ' + (count === 1 ? one : many);
  }

  /** How many items are on the shelf, and how many different ones. */
  function renderSummary() {
    var node = document.getElementById('pressing-summary');
    if (!node) {
      return;
    }
    var parts = MusicHub.wallet.pressing().parts;
    var ids = Object.keys(parts);
    var total = ids.reduce(function (sum, id) {
      return sum + parts[id];
    }, 0);
    node.textContent = total
      ? plural(total, 'item', 'items') + ' on your shelf, ' + plural(ids.length, 'different one', 'different ones') + '.'
      : 'No items yet. Earn them by rating albums, attending concerts, adding setlists to playlists, '
        + 'listening on your record player or on the Wheel of Fortune.';
  }

  MusicHub.sync.ready(function () {
    MusicHub.vinylParts.clearBadge();
    renderSummary();
    document.addEventListener('musichub:walletchange', renderSummary);
  });
})(window.MusicHub);
