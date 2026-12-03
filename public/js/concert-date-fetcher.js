/*
 * Concert Date Fetcher: walks the user's followed Spotify artists, asks the
 * backend's Ticketmaster and Eventim proxies about each one in turn, merges
 * the two shops' shows and deduplicates the results into one item per
 * real-world concert (with a ticket link per shop) and keeps everything in
 * localStorage.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  var STORAGE_KEY = 'concertDateFetcher';
  // ~4.5 requests/second, safely under Ticketmaster's limit of 5.
  var REQUEST_DELAY_MS = 220;
  // Eventim needs no delay here: the server already paces it 2 s apart.
  // This many "blocked" answers in a row pause it for the rest of the run.
  var EVENTIM_BLOCKED_LIMIT = 3;
  // The one country Eventim (eventim.de) is searched for; the cities abroad
  // are looked up on Ticketmaster alone.
  var EVENTIM_COUNTRY = 'DE';
  // Where the Eventim button goes on a phone: a page the Eventim app opens.
  var EVENTIM_APP_URL = 'https://www.eventim.de/';
  // "Today" and the "Last fetched" time; a concert's own date and time are
  // shown in its country's time zone (concertTimeZone).
  var TIMEZONE = 'Europe/Berlin';
  var DEFAULT_DURATION_HOURS = 3;
  // Coins for going to a concert: paid the first time it's marked as
  // attended, and never again for that concert (wallet.js earnOnce).
  var ATTEND_COINS = 1000;
  var NO_CITIES_MESSAGE = 'Every city is switched off - switch on at least one in Settings, under Concerts.';

  var els = {};
  var state = null;
  // 'all' | 'attending' | 'new' - "new" being what the last fetch turned up
  // (the stored `lastFound`).
  var activeFilter = 'all';
  // What's typed into the card search - only for this visit, not stored.
  var searchQuery = '';
  // The fetch currently in flight, if any - so it can be cancelled.
  var activeRun = null;
  // Ticking countdown to the next concert the user is attending.
  var countdownTimer = null;
  var countdownTarget = null;
  // Estimated time left, shown in the progress bar.
  var eta = null;
  // Lookups that failed in the last run ({ name, source, reason,
  // usedFallback }), for the notice's Retry.
  var lastFailed = [];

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

  /* ------------------------------------------------------------ storage */

  /**
   * `lastFound` holds the ids of the concerts the last fetch added, marked
   * "New" until the next fetch (like the Discogs page's finds).
   */
  function loadState() {
    var stored = MusicHub.storage.read(STORAGE_KEY, null);
    if (!stored || !Array.isArray(stored.concerts)) {
      return { lastFetchedAt: null, concerts: [], lastFound: [] };
    }
    return {
      lastFetchedAt: stored.lastFetchedAt || null,
      concerts: stored.concerts,
      lastFound: Array.isArray(stored.lastFound) ? stored.lastFound : [],
    };
  }

  function isMarkedNew(concert) {
    return state.lastFound.indexOf(concert.id) !== -1;
  }

  function saveState() {
    MusicHub.storage.write(STORAGE_KEY, state);
  }

  function updateConcert(id, changes) {
    state.concerts.forEach(function (concert) {
      if (concert.id === id) {
        Object.keys(changes).forEach(function (key) {
          concert[key] = changes[key];
        });
      }
    });
    saveState();
  }

  /* ----------------------------------------------------------- formatting */

  function todayInBerlin() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE }).format(new Date());
  }

  function isUpcoming(concert) {
    return !concert.localDate || concert.localDate >= todayInBerlin();
  }

  function normalizeTime(localTime) {
    var parts = String(localTime).split(':');
    while (parts.length < 3) {
      parts.push('00');
    }
    return parts.slice(0, 3).join(':');
  }

  /** Concerts stored before there was a choice of countries are all in Germany. */
  function concertTimeZone(concert) {
    return MusicHub.concertCities.timeZone(concert.country);
  }

  function formatConcertDate(concert) {
    var options = { timeZone: concertTimeZone(concert), weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' };
    if (concert.localTime) {
      options.hour = '2-digit';
      options.minute = '2-digit';
    }
    var value = concert.dateTime
      || (concert.localTime ? concert.localDate + 'T' + normalizeTime(concert.localTime) : concert.localDate);
    var date = new Date(value);
    if (isNaN(date.getTime())) {
      return concert.localDate || '';
    }
    return new Intl.DateTimeFormat('de-DE', options).format(date);
  }

  function formatTimestamp(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return '';
    }
    return new Intl.DateTimeFormat('de-DE', {
      timeZone: TIMEZONE, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(date);
  }

  function sortValue(concert) {
    return (concert.localDate || '') + 'T' + normalizeTime(concert.localTime || '00:00:00');
  }

  /* ----------------------------------------------------------- deduping */

  function concertId(venueName, city, localDate) {
    return [
      String(venueName || '').trim().toLowerCase(),
      String(city || '').trim().toLowerCase(),
      localDate,
    ].join('|');
  }

  function addArtist(list, name) {
    if (list.indexOf(name) === -1) {
      list.push(name);
    }
  }

  // Wording that marks a listing as an add-on rather than a normal ticket.
  var SPECIAL_TICKET_PATTERNS = [
    'vip', 'v.i.p', 'premium', 'package', 'packages', 'paket', 'hotel', 'travel',
    'meet & greet', 'meet and greet', 'early entry', 'lounge', 'hospitality',
    'upgrade', 'backstage', 'soundcheck', 'platinum', 'add-on', 'add on',
    'suite', 'box seat', 'logen', 'loge ', 'skybox', 'sky box', 'club seat',
    'business seat', 'dinner', 'parking', 'shuttle',
  ];

  /**
   * Lowercase, without umlauts, accents or punctuation - the same folding as
   * normalizeArtistName in lib/artistMatch.js, so "Motörhead" equals
   * "Motorhead". concertId doesn't use it, so the stored ids stay as they are.
   */
  function normalizeName(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/ä/g, 'a')
      .replace(/ö/g, 'o')
      .replace(/ü/g, 'u')
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u2019'`´.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function isSpecialTicket(event) {
    var name = String(event.eventName || '').toLowerCase();
    return SPECIAL_TICKET_PATTERNS.some(function (pattern) {
      return name.indexOf(pattern) !== -1;
    });
  }

  /**
   * How far a listing is from being the plain ticket for the show. Ticketmaster
   * names add-on listings after the base one ("Tour | Premium Packages",
   * "Tour | Box seat in the Ticketmaster Suite") and often credits an extra
   * act for them (the suite operator), so three signals are used rather than
   * wording alone.
   */
  function variantScore(event, normalizedArtists) {
    var name = String(event.eventName || '');
    var score = 0;

    if (isSpecialTicket(event)) {
      score += 100;
    }
    // A variant suffix after a separator - the base listing has none.
    if (name.indexOf('|') !== -1 || /\s[–—]\s/.test(name)) {
      score += 50;
    }
    // Anyone credited who isn't one of this show's artists.
    var extras = (event.attractionNames || []).filter(function (attraction) {
      return normalizedArtists.indexOf(normalizeName(attraction)) === -1;
    });
    if (extras.length) {
      score += 25;
    }

    return score;
  }

  /**
   * Which of a group's Ticketmaster entries the card links to: the plain
   * ticket, not a VIP, package or suite listing. Ties break towards the
   * shorter name (the base listing) and then the first one seen.
   */
  function pickRepresentative(events, artists) {
    var normalizedArtists = (artists || []).map(normalizeName);

    var ranked = events.map(function (event, index) {
      return {
        event: event,
        index: index,
        score: variantScore(event, normalizedArtists),
        length: String(event.eventName || '').length,
      };
    });

    ranked.sort(function (a, b) {
      return (a.score - b.score) || (a.length - b.length) || (a.index - b.index);
    });

    return ranked[0].event;
  }

  function firstWith(events, key) {
    for (var i = 0; i < events.length; i++) {
      if (events[i][key]) {
        return events[i];
      }
    }
    return null;
  }

  /** Which shop entry a match is: its Ticketmaster id, else its Eventim one. */
  function eventKey(event) {
    return event.ticketmasterId || 'eventim:' + event.eventimId;
  }

  /** The start time of a card's group: its first event that has one. */
  function groupTime(group) {
    var withTime = firstWith(group.events, 'localTime');
    return withTime ? normalizeTime(withTime.localTime) : '';
  }

  /** Every name a group goes by: its artists, the acts its events bill and the events' names. */
  function groupNames(group) {
    var names = group.artists.slice();
    group.events.forEach(function (event) {
      names = names.concat(event.attractionNames || [], [event.eventName]);
    });
    return names;
  }

  /**
   * A group of nothing but Ticketmaster add-on listings (VIP, premium
   * packages, ...). Ticketmaster sells some of those as events of their own
   * at the venue's lounge ("Ziggo Dome Club"), a minute after the show.
   */
  function isAddOnGroup(group) {
    return group.events.every(function (event) {
      return !!event.ticketmasterId && isSpecialTicket(event);
    });
  }

  /**
   * Whether two groups are one concert although their venue names differ
   * (Ticketmaster listing none, the shops spelling it differently): same
   * day, same start time, same city, and an artist of one billed on the
   * other, or the same event name. An add-on group needs no same start
   * time: it belongs to its artist's show that day in that city.
   */
  function sameShow(a, b) {
    var first = a.events[0];
    var second = b.events[0];
    var addOn = isAddOnGroup(a) || isAddOnGroup(b);
    if (!first.localDate || first.localDate !== second.localDate
      || !sameText(first.city, second.city) || (!addOn && groupTime(a) !== groupTime(b))) {
      return false;
    }
    var namesA = groupNames(a);
    var namesB = groupNames(b);
    return a.artists.some(function (name) {
      return namesB.some(function (other) {
        return sameText(name, other);
      });
    }) || b.artists.some(function (name) {
      return namesA.some(function (other) {
        return sameText(name, other);
      });
    }) || a.events.some(function (event) {
      return b.events.some(function (other) {
        return sameText(event.eventName, other.eventName);
      });
    });
  }

  /**
   * Ticketmaster lists the same concert several times (standard ticket, VIP,
   * packages), and the same concert also turns up under several followed
   * artists. Collapse both: first per Ticketmaster event (or Eventim show),
   * then per venue + city + day, and last per day + time + city + artist,
   * whatever the venue (an add-on group whatever the time too). The card
   * keeps the id of its first group - unless that one is only add-ons, when
   * the show's own group lends its id.
   */
  function buildConcerts(matches) {
    var byEvent = {};
    matches.forEach(function (match) {
      var key = eventKey(match.event);
      var existing = byEvent[key];
      if (existing) {
        addArtist(existing.artists, match.artistName);
        return;
      }
      byEvent[key] = { event: match.event, artists: [match.artistName] };
    });

    var groups = {};
    var order = [];
    Object.keys(byEvent).forEach(function (eventId) {
      var entry = byEvent[eventId];
      var event = entry.event;
      var id = concertId(event.venueName, event.city, event.localDate);

      if (!groups[id]) {
        groups[id] = { id: id, artists: [], events: [] };
        order.push(id);
      }
      groups[id].events.push(event);
      entry.artists.forEach(function (name) {
        addArtist(groups[id].artists, name);
      });
    });

    var merged = [];
    order.forEach(function (id) {
      var group = groups[id];
      var into = null;
      merged.some(function (other) {
        if (sameShow(other, group)) {
          into = other;
        }
        return !!into;
      });
      if (!into) {
        merged.push(group);
        return;
      }
      if (isAddOnGroup(into) && !isAddOnGroup(group)) {
        into.id = group.id;
      }
      into.events = into.events.concat(group.events);
      group.artists.forEach(function (name) {
        addArtist(into.artists, name);
      });
    });

    return merged.map(function (group) {
      // A Ticketmaster entry stays the representative wherever there is one,
      // so those cards keep their ids and Ticketmaster link.
      var ticketmasterEvents = group.events.filter(function (event) {
        return !!event.ticketmasterId;
      });
      var main = pickRepresentative(ticketmasterEvents.length ? ticketmasterEvents : group.events, group.artists);

      // Ticketmaster bills the acts in order, so the first attraction of a
      // listing is the headliner. A followed artist who shows up in the
      // line-up but never first is playing support. Artists we can't place
      // (no attraction data at all) get no label rather than a wrong one.
      var headliners = {};
      var billed = {};
      group.events.forEach(function (event) {
        (event.attractionNames || []).forEach(function (name, index) {
          var key = normalizeName(name);
          billed[key] = true;
          if (index === 0) {
            headliners[key] = true;
          }
        });
      });
      var supportArtists = group.artists.filter(function (name) {
        var key = normalizeName(name);
        return billed[key] && !headliners[key];
      });
      var withImage = main.imageUrl ? main : firstWith(group.events, 'imageUrl');
      var withTime = main.localTime ? main : firstWith(group.events, 'localTime');
      var withEventimUrl = firstWith(group.events, 'eventimUrl');
      var withEventimId = firstWith(group.events, 'eventimId');
      // Ticketmaster sometimes lists no venue name where Eventim has one.
      var withEventimVenue = firstWith(group.events, 'eventimVenueName') || firstWith(group.events, 'venueName');
      // "stored:" ids only stand in for cards saved without a real one.
      var ticketmasterId = main.ticketmasterId && String(main.ticketmasterId).indexOf('stored:') !== 0
        ? main.ticketmasterId
        : null;

      return {
        id: group.id,
        ticketmasterId: ticketmasterId,
        artists: group.artists,
        eventName: main.eventName,
        imageUrl: withImage ? withImage.imageUrl : null,
        date: (withTime && withTime.dateTime) || main.localDate,
        localDate: main.localDate,
        localTime: withTime ? withTime.localTime : null,
        dateTime: withTime ? withTime.dateTime : null,
        supportArtists: supportArtists,
        venueName: main.venueName
          || (withEventimVenue && (withEventimVenue.eventimVenueName || withEventimVenue.venueName)) || null,
        city: main.city,
        country: main.country || MusicHub.concertCities.DEFAULT_COUNTRY,
        ticketUrl: main.ticketUrl || null,
        eventimUrl: withEventimUrl ? withEventimUrl.eventimUrl : null,
        eventimId: withEventimId ? withEventimId.eventimId : null,
        // More than one Ticketmaster entry for the same show means extra
        // ticket options (VIP, packages, ...), as does an Eventim show whose
        // add-ons the server folded into it. An event rebuilt from a stored
        // card brings that card's note along: it is a single entry now.
        hasMultipleTicketOptions: ticketmasterEvents.length > 1 || group.events.some(function (event) {
          return !!(event.eventimHasVariants || event.hasMultipleTicketOptions);
        }),
        addedToCalendar: false,
        attending: false,
      };
    }).sort(function (a, b) {
      return sortValue(a) < sortValue(b) ? -1 : sortValue(a) > sortValue(b) ? 1 : 0;
    });
  }

  /* ------------------------------------------------------------- merging */

  /** Equal after normalizeName - and not both empty. */
  function sameText(a, b) {
    var key = normalizeName(a);
    return !!key && key === normalizeName(b);
  }

  /** `name` is `artistName`, or one of the acts `event` bills. */
  function isOn(name, artistName, event) {
    return sameText(name, artistName) || (event.attractionNames || []).some(function (attraction) {
      return sameText(name, attraction);
    });
  }

  /**
   * Whether a match already in the run and an event found for `name` are one
   * concert: same day, same city (both shops carry matchCity's name), and
   * either an artist on both or the same venue under normalizeName. Start
   * times aren't compared - a matinee and an evening show share a card
   * anyway, since cards group by venue, city and day.
   *
   * The artist test runs both ways: `name` billed on the match's event, or
   * the match's artist billed on `event`. The second one alone also needs
   * the venues to be close (venueCloseness 1 or more) - otherwise a festival
   * billing the match's artist would swallow that artist's own club show in
   * the same city that day.
   */
  function sameConcert(match, name, event) {
    var other = match.event;
    return !!event.localDate && other.localDate === event.localDate
      && sameText(other.city, event.city)
      && (isOn(name, match.artistName, other)
        || sameText(other.venueName, event.venueName)
        || (isOn(match.artistName, name, event) && venueCloseness(other, event) >= 1));
  }

  /**
   * An Eventim show's fields onto the Ticketmaster event it is. Its venue
   * name only fills in for an empty one of Ticketmaster's on the card - the
   * card's id still comes from the event's own venueName.
   */
  function copyEventimFields(target, show) {
    target.eventimUrl = show.eventimUrl || null;
    target.eventimId = show.eventimId;
    target.eventimHasVariants = !!show.eventimHasVariants;
    target.eventimVenueName = show.venueName || null;
  }

  /**
   * How close two listings' venue names are, to choose between several
   * entries that are the same concert by sameConcert (an artist playing two
   * venues in one city on one day): 2 = equal, 1 = a word in common other
   * than the city's ("Sporthalle Hamburg" and "Sporthalle"), 0 = neither.
   */
  function venueCloseness(a, b) {
    if (sameText(a.venueName, b.venueName)) {
      return 2;
    }
    var cityWords = normalizeName(a.city).split(' ');
    var words = normalizeName(a.venueName).split(' ').filter(function (word) {
      return word && cityWords.indexOf(word) === -1;
    });
    return normalizeName(b.venueName).split(' ').some(function (word) {
      return words.indexOf(word) !== -1;
    }) ? 1 : 0;
  }

  /**
   * The entry `accept` allows that is the same concert as `event` (found for
   * `name`), the one with the closest venue name winning; first on a tie.
   */
  function closestMatch(matches, name, event, accept) {
    var best = null;
    var bestCloseness = -1;
    matches.forEach(function (match) {
      if (!accept(match.event) || !sameConcert(match, name, event)) {
        return;
      }
      var closeness = venueCloseness(match.event, event);
      if (closeness > bestCloseness) {
        best = match;
        bestCloseness = closeness;
      }
    });
    return best;
  }

  /**
   * Points every Eventim-only entry of the show a Ticketmaster event now
   * carries at that event, so those artists stay on its card.
   */
  function adoptEventimEntries(matches, event) {
    matches.forEach(function (match) {
      if (!match.event.ticketmasterId && match.event.eventimId === event.eventimId) {
        match.event = event;
      }
    });
  }

  function hasEntry(matches, name, event) {
    return matches.some(function (match) {
      return match.event === event && match.artistName === name;
    });
  }

  /**
   * One artist's Eventim shows (live, or rebuilt from stored cards) into the
   * run's matches. A show that a Ticketmaster event already carries, or that
   * is the same concert as one (the closest venue name wins), only lends that
   * event its Eventim fields, and the artist joins it if they aren't on it
   * yet (a co-headline found through the venue). Any other show is an
   * Eventim-only entry. A Ticketmaster event takes one Eventim show at most.
   */
  function addEventimShows(matches, name, shows) {
    shows.forEach(function (show) {
      var target = null;
      matches.some(function (match) {
        var event = match.event;
        if (event.ticketmasterId && show.eventimId && event.eventimId === show.eventimId) {
          target = event;
        }
        return !!target;
      });
      if (!target) {
        var closest = closestMatch(matches, name, show, function (event) {
          return !!event.ticketmasterId && !event.eventimId;
        });
        target = closest ? closest.event : null;
      }

      if (!target) {
        matches.push({ artistName: name, event: show });
        return;
      }
      if (!target.eventimId) {
        copyEventimFields(target, show);
        // Another artist may have found the show on Eventim only before.
        adoptEventimEntries(matches, target);
      }
      if (!hasEntry(matches, name, target)) {
        matches.push({ artistName: name, event: target });
      }
    });
  }

  /**
   * One artist's Ticketmaster events (live, or rebuilt from stored cards) into
   * the run's matches. An event another artist already brought is shared, not
   * copied, so Eventim fields added to it reach every artist on it. When an
   * earlier artist found the same concert on Eventim only (the closest venue
   * name wins), the Ticketmaster event takes over: it gets the Eventim
   * fields, and those Eventim-only entries point at it, so that artist
   * stays on the card.
   */
  function addTicketmasterEvents(matches, name, events) {
    events.forEach(function (incoming) {
      var event = incoming;
      matches.some(function (match) {
        if (incoming.ticketmasterId && match.event.ticketmasterId === incoming.ticketmasterId) {
          event = match.event;
        }
        return event !== incoming;
      });

      if (!event.eventimId) {
        var closest = closestMatch(matches, name, event, function (other) {
          return !other.ticketmasterId && !!other.eventimId;
        });
        if (closest) {
          copyEventimFields(event, closest.event);
        }
      }
      if (event.eventimId) {
        adoptEventimEntries(matches, event);
      }

      matches.push({ artistName: name, event: event });
    });
  }

  /* ------------------------------------------------------------ rendering */

  function setMessage(text) {
    if (text) {
      els.message.textContent = text;
      els.message.hidden = false;
    } else {
      els.message.hidden = true;
    }
  }

  function setStatus(text, progress) {
    if (!text) {
      els.status.hidden = true;
      if (eta) {
        eta.stop();
      }
      return;
    }
    els.statusText.textContent = text;
    els.status.hidden = false;

    var percent = typeof progress === 'number' ? Math.max(0, Math.min(100, progress)) : 0;
    els.progress.style.width = percent + '%';
    els.status.setAttribute('aria-valuenow', String(Math.round(percent)));

    if (eta) {
      eta.update(percent);
    }
  }

  /**
   * A note that fades out on its own (notice.js): what the last run found,
   * or why it couldn't run - `error` marks it as an error.
   */
  function showToast(text, error) {
    if (!els.toast || !text) {
      return;
    }
    MusicHub.notice.flash(els.toast, text, { error: !!error });
  }

  function hideToast() {
    MusicHub.notice.hide(els.toast);
  }


  /** Pure filter, kept separate from the DOM so it can be tested directly. */
  function filterConcerts(concerts, filter, newIds) {
    return concerts.filter(function (concert) {
      if (filter === 'attending') {
        return !!concert.attending;
      }
      if (filter === 'new') {
        return (newIds || []).indexOf(concert.id) !== -1;
      }
      return true;
    });
  }

  /** Lowercased and without accents, so "bjork" finds "Björk". */
  function fold(text) {
    return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  /**
   * The concerts whose card text contains every word of the search, in any
   * order ("muse berlin" finds Muse at the Uber Arena, Berlin).
   */
  function searchConcerts(concerts, search) {
    var words = fold(search).split(/\s+/).filter(Boolean);
    if (!words.length) {
      return concerts;
    }
    return concerts.filter(function (concert) {
      var haystack = fold([]
        .concat(concert.artists || [], concert.supportArtists || [])
        .concat([concert.eventName, concert.venueName, concert.city, formatConcertDate(concert)])
        // The shops it sells through, so "eventim" finds every Eventim card.
        .concat([concert.ticketUrl ? 'Ticketmaster' : '', concert.eventimUrl ? 'Eventim' : ''])
        .filter(Boolean)
        .join(' '));
      return words.every(function (word) {
        return haystack.indexOf(word) !== -1;
      });
    });
  }

  /* ------------------------------------------------------------- countdown */

  // A show still counts as "happening now" for a few hours after doors.
  var HAPPENING_WINDOW_MS = 4 * 60 * 60 * 1000;

  /** When a concert starts, as a Date (local time), or null if unknown. */
  function concertStartDate(concert) {
    if (concert.dateTime) {
      var exact = new Date(concert.dateTime);
      return isNaN(exact.getTime()) ? null : exact;
    }
    if (!concert.localDate) {
      return null;
    }
    var fallback = new Date(concert.localDate + 'T' + normalizeTime(concert.localTime || '00:00:00'));
    return isNaN(fallback.getTime()) ? null : fallback;
  }

  /** The soonest attending concert that hasn't finished yet. */
  function findNextAttending(concerts, now) {
    var reference = typeof now === 'number' ? now : Date.now();

    var candidates = [];
    concerts.forEach(function (concert) {
      if (!concert.attending) {
        return;
      }
      var start = concertStartDate(concert);
      if (start && start.getTime() + HAPPENING_WINDOW_MS >= reference) {
        candidates.push({ concert: concert, start: start });
      }
    });

    candidates.sort(function (a, b) {
      return a.start.getTime() - b.start.getTime();
    });

    return candidates.length ? candidates[0] : null;
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  /** "12d 04:33:21" / "04:33:21" */
  function formatCountdown(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var days = Math.floor(total / 86400);
    var hours = Math.floor((total % 86400) / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var seconds = total % 60;
    return (days ? days + 'd ' : '') + pad(hours) + ':' + pad(minutes) + ':' + pad(seconds);
  }

  function tickCountdown() {
    if (!countdownTarget || !els.countdown) {
      return;
    }
    var label = countdownTarget.concert.artists.join(', ');
    var remaining = countdownTarget.start.getTime() - Date.now();
    els.countdown.textContent = remaining > 0
      ? 'Next: ' + label + ' in ' + formatCountdown(remaining)
      : 'Happening now: ' + label;
  }

  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    countdownTarget = null;
  }

  function updateCountdown() {
    if (!els.countdown) {
      return;
    }

    var next = findNextAttending(state.concerts);
    if (!next) {
      // Nothing marked as attending - the countdown simply isn't shown.
      stopCountdown();
      els.countdown.hidden = true;
      return;
    }

    countdownTarget = next;
    els.countdown.hidden = false;
    tickCountdown();
    if (!countdownTimer) {
      countdownTimer = setInterval(tickCountdown, 1000);
    }
  }

  /** Totals for the header: how many shows, across how many distinct artists. */
  function summarize(concerts) {
    var artists = {};
    concerts.forEach(function (concert) {
      (concert.artists || []).forEach(function (name) {
        artists[name] = true;
      });
    });
    return { shows: concerts.length, artists: Object.keys(artists).length };
  }

  /**
   * What the toast says after a run: how much this fetch actually added.
   * A cancelled run says so, since it only covered part of the artists.
   */
  function fetchSummaryMessage(concerts, newIds, cancelled) {
    var added = concerts.filter(function (concert) {
      return newIds.indexOf(concert.id) !== -1;
    });
    var totals = summarize(added);

    var core = totals.shows
      ? 'added ' + totals.shows + (totals.shows === 1 ? ' concert' : ' concerts')
        + ' for ' + totals.artists + (totals.artists === 1 ? ' artist' : ' artists') + '.'
      : 'no new concerts found.';

    return cancelled
      ? 'Fetch cancelled \u2014 ' + core
      : core.charAt(0).toUpperCase() + core.slice(1);
  }

  function updateSummary(concerts) {
    if (!els.summary) {
      return;
    }
    if (!concerts.length) {
      els.summary.hidden = true;
      return;
    }

    var totals = summarize(concerts);
    els.summary.textContent = totals.shows + (totals.shows === 1 ? ' show' : ' shows')
      + ' across ' + totals.artists + (totals.artists === 1 ? ' artist' : ' artists');
    els.summary.hidden = false;
  }

  function emptyFilterMessage() {
    if (searchQuery.trim()) {
      var quoted = '“' + searchQuery.trim() + '”';
      if (activeFilter === 'attending') {
        return 'None of the concerts you’re attending match ' + quoted + '.';
      }
      if (activeFilter === 'new') {
        return 'None of the new concerts match ' + quoted + '.';
      }
      return 'No upcoming concerts match ' + quoted + '.';
    }
    if (activeFilter === 'attending') {
      return "You haven't marked any upcoming concerts as attending yet.";
    }
    if (activeFilter === 'new') {
      return 'The last fetch didn\u2019t turn up anything new.';
    }
    return '';
  }

  function updateFilterControls(upcoming) {
    if (!els.filters) {
      return;
    }

    // Filters and search are pointless with nothing to filter.
    els.controls.hidden = !upcoming.length;

    // Only what's still upcoming counts: a find can have happened since.
    var newButton = els.filters.querySelector('[data-filter="new"]');
    newButton.disabled = !upcoming.some(isMarkedNew);
    if (newButton.disabled && activeFilter === 'new') {
      activeFilter = 'all';
    }

    Array.prototype.forEach.call(els.filters.querySelectorAll('.filter-button'), function (button) {
      var active = button.getAttribute('data-filter') === activeFilter;
      button.classList.toggle('filter-button--active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  /** The clear button is pointless with nothing stored, and unsafe mid-fetch. */
  function updateClearButton() {
    if (!els.clearButton) {
      return;
    }
    els.clearButton.disabled = !!activeRun || (!state.lastFetchedAt && !state.concerts.length);
  }

  /** Sweep this page's stored data out of localStorage and reset the view. */
  function clearStoredData() {
    return MusicHub.confirmDialog.open({
      title: 'Clear saved concerts?',
      text: 'The list, the \u201cLast fetched\u201d time and every \u201cAdded to calendar\u201d / '
        + '\u201cI\u2019m attending\u201d flag are removed from this browser. Calendar entries '
        + 'already created in Google Calendar stay untouched. This cannot be undone.',
      action: 'Clear data',
    }).then(function (confirmed) {
      // A fetch can't start while the modal is open, but check anyway.
      if (!confirmed || activeRun) {
        return;
      }

      MusicHub.storage.remove(STORAGE_KEY);
      state = { lastFetchedAt: null, concerts: [], lastFound: [] };
      activeFilter = 'all';
      setSearch('');
      els.failedNotice.hidden = true;
      hideToast();
      render();
    });
  }

  function setSearch(value) {
    searchQuery = value;
    els.search.value = value;
    els.searchClear.hidden = !value;
  }

  function renderLastFetched() {
    if (state.lastFetchedAt) {
      els.lastFetched.textContent = 'Last fetched: ' + formatTimestamp(state.lastFetchedAt);
      els.lastFetched.hidden = false;
    } else {
      els.lastFetched.hidden = true;
    }
  }

  // A source with more failures than this lists the first ones and folds the
  // rest into an "and N more" button.
  var FAILED_SHOWN_LIMIT = 10;

  var FAILURE_SOURCES = [
    { id: 'ticketmaster', label: 'Ticketmaster' },
    { id: 'eventim', label: 'Eventim' },
  ];

  /** Every artist in a failed list once, in the order they failed. */
  function failedNames(failed) {
    var names = [];
    failed.forEach(function (entry) {
      addArtist(names, entry.name);
    });
    return names;
  }

  /**
   * The failed notice's lines after its heading, kept separate from the DOM
   * so it can be tested directly: one per source that had a failure ("Name
   * (reason)" each, the first ten in `text` and the rest in `more`), and the
   * pause when Eventim stopped answering part-way through the run.
   */
  function failedNoticeLines(failed, paused) {
    var lines = [];
    FAILURE_SOURCES.forEach(function (source) {
      var entries = failed.filter(function (entry) {
        return entry.source === source.id;
      });
      if (!entries.length) {
        return;
      }
      var texts = entries.map(function (entry) {
        return entry.name + ' (' + [entry.country, entry.reason || 'request failed'].filter(Boolean).join(', ') + ')'
          + (entry.usedFallback ? ' (showing last known dates)' : '');
      });
      lines.push({
        label: source.label,
        text: texts.slice(0, FAILED_SHOWN_LIMIT).join(', '),
        more: texts.slice(FAILED_SHOWN_LIMIT).join(', '),
        moreCount: Math.max(0, texts.length - FAILED_SHOWN_LIMIT),
      });
    });
    if (paused && paused.remaining) {
      lines.push({
        label: null,
        more: '',
        moreCount: 0,
        text: 'Eventim stopped answering after ' + paused.after + '; the remaining ' + paused.remaining
          + (paused.remaining === 1 ? ' artist uses its' : ' artists use their') + ' last known Eventim dates.',
      });
    }
    return lines;
  }

  /**
   * " and N more" as a real button; a tap swaps it for the rest of the list,
   * which takes the focus the button had (keyboard and screen reader users
   * land on the names it revealed instead of the top of the page).
   */
  function appendMoreFailed(line) {
    var button = el('button', 'notice__more', 'and ' + line.moreCount + ' more');
    button.type = 'button';
    button.addEventListener('click', function () {
      var rest = el('span', null, line.more);
      rest.setAttribute('tabindex', '-1');
      button.replaceWith(rest);
      rest.focus();
    });
    els.failedText.appendChild(document.createTextNode(', '));
    els.failedText.appendChild(button);
  }

  function showFailedArtists(failed, paused) {
    lastFailed = failed.slice();

    var lines = failedNoticeLines(failed, paused);
    if (!lines.length) {
      els.failedNotice.hidden = true;
      return;
    }

    els.failedText.textContent = "Couldn't check every artist.";
    lines.forEach(function (line) {
      els.failedText.appendChild(document.createElement('br'));
      if (line.label) {
        els.failedText.appendChild(el('strong', null, line.label + ':'));
        els.failedText.appendChild(document.createTextNode(' '));
      }
      els.failedText.appendChild(document.createTextNode(line.text));
      if (line.moreCount) {
        appendMoreFailed(line);
      }
    });

    // Retry covers the artists listed by name - both shops for each of them.
    var count = failedNames(failed).length;
    els.failedRetry.textContent = count === 1 ? 'Retry artist' : 'Retry ' + count + ' artists';
    els.failedRetry.hidden = !count;
    els.failedNotice.hidden = false;
  }

  function markAdded(button) {
    button.textContent = 'Added';
    button.disabled = true;
  }

  function markNotAdded(button) {
    button.textContent = 'Add to calendar';
    button.disabled = false;
  }

  /** Going to `concert`: its coins fly out of `card` - the first time only. */
  /**
   * Going to a concert pays ATTEND_COINS and one Pressing item, each once
   * per concert: the coins fly out of the card first, the item after them.
   */
  function rewardAttending(concert, card) {
    var coins = MusicHub.wallet.earnOnce('concert:' + concert.id, ATTEND_COINS, { from: card });
    MusicHub.vinylParts.grant('concert', 'part:concert:' + concert.id, { from: card, after: coins });
  }

  function markAttending(button, attending) {
    button.textContent = "I'm attending";
    if (attending) {
      button.appendChild(MusicHub.wallet.checkSvg());
    }
    button.classList.toggle('toggle-button--on', attending);
    button.setAttribute('aria-pressed', attending ? 'true' : 'false');
  }

  function buildCalendarEvent(concert) {
    var event = {
      // Artist name(s) plus the city - no venue name, per the plan.
      summary: concert.artists.join(', ') + ' – ' + concert.city,
    };

    if (concert.venueName) {
      event.location = concert.venueName + ', ' + concert.city;
    }
    var description = [concert.eventName, concert.ticketUrl, concert.eventimUrl].filter(Boolean).join('\n');
    if (description) {
      event.description = description;
    }

    if (concert.localTime) {
      var start = concert.localDate + 'T' + normalizeTime(concert.localTime);
      var parts = start.split(/[-T:]/).map(Number);
      var end = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3] + DEFAULT_DURATION_HOURS, parts[4], parts[5]));
      event.start = { dateTime: start, timeZone: concertTimeZone(concert) };
      event.end = { dateTime: end.toISOString().slice(0, 19), timeZone: concertTimeZone(concert) };
    } else {
      // Only a date, no time: an all-day event.
      var day = new Date(concert.localDate + 'T00:00:00Z');
      day.setUTCDate(day.getUTCDate() + 1);
      event.start = { date: concert.localDate };
      event.end = { date: day.toISOString().slice(0, 10) };
    }

    return event;
  }

  /**
   * Eventim sends no pictures, so a card without one shows the Spotify
   * picture of its headliner (its first artist who isn't support), or of
   * any of its artists. Read at render time, so it follows Spotify's.
   */
  function artistImage(concert, followed) {
    var support = concert.supportArtists || [];
    var names = concert.artists.filter(function (name) {
      return support.indexOf(name) === -1;
    }).concat(support);
    for (var i = 0; i < names.length; i++) {
      for (var j = 0; j < followed.length; j++) {
        if (followed[j].imageUrl && sameText(followed[j].name, names[i])) {
          return followed[j].imageUrl;
        }
      }
    }
    return null;
  }

  /**
   * A Spotify artist picture is square, and cropping it to the card's wide
   * frame cuts off the face. So the whole picture sits in the middle of the
   * frame, over a blurred copy of itself that fills the sides.
   */
  function artistPhoto(url) {
    var frame = el('div', 'concert-card__image concert-card__image--artist');
    ['concert-card__backdrop', 'concert-card__photo'].forEach(function (className) {
      var image = el('img', className);
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      frame.appendChild(image);
    });
    frame.firstChild.setAttribute('aria-hidden', 'true');
    return frame;
  }

  function renderCard(concert, isNew, followed) {
    var card = el('article', 'concert-card'
      + (isNew ? ' concert-card--new' : '')
      + (concert.attending ? ' concert-card--attending' : ''));

    // Corner flag over the artist image, so a newly-found concert is obvious
    // without having to compare border colours.
    if (isNew) {
      card.appendChild(el('span', 'concert-card__tag', 'New'));
    }

    var photoUrl = concert.imageUrl ? null : artistImage(concert, followed);
    if (concert.imageUrl) {
      var image = el('img', 'concert-card__image');
      image.src = concert.imageUrl;
      image.alt = '';
      image.loading = 'lazy';
      card.appendChild(image);
    } else if (photoUrl) {
      card.appendChild(artistPhoto(photoUrl));
    }

    var body = el('div', 'concert-card__body');

    var support = concert.supportArtists || [];
    var heading = el('h2', 'concert-card__artists');
    concert.artists.forEach(function (name, index) {
      if (index > 0) {
        heading.appendChild(document.createTextNode(', '));
      }
      heading.appendChild(document.createTextNode(name));
      if (support.indexOf(name) !== -1) {
        heading.appendChild(el('span', 'concert-card__role', 'Support'));
      }
    });
    body.appendChild(heading);

    if (concert.eventName && concert.eventName !== concert.artists.join(', ')) {
      body.appendChild(el('p', 'concert-card__event', concert.eventName));
    }

    body.appendChild(el('p', 'concert-card__meta', formatConcertDate(concert)));
    body.appendChild(el('p', 'concert-card__meta', [concert.venueName, concert.city].filter(Boolean).join(' · ')));

    if (concert.hasMultipleTicketOptions) {
      body.appendChild(el(
        'p',
        'concert-card__note',
        'Multiple ticket options available (VIP, packages, etc.) — check the ticket shop for details',
      ));
    }

    // Two rows: the ticket shops, and below them the two buttons.
    var actions = el('div', 'concert-card__actions');
    var shops = el('div', 'concert-card__shops');
    var buttons = el('div', 'concert-card__buttons');

    var error = el('p', 'concert-card__error');
    error.hidden = true;

    var calendarButton = el('button', 'button button--primary', 'Add to calendar');
    calendarButton.type = 'button';

    var attendingButton = el('button', 'button toggle-button');
    attendingButton.type = 'button';
    markAttending(attendingButton, !!concert.attending);

    if (concert.addedToCalendar) {
      markAdded(calendarButton);
    }

    calendarButton.addEventListener('click', function () {
      // Not connected yet? Start the Google flow first.
      if (!MusicHub.google.isConnected()) {
        MusicHub.google.connect();
        return;
      }

      error.hidden = true;
      calendarButton.disabled = true;
      calendarButton.textContent = 'Adding…';

      MusicHub.google.createCalendarEvent(buildCalendarEvent(concert)).then(function () {
        // Adding it to the calendar means the user is going.
        concert.addedToCalendar = true;
        concert.attending = true;
        updateConcert(concert.id, { addedToCalendar: true, attending: true });
        markAdded(calendarButton);
        markAttending(attendingButton, true);
        card.classList.add('concert-card--attending');
        updateCountdown();
        rewardAttending(concert, card);
      }).catch(function (err) {
        error.textContent = "Couldn't add to calendar: " + err.message;
        error.hidden = false;
        calendarButton.disabled = false;
        calendarButton.textContent = 'Add to calendar';
      });
    });

    attendingButton.addEventListener('click', function () {
      // Purely a local flag - no Google Calendar call at all.
      var attending = !concert.attending;
      concert.attending = attending;

      var changes = { attending: attending };
      if (!attending && concert.addedToCalendar) {
        // No longer going: offer "Add to calendar" again. Music Hub only
        // forgets that it was added - the event itself stays in Google
        // Calendar until the user deletes it there.
        concert.addedToCalendar = false;
        changes.addedToCalendar = false;
        markNotAdded(calendarButton);
        error.hidden = true;
      }

      updateConcert(concert.id, changes);
      markAttending(attendingButton, attending);
      card.classList.toggle('concert-card--attending', attending);
      updateCountdown();
      if (attending) {
        rewardAttending(concert, card);
      }

      // Un-marking a concert while filtering by "attending" should drop it
      // out of the list right away.
      if (activeFilter === 'attending') {
        render();
      }
    });

    var where = [concert.venueName, concert.city].filter(Boolean).join(' ');
    [
      { label: 'Ticketmaster', url: concert.ticketUrl },
      { label: 'Eventim', url: concert.eventimUrl },
    ].forEach(function (shop) {
      if (!shop.url) {
        return;
      }
      var pill = el('a', 'concert-card__ticket', shop.label);
      pill.href = shop.url;
      pill.target = '_blank';
      pill.rel = 'noopener noreferrer';
      pill.setAttribute('aria-label', shop.label + ' tickets for ' + concert.artists.join(', ')
        + (where ? ' at ' + where : ''));
      shops.appendChild(pill);
    });

    if (shops.childNodes.length) {
      actions.appendChild(shops);
    }
    buttons.appendChild(calendarButton);
    buttons.appendChild(attendingButton);
    actions.appendChild(buttons);
    body.appendChild(actions);
    body.appendChild(error);
    card.appendChild(body);

    // Three sparkle layers, only visible while the card is one the user is
    // attending (see .concert-card--attending in the stylesheet).
    var glitter = el('span', 'concert-card__glitter');
    glitter.setAttribute('aria-hidden', 'true');
    card.appendChild(glitter);

    // Feeds the foil sheen the pointer position, as percentages of the card.
    card.addEventListener('pointermove', function (event) {
      var rect = card.getBoundingClientRect();
      card.style.setProperty('--foil-x', ((event.clientX - rect.left) / rect.width * 100) + '%');
      card.style.setProperty('--foil-y', ((event.clientY - rect.top) / rect.height * 100) + '%');
    });

    // Ticketmaster's page where there is one, else Eventim's.
    var ticketLink = concert.ticketUrl || concert.eventimUrl;
    if (ticketLink) {
      var cardLink = el('a', 'concert-card__link');
      cardLink.href = ticketLink;
      cardLink.target = '_blank';
      cardLink.rel = 'noopener noreferrer';
      // The overlay has no text of its own, so spell the target out.
      cardLink.setAttribute('aria-label', 'Tickets for ' + concert.artists.join(', ')
        + ' at ' + [concert.venueName, concert.city].filter(Boolean).join(', '));
      card.appendChild(cardLink);
      card.classList.add('concert-card--linked');
    }

    return card;
  }

  function render() {
    els.list.textContent = '';

    // Shows that have already happened are never rendered, however long the
    // stored list has been sitting there.
    var upcoming = state.concerts.filter(isUpcoming);
    updateFilterControls(upcoming);

    if (!upcoming.length) {
      setMessage(state.lastFetchedAt
        ? 'No upcoming concerts found in the selected cities.'
        : 'No concerts fetched yet.');
      updateSummary([]);
      updateCountdown();
      renderLastFetched();
      updateClearButton();
      return;
    }

    var visible = searchConcerts(filterConcerts(upcoming, activeFilter, state.lastFound), searchQuery);
    updateSummary(visible);

    if (!visible.length) {
      setMessage(emptyFilterMessage());
    } else {
      setMessage('');
      var followed = MusicHub.followedArtists.list() || [];
      visible.forEach(function (concert) {
        els.list.appendChild(renderCard(concert, isMarkedNew(concert), followed));
      });
    }

    updateCountdown();
    renderLastFetched();
    updateClearButton();
  }

  /**
   * Carries the user's flags over from the previous list and reports which
   * concerts weren't in it. On the very first fetch there is no previous list,
   * so everything counts as new. `replacing` says the result replaces the
   * stored list (a full, uncancelled fetch), so the previous concerts no card
   * claimed are about to go.
   */
  function applyPreviousState(concerts, previous, replacing) {
    var previousById = {};
    (previous || []).forEach(function (concert) {
      previousById[concert.id] = concert;
    });
    // The ids this list already uses, so no previous id is handed out twice.
    var taken = {};
    concerts.forEach(function (concert) {
      taken[concert.id] = true;
    });

    // Exact ids first, then a previous concert sharing a shop's id, then one
    // sharing an artist - each pass over every card before the next, so a
    // looser stand-in never takes what a closer one stands for.
    var befores = concerts.map(function (concert) {
      return previousById[concert.id] || null;
    });
    [sharesShopId, sharesArtist].forEach(function (test) {
      concerts.forEach(function (concert, index) {
        if (!befores[index]) {
          befores[index] = previousStandIn(concert, previous, taken, test);
        }
      });
    });

    var newIds = [];
    concerts.forEach(function (concert, index) {
      var before = befores[index];
      if (before) {
        // The previous id stays, and with it the "New" mark and the coins
        // (`concert:<id>` in the wallet) already settled for this concert.
        concert.id = before.id;
        // Keep the flags the user set on this concert before.
        concert.addedToCalendar = !!before.addedToCalendar;
        concert.attending = !!before.attending;
      } else {
        newIds.push(concert.id);
      }
    });

    if (replacing) {
      absorbUnclaimed(concerts, previous, taken);
    }
    return newIds;
  }

  /**
   * Two stored cards can turn out to be one show (an Eventim-only card and a
   * Ticketmaster one whose venue spellings differ): the new card takes one
   * of them, and the other would vanish with the user's flags. So each
   * previous concert no card claimed hands its flags to a card of the same
   * day and city that shares a shop's id with it, else an artist - and the
   * coins and the Pressing item it already paid out count for that card
   * too, so they're never paid twice. A partial run keeps the unclaimed card itself instead
   * (mergeConcerts), so this is for a run that replaces the list only.
   */
  function absorbUnclaimed(concerts, previous, taken) {
    [sharesShopId, sharesArtist].forEach(function (test) {
      (previous || []).forEach(function (before) {
        if (taken[before.id]) {
          return;
        }
        concerts.some(function (concert) {
          if (!concert.localDate || before.localDate !== concert.localDate
            || !sameText(before.city, concert.city) || !test(concert, before)) {
            return false;
          }
          taken[before.id] = true;
          concert.addedToCalendar = concert.addedToCalendar || !!before.addedToCalendar;
          concert.attending = concert.attending || !!before.attending;
          MusicHub.wallet.carryReward('concert:' + before.id, 'concert:' + concert.id);
          MusicHub.wallet.carryReward('part:concert:' + before.id, 'part:concert:' + concert.id);
          return true;
        });
      });
    });
  }

  function sharesShopId(concert, before) {
    return !!(concert.ticketmasterId && concert.ticketmasterId === before.ticketmasterId)
      || !!(concert.eventimId && concert.eventimId === before.eventimId);
  }

  function sharesArtist(concert, before) {
    return (before.artists || []).some(function (name) {
      return concert.artists.some(function (other) {
        return sameText(name, other);
      });
    });
  }

  /**
   * The previous concert a card stands for when its id changed: same city,
   * same day, and `test` (a shop id or an artist in common). That happens
   * when an Eventim-only card is listed by Ticketmaster later, and its id now
   * comes from Ticketmaster's venue spelling. Each previous concert is
   * claimed once at most (`taken`).
   */
  function previousStandIn(concert, previous, taken, test) {
    var found = null;
    (previous || []).some(function (before) {
      if (taken[before.id] || !concert.localDate || before.localDate !== concert.localDate
        || !sameText(before.city, concert.city) || !test(concert, before)) {
        return false;
      }
      found = before;
      return true;
    });
    if (found) {
      taken[found.id] = true;
    }
    return found;
  }

  /**
   * A run covering only some of the artists builds each concert from just
   * those it checked, so its line-up can be shorter than the one already
   * stored - and an act the stored entry knows is support can look like the
   * headliner to a retry of that act alone. The stored line-up is therefore
   * the one kept, with any name the run newly turned up appended to it.
   */
  function mergeArtists(concert, before) {
    if (!before) {
      return concert;
    }

    var artists = (before.artists || []).slice();
    concert.artists.forEach(function (name) {
      if (artists.indexOf(name) === -1) {
        artists.push(name);
      }
    });

    var support = (before.supportArtists || []).slice();
    (concert.supportArtists || []).forEach(function (name) {
      if (support.indexOf(name) === -1 && (before.artists || []).indexOf(name) === -1) {
        support.push(name);
      }
    });

    concert.artists = artists;
    concert.supportArtists = support;
    return concert;
  }

  /**
   * The same goes for the shops: a partial run that only checked an artist
   * one shop doesn't bill (a co-headline found through the venue) builds the
   * card from the other shop alone. The stored card's links from the shop
   * the fresh one lacks are kept - with Ticketmaster's, its venue and event
   * name too, as Ticketmaster's listing is the card's representative.
   */
  function mergeShops(concert, before) {
    if (!before) {
      return concert;
    }

    var kept = false;
    if (!concert.ticketUrl && before.ticketUrl) {
      concert.ticketmasterId = before.ticketmasterId || null;
      concert.ticketUrl = before.ticketUrl;
      concert.venueName = before.venueName;
      concert.eventName = before.eventName;
      kept = true;
    }
    if (!concert.eventimId && before.eventimId) {
      concert.eventimId = before.eventimId;
      concert.eventimUrl = before.eventimUrl || null;
      kept = true;
    }
    if (!concert.imageUrl && before.imageUrl) {
      concert.imageUrl = before.imageUrl;
    }
    // The stored note may have come from the shop kept here.
    if (kept && before.hasMultipleTicketOptions) {
      concert.hasMultipleTicketOptions = true;
    }
    return concert;
  }

  /**
   * Folds a cancelled run's partial results into the stored list. The artists
   * the run never got to still have their concerts in `previous`, so those are
   * kept; where both lists hold the same concert, the fresh one wins.
   */
  function mergeConcerts(partial, previous) {
    var previousById = {};
    (previous || []).forEach(function (concert) {
      previousById[concert.id] = concert;
    });

    var seen = {};
    var combined = partial.map(function (concert) {
      seen[concert.id] = true;
      return mergeShops(mergeArtists(concert, previousById[concert.id]), previousById[concert.id]);
    });
    (previous || []).forEach(function (concert) {
      if (!seen[concert.id]) {
        combined.push(concert);
      }
    });
    return combined.sort(function (a, b) {
      return sortValue(a) < sortValue(b) ? -1 : sortValue(a) > sortValue(b) ? 1 : 0;
    });
  }

  /**
   * A past concert the user went to (calendar or attending) is one the
   * Setlists page offers - same test as its pastShows().
   */
  function isAwaitingSetlist(concert) {
    return !!(concert.addedToCalendar || concert.attending)
      && !isUpcoming(concert)
      && Array.isArray(concert.artists) && concert.artists.length > 0;
  }

  /**
   * Ticketmaster only lists what's still to come, so a full fetch would drop
   * every past concert - including the ones still waiting on the Setlists
   * page. Those stay until that page is done with them (setlist added to a
   * playlist, or removed by hand).
   */
  function keepAwaitingSetlist(concerts, previous) {
    var seen = {};
    concerts.forEach(function (concert) {
      seen[concert.id] = true;
    });
    var kept = (previous || []).filter(function (concert) {
      return !seen[concert.id] && isAwaitingSetlist(concert);
    });
    return kept.length ? mergeConcerts(concerts, kept) : concerts;
  }

  /**
   * A full fetch only looks in the cities switched on in Settings, so the
   * concerts still to come in any other city (one switched off since, or a
   * city of the user's that's been removed) are kept as they are rather
   * than dropped as gone.
   */
  function keepOtherCities(concerts, previous, cities) {
    var seen = {};
    concerts.forEach(function (concert) {
      seen[concert.id] = true;
    });
    var kept = (previous || []).filter(function (concert) {
      return !seen[concert.id] && isUpcoming(concert)
        && !MusicHub.concertCities.match(concert.city, countryOf(concert), cities);
    });
    return kept.length ? mergeConcerts(concerts, kept) : concerts;
  }

  /* -------------------------------------------------------------- fetching */

  /**
   * Why a lookup failed, in the notice's words, from the proxy's answer. The
   * Eventim route marks its 429 { blocked } and 502 { unexpected }; any other
   * error status (Ticketmaster's own 429 too, and the Eventim route's
   * 429 { blocked: false } for a full queue) is just "request failed".
   */
  function failureReason(status, body) {
    if (status === 429 && body && body.blocked) {
      return 'blocked';
    }
    if (status === 504) {
      return 'no answer';
    }
    if (status === 502 && body && body.unexpected) {
      return 'unexpected answer';
    }
    return 'request failed';
  }

  /** A proxy's JSON; a failure carries the notice's `reason`. */
  function fetchJson(url, signal) {
    return fetch(url, { signal: signal }).catch(function (err) {
      // Never got through to the server at all.
      err.reason = 'no answer';
      throw err;
    }).then(function (response) {
      if (response.ok) {
        return response.json();
      }
      return response.json().catch(function () {
        return null;
      }).then(function (body) {
        var err = new Error('request failed with ' + response.status);
        err.reason = failureReason(response.status, body);
        throw err;
      });
    });
  }

  function fetchConcertsFor(artistName, country, signal) {
    return fetchJson('/api/concerts?artist=' + encodeURIComponent(artistName)
      + '&country=' + encodeURIComponent(country), signal);
  }

  function fetchEventimFor(artistName, signal) {
    return fetchJson('/api/eventim/concerts?artist=' + encodeURIComponent(artistName), signal);
  }

  /**
   * A shop's events of one country that are in the run's cities, each with
   * the city named as on that list (the shops spell some differently).
   */
  function inRunCities(events, run, country) {
    var kept = [];
    (events || []).forEach(function (event) {
      var city = MusicHub.concertCities.match(event.city, country, run.cities);
      if (city) {
        event.city = city;
        event.country = country;
        kept.push(event);
      }
    });
    return kept;
  }

  /**
   * An Eventim show as a match's event. Without a Ticketmaster id it is an
   * entry of its own; `eventimHasVariants` is the field buildConcerts reads.
   */
  function eventimEvent(show) {
    var event = {};
    Object.keys(show).forEach(function (key) {
      event[key] = show[key];
    });
    event.ticketmasterId = null;
    event.ticketUrl = null;
    event.eventimHasVariants = !!show.hasVariants;
    return event;
  }

  /** A stored concert's country - Germany for one stored before there was a choice. */
  function countryOf(concert) {
    return concert.country || MusicHub.concertCities.DEFAULT_COUNTRY;
  }

  /**
   * The artist's stored concerts still to come in one country that one shop
   * sold - what a failed lookup falls back to. Past ones are left to
   * keepAwaitingSetlist.
   */
  function storedConcertsFor(previous, name, key, country) {
    return (previous || []).filter(function (concert) {
      return !!concert[key] && isUpcoming(concert) && countryOf(concert) === country
        && Array.isArray(concert.artists) && concert.artists.indexOf(name) !== -1;
    });
  }

  /**
   * Attraction names that give a rebuilt card back its stored support
   * labels: buildConcerts reads the first name as the headliner and every
   * other billed one as support. So one leading name - the first artist who
   * isn't support, or the event's name when all of them are - and then the
   * support acts. Any other artist stays unbilled (no label), as before; the
   * match's artistName still puts them on the card.
   */
  function billing(concert) {
    var support = concert.supportArtists || [];
    var lead = concert.artists.filter(function (name) {
      return support.indexOf(name) === -1;
    })[0];
    return [lead || concert.eventName || ''].concat(support);
  }

  /**
   * A failed Ticketmaster lookup: the artist's stored Ticketmaster concerts
   * turned back into the events the proxy would have returned. A card saved
   * before cards kept their Ticketmaster id stands in with its own id.
   */
  function ticketmasterFallback(previous, name, country) {
    country = country || MusicHub.concertCities.DEFAULT_COUNTRY;
    return storedConcertsFor(previous, name, 'ticketUrl', country).map(function (concert) {
      return {
        ticketmasterId: concert.ticketmasterId || 'stored:' + concert.id,
        eventName: concert.eventName,
        imageUrl: concert.imageUrl || null,
        localDate: concert.localDate,
        localTime: concert.localTime || null,
        dateTime: concert.dateTime || null,
        venueName: concert.venueName,
        city: concert.city,
        country: country,
        ticketUrl: concert.ticketUrl,
        attractionNames: billing(concert),
        hasMultipleTicketOptions: !!concert.hasMultipleTicketOptions,
      };
    });
  }

  /**
   * A failed (or paused) Eventim lookup: the artist's stored Eventim concerts
   * turned back into the shows the route would have returned.
   */
  function eventimFallback(previous, name, country) {
    country = country || MusicHub.concertCities.DEFAULT_COUNTRY;
    return storedConcertsFor(previous, name, 'eventimId', country).map(function (concert) {
      return eventimEvent({
        eventimId: concert.eventimId,
        eventimUrl: concert.eventimUrl || null,
        eventName: concert.eventName,
        localDate: concert.localDate,
        localTime: concert.localTime || null,
        dateTime: concert.dateTime || null,
        venueName: concert.venueName,
        city: concert.city,
        country: country,
        imageUrl: null,
        attractionNames: billing(concert),
        hasVariants: !!concert.hasMultipleTicketOptions,
      });
    });
  }

  function cancelFetch() {
    if (!activeRun) {
      return;
    }
    activeRun.cancelled = true;
    activeRun.controller.abort();
  }

  /**
   * The failed notice's entry for one lookup. It names the country only
   * when the run looked in more than one (and never for Eventim, which is
   * Germany only).
   */
  function failure(name, source, run, country, reason, stored) {
    return {
      name: name,
      source: source,
      country: country && run.countries.length > 1 ? MusicHub.concertCities.countryName(country) : null,
      reason: reason,
      usedFallback: stored.length > 0,
    };
  }

  /**
   * One artist's Ticketmaster lookup in one country. If it fails, the
   * artist's stored Ticketmaster dates there stand in for it.
   */
  function checkTicketmaster(name, country, run, matches, failed, previous) {
    return fetchConcertsFor(name, country, run.controller.signal).then(function (data) {
      addTicketmasterEvents(matches, name, inRunCities(data.events, run, country));
    }).catch(function (err) {
      if (run.cancelled) {
        return;
      }
      console.warn('Ticketmaster lookup failed for ' + name + ' in ' + country, err);
      var stored = ticketmasterFallback(previous, name, country);
      addTicketmasterEvents(matches, name, stored);
      failed.push(failure(name, 'ticketmaster', run, country, err.reason || 'request failed', stored));
    });
  }

  /**
   * One artist's Eventim lookup (eventim.de, so Germany only), merged into
   * the run's matches. If it fails, the artist's stored Eventim dates stand
   * in for it, and a third "blocked" in a row pauses Eventim for the rest of
   * the run.
   */
  function checkEventim(name, run, matches, failed, previous) {
    return fetchEventimFor(name, run.controller.signal).then(function (data) {
      run.eventimBlocked = 0;
      addEventimShows(matches, name, inRunCities((data.shows || []).map(eventimEvent), run, EVENTIM_COUNTRY));
    }).catch(function (err) {
      if (run.cancelled) {
        return;
      }
      console.warn('Eventim lookup failed for ' + name, err);
      var reason = err.reason || 'request failed';
      run.eventimBlocked = reason === 'blocked' ? run.eventimBlocked + 1 : 0;
      if (run.eventimBlocked >= EVENTIM_BLOCKED_LIMIT) {
        run.eventimPaused = { after: name, remaining: 0 };
      }
      var stored = eventimFallback(previous, name, EVENTIM_COUNTRY);
      addEventimShows(matches, name, stored);
      failed.push(failure(name, 'eventim', run, null, reason, stored));
    });
  }

  /**
   * Walks a list of artist names one at a time: Ticketmaster first, once for
   * each of the run's countries, with a small delay after each so its rate
   * limit is never hit, then - when a city in Germany is switched on -
   * Eventim, whose shows are merged into what Ticketmaster found before the
   * next artist. The cities abroad are looked up on Ticketmaster only. A
   * failed lookup on either shop is collected rather than fatal and never
   * skips the other one; `previous` (the stored list) is what it falls back
   * to. Progress only moves once the artist is done - the lookups take
   * very different times, and a part step would make the time estimate
   * jump.
   */
  function checkArtists(names, run, matches, failed, previous) {
    var chain = Promise.resolve();
    var countries = run.countries;
    var withEventim = countries.indexOf(EVENTIM_COUNTRY) !== -1;
    run.eventimBlocked = 0;
    run.eventimPaused = null;

    names.forEach(function (name, index) {
      var position = ' (' + (index + 1) + '/' + names.length + ')';
      var progress = (index / names.length) * 100;
      var label = '';

      countries.forEach(function (country) {
        // The country only says something when there is more than one.
        var where = countries.length > 1 ? ' ' + MusicHub.concertCities.countryName(country) : '';
        chain = chain.then(function () {
          if (run.cancelled) {
            return null;
          }
          label = 'Checking Ticketmaster' + where + ' for ' + name + position;
          setStatus(label, progress);
          return checkTicketmaster(name, country, run, matches, failed, previous).then(function () {
            if (run.cancelled) {
              return null;
            }
            return delay(REQUEST_DELAY_MS);
          });
        });
      });

      if (withEventim) {
        chain = chain.then(function () {
          if (run.cancelled) {
            return null;
          }
          // Paused: Eventim isn't asked again this run, the stored dates
          // stand in, and the notice counts the artist instead of naming it.
          if (run.eventimPaused) {
            addEventimShows(matches, name, eventimFallback(previous, name, EVENTIM_COUNTRY));
            run.eventimPaused.remaining += 1;
            return null;
          }
          label = 'Checking Eventim for ' + name + position;
          setStatus(label, progress);
          return checkEventim(name, run, matches, failed, previous);
        });
      }

      chain = chain.then(function () {
        if (run.cancelled) {
          return;
        }
        setStatus(label, ((index + 1) / names.length) * 100);
      });
    });

    return chain;
  }

  /**
   * Stores what a run turned up and reports it. `replace` is for a run that
   * covered every followed artist: its result is the whole truth, so concerts
   * that have disappeared from both shops (Ticketmaster and Eventim) drop
   * out (all but the past ones still waiting on the Setlists page). A
   * partial run - one that was cancelled, or a retry of a few artists - is
   * merged into the stored list instead, and leaves "Last fetched" alone.
   *
   * The concerts a fetch added replace the ones marked "New" - except for a
   * cancelled fetch that found nothing, which leaves them, and a retry,
   * whose finds belong to the fetch it completes and join them.
   */
  function storeRunResult(previous, matches, failed, run, replace) {
    var concerts = buildConcerts(matches);
    var newIds = applyPreviousState(concerts, previous, replace && !run.cancelled);

    var lastFound = state.lastFound;
    if (!replace) {
      lastFound = lastFound.concat(newIds);
    } else if (newIds.length || !run.cancelled) {
      lastFound = newIds;
    }

    if (replace && !run.cancelled) {
      state = {
        lastFetchedAt: new Date().toISOString(),
        concerts: keepOtherCities(keepAwaitingSetlist(concerts, previous), previous, run.cities),
      };
    } else {
      state = { lastFetchedAt: state.lastFetchedAt, concerts: mergeConcerts(concerts, previous) };
    }
    // Only ids still in the list - a full fetch drops vanished concerts.
    state.lastFound = lastFound.filter(function (id) {
      return state.concerts.some(function (concert) {
        return concert.id === id;
      });
    });

    saveState();
    render();
    showFailedArtists(failed, run.eventimPaused);
    showToast(fetchSummaryMessage(concerts, newIds, run.cancelled));
  }

  /** Shared setup for both kinds of run: nothing else may be in flight. */
  function startRun() {
    // Re-read storage first: it may have been cleared or replaced from outside
    // this page (browser devtools, another tab, the navbar's Import) since the
    // page loaded, and comparing against a stale in-memory copy would hide
    // concerts that are genuinely new.
    state = loadState();
    // The cities (and so the countries) as Settings has them now; a change
    // there during the run counts from the next one.
    activeRun = {
      cancelled: false,
      controller: new AbortController(),
      cities: MusicHub.concertCities.enabled(),
      countries: MusicHub.concertCities.enabledCountries(),
    };

    els.fetchButton.disabled = true;
    setRefreshBusy(els.fetchButton, true, 'Fetching concert dates…');
    els.failedNotice.hidden = true;
    hideToast();
    updateClearButton();

    return activeRun;
  }

  /** The round refresh button: its icon turning while busy, its name saying so. */
  function setRefreshBusy(button, isBusy, label) {
    button.setAttribute('aria-busy', String(isBusy));
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function endRun(run) {
    setStatus('');
    els.fetchButton.disabled = false;
    setRefreshBusy(els.fetchButton, false, 'Fetch concert dates');
    if (activeRun === run) {
      activeRun = null;
    }
    updateClearButton();
  }

  function runFetch() {
    // Fetched by the navbar's refresh button only - never from here.
    var followed = MusicHub.followedArtists.list();
    if (!followed) {
      showToast(MusicHub.followedArtists.MISSING_MESSAGE);
      return Promise.resolve();
    }
    if (!MusicHub.concertCities.enabled().length) {
      showToast(NO_CITIES_MESSAGE);
      return Promise.resolve();
    }

    var run = startRun();
    var previous = state.concerts;
    var failed = [];
    var matches = [];

    return Promise.resolve(followed).then(function (artists) {
      if (run.cancelled) {
        return null;
      }
      if (!artists.length) {
        showToast("You don't follow any artists on Spotify yet.");
        els.list.textContent = '';
        return null;
      }

      var names = artists.map(function (artist) {
        return artist.name;
      });
      return checkArtists(names, run, matches, failed, previous).then(function () {
        return names;
      });
    }).then(function (names) {
      // No artists at all - nothing was ever fetched, so there is nothing to
      // keep or report.
      if (!names) {
        return;
      }
      storeRunResult(previous, matches, failed, run, true);
    }).catch(function (err) {
      if (!run.cancelled) {
        showToast('Something went wrong: ' + err.message, true);
      }
    }).then(function () {
      endRun(run);
    });
  }

  /**
   * Second go at the artists whose lookup failed, from the notice. Only those
   * are checked, so the result is merged into the stored list rather than
   * replacing it - on both shops, whichever one failed: the fresh entry wins
   * that merge, so a one-shop retry would lose the other shop's dates.
   */
  function retryFailedArtists() {
    if (activeRun || !lastFailed.length) {
      return Promise.resolve();
    }
    if (!MusicHub.concertCities.enabled().length) {
      showToast(NO_CITIES_MESSAGE);
      return Promise.resolve();
    }

    var names = failedNames(lastFailed);
    var run = startRun();
    var previous = state.concerts;
    var failed = [];
    var matches = [];

    return checkArtists(names, run, matches, failed, previous).then(function () {
      storeRunResult(previous, matches, failed, run, false);
    }).catch(function (err) {
      if (!run.cancelled) {
        showToast('Something went wrong: ' + err.message, true);
      }
    }).then(function () {
      endRun(run);
    });
  }

  /**
   * Whether this is a phone or tablet, where the shops have their apps. An
   * iPad asks for desktop pages, so it passes for a Mac - one with a touch
   * screen.
   */
  function isPhoneOrTablet() {
    var agent = navigator.userAgent;
    return /Android|iPhone|iPad|iPod/i.test(agent)
      || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  }

  /* ------------------------------------------------------------------ init */

  MusicHub.sync.ready(function () {
    els.fetchButton = document.getElementById('fetch-concerts');
    if (!els.fetchButton) {
      return;
    }
    els.status = document.getElementById('fetch-status');
    els.statusText = document.getElementById('fetch-status-text');
    els.progress = document.getElementById('fetch-progress');
    els.message = document.getElementById('concerts-message');
    els.list = document.getElementById('concerts-list');
    els.lastFetched = document.getElementById('last-fetched');
    els.clearButton = document.getElementById('clear-concerts');
    els.controls = document.getElementById('concert-controls');
    els.filters = document.getElementById('concert-filters');
    els.search = document.getElementById('concert-search');
    els.searchClear = document.getElementById('concert-search-clear');
    els.summary = document.getElementById('concerts-summary');
    els.countdown = document.getElementById('next-attending');
    eta = MusicHub.progressEta.create(document.getElementById('fetch-eta'));
    els.toast = document.getElementById('fetch-toast');
    els.failedNotice = document.getElementById('failed-notice');
    els.failedText = document.getElementById('failed-text');
    els.failedRetry = document.getElementById('failed-retry');

    els.fetchButton.addEventListener('click', runFetch);
    document.getElementById('fetch-cancel').addEventListener('click', cancelFetch);
    els.clearButton.addEventListener('click', clearStoredData);
    document.getElementById('ticketmaster-tickets').href = MusicHub.concertCities.ticketmasterTickets();
    // Eventim's app takes none of its /dashboard/ pages (its app-link files
    // exclude them), so a phone opens the start page instead - the app, with
    // the tickets a tab away.
    if (isPhoneOrTablet()) {
      document.getElementById('eventim-tickets').href = EVENTIM_APP_URL;
    }

    els.filters.addEventListener('click', function (event) {
      var button = event.target.closest('.filter-button');
      if (!button || button.disabled) {
        return;
      }
      activeFilter = button.getAttribute('data-filter');
      render();
    });
    els.search.addEventListener('input', function () {
      setSearch(els.search.value);
      render();
    });
    els.search.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !searchQuery) {
        return;
      }
      setSearch('');
      render();
    });
    els.searchClear.addEventListener('click', function () {
      setSearch('');
      render();
      els.search.focus();
    });
    document.getElementById('failed-dismiss').addEventListener('click', function () {
      els.failedNotice.hidden = true;
      lastFailed = [];
    });
    els.failedRetry.addEventListener('click', retryFailedArtists);

    state = loadState();
    render();
  });

  // Exposed for tests.
  MusicHub.concertDateFetcher = {
    cancelFetch: cancelFetch,
    retryFailedArtists: retryFailedArtists,
    findNextAttending: findNextAttending,
    formatCountdown: formatCountdown,
    summarize: summarize,
    fetchSummaryMessage: fetchSummaryMessage,
    mergeConcerts: mergeConcerts,
    keepAwaitingSetlist: keepAwaitingSetlist,
    applyPreviousState: applyPreviousState,
    filterConcerts: filterConcerts,
    searchConcerts: searchConcerts,
    clearStoredData: clearStoredData,
    pickRepresentative: pickRepresentative,
    buildConcerts: buildConcerts,
    eventimEvent: eventimEvent,
    addEventimShows: addEventimShows,
    addTicketmasterEvents: addTicketmasterEvents,
    ticketmasterFallback: ticketmasterFallback,
    eventimFallback: eventimFallback,
    failureReason: failureReason,
    failedNoticeLines: failedNoticeLines,
    buildCalendarEvent: buildCalendarEvent,
    concertId: concertId,
    isUpcoming: isUpcoming,
  };
})(window.MusicHub);
