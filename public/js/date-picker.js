/*
 * A date field that opens a calendar of its own, in the app's purple:
 * the browser's <input type="date"> can't be styled past its text, and
 * its calendar looks different in every browser.
 *
 * MusicHub.datePicker.create(root, options) wires up the markup in
 * views/setlist-fetcher.ejs (.date-picker); the value is a yyyy-MM-dd
 * string, or '' for none. Options:
 *   max()      the last date that can be picked (yyyy-MM-dd), asked each
 *              time the calendar opens; later days are greyed out.
 *   onChange   called with the new value whenever it changes.
 * Returns { value(), set(isoDate), clear(), close() }.
 */
window.MusicHub = window.MusicHub || {};

(function (MusicHub) {
  'use strict';

  var MIN_YEAR = 1950;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  // The week starts on Monday.
  var WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  function pad(number) {
    return (number < 10 ? '0' : '') + number;
  }

  /** Dates are handled as UTC midnights, so no time zone shifts a day. */
  function toIso(date) {
    return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
  }

  function fromIso(iso) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  }

  function addDays(iso, days) {
    var date = fromIso(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return toIso(date);
  }

  /** The same day `months` later, or that month's last day if it's shorter. */
  function addMonths(iso, months) {
    var date = fromIso(iso);
    var day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    var lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
    return toIso(date);
  }

  /** "2024-06-12" -> "12 Jun 2024". */
  function formatDate(iso) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
    }).format(fromIso(iso));
  }

  function formatLong(iso) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    }).format(fromIso(iso));
  }

  function create(root, options) {
    options = options || {};
    var toggle = root.querySelector('.date-picker__toggle');
    var label = root.querySelector('.date-picker__value');
    var clearButton = root.querySelector('.date-picker__clear');
    var popover = root.querySelector('.date-picker__popover');
    var placeholder = label.textContent;

    var value = '';
    var max = '';
    // The month on show (its first day) and the day that has keyboard focus.
    var shownMonth = '';
    var focusDay = '';

    popover.innerHTML = ''
      + '<div class="date-picker__header">'
      + '  <button type="button" class="date-picker__nav" data-step="-1" aria-label="Previous month">'
      + '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>'
      + '  </button>'
      + '  <select class="date-picker__select" data-part="month" aria-label="Month"></select>'
      + '  <select class="date-picker__select" data-part="year" aria-label="Year"></select>'
      + '  <button type="button" class="date-picker__nav" data-step="1" aria-label="Next month">'
      + '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>'
      + '  </button>'
      + '</div>'
      + '<div class="date-picker__weekdays" aria-hidden="true"></div>'
      + '<div class="date-picker__grid" role="grid"></div>'
      + '<div class="date-picker__footer">'
      + '  <button type="button" class="button button--ghost date-picker__today">Today</button>'
      + '</div>';

    var monthSelect = popover.querySelector('[data-part="month"]');
    var yearSelect = popover.querySelector('[data-part="year"]');
    var prevButton = popover.querySelector('[data-step="-1"]');
    var nextButton = popover.querySelector('[data-step="1"]');
    var grid = popover.querySelector('.date-picker__grid');
    var todayButton = popover.querySelector('.date-picker__today');

    WEEKDAYS.forEach(function (name) {
      var cell = document.createElement('span');
      cell.textContent = name;
      popover.querySelector('.date-picker__weekdays').appendChild(cell);
    });
    MONTHS.forEach(function (name, index) {
      monthSelect.appendChild(new Option(name, String(index)));
    });

    function isOpen() {
      return !popover.hidden;
    }

    function clampToMax(iso) {
      return max && iso > max ? max : iso;
    }

    function fillYears() {
      var lastYear = +max.slice(0, 4);
      yearSelect.textContent = '';
      for (var year = lastYear; year >= MIN_YEAR; year--) {
        yearSelect.appendChild(new Option(String(year), String(year)));
      }
    }

    function render() {
      var first = fromIso(shownMonth);
      var year = first.getUTCFullYear();
      var month = first.getUTCMonth();
      monthSelect.value = String(month);
      yearSelect.value = String(year);
      // Months after `max` can't be picked from the list either.
      Array.prototype.forEach.call(monthSelect.options, function (option) {
        option.disabled = (year + '-' + pad(+option.value + 1)) > max.slice(0, 7);
      });
      prevButton.disabled = year <= MIN_YEAR && month === 0;
      nextButton.disabled = shownMonth.slice(0, 7) >= max.slice(0, 7);

      grid.textContent = '';
      var leading = (first.getUTCDay() + 6) % 7;
      var daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      var row = null;
      for (var cell = 0; cell < leading + daysInMonth; cell++) {
        if (cell % 7 === 0) {
          row = document.createElement('div');
          row.className = 'date-picker__row';
          row.setAttribute('role', 'row');
          grid.appendChild(row);
        }
        var day = cell - leading + 1;
        if (day < 1) {
          var blank = document.createElement('span');
          blank.className = 'date-picker__blank';
          blank.setAttribute('role', 'gridcell');
          row.appendChild(blank);
          continue;
        }
        var iso = year + '-' + pad(month + 1) + '-' + pad(day);
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'date-picker__day';
        button.textContent = String(day);
        button.setAttribute('role', 'gridcell');
        button.setAttribute('data-date', iso);
        button.setAttribute('aria-label', formatLong(iso));
        button.tabIndex = iso === focusDay ? 0 : -1;
        if (iso === value) {
          button.classList.add('date-picker__day--selected');
          button.setAttribute('aria-selected', 'true');
        }
        if (iso === max) {
          button.classList.add('date-picker__day--today');
          button.setAttribute('aria-current', 'date');
        }
        if (iso > max) {
          button.disabled = true;
        }
        row.appendChild(button);
      }
    }

    function showMonth(iso, focus) {
      focusDay = clampToMax(iso);
      shownMonth = focusDay.slice(0, 8) + '01';
      render();
      if (focus) {
        var target = grid.querySelector('[data-date="' + focusDay + '"]');
        if (target) {
          target.focus();
        }
      }
    }

    function open() {
      max = options.max ? options.max() : toIso(new Date());
      fillYears();
      showMonth(value || max, false);
      popover.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      root.classList.add('date-picker--open');
      var target = grid.querySelector('[data-date="' + focusDay + '"]');
      if (target) {
        target.focus();
      }
    }

    function close(returnFocus) {
      if (!isOpen()) {
        return;
      }
      popover.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      root.classList.remove('date-picker--open');
      if (returnFocus) {
        toggle.focus();
      }
    }

    function set(iso, silent) {
      iso = fromIso(iso) ? iso : '';
      var changed = iso !== value;
      value = iso;
      label.textContent = value ? formatDate(value) : placeholder;
      label.classList.toggle('date-picker__value--empty', !value);
      clearButton.hidden = !value;
      if (changed && !silent && options.onChange) {
        options.onChange(value);
      }
    }

    function pick(iso) {
      set(iso);
      close(true);
    }

    toggle.addEventListener('click', function () {
      if (isOpen()) {
        close(false);
      } else {
        open();
      }
    });

    clearButton.addEventListener('click', function () {
      set('');
      close(false);
      toggle.focus();
    });

    prevButton.addEventListener('click', function () {
      showMonth(addMonths(focusDay, -1), false);
    });
    nextButton.addEventListener('click', function () {
      showMonth(addMonths(focusDay, 1), false);
    });
    monthSelect.addEventListener('change', function () {
      showMonth(addMonths(focusDay, +monthSelect.value - fromIso(focusDay).getUTCMonth()), false);
    });
    yearSelect.addEventListener('change', function () {
      showMonth(addMonths(focusDay, (+yearSelect.value - +focusDay.slice(0, 4)) * 12), false);
    });
    todayButton.addEventListener('click', function () {
      pick(max);
    });

    grid.addEventListener('click', function (event) {
      var button = event.target.closest('.date-picker__day');
      if (button && !button.disabled) {
        pick(button.getAttribute('data-date'));
      }
    });

    // Arrow keys move a day / a week, Page Up/Down a month (with Shift a
    // year), Home/End to the week's start/end.
    grid.addEventListener('keydown', function (event) {
      var day = event.target.getAttribute && event.target.getAttribute('data-date');
      if (!day) {
        return;
      }
      var weekday = (fromIso(day).getUTCDay() + 6) % 7;
      var steps = {
        ArrowLeft: function () { return addDays(day, -1); },
        ArrowRight: function () { return addDays(day, 1); },
        ArrowUp: function () { return addDays(day, -7); },
        ArrowDown: function () { return addDays(day, 7); },
        PageUp: function () { return addMonths(day, event.shiftKey ? -12 : -1); },
        PageDown: function () { return addMonths(day, event.shiftKey ? 12 : 1); },
        Home: function () { return addDays(day, -weekday); },
        End: function () { return addDays(day, 6 - weekday); },
      };
      if (!steps[event.key]) {
        return;
      }
      event.preventDefault();
      var target = steps[event.key]();
      if (+target.slice(0, 4) >= MIN_YEAR) {
        showMonth(target, true);
      }
    });

    popover.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    });

    // A click or tap anywhere else closes it; so does moving focus away.
    document.addEventListener('pointerdown', function (event) {
      if (isOpen() && !root.contains(event.target)) {
        close(false);
      }
    });
    root.addEventListener('focusout', function (event) {
      if (isOpen() && event.relatedTarget && !root.contains(event.relatedTarget)) {
        close(false);
      }
    });

    set('', true);

    return {
      value: function () { return value; },
      set: function (iso) { set(iso || ''); },
      clear: function () { set(''); },
      close: function () { close(false); },
    };
  }

  MusicHub.datePicker = { create: create };
})(window.MusicHub);
