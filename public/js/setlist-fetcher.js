/*
 * Setlists: finds an artist's setlist - their show on a date, or their
 * newest one in a city - via the backend's setlist.fm proxy, lets the user trim it, matches every song to a
 * Spotify track and appends the result to one of their playlists.
 *
 * Nothing of this page's own is persisted - a reload starts at the search
 * form. The playlists come from the stored list (playlists.js, refreshed in
 * Settings); after an add, that playlist's stored song count goes up. The
 * other storage write is into Concert Date Fetcher's data: once a past
 * concert's setlist is on a playlist, that artist is taken off it.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  var CONCERTS_KEY = 'concertDateFetcher';
  var TIMEZONE = 'Europe/Berlin';
  // A steady pace keeps a long setlist from burning through Spotify's
  // search limit in one burst.
  var MATCH_DELAY_MS = 250;
  // Spotify's search limit only resets every 24 hours, so a 429 is never
  // waited out or retried automatically - the user retries by hand.
  var RATE_LIMIT_MESSAGE = 'Spotify’s search limit for this app is used up — it resets within 24 hours.';
  var MATCH_CANDIDATES = 5;
  var MANUAL_RESULTS = 10;
  // Spotify accepts at most 100 URIs per add request.
  var ADD_CHUNK_SIZE = 100;
  // Coins for each song a setlist puts on a playlist - every time.
  var SONG_COINS = 50;
  // Each song's turn once they're added (ms): brought into view, filled
  // with gold from left to right, then the bump as it's full - its coins
  // fly off while the next one starts.
  var REWARD_FOCUS_MS = 300;
  var REWARD_FILL_MS = 800;
  var REWARD_BUMP_MS = 700;

  var els = {};
  var searching = false;
  // The past concert the remove dialog is asking about, while it's open.
  var pendingRemoval = null;
  // Whether setlist.fm has a setlist with songs for a past show, by
  // showKey(): true / false once looked up, 'pending' while it's queued.
  // Looked up again on every page load - nothing of it is stored.
  var setlistChecks = {};
  // The setlist on screen: { setlist, songs, source } - or null.
  var current = null;
  // Bumped whenever the song list is replaced, so a matching run that is
  // still going for an old setlist stops touching the page.
  var matchRunId = 0;
  var nextSongKey = 0;
  // Edits to the current song list, for undo / redo. Each entry is either
  // { type: 'remove', song, index } or { type: 'status', song, from, to }.
  var undoStack = [];
  var redoStack = [];
  // The playlist dropdown (playlist-picker.js) and what it was filled with.
  var picker = null;
  // The search's date field (date-picker.js).
  var datePicker = null;
  var playlists = null;
  var adding = false;
  // Set when the matching run hit Spotify's search limit; the remaining
  // songs stay pending until the notice's Retry.
  var matchPaused = false;

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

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

  // The app's icons, as on its other pages: the ✕ of a remove button, the
  // Gallery's "+" of an add card, and the external-site arrow of a link.
  var X_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" />'
    + '<line x1="6" y1="6" x2="18" y2="18" /></svg>';
  var PLUS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" />'
    + '<line x1="5" y1="12" x2="19" y2="12" /></svg>';
  // The picked result's tick, drawn like the "+" it replaces (same size and line).
  var CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.75l5 5L20 6.75" /></svg>';
  var EXTERNAL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14">'
    + '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />'
    + '<polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>';

  /** A round ✕ button, like every other page's remove buttons. */
  function removeButton(className, label) {
    var button = el('button', 'icon-button ' + className);
    button.type = 'button';
    button.innerHTML = X_ICON;
    button.setAttribute('aria-label', label);
    button.title = 'Remove';
    return button;
  }

  /** Shows `node` until it's hidden again - for what stays, e.g. a notice with Retry. */
  function show(node, text) {
    MusicHub.notice.hold(node, text);
  }

  function hide(node) {
    MusicHub.notice.hide(node);
  }

  /** Shows a note, warning or error that fades out on its own (notice.js). */
  function flash(node, text) {
    MusicHub.notice.flash(node, text);
  }

  /** Lowercase, diacritics and punctuation gone: "Beyoncé" == "beyonce". */
  function fold(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function todayInBerlin() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE }).format(new Date());
  }

  /** "2024-06-12" -> "12 Jun 2024". */
  function formatDate(isoDate) {
    var date = new Date(isoDate + 'T00:00:00Z');
    if (isNaN(date.getTime())) {
      return isoDate || '';
    }
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
    }).format(date);
  }

  function place(venueName, city) {
    return [venueName, city].filter(Boolean).join(', ');
  }

  /* ------------------------------------------ Concert Date Fetcher shows */

  function readConcertData() {
    var stored = MusicHub.storage.read(CONCERTS_KEY, null);
    return stored && Array.isArray(stored.concerts) ? stored : null;
  }

  /** Past concerts the user went to (calendar or attending), newest first. */
  function pastShows() {
    var data = readConcertData();
    if (!data) {
      return [];
    }
    var today = todayInBerlin();
    return data.concerts
      .filter(function (concert) {
        return (concert.addedToCalendar || concert.attending)
          && concert.localDate && concert.localDate < today
          && Array.isArray(concert.artists) && concert.artists.length;
      })
      .sort(function (a, b) {
        return a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : 0;
      });
  }

  /**
   * The followed artists' Spotify pictures by folded name, so a row shows
   * its artist's - read at render time, so it follows Spotify's.
   */
  function artistImages() {
    var images = {};
    (MusicHub.followedArtists.list() || []).forEach(function (artist) {
      if (artist.imageUrl) {
        images[fold(artist.name)] = artist.imageUrl;
      }
    });
    return images;
  }

  /** The artist's picture, or the app's accent circle with their initial. */
  function artistAvatar(artist, images) {
    var url = images[fold(artist)];
    if (!url) {
      return el('span', 'picker__avatar picker__avatar--fallback past-show__avatar',
        (artist || '?').charAt(0).toUpperCase());
    }
    var image = el('img', 'picker__avatar past-show__avatar');
    image.src = url;
    image.alt = '';
    image.loading = 'lazy';
    return image;
  }

  /** One artist's show on one day - what a setlist lookup is about. */
  function showKey(artist, localDate) {
    return fold(artist) + '|' + localDate;
  }

  /** The "Setlist" label on a row whose show setlist.fm already has. */
  function setlistLabel() {
    var label = el('span', 'past-show__label', 'Setlist');
    return label;
  }

  function addSetlistLabel(item) {
    var name = item.querySelector('.past-show__artists');
    if (name && !name.querySelector('.past-show__label')) {
      name.appendChild(setlistLabel());
    }
  }

  function renderPastShows() {
    var shows = pastShows();
    var images = artistImages();
    els.pastList.textContent = '';

    shows.forEach(function (concert) {
      // setlist.fm searches by one artist, so a shared bill gets one row
      // per artist.
      concert.artists.forEach(function (artist) {
        var when = formatDate(concert.localDate) + ' · ' + place(concert.venueName, concert.city);
        var key = showKey(artist, concert.localDate);
        var item = el('li', 'past-show');
        item.setAttribute('data-show-key', key);
        item.appendChild(artistAvatar(artist, images));
        var info = el('div', 'past-show__info');
        // The name alone shortens with an ellipsis, so the label stays.
        var name = el('span', 'past-show__artists');
        name.appendChild(el('span', 'past-show__name', artist));
        info.appendChild(name);
        if (setlistChecks[key] === true) {
          addSetlistLabel(item);
        }
        info.appendChild(el('span', 'past-show__meta', when));
        var status = el('span', 'past-show__status', 'Searching…');
        status.hidden = true;
        info.appendChild(status);
        item.appendChild(info);

        // The whole row fetches the setlist: an overlay button covers it,
        // while the remove button sits above the overlay.
        var open = el('button', 'past-show__open');
        open.type = 'button';
        open.setAttribute('data-fetch-setlist', '');
        open.setAttribute('aria-label', 'Fetch the setlist of ' + artist + ', ' + when);
        open.disabled = searching;
        open.addEventListener('click', function () {
          els.artistInput.value = artist;
          els.cityInput.value = concert.city || '';
          datePicker.set(concert.localDate);
          updateClearButtons();
          runSearch(artist, concert.city || '', concert.localDate, open, { concertId: concert.id, artist: artist });
        });
        item.appendChild(open);

        var remove = removeButton('past-show__remove', 'Remove ' + artist + ', ' + when);
        remove.disabled = searching;
        remove.addEventListener('click', function () {
          confirmRemoveShow(concert.id, artist, when);
        });
        item.appendChild(remove);

        // Feeds the foil sheen the pointer position, as on the Concerts page.
        item.addEventListener('pointermove', function (event) {
          var rect = item.getBoundingClientRect();
          item.style.setProperty('--foil-x', ((event.clientX - rect.left) / rect.width * 100) + '%');
          item.style.setProperty('--foil-y', ((event.clientY - rect.top) / rect.height * 100) + '%');
        });

        els.pastList.appendChild(item);
      });
    });
    updatePastShowsVisibility();
  }

  /**
   * Asks setlist.fm, one show after the other, whether each past show
   * already has a setlist with songs, and labels the rows that do. By
   * artist and date alone: an artist plays one show a day, and setlist.fm
   * may spell the city differently. The server spaces the requests out
   * (setlist.fm's rate limit); a failed lookup just leaves its row as it is.
   */
  function checkPastShowSetlists() {
    var queue = [];
    pastShows().forEach(function (concert) {
      concert.artists.forEach(function (artist) {
        var key = showKey(artist, concert.localDate);
        if (setlistChecks[key] === undefined) {
          setlistChecks[key] = 'pending';
          queue.push({ key: key, artist: artist, date: concert.localDate });
        }
      });
    });

    return queue.reduce(function (chain, show) {
      return chain.then(function () {
        return fetchSetlists(show.artist, null, show.date)
          .then(function (setlists) {
            setlistChecks[show.key] = setlists.some(function (setlist) {
              return setlist.eventDate === show.date && setlist.songs.length > 0
                && fold(setlist.artistName) === fold(show.artist);
            });
          })
          .catch(function (err) {
            console.warn('Could not look up the setlist of ' + show.artist + ', ' + show.date, err);
            // Unknown: a later page load asks again.
            delete setlistChecks[show.key];
          })
          .then(function () {
            if (setlistChecks[show.key] !== true) {
              return;
            }
            els.pastList.querySelectorAll('.past-show').forEach(function (item) {
              if (item.getAttribute('data-show-key') === show.key) {
                addSetlistLabel(item);
              }
            });
          });
      });
    }, Promise.resolve());
  }

  /** Past concerts give way to an open setlist, and come back once it closes. */
  function updatePastShowsVisibility() {
    els.pastSection.hidden = !els.pastList.children.length || !els.setlist.hidden;
  }

  /**
   * Asks, in the page's own dialog, before a past concert is forgotten.
   * A shared bill only loses this one artist's row.
   */
  function confirmRemoveShow(concertId, artist, when) {
    pendingRemoval = { concertId: concertId, artist: artist };
    els.removeText.textContent = artist + ' (' + when + ') will be removed from your stored past concerts. '
      + "This can't be undone.";
    els.removeDialog.showModal();
    // Cancel is the safe default for Enter.
    els.removeCancel.focus();
  }

  /** Takes the artist off the stored concert, and the concert once none are left. */
  function removeShow(concertId, artist) {
    var data = readConcertData();
    if (!data) {
      return;
    }
    var name = fold(artist);
    data.concerts = data.concerts.filter(function (concert) {
      if (concert.id !== concertId || !Array.isArray(concert.artists)) {
        return true;
      }
      concert.artists = concert.artists.filter(function (other) {
        return fold(other) !== name;
      });
      if (Array.isArray(concert.supportArtists)) {
        concert.supportArtists = concert.supportArtists.filter(function (other) {
          return fold(other) !== name;
        });
      }
      return concert.artists.length > 0;
    });
    MusicHub.storage.write(CONCERTS_KEY, data);
    renderPastShows();
  }

  /**
   * Takes the artist off every stored concert this setlist belongs to -
   * same artist, same day, same city - and drops a concert once no artist is
   * left on it. Venues aren't compared: Ticketmaster and setlist.fm often
   * name the same hall differently.
   */
  function markShowHandled(setlist, source) {
    var data = readConcertData();
    if (!data) {
      return;
    }

    var names = [fold(setlist.artistName)];
    if (source) {
      names.push(fold(source.artist));
    }
    // The show's city as the Concerts page names it (null outside its
    // cities), whichever way setlist.fm spells it.
    var knownCity = MusicHub.concertCities.match(setlist.city, setlist.countryCode);

    var changed = false;
    data.concerts = data.concerts.filter(function (concert) {
      var sameShow = concert.localDate === setlist.eventDate
        && ((source && concert.id === source.concertId)
          || (knownCity && concert.city === knownCity));
      if (!sameShow || !Array.isArray(concert.artists)) {
        return true;
      }

      var remaining = concert.artists.filter(function (name) {
        return names.indexOf(fold(name)) === -1;
      });
      if (remaining.length === concert.artists.length) {
        return true;
      }

      changed = true;
      concert.artists = remaining;
      if (Array.isArray(concert.supportArtists)) {
        concert.supportArtists = concert.supportArtists.filter(function (name) {
          return names.indexOf(fold(name)) === -1;
        });
      }
      return remaining.length > 0;
    });

    if (changed) {
      MusicHub.storage.write(CONCERTS_KEY, data);
      renderPastShows();
    }
  }

  /* ---------------------------------------------------------------- search */

  function setSearching(on, activeButton) {
    searching = on;
    els.searchButton.disabled = on;
    els.searchButton.textContent = on && activeButton === els.searchButton
      ? 'Searching…'
      : els.searchButton.getAttribute('data-label');
    // A past show keeps its text and gets a "Searching…" line instead.
    els.pastList.classList.toggle('past-shows--busy', on);
    els.pastList.querySelectorAll('.past-show').forEach(function (item) {
      var active = on && item.contains(activeButton);
      item.classList.toggle('past-show--searching', active);
      item.querySelector('.past-show__status').hidden = !active;
      item.querySelectorAll('button').forEach(function (button) {
        button.disabled = on;
      });
    });
  }

  /** `city` and `date` (yyyy-MM-dd) are optional. */
  function fetchSetlists(artist, city, date) {
    var url = '/api/setlists?artist=' + encodeURIComponent(artist);
    if (city) {
      url += '&city=' + encodeURIComponent(city);
    }
    if (date) {
      url += '&date=' + encodeURIComponent(date);
    }
    return fetch(url).then(function (response) {
      if (response.status === 429) {
        throw new Error('setlist.fm is rate-limiting requests right now — try again in a moment.');
      }
      if (!response.ok) {
        throw new Error('Could not search setlist.fm (' + response.status + ').');
      }
      return response.json();
    }).then(function (data) {
      return data.setlists || [];
    });
  }

  /**
   * Each search field's ✕ shows only while there's something to clear (the
   * date's is the date picker's own). Also keeps the city's requirement
   * up to date: it's needed only while there's no date.
   */
  function updateClearButtons() {
    Array.prototype.forEach.call(els.form.querySelectorAll('[data-clear]'), function (button) {
      button.hidden = !document.getElementById(button.getAttribute('data-clear')).value;
    });
    updateCityValidity();
  }

  /** The form needs a city or a date: the browser asks for one if both are missing. */
  function updateCityValidity() {
    els.cityInput.setCustomValidity(!els.cityInput.value.trim() && !datePicker.value()
      ? 'Enter a city or pick a date.'
      : '');
  }

  function clearResults() {
    matchRunId++;
    current = null;
    undoStack = [];
    redoStack = [];
    picker.close(false);
    matchPaused = false;
    hide(els.matchLimitNotice);
    hide(els.error);
    hide(els.empty);
    hide(els.setlist);
    hide(els.closeButton);
    els.songList.textContent = '';
    updatePastShowsVisibility();
  }

  /**
   * Needs the artist and a city or a date - either one is enough. With a
   * date, it's the artist's show that day; with only a city, their newest
   * one there.
   */
  function runSearch(artist, city, date, activeButton, source) {
    if (searching) {
      return;
    }
    artist = artist.trim();
    city = city.trim();
    date = date || '';
    if (!artist || (!city && !date)) {
      return;
    }

    hide(els.toast);
    clearResults();
    setSearching(true, activeButton);

    (date ? searchByDate(artist, city, date) : searchByCity(artist, city))
      .then(function (result) {
        if (result) {
          showSetlist(result.setlist, result.note, source);
        }
      })
      .catch(function (err) {
        flash(els.error, err.message || 'Could not search setlist.fm.');
      })
      .then(function () {
        setSearching(false);
      });
  }

  /**
   * The newest setlist for the artist in that city. If that one is an empty
   * placeholder, the artist's newest show anywhere that has songs instead.
   * Resolves to { setlist, note } or null (with the reason shown).
   */
  function searchByCity(artist, city) {
    return fetchSetlists(artist, city).then(function (setlists) {
      if (!setlists.length) {
        flash(els.empty, 'No setlists found for that artist and city.');
        return null;
      }

      var newest = setlists[0];
      if (newest.songs.length) {
        return { setlist: newest, note: null };
      }

      var name = newest.artistName || artist;
      return fetchSetlists(name, null).then(function (anywhere) {
        var withSongs = anywhere.filter(function (setlist) {
          return setlist.songs.length && setlist.id !== newest.id;
        })[0];
        if (!withSongs) {
          flash(els.empty, 'The newest setlist for ' + name + ' in ' + city
            + ' has no songs listed yet, and none of their other shows has one either.');
          return null;
        }
        return {
          setlist: withSongs,
          note: 'No setlist found for ' + city + ' — showing ' + withSongs.artistName
            + '’s most recent show instead, in ' + (withSongs.city || 'another city') + '.',
        };
      });
    });
  }

  /**
   * The artist's show on that date - in that city, if one is given. An
   * artist plays one show a day, so when the city finds nothing (setlist.fm
   * may spell it differently), that day's show anywhere is taken instead.
   * No other day stands in for it: the date asks for that one show.
   */
  function searchByDate(artist, city, date) {
    var when = formatDate(date);
    return fetchSetlists(artist, city || null, date)
      .then(function (setlists) {
        if (setlists.length || !city) {
          return { setlists: setlists, elsewhere: false };
        }
        return fetchSetlists(artist, null, date).then(function (anywhere) {
          return { setlists: anywhere, elsewhere: true };
        });
      })
      .then(function (found) {
        var setlists = found.setlists.filter(function (setlist) {
          return setlist.eventDate === date;
        });
        if (!setlists.length) {
          flash(els.empty, 'No setlist found for ' + artist + ' on ' + when + (city ? ' in ' + city : '') + '.');
          return null;
        }
        var withSongs = setlists.filter(function (setlist) {
          return setlist.songs.length;
        })[0];
        if (!withSongs) {
          flash(els.empty, 'The setlist for ' + (setlists[0].artistName || artist) + ' on ' + when
            + ' has no songs listed yet.');
          return null;
        }
        var differentCity = found.elsewhere && fold(withSongs.city) !== fold(city);
        return {
          setlist: withSongs,
          note: differentCity
            ? 'No setlist found for ' + city + ' on ' + when + ' — showing ' + withSongs.artistName
              + '’s show that day in ' + (withSongs.city || 'another city') + ' instead.'
            : null,
        };
      });
  }

  /* --------------------------------------------------------------- setlist */

  /** `note` (optional) says why it's not quite the show that was asked for. */
  function showSetlist(setlist, note, source) {
    var artistName = setlist.artistName;
    current = {
      setlist: setlist,
      source: source || null,
      songs: setlist.songs.map(function (song) {
        return {
          key: 'song-' + (nextSongKey++),
          name: song.name,
          coverOf: song.coverOf,
          tape: !!song.tape,
          // A cover is found on Spotify under the original artist.
          artist: song.coverOf || artistName,
          // setlist.fm writes a medley as one entry - "Song A / Song B" -
          // so each part is matched to a track of its own.
          parts: song.name.split(/\s+\/\s+/).filter(Boolean),
          status: 'pending',
          // The Spotify tracks this entry adds, in playlist order.
          tracks: [],
          panelOpen: false,
          // The open search's query and results, kept on the song so the
          // search survives a redraw of the line.
          query: null,
          results: null,
          node: null,
        };
      }),
    };

    if (note) {
      flash(els.fallback, note);
    } else {
      hide(els.fallback);
    }

    // The title itself links to this setlist's page on setlist.fm.
    var titleText = 'Setlist from ' + formatDate(setlist.eventDate) + ' at '
      + place(setlist.venueName, setlist.city);
    els.title.textContent = '';
    if (setlist.url) {
      var titleLink = el('a', 'setlist__title-link', titleText);
      titleLink.insertAdjacentHTML('beforeend', EXTERNAL_ICON);
      titleLink.href = setlist.url;
      titleLink.target = '_blank';
      titleLink.rel = 'noopener';
      titleLink.title = 'Open this setlist on setlist.fm';
      els.title.appendChild(titleLink);
    } else {
      els.title.textContent = titleText;
    }
    toggleLink(els.artistLink, setlist.artistUrl);
    els.artistLinkText.textContent = 'All recent ' + artistName + ' shows';

    hide(els.playlistError);
    matchPaused = false;
    hide(els.matchLimitNotice);
    els.songList.textContent = '';
    current.songs.forEach(function (song) {
      song.node = el('li', 'song');
      renderSong(song);
      els.songList.appendChild(song.node);
    });

    show(els.setlist);
    show(els.closeButton);
    updatePastShowsVisibility();
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    els.setlist.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });

    loadPlaylists();
    updateHistoryButtons();
    updateAddState();
    matchSongs(matchRunId);
  }

  function toggleLink(link, url) {
    if (url) {
      link.href = url;
      link.hidden = false;
    } else {
      link.removeAttribute('href');
      link.hidden = true;
    }
  }

  /* ---------------------------------------------------------- undo / redo */

  function record(edit) {
    undoStack.push(edit);
    redoStack = [];
    applyEdit(edit, 'forward');
  }

  function applyEdit(edit, direction) {
    var song = edit.song;
    if (edit.type === 'remove') {
      if (direction === 'forward') {
        current.songs.splice(current.songs.indexOf(song), 1);
        song.removed = true;
        song.panelOpen = false;
        song.node.remove();
      } else {
        // Undone in reverse order, so the index is right again by then.
        current.songs.splice(edit.index, 0, song);
        song.removed = false;
        els.songList.insertBefore(song.node, els.songList.children[edit.index] || null);
        renderSong(song);
      }
    } else {
      var state = direction === 'forward' ? edit.to : edit.from;
      song.status = state.status;
      song.tracks = state.tracks.slice();
      renderSong(song);
    }

    updateHistoryButtons();
    updateAddState();
  }

  function undo() {
    if (!undoStack.length || adding) {
      return;
    }
    var edit = undoStack.pop();
    redoStack.push(edit);
    applyEdit(edit, 'back');
  }

  function redo() {
    if (!redoStack.length || adding) {
      return;
    }
    var edit = redoStack.pop();
    undoStack.push(edit);
    applyEdit(edit, 'forward');
  }

  function updateHistoryButtons() {
    els.undoButton.disabled = adding || !undoStack.length;
    els.redoButton.disabled = adding || !redoStack.length;
  }

  function removeSong(song) {
    record({ type: 'remove', song: song, index: current.songs.indexOf(song) });
  }

  function setSongTracks(song, status, tracks) {
    record({
      type: 'status',
      song: song,
      from: { status: song.status, tracks: song.tracks.slice() },
      to: { status: status, tracks: tracks.slice() },
    });
  }

  function hasTrack(song, track) {
    return song.tracks.some(function (picked) {
      return picked.uri === track.uri;
    });
  }

  /** The "+" on a result: add it next to the picked tracks, or take it back off. */
  function toggleExtraTrack(song, track) {
    var tracks = hasTrack(song, track)
      ? song.tracks.filter(function (picked) { return picked.uri !== track.uri; })
      : song.tracks.concat([track]);
    setSongTracks(song, tracks.length ? 'matched' : 'unmatched', tracks);
  }

  function trackLabel(track) {
    return track.name + ' · ' + track.artists.join(', ');
  }

  function renderSong(song) {
    var node = song.node;
    node.textContent = '';
    node.className = 'song' + (song.panelOpen ? ' song--open' : '');

    // The whole line opens the song's Spotify search - except while it's
    // still being matched, since the match would redraw the open search.
    var row = el('div', 'song__row');
    var pending = song.status === 'pending';
    row.classList.toggle('song__row--clickable', !pending);
    var body = el('button', 'song__body');
    body.type = 'button';
    body.disabled = pending;
    body.setAttribute('aria-expanded', song.panelOpen ? 'true' : 'false');
    var title = el('span', 'song__title');
    // Its own span, so it can turn to gold when the song pays (rewardSong).
    title.appendChild(el('span', 'song__name', song.name));
    if (song.tape) {
      var tape = el('span', 'song__label', 'Tape');
      tape.title = 'Played from tape, not performed live';
      title.appendChild(tape);
    }
    if (song.coverOf) {
      var cover = el('span', 'song__label', 'Cover');
      cover.title = 'Originally by ' + song.coverOf;
      title.appendChild(cover);
    }
    body.appendChild(title);
    body.appendChild(renderSongStatus(song));
    row.appendChild(body);

    var remove = removeButton('song__remove', 'Remove ' + song.name);
    remove.addEventListener('click', function (event) {
      event.stopPropagation();
      removeSong(song);
    });
    row.appendChild(remove);
    // On the row rather than the button, so the song number and the gaps
    // around it count as part of the line too.
    row.addEventListener('click', function () {
      if (song.status === 'pending') {
        return;
      }
      if (song.panelOpen) {
        closePanel(song);
      } else {
        togglePanel(song);
      }
    });
    node.appendChild(row);

    if (song.panelOpen) {
      node.appendChild(renderTrackPicker(song));
    }
  }

  /** Circled exclamation mark, drawn in the warning color by CSS. */
  function warningIcon() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'song__warning-icon');
    [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['line', { x1: '12', y1: '7.5', x2: '12', y2: '12.5' }],
      ['line', { x1: '12', y1: '16.5', x2: '12.01', y2: '16.5' }],
    ].forEach(function (shape) {
      var node = document.createElementNS(ns, shape[0]);
      Object.keys(shape[1]).forEach(function (name) {
        node.setAttribute(name, shape[1][name]);
      });
      svg.appendChild(node);
    });
    return svg;
  }

  function renderSongStatus(song) {
    var status = el('span', 'song__status');

    if (song.status === 'pending') {
      status.textContent = matchPaused ? 'Not matched yet' : 'Matching…';
      return status;
    }

    if (song.status === 'unmatched') {
      var warning = el('span', 'song__warning');
      warning.appendChild(warningIcon());
      warning.appendChild(document.createTextNode(song.tracks.length
        ? 'Only ' + song.tracks.length + ' of ' + song.parts.length + ' parts matched — pick the rest'
        : 'No match on Spotify — pick a track'));
      status.appendChild(warning);
    }

    song.tracks.forEach(function (track) {
      status.appendChild(el('span', 'song__track', trackLabel(track)));
    });
    return status;
  }

  function togglePanel(song) {
    song.panelOpen = !song.panelOpen;
    // Only one song's search is open at a time.
    if (song.panelOpen) {
      current.songs.forEach(function (other) {
        if (other !== song && other.panelOpen) {
          other.panelOpen = false;
          renderSong(other);
        }
      });
    }
    if (song.panelOpen) {
      song.query = song.parts[0] + ' ' + song.artist;
      song.results = null;
    }
    renderSong(song);
    if (song.panelOpen) {
      var input = song.node.querySelector('.track-picker .text-input');
      input.focus();
      input.select();
      searchTracksFor(song, song.query);
    }
  }

  /**
   * Closes a song's search - its row clicked again, or a click anywhere
   * outside it. Closing on a partly matched medley accepts the tracks
   * picked so far.
   */
  function closePanel(song) {
    if (song.status === 'unmatched' && song.tracks.length) {
      song.panelOpen = false;
      setSongTracks(song, 'matched', song.tracks);
      return;
    }
    togglePanel(song);
  }

  /**
   * A click anywhere outside the song whose search is open closes it. By
   * the event's path rather than contains(): a click inside it may already
   * have redrawn it, taking the clicked element out of the page.
   */
  function closePanelOutside(event) {
    var open = current && current.songs.filter(function (song) {
      return song.panelOpen;
    })[0];
    if (open && open.node && event.composedPath().indexOf(open.node) === -1) {
      closePanel(open);
    }
  }

  /** The inline Spotify search for fixing (or confirming) one song's track. */
  function renderTrackPicker(song) {
    var panel = el('div', 'track-picker');

    if (song.tracks.length) {
      panel.appendChild(renderPickedTracks(song));
    }

    var form = el('form', 'inline-form');
    var label = el('label', 'visually-hidden', 'Search Spotify for ' + song.name);
    var input = el('input', 'text-input');
    input.type = 'search';
    input.id = song.key + '-query';
    label.htmlFor = input.id;
    input.value = song.query || '';
    input.autocomplete = 'off';
    input.addEventListener('input', function () {
      song.query = input.value;
    });
    var submit = el('button', 'button button--primary', 'Search');
    submit.type = 'submit';
    form.appendChild(label);
    form.appendChild(input);
    form.appendChild(submit);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      searchTracksFor(song, input.value);
    });
    panel.appendChild(form);

    // A medley: one click searches each of its parts.
    if (song.parts.length > 1) {
      var partSearches = el('div', 'track-picker__parts');
      song.parts.forEach(function (part) {
        var partButton = el('button', 'track-picker__part', 'Search “' + part + '”');
        partButton.type = 'button';
        partButton.addEventListener('click', function () {
          input.value = part + ' ' + song.artist;
          searchTracksFor(song, input.value);
        });
        partSearches.appendChild(partButton);
      });
      panel.appendChild(partSearches);
    }

    var results = el('ul', 'picker track-picker__results');
    results.setAttribute('data-results', '');
    panel.appendChild(results);
    renderResults(song, results);

    return panel;
  }

  function searchTracksFor(song, query) {
    var results = song.node.querySelector('[data-results]');
    if (!results || !query.trim()) {
      return;
    }
    song.query = query;
    song.results = { message: 'Searching Spotify…', tracks: [] };
    renderResults(song, results);

    var searchId = (song.searchId || 0) + 1;
    song.searchId = searchId;

    searchSpotify(query.trim(), MANUAL_RESULTS)
      .then(function (tracks) {
        song.results = tracks.length
          ? { message: null, tracks: tracks }
          : { message: 'No tracks found — try a different search.', tracks: [] };
      })
      .catch(function (err) {
        song.results = { message: err.message, tracks: [], retry: !!err.rateLimited };
      })
      .then(function () {
        // The line may have been redrawn meanwhile - find the list again.
        var list = song.panelOpen && song.searchId === searchId
          ? song.node.querySelector('[data-results]')
          : null;
        if (list) {
          renderResults(song, list);
        }
      });
  }

  function renderResults(song, list) {
    list.textContent = '';
    if (!song.results) {
      return;
    }
    if (song.results.message) {
      var message = el('li', 'picker__empty', song.results.message);
      if (song.results.retry) {
        var retry = el('button', 'button button--ghost picker__retry', 'Retry');
        retry.type = 'button';
        retry.addEventListener('click', function () {
          searchTracksFor(song, song.query);
        });
        message.appendChild(retry);
      }
      list.appendChild(message);
    }
    song.results.tracks.forEach(function (track) {
      list.appendChild(renderTrackOption(song, track));
    });
  }

  /** The tracks this entry currently adds, each removable on its own. */
  function renderPickedTracks(song) {
    var box = el('div', 'track-picker__picked');
    box.appendChild(el('p', 'track-picker__picked-title',
      song.tracks.length === 1 ? 'Picked track' : 'Picked tracks, in playlist order'));
    var list = el('ul', 'track-picker__picked-list');
    song.tracks.forEach(function (track) {
      var item = el('li', 'track-picker__picked-item');
      item.appendChild(el('span', 'track-picker__picked-name', trackLabel(track)));
      var remove = removeButton('song__remove track-picker__picked-remove', 'Take ' + track.name + ' off this entry');
      remove.addEventListener('click', function () {
        toggleExtraTrack(song, track);
      });
      item.appendChild(remove);
      list.appendChild(item);
    });
    box.appendChild(list);
    return box;
  }

  function renderTrackOption(song, track) {
    var picked = hasTrack(song, track);
    var item = el('li', 'track-option' + (picked ? ' track-option--picked' : ''));
    var button = el('button', 'picker__button');
    button.type = 'button';

    if (track.imageUrl) {
      var image = el('img', 'picker__avatar track-picker__cover');
      image.src = track.imageUrl;
      image.alt = '';
      image.loading = 'lazy';
      button.appendChild(image);
    } else {
      button.appendChild(el('span', 'picker__avatar picker__avatar--fallback track-picker__cover', '♪'));
    }

    var text = el('span', 'track-picker__text');
    text.appendChild(el('span', 'track-picker__name', track.name));
    text.appendChild(el('span', 'track-picker__meta', track.artists.join(', ') + ' · ' + track.album));
    button.appendChild(text);

    // The row itself: this is the one track - done.
    button.addEventListener('click', function () {
      song.panelOpen = false;
      setSongTracks(song, 'matched', [track]);
    });
    item.appendChild(button);

    // "+": one more track for this entry (a medley), search stays open.
    var extra = el('button', 'track-option__add');
    extra.innerHTML = picked ? CHECK_ICON : PLUS_ICON;
    extra.type = 'button';
    extra.setAttribute('aria-pressed', picked ? 'true' : 'false');
    extra.setAttribute('aria-label', picked
      ? 'Take ' + track.name + ' off this entry'
      : 'Add ' + track.name + ' as another track for this entry');
    extra.title = picked ? 'Picked — click to take it off' : 'Add as another track';
    extra.addEventListener('click', function () {
      toggleExtraTrack(song, track);
    });
    item.appendChild(extra);
    return item;
  }

  /* ------------------------------------------------------ Spotify matching */

  /**
   * GET against Spotify. A 429 fails right away with `rateLimited` set - the
   * search limit is daily, so waiting and retrying here would get nowhere.
   */
  function spotifyGet(path) {
    return MusicHub.auth.spotifyFetch(path).then(function (response) {
      if (response.status === 429) {
        var err = new Error(RATE_LIMIT_MESSAGE);
        err.rateLimited = true;
        throw err;
      }
      if (!response.ok) {
        throw new Error('Spotify search failed (' + response.status + ').');
      }
      return response.json();
    });
  }

  function searchSpotify(query, limit) {
    return spotifyGet('/search?type=track&market=from_token&limit=' + limit
      + '&q=' + encodeURIComponent(query)).then(function (data) {
      return ((data.tracks && data.tracks.items) || []).filter(Boolean).map(function (track) {
        var images = (track.album && track.album.images) || [];
        return {
          uri: track.uri,
          name: track.name,
          artists: (track.artists || []).map(function (artist) {
            return artist.name;
          }),
          album: track.album ? track.album.name : '',
          // Spotify lists album art largest first; the list only needs a thumbnail.
          imageUrl: images.length ? images[images.length - 1].url : null,
        };
      });
    });
  }

  /**
   * A title with the usual Spotify decorations stripped - "(Live)",
   * "- 2011 Remaster", "[feat. X]" - so it compares to the setlist title.
   */
  function baseTitle(title) {
    return fold(String(title || '')
      .replace(/\s+-\s+.*$/, '')
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .replace(/\bfeat\..*$/i, ''));
  }

  function isConfidentMatch(title, artist, track) {
    var wanted = fold(artist);
    var byArtist = track.artists.some(function (name) {
      return fold(name) === wanted;
    });
    if (!byArtist) {
      return false;
    }
    var a = baseTitle(title);
    var b = baseTitle(track.name);
    return !!a && !!b && (a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1);
  }

  /** Field filters break on quotes and colons inside the values. */
  function fieldValue(value) {
    return String(value || '').replace(/["':]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** The confident match for each part of an entry, parts without one left out. */
  function matchParts(song) {
    var found = [];
    return song.parts.reduce(function (chain, part, index) {
      return chain.then(function () {
        var query = 'track:' + fieldValue(part) + ' artist:' + fieldValue(song.artist);
        return (index ? delay(MATCH_DELAY_MS) : Promise.resolve())
          .then(function () {
            return searchSpotify(query, MATCH_CANDIDATES);
          })
          .then(function (tracks) {
            var match = tracks.filter(function (track) {
              return isConfidentMatch(part, song.artist, track);
            })[0];
            if (match && !hasTrack({ tracks: found }, match)) {
              found.push(match);
            }
          });
      });
    }, Promise.resolve()).then(function () {
      return found;
    });
  }

  /**
   * Every song, one after the other, against Spotify's track search. Removed
   * songs are matched too, so undoing a removal brings back a finished match.
   */
  function matchSongs(runId) {
    var queue = current.songs.slice();

    function next() {
      if (runId !== matchRunId) {
        return Promise.resolve();
      }
      var song = queue.shift();
      if (!song) {
        updateAddState();
        return Promise.resolve();
      }
      if (song.status !== 'pending') {
        return next();
      }

      var limitHit = false;
      return matchParts(song)
        .then(function (tracks) {
          song.tracks = tracks;
          song.status = tracks.length === song.parts.length ? 'matched' : 'unmatched';
        })
        .catch(function (err) {
          if (err.rateLimited) {
            // Every further search would hit the same limit: stop here and
            // leave this song and the rest pending for a manual retry.
            limitHit = true;
            return;
          }
          console.warn('Could not match "' + song.name + '"', err);
          song.status = 'unmatched';
        })
        .then(function () {
          if (runId !== matchRunId) {
            return null;
          }
          if (limitHit) {
            pauseMatching();
            return null;
          }
          if (!song.removed) {
            renderSong(song);
            updateAddState();
          }
          return delay(MATCH_DELAY_MS).then(next);
        });
    }

    return next();
  }

  /** Stops matching at the search limit and shows the notice with Retry. */
  function pauseMatching() {
    matchPaused = true;
    renderPendingSongs();
    show(els.matchLimitNotice);
    updateAddState();
  }

  /** The notice's Retry: picks the matching run up at the first pending song. */
  function resumeMatching() {
    if (!current || !matchPaused) {
      return;
    }
    matchPaused = false;
    hide(els.matchLimitNotice);
    renderPendingSongs();
    updateAddState();
    matchSongs(matchRunId);
  }

  function renderPendingSongs() {
    current.songs.forEach(function (song) {
      if (song.status === 'pending' && !song.removed) {
        renderSong(song);
      }
    });
  }

  /* -------------------------------------------------------------- playlist */

  /**
   * Only playlists the user can add to: their own and collaborative ones,
   * as Settings' refresh button last fetched them - never from here.
   */
  function loadPlaylists() {
    playlists = MusicHub.playlists.list();
    if (!playlists) {
      flash(els.playlistMessage, MusicHub.playlists.MISSING_MESSAGE);
      hide(els.picker);
      updateAddState();
      return;
    }
    renderPlaylists();
  }

  function renderPlaylists() {
    if (!playlists.length) {
      flash(els.playlistMessage, 'You don’t have any editable playlists yet — create one in Spotify, '
        + 'then refresh your playlists in Settings.');
      hide(els.picker);
      updateAddState();
      return;
    }

    hide(els.playlistMessage);
    picker.setPlaylists(playlists);
    // The default playlist from Settings starts out selected; picking
    // another one here still works as usual.
    if (!picker.selected()) {
      var fallback = MusicHub.storage.getSetting('setlistDefaultPlaylist', null);
      if (fallback && fallback.id) {
        picker.select(fallback.id);
      }
    }
    show(els.picker);
    updateAddState();
  }

  function updateAddState() {
    if (!current) {
      return;
    }

    var songs = current.songs;
    var pending = songs.filter(function (song) { return song.status === 'pending'; }).length;
    var unmatched = songs.filter(function (song) { return song.status === 'unmatched'; }).length;
    var ready = songs.filter(function (song) { return song.status === 'matched'; }).length;

    if (!songs.length) {
      els.matchStatus.textContent = 'Every song has been removed.';
    } else if (pending && matchPaused) {
      els.matchStatus.textContent = 'Matching paused — ' + (songs.length - pending) + ' of ' + songs.length
        + ' songs done.';
    } else if (pending) {
      els.matchStatus.textContent = 'Matching songs on Spotify… ' + (songs.length - pending) + ' of ' + songs.length;
    } else if (unmatched) {
      els.matchStatus.textContent = unmatched + (unmatched === 1 ? ' song needs' : ' songs need')
        + ' a track picked.';
    } else {
      els.matchStatus.textContent = ready + ' of ' + songs.length + ' songs matched on Spotify.';
    }

    var hint = '';
    if (pending && matchPaused) {
      hint = 'Retry the matching first.';
    } else if (pending) {
      hint = 'Still matching songs…';
    } else if (unmatched) {
      hint = 'Resolve the flagged songs first.';
    }
    if (hint) {
      show(els.playlistHint, hint);
    } else {
      hide(els.playlistHint);
    }

    els.addButton.disabled = adding || !picker.selected() || pending > 0 || unmatched > 0 || ready === 0;
  }

  function addToPlaylist() {
    var playlist = picker.selected();
    if (!current || !playlist || adding) {
      return;
    }

    var snapshot = current;
    var entries = snapshot.songs.length;
    // A medley entry contributes all of its tracks, in the order picked.
    var uris = [];
    snapshot.songs.forEach(function (song) {
      if (song.status === 'matched') {
        song.tracks.forEach(function (track) {
          uris.push(track.uri);
        });
      }
    });

    adding = true;
    // Nothing can be edited from here on: the songs' ✕ go (back only if
    // the add fails - on success the setlist is cleared away).
    els.songList.classList.add('song-list--locked');
    els.addButton.textContent = 'Adding…';
    updateHistoryButtons();
    hide(els.playlistError);
    updateAddState();

    // Chunks go in one after the other so the setlist order holds.
    var chain = Promise.resolve();
    for (var start = 0; start < uris.length; start += ADD_CHUNK_SIZE) {
      (function (chunk) {
        chain = chain.then(function () {
          // /items, not the old /tracks: Spotify retired that one in its
          // February 2026 API changes and answers it with a 403.
          return MusicHub.auth.spotifyFetch('/playlists/' + encodeURIComponent(playlist.id) + '/items', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uris: chunk }),
          }).then(function (response) {
            if (response.ok) {
              return null;
            }
            return response.json().catch(function () {
              return null;
            }).then(function (body) {
              var reason = body && body.error && body.error.message;
              throw new Error('Spotify refused the add (' + response.status + (reason ? ': ' + reason : '') + ').');
            });
          });
        });
      })(uris.slice(start, start + ADD_CHUNK_SIZE));
    }

    chain
      .then(function () {
        markShowHandled(snapshot.setlist, snapshot.source);
        MusicHub.playlists.adjustTrackCount(playlist.id, uris.length);
        els.addButton.textContent = 'Added';
        // Every song that went on the playlist pays its coins, one by one.
        var added = snapshot.songs.filter(function (song) {
          return song.status === 'matched';
        });
        return rewardSongs(snapshot, added).then(function (coins) {
          // The last song's coins are off: one Pressing item for the whole
          // setlist, once ever, out of the Add button.
          if (added.length && snapshot.setlist.id) {
            MusicHub.vinylParts.grant('setlist', 'part:setlist:' + snapshot.setlist.id, { from: els.addButton });
          }
          // Done with this setlist: clear it away - and the search that found
          // it - and leave just the note.
          if (current === snapshot) {
            clearResults();
            els.artistInput.value = '';
            els.cityInput.value = '';
            datePicker.clear();
            updateClearButtons();
          }
          flash(els.toast, (uris.length === entries
            ? uris.length + ' of ' + entries + ' songs added to ' + playlist.name
            : uris.length + ' songs added to ' + playlist.name + ' (from ' + entries + ' setlist entries)')
            + (coins ? ' +' + MusicHub.wallet.format(coins) + ' coins' : ''));
          els.toast.scrollIntoView({ block: 'nearest' });
        });
      })
      .catch(function (err) {
        flash(els.playlistError, err.message || 'Could not add the songs to that playlist.');
      })
      .then(function () {
        adding = false;
        els.songList.classList.remove('song-list--locked');
        els.addButton.textContent = 'Add to playlist';
        updateHistoryButtons();
        updateAddState();
      });
  }

  /* --------------------------------------------------- the songs' coins */

  var REWARD_SOUNDS = {
    // The gold pouring along the row, as long as it takes: a whoosh and a
    // glide rising with it, and a run of little bells climbing as it goes.
    fill: function (ctx, at) {
      var seconds = REWARD_FILL_MS / 1000;
      MusicHub.sfx.noise(ctx, at, seconds, 'bandpass', 600, 1.4, 0.16, seconds * 0.45, 4200);
      MusicHub.sfx.tone(ctx, at, 330, 990, 0.05, seconds, 'triangle');
      [784, 880, 988, 1175, 1319, 1568, 1760, 2093].forEach(function (note, index) {
        MusicHub.sfx.tone(ctx, at + index * (seconds / 8), note, note, 0.035, 0.28);
      });
    },
    // Full: a knock against the end and a bright little bell.
    bump: function (ctx, at) {
      MusicHub.sfx.tone(ctx, at, 190, 90, 0.22, 0.18);
      MusicHub.sfx.noise(ctx, at, 0.04, 'highpass', 2600, 0.8, 0.25, 0.002);
      MusicHub.sfx.chime(ctx, at + 0.03, [1568, 2093], 0.05);
    },
  };

  function playAnimation(node, frames, options) {
    if (!node.animate) {
      return Promise.resolve();
    }
    var animation = node.animate(frames, options);
    return new Promise(function (resolve) {
      animation.onfinish = resolve;
      animation.oncancel = resolve;
    });
  }

  /**
   * The songs just added, one after another: each brought into view, gold
   * running into it from the left - the Gold Navbar's plate, its glare
   * sweeping along and a glow rising (.song__gold in style.css) - until
   * it's full, when it shakes against the end and SONG_COINS fly out of
   * its right side up to the wallet - every time a setlist is added, the
   * same one again included. Resolves with the coins paid.
   */
  function rewardSongs(snapshot, songs) {
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || !document.body.animate;
    var total = 0;
    // Leaving now would lose the coins still to come: ask first (navbar.js).
    document.documentElement.toggleAttribute('data-leave-guard', true);
    els.songList.classList.add('song-list--rewarding');

    var chain = Promise.resolve();
    songs.forEach(function (song) {
      chain = chain.then(function () {
        return current === snapshot ? rewardSong(song, still) : 0;
      }).then(function (paid) {
        total += paid;
      });
    });

    return chain.then(function () {
      document.documentElement.toggleAttribute('data-leave-guard', false);
      els.songList.classList.remove('song-list--rewarding');
      return total;
    });
  }

  function rewardSong(song, still) {
    var row = song.node && song.node.querySelector('.song__row');
    if (!row) {
      return Promise.resolve(0);
    }

    function pay() {
      // The name turns to polished gold as its coins fly.
      song.node.classList.add('song--paid');
      var rect = row.getBoundingClientRect();
      MusicHub.wallet.earn(SONG_COINS, {
        from: { x: rect.right - 24, y: rect.top + rect.height / 2 },
      });
      return SONG_COINS;
    }

    row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    song.node.classList.add('song--rewarding');
    var gold = el('span', 'song__gold');
    gold.setAttribute('aria-hidden', 'true');
    row.insertBefore(gold, row.firstChild);

    if (still) {
      song.node.classList.add('song--gilded');
      gold.style.clipPath = 'none';
      return Promise.resolve(pay());
    }

    return delay(REWARD_FOCUS_MS).then(function () {
      song.node.classList.add('song--gilded');
      MusicHub.sfx.play(REWARD_SOUNDS, 'fill');
      return playAnimation(gold, [
        { clipPath: 'inset(0 100% 0 0)' },
        { clipPath: 'inset(0 0% 0 0)' },
      ], { duration: REWARD_FILL_MS, easing: 'cubic-bezier(0.45, 0, 0.35, 1)', fill: 'forwards' });
    }).then(function () {
      MusicHub.sfx.play(REWARD_SOUNDS, 'bump');
      // Knocked by the gold hitting the end: a shake, dying down.
      var bump = playAnimation(row, [
        { transform: 'none' },
        { transform: 'translateX(20px) rotate(1deg) scale(1.05)', offset: 0.12 },
        { transform: 'translateX(-17px) rotate(-0.85deg) scale(1.03)', offset: 0.26 },
        { transform: 'translateX(13px) rotate(0.6deg) scale(1.015)', offset: 0.4 },
        { transform: 'translateX(-10px) rotate(-0.4deg)', offset: 0.54 },
        { transform: 'translateX(6px) rotate(0.2deg)', offset: 0.68 },
        { transform: 'translateX(-3px)', offset: 0.83 },
        { transform: 'none' },
      ], { duration: REWARD_BUMP_MS, easing: 'ease-out' });
      var paid = pay();
      return bump.then(function () {
        return paid;
      });
    });
  }

  /* ------------------------------------------------------------------ init */

  MusicHub.sync.ready(function () {
    els.form = document.getElementById('setlist-search');
    if (!els.form) {
      return;
    }
    els.artistInput = document.getElementById('setlist-artist');
    els.cityInput = document.getElementById('setlist-city');
    datePicker = MusicHub.datePicker.create(document.getElementById('setlist-date'), {
      max: todayInBerlin,
      onChange: updateCityValidity,
    });
    els.searchButton = document.getElementById('setlist-search-button');
    els.searchButton.setAttribute('data-label', els.searchButton.textContent);
    els.pastSection = document.getElementById('past-shows');
    els.pastList = document.getElementById('past-shows-list');
    els.error = document.getElementById('setlist-error');
    els.empty = document.getElementById('setlist-empty');
    els.setlist = document.getElementById('setlist');
    els.fallback = document.getElementById('setlist-fallback');
    els.title = document.getElementById('setlist-title');
    els.artistLink = document.getElementById('setlist-artist-link');
    els.artistLinkText = document.getElementById('setlist-artist-link-text');
    els.matchStatus = document.getElementById('match-status');
    els.matchLimitNotice = document.getElementById('match-limit-notice');
    document.getElementById('match-limit-retry').addEventListener('click', resumeMatching);
    els.songList = document.getElementById('song-list');
    els.playlistMessage = document.getElementById('playlist-message');
    els.picker = document.getElementById('playlist-picker');
    els.addButton = document.getElementById('playlist-add-button');
    els.playlistHint = document.getElementById('playlist-hint');
    els.playlistError = document.getElementById('playlist-error');
    els.toast = document.getElementById('setlist-toast');
    els.removeDialog = document.getElementById('remove-show-dialog');
    els.removeText = document.getElementById('remove-show-dialog-text');
    els.removeCancel = document.getElementById('remove-show-cancel');

    document.getElementById('remove-show-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var removal = pendingRemoval;
      els.removeDialog.close();
      if (removal) {
        removeShow(removal.concertId, removal.artist);
      }
    });
    els.removeCancel.addEventListener('click', function () {
      els.removeDialog.close();
    });
    // However it closes - Cancel, Escape, the X, a click outside it
    // (navbar.js) - nothing is removed.
    els.removeDialog.addEventListener('close', function () {
      pendingRemoval = null;
    });

    els.form.addEventListener('input', updateClearButtons);
    els.form.addEventListener('click', function (event) {
      var button = event.target.closest('[data-clear]');
      if (!button) {
        return;
      }
      var input = document.getElementById(button.getAttribute('data-clear'));
      input.value = '';
      updateClearButtons();
      input.focus();
    });
    // The browser may restore typed values on back/forward navigation.
    updateClearButtons();
    els.form.addEventListener('submit', function (event) {
      event.preventDefault();
      datePicker.close();
      runSearch(els.artistInput.value, els.cityInput.value, datePicker.value(), els.searchButton, null);
    });
    picker = MusicHub.playlistPicker.create(els.picker, { onChange: updateAddState });
    // Refreshed in Settings (another tab) while a setlist is open.
    document.addEventListener(MusicHub.playlists.CHANGE_EVENT, function () {
      if (current) {
        loadPlaylists();
      }
    });
    document.addEventListener('click', closePanelOutside);
    els.addButton.addEventListener('click', addToPlaylist);
    // Throws the whole setlist away - matching stops, edits and history go.
    els.closeButton = document.getElementById('setlist-close');
    els.closeButton.addEventListener('click', function () {
      if (adding) {
        return;
      }
      hide(els.playlistError);
      clearResults();
    });
    els.undoButton = document.getElementById('setlist-undo');
    els.redoButton = document.getElementById('setlist-redo');
    els.undoButton.addEventListener('click', undo);
    els.redoButton.addEventListener('click', redo);

    // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Ctrl+Y) - except while typing,
    // where they belong to the text field.
    document.addEventListener('keydown', function (event) {
      if (!current || els.setlist.hidden || !(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      var target = event.target;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      var key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redo();
      }
    });

    // The navbar's refresh brings new artist pictures; a running search
    // keeps its rows as they are.
    document.addEventListener(MusicHub.followedArtists.CHANGE_EVENT, function () {
      if (!searching) {
        renderPastShows();
      }
    });

    renderPastShows();
    checkPastShowSetlists();
  });

  // Exposed for tests.
  MusicHub.setlistFetcher = {
    pastShows: pastShows,
    markShowHandled: markShowHandled,
    isConfidentMatch: isConfidentMatch,
    baseTitle: baseTitle,
  };
})(window.MusicHub);
