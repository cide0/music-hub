/*
 * Settings: the sound switches, the Concerts page's cities, the Google login state, the Google Drive sync, the Gallery's
 * Drive folder, the Spotify playlists' refresh, the Setlists page's default playlist,
 * the Collection record player's playlists (and which of them are rotation playlists),
 * the Discogs username, and the Export / Import / Clear data controls. Every choice made here is saved
 * through MusicHub.storage.setSetting, so it travels with Export / Import.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  function initDataControls() {
    var exportButton = document.getElementById('export-data');
    var importButton = document.getElementById('import-data');
    var fileInput = document.getElementById('import-file');
    var clearButton = document.getElementById('clear-all-data');

    exportButton.addEventListener('click', function () {
      MusicHub.storage.exportData();
    });

    importButton.addEventListener('click', function () {
      fileInput.click();
    });

    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) {
        return;
      }
      MusicHub.storage
        .importDataFromFile(file)
        .then(function (imported) {
          if (imported) {
            window.location.reload();
          }
        })
        .catch(function (err) {
          MusicHub.notice.flash(document.getElementById('import-error'), 'Import failed: ' + err.message);
        })
        .then(function () {
          // Allow picking the same file again.
          fileInput.value = '';
        });
    });

    clearButton.addEventListener('click', function () {
      MusicHub.confirmDialog.open({
        title: 'Clear all saved data?',
        text: 'All of Music Hub\u2019s saved data is removed from this browser: the concert list, '
          + 'the artist graph, your concert history, the Discogs releases, your album history, '
          + 'these settings - and your coins, bought Store items, vinyl collection, Wheel of Fortune, '
          + 'Pressing parts, pressings and custom records too. Only your Spotify and Google logins stay. '
          + (MusicHub.sync.status().enabled
            ? 'Google Drive sync is on, so it\u2019s also deleted from your Google Drive and '
              + 'removed from your other synced devices. '
            : '')
          + 'Export your data first if you want to keep a copy. This cannot be undone.',
        action: 'Clear all data',
      }).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        clearButton.disabled = true;
        // Deleting the Drive copy has to finish before the reload cuts it
        // off (if it fails, the next sync retries it).
        MusicHub.sync.clearAll().then(function () {
          // Same as after an import: every control re-reads the now empty store.
          window.location.reload();
        });
      });
    });
  }

  function renderGoogleState() {
    var connected = MusicHub.google.isConnected();
    document.getElementById('google-status').classList.toggle('settings-account__status--on', connected);
    var text = 'Not logged in';
    if (connected) {
      // A login from before a permission was added, or one with it unticked.
      var missing = [];
      if (!MusicHub.google.hasDriveAccess()) {
        missing.push('Google Drive sync');
      }
      if (!MusicHub.google.hasFolderAccess()) {
        missing.push('your Gallery folder');
      }
      text = missing.length
        ? 'Logged in without access to ' + missing.join(' and ') + ' - log out and in again to allow it'
        : 'Logged in';
    }
    document.getElementById('google-status-text').textContent = text;
    document.getElementById('google-login').hidden = connected;
    document.getElementById('google-logout').hidden = !connected;
    renderSyncState();
  }

  function initGoogleControls() {
    document.getElementById('google-login').addEventListener('click', function () {
      // Comes back to this page once Google is done.
      MusicHub.google.connect();
    });
    document.getElementById('google-logout').addEventListener('click', function () {
      MusicHub.google.disconnect();
      renderGoogleState();
    });

    // Logging in or out in another tab shows up here too.
    window.addEventListener('storage', function (event) {
      if (event.key === null || event.key === 'googleAuth') {
        renderGoogleState();
      }
    });

    renderGoogleState();
  }

  /* ------------------------------------------------------ drive sync */

  function formatSyncTime(ms) {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms));
  }

  function syncStatusText(sync) {
    if (!sync.available) {
      return 'Off - not available in local development';
    }
    if (sync.running) {
      return 'Syncing\u2026';
    }
    if (!sync.enabled) {
      if (!sync.hasDriveAccess) {
        return sync.turnedOff ? 'Off - log in to Google first' : 'Off - turns on when you log in to Google';
      }
      return 'Off';
    }
    if (!sync.hasDriveAccess) {
      return 'Paused - log in to Google to go on';
    }
    if (sync.pending) {
      return 'On - ' + sync.pending + (sync.pending === 1 ? ' change' : ' changes') + ' waiting to upload';
    }
    return sync.lastSyncAt ? 'On - last synced ' + formatSyncTime(sync.lastSyncAt) : 'On';
  }

  function renderSyncState() {
    var statusEl = document.getElementById('sync-status');
    if (!statusEl) {
      return;
    }
    var sync = MusicHub.sync.status();
    var active = sync.available && sync.enabled && sync.hasDriveAccess;

    statusEl.classList.toggle('settings-account__status--on', active);
    document.getElementById('sync-status-text').textContent = syncStatusText(sync);

    var enableButton = document.getElementById('sync-enable');
    enableButton.hidden = !sync.available || sync.enabled;
    enableButton.disabled = !sync.hasDriveAccess || sync.running;
    document.getElementById('sync-now').hidden = !active;
    document.getElementById('sync-now').disabled = sync.running;
    document.getElementById('sync-disable').hidden = !sync.available || !sync.enabled;

    // Fades out on its own (notice.js), once for each new error.
    var error = document.getElementById('sync-error');
    var text = sync.available && sync.enabled && sync.lastError
      ? 'The last sync failed: ' + sync.lastError
      : '';
    if (text !== (error.dataset.shown || '')) {
      if (text) {
        MusicHub.notice.flash(error, text);
      } else {
        MusicHub.notice.hide(error);
      }
    }
    error.dataset.shown = text;
  }

  function initSyncControls() {
    document.getElementById('sync-enable').addEventListener('click', function () {
      MusicHub.sync.turnOn().catch(function (err) {
        MusicHub.notice.flash(document.getElementById('sync-error'), 'Couldn\u2019t turn on sync: ' + err.message);
      });
    });

    document.getElementById('sync-now').addEventListener('click', function () {
      MusicHub.sync.syncNow().then(function (result) {
        if (result && result.downloaded.length) {
          // Every control re-reads what was just downloaded.
          window.location.reload();
        }
      });
    });

    document.getElementById('sync-disable').addEventListener('click', function () {
      MusicHub.sync.disable();
    });

    document.addEventListener(MusicHub.sync.CHANGE_EVENT, renderSyncState);
    // Turned on or off in another tab.
    window.addEventListener('storage', function (event) {
      if (event.key === null || event.key === 'syncState') {
        renderSyncState();
      }
    });

    renderSyncState();
  }

  var DEFAULT_PLAYLIST_SETTING = 'setlistDefaultPlaylist';

  /* --------------------------------------------------- gallery folder */

  // The Drive folder the Gallery fills itself from (concert-history.js).
  var GALLERY_FOLDER_SETTING = 'galleryDriveFolderId';

  /**
   * A Drive folder id from what was pasted: a folder link
   * (drive.google.com/drive/folders/<id>, also with /u/0/), an "?id=" link,
   * or the bare id. Null when it's none of these.
   */
  function parseDriveFolderId(value) {
    var text = String(value || '').trim();
    var match = text.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || text.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    if (match) {
      return match[1];
    }
    return /^[A-Za-z0-9_-]{10,}$/.test(text) ? text : null;
  }

  function initGalleryFolder() {
    var form = document.getElementById('gallery-folder-form');
    var input = document.getElementById('gallery-folder');
    var clearButton = document.getElementById('gallery-folder-clear');
    var error = document.getElementById('gallery-folder-error');
    var saved = document.getElementById('gallery-folder-saved');

    function confirmSaved(text) {
      MusicHub.notice.hide(error);
      MusicHub.notice.flash(saved, text);
    }

    var current = MusicHub.storage.getSetting(GALLERY_FOLDER_SETTING, null);
    input.value = current ? 'https://drive.google.com/drive/folders/' + current : '';
    clearButton.hidden = !current;

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var folderId = parseDriveFolderId(input.value);
      if (!folderId) {
        MusicHub.notice.hide(saved);
        MusicHub.notice.flash(error, input.value.trim()
          ? 'That doesn\u2019t look like a Google Drive folder link.'
          : 'Paste the link of a Google Drive folder first.');
        return;
      }
      MusicHub.storage.setSetting(GALLERY_FOLDER_SETTING, folderId);
      input.value = 'https://drive.google.com/drive/folders/' + folderId;
      clearButton.hidden = false;
      confirmSaved('Saved \u2014 the Gallery uses this folder.');
    });

    clearButton.addEventListener('click', function () {
      MusicHub.storage.setSetting(GALLERY_FOLDER_SETTING, null);
      input.value = '';
      clearButton.hidden = true;
      confirmSaved('Saved \u2014 the Gallery uses the \u201cConcerts\u201d folder at the top of your My Drive.');
    });
  }

  function initDefaultPlaylist() {
    var root = document.getElementById('default-playlist-picker');
    var message = document.getElementById('default-playlist-message');
    var clearButton = document.getElementById('default-playlist-clear');
    var saved = document.getElementById('default-playlist-saved');
    function confirmSaved(text) {
      MusicHub.notice.flash(saved, text);
    }

    // Fades out on its own (notice.js).
    function showMessage(text) {
      if (!text) {
        MusicHub.notice.hide(message);
      } else {
        MusicHub.notice.flash(message, text);
      }
    }

    // Stored as { id, name }: the name lets the page say which playlist it
    // was if it has since gone missing.
    var picker = MusicHub.playlistPicker.create(root, {
      onChange: function (playlist) {
        MusicHub.storage.setSetting(DEFAULT_PLAYLIST_SETTING, { id: playlist.id, name: playlist.name });
        showMessage('');
        clearButton.hidden = false;
        confirmSaved('Saved — “' + playlist.name + '” is now the default.');
      },
    });

    clearButton.addEventListener('click', function () {
      MusicHub.storage.setSetting(DEFAULT_PLAYLIST_SETTING, null);
      picker.clear();
      showMessage('');
      clearButton.hidden = true;
      confirmSaved('Saved — no default playlist.');
    });

    // Read from the stored list only - the refresh button above is the one
    // place that asks Spotify for it.
    function render() {
      var playlists = MusicHub.playlists.list();
      var current = MusicHub.storage.getSetting(DEFAULT_PLAYLIST_SETTING, null);
      clearButton.hidden = !(current && current.id);
      if (!playlists) {
        root.hidden = true;
        showMessage('Fetch your playlists first, with the refresh button above.');
        return;
      }
      if (!playlists.length) {
        root.hidden = true;
        showMessage('You don’t have any editable playlists yet — create one in Spotify, then refresh your playlists above.');
        return;
      }
      showMessage('');
      picker.setPlaylists(playlists);
      root.hidden = false;

      if (!current || !current.id) {
        picker.clear();
        return;
      }
      if (!picker.select(current.id)) {
        showMessage('Your default playlist “' + current.name + '” isn’t available any more '
          + '(deleted, or no longer yours to edit). Choose another one.');
      }
    }

    document.addEventListener(MusicHub.playlists.CHANGE_EVENT, render);
    render();
  }

  /* ------------------------------------------------ collection playlists */

  /**
   * The playlists the record player's + puts a song on (song-playlists.js),
   * ticked in a list of every stored playlist, Liked Songs first. Stored
   * as [{ id, name, rotation? }] - the names say which ones have since gone
   * missing; `rotation` makes a ticked playlist (never Liked Songs) a
   * rotation playlist keeping that many songs, set under its row.
   */
  function initCollectionPlaylists() {
    var wrap = document.getElementById('collection-playlists-wrap');
    var message = document.getElementById('collection-playlists-message');
    var saved = document.getElementById('collection-playlists-saved');
    var error = document.getElementById('collection-playlists-error');
    var SETTING = MusicHub.songPlaylists.SETTING;
    // A playlist turned into a rotation one with no song count known yet.
    var DEFAULT_ROTATION = 10;

    function stored() {
      var chosen = MusicHub.storage.getSetting(SETTING, null);
      return Array.isArray(chosen) ? chosen : [];
    }

    function songs(count) {
      return count + (count === 1 ? ' song' : ' songs');
    }

    /** Sets (or, with null, clears) a chosen playlist's rotation limit. */
    function saveRotation(playlist, limit) {
      var next = stored().map(function (entry) {
        if (entry.id !== playlist.id) {
          return entry;
        }
        var changed = { id: entry.id, name: entry.name };
        if (limit) {
          changed.rotation = limit;
        }
        return changed;
      });
      MusicHub.storage.setSetting(SETTING, next);
      MusicHub.notice.hide(error);
      MusicHub.notice.flash(saved, limit
        ? 'Saved \u2014 \u201c' + playlist.name + '\u201d keeps the newest ' + songs(limit) + '.'
        : 'Saved \u2014 \u201c' + playlist.name + '\u201d is a normal playlist again.');
    }

    /**
     * A ticked playlist's rotation: the Rotation switch in its row, before
     * the tick, and under the row, while it's on, how many songs it keeps.
     */
    function rotationControls(playlist, checked) {
      if (!checked || playlist.liked) {
        return null;
      }
      var limit = MusicHub.songPlaylists.rotationOf(playlist.id);
      var idBase = 'rotation-' + playlist.id;

      var toggle = document.createElement('label');
      toggle.className = 'switch rotation__switch';
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!limit;
      input.setAttribute('aria-label', 'Rotation playlist: ' + playlist.name);
      var track = document.createElement('span');
      track.className = 'switch__track';
      var thumb = document.createElement('span');
      thumb.className = 'switch__thumb';
      track.appendChild(thumb);
      var text = document.createElement('span');
      text.className = 'switch__label';
      text.textContent = 'Rotation';
      toggle.appendChild(input);
      toggle.appendChild(track);
      toggle.appendChild(text);

      var box = document.createElement('div');
      box.className = 'rotation';
      box.hidden = !limit;

      var field = document.createElement('div');
      field.className = 'rotation__limit';
      var fieldLabel = document.createElement('label');
      fieldLabel.htmlFor = idBase + '-limit';
      fieldLabel.textContent = 'Keep the newest';
      var number = document.createElement('input');
      number.type = 'number';
      number.className = 'text-input rotation__input';
      number.id = idBase + '-limit';
      number.min = '1';
      number.max = String(MusicHub.songPlaylists.MAX_ROTATION);
      number.step = '1';
      number.inputMode = 'numeric';
      number.value = limit ? String(limit) : '';
      var unit = document.createElement('span');
      unit.textContent = 'songs';
      field.appendChild(fieldLabel);
      field.appendChild(number);
      field.appendChild(unit);
      box.appendChild(field);

      input.addEventListener('change', function () {
        box.hidden = !input.checked;
        if (input.checked) {
          // As many songs as it holds now, so turning it on takes nothing off.
          var start = MusicHub.songPlaylists.validRotation(playlist.trackCount) || DEFAULT_ROTATION;
          number.value = String(start);
          saveRotation(playlist, start);
        } else {
          saveRotation(playlist, null);
        }
      });
      number.addEventListener('change', function () {
        var keep = MusicHub.songPlaylists.validRotation(number.value);
        if (!keep) {
          MusicHub.notice.flash(error, 'A rotation playlist keeps a whole number of songs, from 1 to '
            + MusicHub.songPlaylists.MAX_ROTATION.toLocaleString('en-US') + '.');
          number.value = String(MusicHub.songPlaylists.rotationOf(playlist.id) || '');
          return;
        }
        if (keep !== MusicHub.songPlaylists.rotationOf(playlist.id)) {
          saveRotation(playlist, keep);
        }
      });
      return { side: toggle, below: box };
    }

    var checklist = MusicHub.playlistPicker.createChecklist(document.getElementById('collection-playlists'), {
      extra: rotationControls,
      onToggle: function (playlist, checked) {
        var next = stored().filter(function (entry) {
          return entry.id !== playlist.id;
        });
        if (checked) {
          next.push({ id: playlist.id, name: playlist.name });
        }
        MusicHub.storage.setSetting(SETTING, next.length ? next : null);
        MusicHub.notice.flash(saved, next.length
          ? 'Saved \u2014 the + adds the song to ' + next.length + (next.length === 1 ? ' playlist.' : ' playlists.')
          : 'Saved \u2014 the + only opens the playlist list now.');
      },
    });

    // Read from the stored list only, like the default playlist above.
    function render() {
      var choices = MusicHub.songPlaylists.choices();
      var chosen = stored();
      checklist.setPlaylists(choices, chosen.map(function (entry) { return entry.id; }));
      wrap.hidden = false;
      if (!MusicHub.playlists.list()) {
        MusicHub.notice.flash(message, 'Fetch your playlists first, with the refresh button above \u2014 until then there\u2019s only Liked Songs.');
        return;
      }
      var missing = chosen.filter(function (entry) {
        return !choices.some(function (playlist) { return playlist.id === entry.id; });
      });
      if (missing.length) {
        MusicHub.notice.flash(message, 'Not available any more (deleted, or no longer yours to edit): '
          + missing.map(function (entry) { return '\u201c' + entry.name + '\u201d'; }).join(', ') + '.');
        return;
      }
      MusicHub.notice.hide(message);
    }

    document.addEventListener(MusicHub.playlists.CHANGE_EVENT, render);
    render();
  }

  /* ------------------------------------------------- spotify playlists */

  function formatFetchedAt(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return '';
    }
    return new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(date);
  }

  function pluralPlaylists(count) {
    return count + (count === 1 ? ' playlist' : ' playlists');
  }

  /** The refresh button - the only place the playlists are fetched from Spotify. */
  function initPlaylists() {
    var button = document.getElementById('playlists-refresh');
    var meta = document.getElementById('playlists-meta');
    var error = document.getElementById('playlists-error');
    var saved = document.getElementById('playlists-saved');

    // Spinning while it fetches; its name and the note beside it say when
    // the list was fetched.
    function render() {
      var busy = MusicHub.playlists.isRefreshing();
      var playlists = MusicHub.playlists.list();
      var label;
      if (busy) {
        label = 'Fetching your playlists…';
      } else if (playlists) {
        label = 'Refresh playlists';
      } else {
        label = 'Fetch your playlists from Spotify';
      }
      button.disabled = busy;
      button.setAttribute('aria-busy', String(busy));
      button.setAttribute('aria-label', label);
      button.title = label;
      if (busy) {
        meta.textContent = 'Fetching your playlists…';
      } else if (playlists) {
        meta.textContent = pluralPlaylists(playlists.length) + ', fetched '
          + formatFetchedAt(MusicHub.playlists.fetchedAt());
      } else {
        meta.textContent = 'Not fetched yet';
      }
    }

    button.addEventListener('click', function () {
      MusicHub.notice.hide(error);
      MusicHub.notice.hide(saved);
      var refreshing = MusicHub.playlists.refresh();
      render();
      refreshing.then(function (playlists) {
        render();
        MusicHub.notice.flash(saved, 'Playlists updated: ' + pluralPlaylists(playlists.length) + '.');
      }, function (err) {
        console.warn('Could not refresh the playlists', err);
        render();
        MusicHub.notice.flash(error, 'Couldn’t update your playlists: ' + err.message
          + (err.status === 429 ? ' - Spotify is limiting requests right now, try again in a while.' : '.'));
      });
    });

    document.addEventListener(MusicHub.playlists.CHANGE_EVENT, render);
    render();
  }

  var DISCOGS_USERNAME_SETTING = 'discogsUsername';

  /**
   * The username typed in, or taken from a pasted profile / collection link
   * ("https://www.discogs.com/user/name/collection"). Null if it can't be one.
   */
  function parseDiscogsUsername(value) {
    var text = String(value || '').trim();
    var fromUrl = /discogs\.com\/(?:[a-z]{2}\/)?user\/([^/?#\s]+)/i.exec(text);
    if (fromUrl) {
      try {
        text = decodeURIComponent(fromUrl[1]);
      } catch (err) {
        return null;
      }
    }
    return text && !/[\s/?#]/.test(text) ? text : null;
  }

  function initDiscogsUsername() {
    var form = document.getElementById('discogs-username-form');
    var input = document.getElementById('discogs-username');
    var clearButton = document.getElementById('discogs-username-clear');
    var error = document.getElementById('discogs-username-error');
    var saved = document.getElementById('discogs-username-saved');

    function confirmSaved(text) {
      MusicHub.notice.hide(error);
      MusicHub.notice.flash(saved, text);
    }

    var current = MusicHub.storage.getSetting(DISCOGS_USERNAME_SETTING, null);
    input.value = current || '';
    clearButton.hidden = !current;

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var username = parseDiscogsUsername(input.value);
      if (!username) {
        MusicHub.notice.hide(saved);
        MusicHub.notice.flash(error, input.value.trim()
          ? 'That doesn’t look like a Discogs username.'
          : 'Enter your Discogs username first.');
        return;
      }
      MusicHub.storage.setSetting(DISCOGS_USERNAME_SETTING, username);
      input.value = username;
      clearButton.hidden = false;
      confirmSaved('Saved — using the Discogs collection of “' + username + '”.');
    });

    clearButton.addEventListener('click', function () {
      MusicHub.storage.setSetting(DISCOGS_USERNAME_SETTING, null);
      input.value = '';
      clearButton.hidden = true;
      confirmSaved('Saved — no Discogs username.');
    });
  }

  /* ------------------------------------------------------ concert cities */

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /** The remove button's X, as in the Concerts page's search field. */
  function crossIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    [['18', '6', '6', '18'], ['6', '6', '18', '18']].forEach(function (points) {
      var line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', points[0]);
      line.setAttribute('y1', points[1]);
      line.setAttribute('x2', points[2]);
      line.setAttribute('y2', points[3]);
      svg.appendChild(line);
    });
    return svg;
  }

  /**
   * The Concerts page's cities (concert-cities.js), one switch each, grouped
   * by country: the default German ones can only be switched off, the
   * user's own can also be removed. Below them, the form adding one.
   */
  function initConcertCities() {
    var groups = document.getElementById('concert-cities');
    var message = document.getElementById('concert-cities-message');
    var form = document.getElementById('concert-city-form');
    var nameInput = document.getElementById('concert-city-name');
    var countryPicker = MusicHub.playlistPicker.create(document.getElementById('concert-city-country'), {
      // Just the country's name, where a playlist has its cover and songs.
      summary: function (country) {
        var summary = document.createElement('span');
        summary.className = 'playlist-option__summary';
        var name = document.createElement('span');
        name.className = 'playlist-option__name';
        name.textContent = country.name;
        summary.appendChild(name);
        return summary;
      },
    });
    var error = document.getElementById('concert-city-error');
    var saved = document.getElementById('concert-city-saved');
    var cities = MusicHub.concertCities;

    function confirmSaved(text) {
      MusicHub.notice.hide(error);
      MusicHub.notice.flash(saved, text);
    }

    function cityRow(city) {
      var item = document.createElement('li');
      item.className = 'city-list__item';

      var toggle = document.createElement('label');
      toggle.className = 'switch';
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = city.on;
      var track = document.createElement('span');
      track.className = 'switch__track';
      var thumb = document.createElement('span');
      thumb.className = 'switch__thumb';
      track.appendChild(thumb);
      var text = document.createElement('span');
      text.className = 'switch__label';
      text.textContent = city.name;
      toggle.appendChild(input);
      toggle.appendChild(track);
      toggle.appendChild(text);
      item.appendChild(toggle);

      input.addEventListener('change', function () {
        cities.setOn(city.name, input.checked);
        renderMessage();
        confirmSaved('Saved — ' + city.name + (input.checked ? ' is switched on.' : ' is switched off.'));
      });

      if (city.custom) {
        var removeButton = document.createElement('button');
        removeButton.type = 'button';
        removeButton.className = 'icon-button city-list__remove';
        removeButton.setAttribute('aria-label', 'Remove ' + city.name);
        removeButton.title = 'Remove ' + city.name;
        removeButton.appendChild(crossIcon());
        removeButton.addEventListener('click', function () {
          cities.remove(city.name, city.country);
          render();
          // Its row is gone, so the focus goes to where the next city is added.
          nameInput.focus();
          confirmSaved('Saved — ' + city.name + ' is off the list.');
        });
        item.appendChild(removeButton);
      }
      return item;
    }

    function renderMessage() {
      if (cities.enabled().length) {
        MusicHub.notice.hide(message);
      } else {
        MusicHub.notice.flash(message, 'Every city is switched off, so the Concerts page has nowhere to look '
          + 'for concerts — switch on at least one.');
      }
    }

    function render() {
      var all = cities.all();
      groups.textContent = '';
      cities.COUNTRIES.forEach(function (country) {
        var inCountry = all.filter(function (city) {
          return city.country === country.code;
        });
        if (!inCountry.length) {
          return;
        }
        var group = document.createElement('div');
        group.className = 'city-group';
        group.setAttribute('role', 'group');
        var title = document.createElement('h3');
        title.className = 'city-group__title';
        title.id = 'city-group-' + country.code;
        title.textContent = country.name;
        group.setAttribute('aria-labelledby', title.id);
        var list = document.createElement('ul');
        list.className = 'city-list';
        inCountry.forEach(function (city) {
          list.appendChild(cityRow(city));
        });
        group.appendChild(title);
        group.appendChild(list);
        groups.appendChild(group);
      });
      renderMessage();
    }

    countryPicker.setPlaylists(cities.COUNTRIES.map(function (country) {
      return { id: country.code, name: country.name };
    }));
    countryPicker.select(cities.DEFAULT_COUNTRY);

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var country = countryPicker.selected();
      var result = cities.add(nameInput.value, country ? country.id : null);
      if (result.error) {
        MusicHub.notice.hide(saved);
        MusicHub.notice.flash(error, result.error);
        nameInput.focus();
        return;
      }
      nameInput.value = '';
      render();
      nameInput.focus();
      confirmSaved('Saved — ' + result.city.name + ', ' + cities.countryName(result.city.country)
        + ' is on the list.');
    });

    render();
  }

  // Read by wallet.js (every sound), collection.js (the listening coins)
  // and vinyl-parts.js (the items earned in the Collection's Play view).
  var SOUND_SETTING = 'soundEffects';
  var LISTEN_COIN_SOUND_SETTING = 'listenCoinSound';
  var LISTEN_ITEM_SOUND_SETTING = 'listenItemSound';

  /**
   * The Sounds switches, all on unless turned off. With every sound off,
   * the listening coins' and items' switches are greyed out but keep their
   * own choices.
   */
  function initSoundSwitches() {
    var sound = document.getElementById('sound-effects');
    var listenCoins = document.getElementById('listen-coin-sound');
    var listenItems = document.getElementById('listen-item-sound');

    function render() {
      listenCoins.disabled = !sound.checked;
      listenItems.disabled = !sound.checked;
    }

    sound.checked = MusicHub.storage.getSetting(SOUND_SETTING, true) !== false;
    listenCoins.checked = MusicHub.storage.getSetting(LISTEN_COIN_SOUND_SETTING, true) !== false;
    listenItems.checked = MusicHub.storage.getSetting(LISTEN_ITEM_SOUND_SETTING, true) !== false;
    render();

    // Only "off" is stored; on is the default.
    sound.addEventListener('change', function () {
      MusicHub.storage.setSetting(SOUND_SETTING, sound.checked ? null : false);
      render();
    });
    listenCoins.addEventListener('change', function () {
      MusicHub.storage.setSetting(LISTEN_COIN_SOUND_SETTING, listenCoins.checked ? null : false);
    });
    listenItems.addEventListener('change', function () {
      MusicHub.storage.setSetting(LISTEN_ITEM_SOUND_SETTING, listenItems.checked ? null : false);
    });
  }

  MusicHub.sync.ready(function () {
    initSoundSwitches();
    initConcertCities();
    initGoogleControls();
    initSyncControls();
    initGalleryFolder();
    initPlaylists();
    initDefaultPlaylist();
    initCollectionPlaylists();
    initDiscogsUsername();
    initDataControls();
  });
})(window.MusicHub);
