# Music Hub – Claude Code Guide

## Project summary

Node.js/Express web app with Spotify integration at its core, plus Ticketmaster and
Eventim (concert search in the user's cities, set in Settings - Eventim only for
the ones in Germany, and it needs no key), Google Calendar and Google Drive (event/media embeds, the
Gallery's Concerts folder, and the sync of the app data between browsers), Last.fm
(artist similarity data), setlist.fm (setlist search) and Discogs (collection /
new releases). The frontend is plain HTML/CSS/JS — multi-page, EJS-templated,
no frontend framework. Dockerized, deployed on Render.com (Free Plan — **no
database**, and the service sleeps/restarts, so no server-side state survives).

**Module system:** ES Modules (`"type": "module"`, `import`/`export`).

## Rules

- Never commit `.env` or any secret value — only `.env.example` with placeholders.
- No API key or secret (Spotify client secret, Ticketmaster, Google, setlist.fm,
  Last.fm, Discogs, `SESSION_SECRET`) is ever sent to or used in client-side
  code. Each one is read from `process.env` on the server only, inside the
  backend proxy endpoint that needs it.
- All persisted state (login tokens, page content/caches) lives in the browser
  (`localStorage`) — there is no database and no server-side session store.
  With Google Drive sync on, `public/js/sync.js` mirrors the app data into the
  app's hidden Drive folder (one file per key); localStorage stays the working
  copy. Go through `public/js/storage.js` (`write` / `remove`, never
  `localStorage` directly — that's how sync.js sees a change), and add any new
  app-data key to its `APP_DATA_KEYS` list so Export/Import and the sync keep
  working. Device-only state (logins, `syncState`) stays out of that list.
- The Drive sync never runs in local development: `npm run dev` (what
  `make up` runs) sets `NODE_ENV=development`, and the pages then report sync
  as unavailable. Don't work around that to test against the real Drive —
  test sync logic with a fake Drive instead.
- User settings (the Settings page, `/settings`, behind the navbar's gear icon)
  all live under the one `settings` key — read and write them with
  `MusicHub.storage.getSetting` / `setSetting`, never a key of their own, so
  every setting travels with Export/Import.
- All colors come from the CSS custom properties in `public/css/variables.css` —
  never hard-code hex values elsewhere.
- Every page must work on mobile too (responsive grids, tabs collapsing into the
  hamburger menu, comfortable touch targets).
- Use the Makefile targets (`make install`, `make up`, `make down`, `make list`, …)
  for Docker/dependency workflows rather than raw `docker`/`npm` commands.
- When adding or changing a feature, check it in the browser with the Claude
  in Chrome extension when it's available. Open the app at
  `http://127.0.0.1:8080/`, not `localhost`: the logins live in
  `localStorage`, which is per origin, so only `127.0.0.1` has the Spotify
  login and the features behind it.
- Keep `README.md` up to date: when a change adds or changes a user-visible
  feature, a third-party service, a setup step, an env variable or a make
  target, update the README in the same change. Small polish (styling,
  animations, bug fixes) doesn't need a README entry.
- Every vinyl pattern or finish `public/js/vinyl.js` can draw also gets a family
  in `public/js/vinyl-catalog.js` (name, weight, format texts), so the Store's
  Mystery Vinyl can unbox it too. Check the new formats with
  `MusicHub.vinyl.describe()` to confirm they parse to the new pattern. One
  drawn from the cover art (like picture discs) gets `needsCover: true`, so
  it's only picked for an album that has a cover. The exception: the Wheel of
  Fortune exclusives (forty, each its own pattern in `vinyl.js`) live in the
  `wheelOnly` family, which the Mystery Vinyl never picks - only
  `pickExclusive()` (the wheel) hands them out.

## Layout

```
server.js            Express app (static files, EJS views, routers)
config/navigation.js Navbar tabs + page routes (single source of truth)
lib/oauth.js         Signed-state helpers + the token callback page (both flows)
lib/cities.js        The countries the Ticketmaster search covers (Eventim:
                     Germany only) + the default cities' spellings for setlist.fm
lib/eventim.js       Eventim search request + normalizing/variant collapsing (no network code)
routes/auth.js       Spotify: /login, /callback, POST /api/spotify/refresh
routes/google.js     Google: /auth/google(/callback), POST /api/google/refresh
                     (scopes: calendar.events, drive.appdata,
                     drive.metadata.readonly)
routes/api.js        Third-party proxies; GET /api/concerts (Ticketmaster),
                     per artist and `country`,
                     GET /api/eventim/concerts (Eventim, Germany only, no
                     key, 2 s pacing),
                     GET /api/similar-artists (Last.fm),
                     GET /api/discogs/releases + /random-collection-item
routes/pages.js      Page routes; / redirects to /concert-date-fetcher
views/               EJS pages + partials/ (head, navbar, daily-wheel, unbox,
                     rating-dialog, owned-field)
public/css/          variables.css (palette) + style.css
public/js/           notice.js, storage.js, google.js, sync.js, navbar.js, auth.js,
                     followed-artists.js, wallet.js (every page; notice.js =
                     every message's fade-out, loaded first; storage.js =
                     all localStorage access + the "couldn't save" notice;
                     google.js = Google login, Calendar, the Drive app
                     folder and reading the Gallery's Drive folder; sync.js = the Google Drive sync, loaded right
                     after storage.js and google.js, before anything that
                     writes; followed-artists.js = the navbar
                     refresh button, the only place the followed Spotify
                     artists are fetched - pages read the stored list via
                     MusicHub.followedArtists.list(); wallet.js = coins,
                     Store items, coin animation),
                     spotify.js (shared Spotify API helpers),
                     playlists.js (the stored editable Spotify playlists;
                     fetched only by Settings' refresh button - pages read
                     MusicHub.playlists.list()),
                     playlist-picker.js (shared playlist dropdown +
                     multi-select checklist), song-playlists.js (which
                     playlists each song went on from the Collection's
                     record player - the + / heart; Liked Songs included;
                     in memory only, forgotten on "Back to collection";
                     and the rotation playlists, which drop their oldest
                     songs past the limit set in Settings),
                     vinyl.js (Discogs format -> CSS-drawn record; also
                     the Pressing page's custom records from a recipe of
                     part ids - renderCustom / backdropCustom, renderPart
                     for one part, renderAny / backdropAny for any stored
                     record),
                     vinyl-catalog.js (the Store's mystery vinyls + the
                     wheel exclusives), vinyl-parts.js (the Pressing
                     parts catalog: 700 bases/patterns/effects + 3,000
                     shards, their ids and names, roll(); every page,
                     after vinyl-catalog.js; and earning them: grant()
                     with its `part:` keys in store.rewarded, the item
                     flight to the navbar's Pressing tab and its badge,
                     the one-off backfill for albums already rated - the
                     items live in the `store` key's `pressing`, through
                     wallet.js's loadPressing / updatePressing; and
                     flyRecord(), a custom record leaving the Collection
                     flying home to the Pressing tab),
                     sfx.js (synthesised sounds; item() = the item sound,
                     pressing = the Pressing page's mold, trade-up and
                     record press),
                     pressing.js (the Pressing page: the mold, its
                     draft in store.pressing.draft, the parts shelf with
                     its New labels, trading up, the press and Your
                     pressings in store.pressing.pressings - renaming,
                     loading one into the mold to add parts, kept in
                     memory only until pressed again - and pressing one
                     onto an album: it moves into store.vinyls as a
                     custom record, `custom: true`; the Collection
                     draws those from their recipe, and removing one
                     there sends it back via wallet.removeVinyl),
                     rating-dialog.js (the Edit rating modal: Albums'
                     history pen + the Collection's rating pill; only
                     Albums also asks owned on vinyl / CD - the entry's
                     `owned`; its readOwned / setOwned serve the same
                     checkboxes, partials/owned-field.ejs, in Albums'
                     two "add to history" modals),
                     tear.js (a cover or card torn in two, with its
                     ripping sound: Albums + Collection),
                     unbox.js (album picker + Mystery Vinyl unboxing, every
                     page), daily-wheel.js (the navbar's Wheel of Fortune, every
                     page; its state lives in the `store` key's `wheel`),
                     turntable.js (the record player: Suggester + Collection),
                     concert-cities.js (the Concerts page's cities from
                     Settings - defaults, the user's own, their countries -
                     and matching the shops' city spellings to them),
                     date-picker.js (the purple calendar date field:
                     Setlists' search),
                     <page-name>.js per page
```

Each third-party API gets a proxy route here, called sequentially from the
frontend with a small fixed delay (~220ms for Ticketmaster/Last.fm) to stay
under the provider's rate limit (Eventim has no key; its route spaces requests
2 s apart itself and the page calls it once per artist); a single failed lookup is collected into a
"failed artists" notice rather than aborting the run.

## Auth

Spotify login is the Authorization Code Flow with PKCE, **stateless**: the PKCE
verifier and the return path are HMAC-signed with `SESSION_SECRET` into the
OAuth `state` param, so nothing is stored server-side. `/callback` exchanges the
code server-side and hands the tokens to an inline script that writes them to
`localStorage` under `spotifyAuth`. `public/js/auth.js` handles expiry checks
and silent refresh (via `POST /api/spotify/refresh`) and gates page content:
elements marked `data-auth-required` render only when logged in, while
`data-auth-missing` shows "Please log in to Spotify first". The gating itself
is pure CSS, driven by `.is-logged-in` / `.is-logged-out` on `<html>` — set by
an inline script in `views/partials/head.ejs` before the first paint, so
neither state ever flashes. Mark new elements with those attributes rather
than toggling them from page scripts.

Google login (Settings, or "Add to calendar") uses the same stateless flow and
stores its tokens under `googleAuth`, including the granted `scope` — the
consent screen lets the user untick a permission, so check
`MusicHub.google.hasDriveAccess()` / `hasFolderAccess()` rather than assuming
it. Only the app's own hidden folder is ever written to; the rest of the
user's Drive is only read (`drive.metadata.readonly`: names and types).

The Gallery (`concert-history.js`) also fills itself from a Drive folder
(Settings' Gallery folder, else "Concerts" at the top of My Drive): artist
folders, concert folders, media. What came from there carries its Drive id and
follows Drive; deleting it in the Gallery only hides it (`hiddenDrive...`), and
nothing hand-made is ever removed by it. Its merge is `mergeDriveTree`.

## Google Drive sync

`public/js/sync.js`. On by default: it turns on by itself once the browser is
logged in to Google with Drive access, and only Settings' "Turn off" keeps it
off. Where Drive and the browser both hold data on the first turn-on, the user
picks whose wins. After that, per key, the newer change wins (`changedAt` in
each Drive file's `appProperties`). Every page load fetches what's newer
*before* the page starts: `views/partials/head.ejs` hides the page
("Syncing with Google Drive...") and the page scripts wait - so every page
script starts with `MusicHub.sync.ready(fn)`, never `DOMContentLoaded` (one
that starts straight away, like `store.js` / `daily-wheel.js`, does so only
when `!MusicHub.sync.holding()`). Anything downloaded reloads the still-hidden
page; Drive slower than 8 s lets it start with what it has. Every change
uploads ~1.5 s later (a page change cuts that off,
so it stays marked and the next page load finishes it). Deleting one page's
data leaves a `deleted` file on Drive; "Clear all data" deletes every Drive file
and leaves only `cleared.json` (the time of the clear), so the other browsers
clear theirs too.

## Full spec

`docs/PLAN.md` holds the complete page-by-page specification, design palette and
the implementation steps. Implement those steps **one at a time**, stopping for
the user to test after each one.
