# Music Hub – Project Plan

2026-09-19 · @Someone

## Overview

Music Hub is a Node.js web app with Spotify integration (OAuth via Client ID/Secret). It is deployed on Render.com (Free Plan) — meaning **no database is available**, and the server process can idle or restart due to inactivity, which wipes any in-memory state. Login status and page content therefore need to be persisted client-side (in the browser).

The individual pages of the app will be added step by step below.

## Tech Stack & Infrastructure

**Backend:** Node.js (latest LTS/current version), running in a Docker container. **Frontend:** Plain HTML/CSS/JavaScript (no framework), served by the Node server. **Hosting:** Render.com, Free Plan. **Deployment:** the production deployment on Render uses the same Docker setup as local development (Render Web Service running the project's Docker image).

### Docker

- `Dockerfile` based on the latest official `node` image.
- `docker-compose.yml`, so `make up` / `make down` can start/stop the container.
- Pin an explicit Node.js version in the `Dockerfile` (e.g. `node:26.12.1-alpine`, updated deliberately) rather than the floating `latest` tag, so builds stay reproducible.

### Makefile Targets

| Target | Purpose |
| --- | --- |
| `make build-dev` | Build the Docker image |
| `make npm-install` | Install npm dependencies |
| `make install` | Runs `make npm-install` and `make build-dev` |
| `make up` | Start the container |
| `make down` | Stop the container |
| `make cleanup` | Remove all of the project's containers, images and volumes |
| `make list` | List all available make targets |
| `make generate-secret` | Print a random value (`openssl rand -hex 32`) to use as `SESSION_SECRET` |

`make list` can, for example, be generated automatically by parsing `##` comments next to each target (a standard pattern for self-documenting Makefiles).

## Environment Variables & Secrets

- `.env` holds the real values, is listed in `.gitignore`, and is **never** committed.
- `.env.example` holds the same keys with placeholders and is committed, so the project can be set up reproducibly.
- The redirect URI is environment-dependent: locally `http://127.0.0.1:8080/callback`, live (Render) `https://music-hub-r9w6.onrender.com/callback`. Recommendation: a single `SPOTIFY_REDIRECT_URI` variable set via `.env` (local) or a Render environment variable (live), instead of branching code on `NODE_ENV`.
- `SESSION_SECRET` is a random string used to HMAC-sign the OAuth `state` parameter during login (see the stateless PKCE flow under Step 1) — not a Spotify credential, just a locally generated secret. Generate it with `make generate-secret` and paste the printed value into `.env` (and, separately, as a Render environment variable for production). It's a one-time setup step per environment, not something regenerated on every run — the target just saves you from typing the `openssl` command by hand. Rotating it only invalidates logins that are literally mid-flow at that moment, nothing stored long-term.

### .env.example (placeholders)

```
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
SPOTIFY_REDIRECT_URI=http://127.0.0.1:8080/callback
SESSION_SECRET=your_random_secret_for_signing_oauth_state
TICKETMASTER_API_KEY=your_ticketmaster_api_key
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REDIRECT_URI=http://127.0.0.1:8080/auth/google/callback
SETLISTFM_API_KEY=your_setlistfm_api_key
LASTFM_API_KEY=your_lastfm_api_key
DISCOGS_TOKEN=your_discogs_personal_access_token
PORT=8080
```

### .gitignore (addition)

```
.env
node_modules/
```

## Frontend & State Persistence Without a Database

Yes, this is possible without a database — via the browser. Three options compared:

| Option | Stored where | Size | Typical use | Server access |
| --- | --- | --- | --- | --- |
| Cookies | Browser, sent with every request to the server | \~4 KB total | Session/login token when the server needs to read it | Yes (automatic) |
| `sessionStorage` | Browser, current tab only | \~5–10 MB | Temporary UI state, lost when the tab closes | No |
| `localStorage` | Browser, persists across tabs/restarts | \~5–10 MB | Login token, page content, caches — stays until the user clears it | No |

**Recommendation for Music Hub:**

- Spotify login via the OAuth **Authorization Code Flow with PKCE** (no client secret needed in the browser for the actual user login flow; the client secret is only needed server-side for initial configuration/other flows).
- Access token, refresh token, and token expiry are stored in `localStorage`, so the login status survives page loads and browser restarts — even if the Render server restarts or goes to sleep in the meantime.

  Stored under a `spotifyAuth` key:

  ```
  {
    accessToken: "...",
    refreshToken: "...",
    expiresAt: 1735689600000
  }
  ```
- Automatic re-authorization: before each Spotify API call, check the stored expiry; if the access token is expired or about to expire, silently exchange the refresh token for a new access token via a small server-side proxy endpoint (needs the client secret, so it can't happen purely in the browser) — no user interaction required. Only fall back to the full Spotify login redirect if the refresh token itself is invalid, missing, or revoked, keeping re-logins as rare as possible.
- Page content (e.g. the most recently loaded data per page) is also cached in `localStorage` under its own keys, to be defined in detail per page below.
- Known trade-off: `localStorage` can be read via JavaScript (XSS risk), but without a database/server session it's the pragmatic default approach for pure client-side persistence on a free-tier host without a database.

### Cross-Device Data: Export / Import

Since all of Music Hub's app data lives in `localStorage`, it's tied to one browser on one device. To move it to another device, the navbar includes two global controls (next to the Spotify login button, available on every internal page):

- **Export data** — downloads a single JSON file (e.g. `music-hub-backup.json`) containing everything Music Hub has stored locally: Concert Date Fetcher's saved concert list (including `addedToCalendar` flags) and Concert History's full artist/concert/media folder structure. Auth tokens (Spotify, Google) are **not** included — they're device-specific and re-obtained via login, not something to carry across devices.
- **Import data** — lets the user pick a previously exported JSON file. After a confirmation prompt (since this **overwrites** whatever's currently stored on this device), it replaces the relevant `localStorage` keys with the imported content and reloads the current page so everything re-renders from the new data.

Export / Import is the manual way; the Google Drive sync below does the same automatically.

### Cross-Device Data: Google Drive Sync

On the live app, the app data (every `APP_DATA_KEYS` key) is mirrored into the user's Google Drive, so every browser logged in to the same Google account shows the same data. `localStorage` stays the working copy every page reads and writes; Drive only holds a copy of it. Lives in `public/js/sync.js`, loaded on every page right after `storage.js` and `google.js`.

- **Where:** the app's hidden Drive folder (`appDataFolder`, the `drive.appdata` scope — the app can't see the user's other files, and the user doesn't see these in My Drive). One file per key (`store.json`, `settings.json`, ...), each carrying the time of the change it holds (`changedAt`) in its `appProperties`. The user can remove it all under Drive → Settings → Manage apps → Options → "Delete hidden app data".
- **On by default:** logging in to Google with Drive access turns sync on, on the next page load. Only Settings' **Turn off** turns it off, for good - until **Turn on sync**. Before a Google login Settings says "Off - turns on when you log in to Google".
- **First turn-on:** if Drive and this browser both hold data, a dialog ("Google Drive already has Music Hub data") asks whose version wins where both have the same key - **Keep Google Drive's** or **Keep this browser's**, side by side, no Cancel. Keys only one side has are kept either way. Closing the dialog means "not now"; it's asked again on the next visit. With only one side holding data, no question: that side's data is taken.
- **Every page load** fetches what's newer on Drive *before* the page starts: the head partial hides the page from the first paint (`is-sync-loading` on `<html>`: a spinning ring and "Syncing with Google Drive...", fading in only after 0.4 s so a quick check shows just the background), and every page script starts through `MusicHub.sync.ready()` instead of `DOMContentLoaded`, so none of them reads the old data. Nothing newer: the page shows and starts. A newer file: it's downloaded and the page reloads while still hidden (the bits drawn before any script ran - the bought styles, the navbar's balance - would show the old data otherwise); the reloaded page isn't held again and shows a short note ("Updated with changes from another device."). This browser's changes not on Drive yet are uploaded in the same round. Drive not answering within 8 s (or failing) lets the page start with what it has; a download that comes in later still reloads it. Only with sync on and a Google login with Drive access - otherwise (and right after a sync reload) the page isn't held at all. The comparison uses the change times as they were when the page loaded, so nothing written meanwhile beats a newer Drive file.
- **Every change** (`storage.write` / `storage.remove` of an app-data key, only when the value really changed) is uploaded about 1.5 s later. A page change cuts the upload off, so a change stays marked as pending until an upload succeeds - the next page load finishes it.
- **Conflicts:** per key, the newer change wins; the older one is lost.
- **A tab left open:** coming back to it (after at least 30 s) uploads what's pending and, if another device changed something meanwhile, shows "There are newer changes from another device." with a **Reload** button - it doesn't reload by itself, so a running fetch isn't cut off.
- **Deleting one page's data** leaves a "deleted" file for that key on Drive, so the other browsers remove it too instead of uploading it again.
- **"Clear all data"** (Settings) with sync on deletes every file in the Drive folder and leaves only `cleared.json` - no data, just the time of the clear - so the other browsers clear what they hold from before it on their next page load. Changes made after the clear, anywhere, are kept. Logged out of Google, the Drive side waits until the next login. With sync off, only this browser is cleared.
- **Settings** (in the Google section, under the login): the sync status ("On - last synced ...", "Syncing...", "N changes waiting to upload", "Paused - log in to Google to go on"), **Sync now**, **Turn off** / **Turn on sync**, and the last error.
- **Its own state** (on / off / not decided yet, per key the last change time and whether it's uploaded) lives under `syncState` - device-only, like the logins, so not in `APP_DATA_KEYS` and not exported.
- **Never in local development:** `npm run dev` (what `make up` runs) sets `NODE_ENV=development`; the server then renders `<meta name="musichub-drive-sync" content="off">` and the sync never runs - no Drive requests, no change tracking, and Settings says "Off - not available in local development". So local debugging can't touch the real Drive copy.

### Failed saves

`storage.write` catches a failed `localStorage` write (storage full, or site data blocked) and shows a notice pinned to the bottom of the page saying the latest changes will be gone after a reload - rather than only a console warning. Later failures update the same notice. An import that can't save everything fails with an error instead of reloading as if it had worked.

## Design & Branding

Visual style takes cues from the Spotify app/web UI — rounded buttons and controls, generous spacing, a dark theme — but swaps Spotify's green for a purple accent.

**Primary accent:** `#7407B0` (replaces Spotify's green as the main call-to-action / active-state color). **Page background:** black (`#000000`), matching Spotify's dark theme.

**Full palette:**

| Hex | Suggested use |
| --- | --- |
| `#F6E7FE` | Lightest tint — text on very dark surfaces, subtle highlights |
| `#E5BAFC` | Light accents, hover states on dark backgrounds |
| `#D58EFA` | Secondary accents, active icons |
| `#C462F8` | Links, secondary buttons |
| `#B336F7` | Interactive highlights |
| `#A30AF5` | Bright accent, badges, active tab indicator |
| `#8508C9` | Hover/pressed state of the primary buttons |
| `#7407B0` | **Primary accent** — main buttons, active states, brand color |
| `#4B0571` | Darker accent, secondary surfaces |
| `#2E0345` | Card/panel backgrounds on top of black |
| `#100118` | Near-black surface, subtle elevation above pure black |
| `#000000` | Page background |

**Guidelines:**

- Primary buttons: fully rounded (pill-shaped), background `#7407B0`, hover/pressed state `#8508C9` — matching Spotify's rounded button style.
- Body text: white or `#F6E7FE` on black / `#100118` / `#2E0345` surfaces for strong contrast; avoid placing mid-palette purples (`#B336F7`–`#D58EFA`) as body text directly on black, since contrast can get weak there — use them for accents, icons, and large headings instead.
- Cards/panels: `#100118` or `#2E0345` on the black page background, to create the same kind of subtle surface elevation Spotify uses.
- Font: Spotify's own typeface (Circular) isn't freely licensable — use a similar geometric sans-serif such as Inter or Poppins (Google Fonts) for a comparable look and feel.
- Check contrast (WCAG AA, 4.5:1 for body text) wherever a purple sits directly on another purple or on black.
- Implementation: define every palette color as a CSS custom property (e.g. `--color-primary: #7407B0;`) in its own dedicated stylesheet (e.g. `colors.css` or `variables.css`), imported before the rest of the CSS. Components then reference `var(--color-primary)` etc. instead of hard-coded hex values.
- **Responsive/mobile:** every page's styles must work well on mobile screens too, not just desktop — grids of cards (concert items, artist folders, images) should collapse to fewer columns or a single column on narrow viewports, the navbar should adapt to small screens: the sub-page tabs collapse into a hamburger menu (at 900px and narrower; between that and about 1,440px the bar tightens step by step so every tab still fits on one line - the logo without its name and slimmer tabs, then smaller tab text and "External Tools" as just "Tools", then the profile pill as only its picture, then below 1,024px the smallest text and gaps - scrolling sideways only as a last resort), while the "Login with Spotify" button and the Settings gear icon stay visible on mobile as compact icon buttons rather than being hidden in the menu, and touch targets (buttons, tabs) should be large enough to tap comfortably. Use relative units and CSS media queries throughout rather than fixed desktop-only widths — this applies to every page in the app, not just specific ones.
- **Messages:** every note, warning and error ("Fetch your followed artists first", "Something went wrong", a run's summary, the failed-artists list, a form's error or "Saved") is a compact box sized to its text - the `.notice` style, `.notice--error` with the error-coloured border; a form's own field message stays a line of text under it - and fades out on its own like the Artist Graph's notes: `public/js/notice.js` (`MusicHub.notice.flash`), shown for a while that grows with the text (4 s at least, 12 s at most), held while pointed at or focused. A message with a button to act on (Retry, Log in again, Reload) is shown with `MusicHub.notice.hold` instead and stays until it's used or dismissed. The big `.empty-state` box is only for what stands in for empty content ("No concerts fetched yet.", "Nothing marked as listened yet.", "Please log in to Spotify first") - those stay.
- **Icons:** navbar icons (hamburger, login, settings gear) and any other UI icons are inline SVGs, hand-picked from a free set (e.g. Feather or Heroicons) and pasted directly into the markup/CSS — no icon font or external icon library dependency.
- **Disabled/inactive button states** (e.g. "Fetching…", an already-"Added" calendar button): a muted gray, matching the same grayish tone used for concert item borders, rather than a dimmed version of the purple accent — keeps it visually distinct from an active, clickable purple button.
- **Focus states:** a visible keyboard-focus outline in the accent purple (`#7407B0`) on every interactive element (buttons, links, inputs), rather than relying on the browser's default outline — stays consistent with the palette while remaining clearly visible against the black background.

## Implementation Steps

**Execution rule for Claude Code:** implement these steps one at a time, in order. After finishing a step, stop and wait — don't start the next step until the user has tested the current one and given explicit confirmation to continue.

### Step 1: Base Setup & Navbar

Scope of the first implementation step:

1. Create a `CLAUDE.md` file at the repo root with the essential context and rules for this repo, so Claude Code doesn't have to rediscover them each session:
   - **Project summary:** Node.js/Express web app with Spotify integration at its core, plus Ticketmaster and Eventim (concert search), Google Calendar and Google Drive (event/media embeds), Last.fm (artist similarity data), and setlist.fm (setlist search); plain HTML/CSS/JS frontend (multi-page, EJS-templated), Dockerized, deployed on Render.com (Free Plan — no database).
   - **Module system:** ES Modules.
   - **Rules:**
     - Never commit `.env` or any secret values — only `.env.example` with placeholders.
     - No API key or secret (Spotify client secret, Ticketmaster, Google, setlist.fm, `SESSION_SECRET`) is ever sent to or used in frontend/client-side code — each one is only read from `process.env` on the server, inside the backend proxy endpoint that needs it.
     - All persisted state (login tokens, page content/caches) lives in the browser (`localStorage`) — there is no database and no server-side session store.
     - All colors come from the CSS custom properties in `public/css/variables.css` — never hard-code hex values elsewhere.
     - Use the Makefile targets (`make install`, `make up`, `make down`, etc.) for Docker/dependency workflows rather than raw `docker`/`npm` commands.
     - Points to the full project plan (exported into the repo, e.g. `docs/PLAN.md`) for the page-by-page spec and design details.
       - Update the repo's top-level `README.md` from its current placeholder to a brief project description and basic setup instructions (`make install`, `make up`, where to find `.env.example`).
   - Keep it concise — a quick-reference file, not a duplicate of the full plan.
2. Apply the base setup from this plan: `Dockerfile` (pinned Node version), `docker-compose.yml`, Makefile targets (`build-dev`, `install`, `npm-install`, `up`, `down`, `cleanup`, `list`, `generate-secret`), `.env` / `.env.example`, `.gitignore`, `.dockerignore` (excluding `node_modules/`, `.env`, `.git/`). Load environment variables via the `dotenv` package. Use `nodemon` inside the container for local development, so `make up` picks up file changes without a rebuild.
3. Set up an **Express.js** backend serving a **multi-page** frontend: one plain HTML file per route (see table below), each served via its own Express route. Shared markup (the navbar) is included via a lightweight server-side template (EJS partial) rendered into each page, so the navbar isn't duplicated by hand across the five HTML files (Spotify Video Matcher and Spotify Release List are external links, not pages this app serves) — the rendered output is still plain HTML/CSS/JS on the client, no frontend framework.
4. Create the CSS variables file (e.g. `colors.css`) with the full purple palette as custom properties, imported by the main stylesheet.
5. Reference the favicon, already added at `public/favicon.png`, via `<link rel="icon" type="image/png" href="/favicon.png">` in the HTML `<head>` of every page — no need to add the file itself.
6. Build the navbar partial (rendered into every page), containing:
   - A **"Login with Spotify"** button, top right.
   - Fully functional **"Export data" / "Import data"** controls, also top right, built now (not deferred to a later step) since they only depend on whatever's already in `localStorage`, not on any specific page's data existing yet:
     - **Export data:** reads every Music Hub app-data key out of `localStorage` (as pages are added in later steps, e.g. Concert Date Fetcher's concert list, Followed Artists Graph's cached graph data, Concert History's folder structure, and the Discogs page's latest results — excluding auth tokens) and downloads them as one JSON file (e.g. `music-hub-backup.json`).
     - **Import data:** opens a file picker for a previously exported JSON file; after a confirmation prompt (since this **overwrites** whatever's currently stored on this device), writes its contents back into the matching `localStorage` keys and reloads the page.
   - Sub-page tabs, linking to (the root `/` redirects to `/concert-date-fetcher`, so that tab is open by default):

     | Tab label | Links to | Notes |
     | --- | --- | --- |
     | *(root)* | `/` → redirects to `/concert-date-fetcher` | not a navbar tab itself |
     | Concerts | `/concert-date-fetcher` | internal page, content defined later |
     | Artist Graph | `/followed-artists-graph` | internal page, content defined later |
     | Setlist Fetcher | `/setlist-fetcher` | internal page, content defined later |
     | Concert History | `/concert-history` | internal page, content defined later |
     | Discogs | `/discogs` | internal page, content defined later |
     | Video Matcher | https://spotify-video-matcher.onrender.com/ | external app — opens that URL directly, not a page of Music Hub |
     | Release List | https://spotifyreleaselist.netlify.app/ | external app — opens that URL directly, not a page of Music Hub |
     | Listening Stats | https://stats.fm/user/cide?range=lifetime | external link — opens that URL directly, not a page of Music Hub |
     | Song Downloader | https://spotmate.online/en1 | external link — opens that URL directly, not a page of Music Hub |
     | Playlist Deduper | https://spotify-dedup.com/ | external link — opens that URL directly, not a page of Music Hub |

     The external links don't get tabs of their own: they're grouped under one **"External Tools"** navbar item, after the internal tabs, which opens a dropdown listing them (each opening in a new browser tab). In the mobile hamburger menu that dropdown expands in place as an indented sub-list.
7. Implement the real Spotify OAuth login now (Authorization Code Flow with PKCE), **stateless** — no server-side storage of the verifier, so it survives restarts and multiple instances:
   - `GET /login` — generates a PKCE code verifier + challenge, HMAC-signs the verifier (using `SESSION_SECRET`) into the `state` query param sent to Spotify's `/authorize` endpoint, and redirects the browser there.
   - `GET /callback` — receives the authorization code and the signed `state`; verifies the HMAC signature (rejects if invalid or tampered) and extracts the verifier directly from `state` — no server-side lookup needed. Exchanges the code + verifier for an access + refresh token at `https://accounts.spotify.com/api/token` (using the client secret, server-side only), then returns a small HTML page whose inline script writes the tokens (and expiry) into `localStorage` and redirects back to the page the user started from (or home).
   - The navbar's login button reflects login state by checking `localStorage` on page load (e.g. swap "Login with Spotify" for the user's display name/avatar once a valid token is present).
   - **Page-level gating:** every internal page (all except Spotify Video Matcher and Spotify Release List) checks Spotify login state on load. If the user isn't logged in, the page renders an empty state with the message "Please log in to Spotify first" instead of its normal content/controls — so a page's own buttons (e.g. Concert Date Fetcher's "Fetch concert dates") are simply not shown until the user has logged in. The Settings page (opened from the navbar's gear icon, to the right of the login button / user profile) is gated the same way; it holds the Export/Import data controls and the per-user settings (e.g. the Discogs username).
8. The server listens on `process.env.PORT` (falling back to the `.env` value, e.g. `8080`, for local dev) — Render assigns its own port to the web service in production, so it can't be hardcoded.
9. Each internal tab (all except Spotify Video Matcher and Spotify Release List) renders an empty page body for now, beyond the login-gating and navbar behavior above — just the navbar plus a blank content area. Page content follows in later implementation steps as each page is specced out below.

### Project Structure & Conventions

- **Module system:** ES Modules (`import`/`export`, `"type": "module"` in `package.json`) — the modern default for a fresh project on a current Node version.
- **Shared client-side auth logic:** one `public/js/auth.js`, included on every page, handling the token read/expiry-check/silent-refresh and toggling the navbar's login button/user display — so this logic isn't duplicated across the five HTML pages.
- **Suggested layout:**

```
music-hub/
├── Dockerfile
├── docker-compose.yml
├── Makefile
├── package.json
├── .env.example
├── .gitignore
├── server.js
├── routes/
│   ├── auth.js          # /login, /callback
│   └── pages.js         # page routes
├── views/
│   ├── partials/
│   │   └── navbar.ejs
│   ├── concert-date-fetcher.ejs
│   ├── followed-artists-graph.ejs
│   ├── setlist-fetcher.ejs
│   ├── concert-history.ejs
│   └── discogs.ejs
└── public/
    ├── css/
    │   ├── variables.css
    │   └── style.css
    ├── js/
    │   └── auth.js
    └── favicon.png
```

*(No `index.ejs` — `/` only ever redirects to `/concert-date-fetcher`, it never renders its own page.)*

### Step 2: Concert Date Fetcher

Scope: implement only the Concert Date Fetcher page, per its full spec under "Pages of the App" below — the "Fetch concert dates" flow, Ticketmaster proxy endpoint, concert item cards (dedup, new/old border highlighting, info note), status bar, failed-artists notice, `localStorage` persistence, and the Google Calendar integration (connect button, OAuth flow, "Add to calendar" with persisted state). The other tabs (Followed Artists Graph, Setlist Fetcher, Concert History) stay empty placeholders, as set up in Step 1.

### Step 3: Concert History

Scope: implement only the Concert History page, per its full spec under "Pages of the App" below — artist/concert folder browsing, the Spotify-followed-artists picker, pasted Google Drive embed parsing, the images/videos display, and `localStorage` persistence. No new backend routes or environment variables are needed for this page. The remaining tabs (Followed Artists Graph, Setlist Fetcher) stay empty placeholders, as set up in Step 1.

### Step 4: Followed Artists Graph

Scope: implement only the Followed Artists Graph page, per its full spec under "Pages of the App" below — the Last.fm-based similarity graph generation (via a new backend proxy endpoint), D3-based force-directed rendering, concert-count badges (linking into Concert History), the "Recommended artists" toggle and its random selection, node hover/click behavior, and `localStorage` persistence. Needs one new backend route (`GET /api/similar-artists`) and one new environment variable (`LASTFM_API_KEY`). The remaining tab (Setlist Fetcher) stays an empty placeholder, as set up in Step 1.

### Step 5: Setlist Fetcher

Scope: implement only the Setlist Fetcher page, per its full spec under "Pages of the App" below — the setlist.fm search proxy, setlist selection, the removable song list, background Spotify track auto-matching with a manual fallback for unmatched songs, the editable-playlist picker, and the add-to-playlist flow. Unlike the other pages, this one doesn't persist its working state to `localStorage`. The remaining tab (Discogs) stays an empty placeholder, as set up in Step 1.

### Step 6: Discogs

Scope: implement only the Discogs page, per its full spec under "Pages of the App" below — both of its features: the "Pick of the Day" random-collection-item suggestion, and the "Check for new releases" flow (the Discogs proxy endpoints, throttled search + detail-fetch, the full-replace release list). Needs two new backend routes (`GET /api/discogs/releases`, `GET /api/discogs/random-collection-item`) and one new environment variable (`DISCOGS_TOKEN`). This completes all five pages — after this step, Music Hub's full feature set per this plan is implemented.

## Pages of the App

The following pages make up Music Hub. Each is detailed here as it's specced out.

| Page | Status |
| --- | --- |
| Concert Date Fetcher | specced below |
| Followed Artists Graph | specced below |
| Setlist Fetcher | specced below |
| Concert History | specced below |
| Discogs | specced below |
| Spotify Video Matcher | external link only — https://spotify-video-matcher.onrender.com/, no page content within this app |
| Spotify Release List | external link only — https://spotifyreleaselist.netlify.app/, no page content within this app |
| Spotify Listening Stats | external link only — https://stats.fm/user/cide?range=lifetime, no page content within this app |
| Song Downloader | external link only — https://spotmate.online/en1, no page content within this app |
| Playlist Deduper | external link only — https://spotify-dedup.com/, no page content within this app |

### Concert Date Fetcher

Route: `/concert-date-fetcher` (also the app's default landing page, via the `/` redirect).

**Flow, triggered by a "Fetch concert dates" button:**

1. Call the Spotify Web API directly from the frontend (using the stored access token) to get all artists the user follows: `GET https://api.spotify.com/v1/me/following?type=artist&limit=50`, paginating via the response's `cursors.after` until all followed artists are collected. If the user follows no artists at all, skip both shops entirely and show "You don't follow any artists on Spotify yet."
2. For each followed artist and each country of the cities switched on in Settings (see **Cities** below), call a backend endpoint — `GET /api/concerts?artist=<name>&country=<code>` — that proxies the Ticketmaster Discovery API server-side (the Ticketmaster API key stays server-side, same reasoning as the Spotify client secret): `GET https://app.ticketmaster.com/discovery/v2/events.json?keyword=<name>&countryCode=<code>&locale=*&sort=date,asc&size=50&apikey=<TICKETMASTER_API_KEY>`. `locale=*` matters: without it the API only returns the English-language listings - about half of Germany's events, and none of France's. City filtering happens in the page after the response comes back (matching each event's `_embedded.venue.city.name` against the switched-on cities of that country) rather than one Ticketmaster call per city — one call per artist and country instead of one per artist × city. These calls are made sequentially with a small fixed delay between each (e.g. \~220ms, capping the rate at roughly 4–4.5 requests/second) to stay safely under Ticketmaster's 5-requests-per-second limit, the same throttling approach used for Last.fm on Followed Artists Graph. If a given artist's lookup fails (rate limit, network error), keep that artist's last known Ticketmaster dates (the same fallback Eventim gets, so a failed lookup on either shop falls back) and record its name in a "failed artists" list, continuing with the rest rather than aborting the whole fetch.
   - **Eventim as a second source, for Germany only:** right after each artist's Ticketmaster calls, the page calls `GET /api/eventim/concerts?artist=<name>` (proxying Eventim's own website search API on eventim.de; no key needed) - when a city in Germany is switched on. Cities in other countries are looked up on Ticketmaster only. The server spaces these calls 2 s apart, so a fetch takes about 2 s per artist. Real-world deviations from the original idea: the API ignores paging, so there is one request per artist and at most 50 products can be read, and the request uses `sort=Recommendation` (the artist's own shows come first; `DateAsc` filled the 50 with namesakes). A show both shops sell is merged into one card carrying both ticket links. A failed lookup on either shop keeps that shop's last known dates for the artist; after 3 "blocked" answers in a row Eventim is paused for the rest of the run.
3. While the fetch is running, the "Fetch concert dates" button is disabled and shows a "Fetching…" state, preventing a second fetch from starting concurrently. The frontend loops through the followed artists sequentially, awaiting each backend call in turn, updating the status bar after each one completes (e.g. "Checking Ticketmaster for \<Artist> (12/47)…", then "Checking Eventim for \<Artist> (12/47)…"; with cities in more than one country, Ticketmaster's lookups name the country too: "Checking Ticketmaster Austria for \<Artist> (12/47)…"). The progress bar moves once an artist's lookups are all done.
4. Deduplicate: Ticketmaster sometimes lists the same concert several times as separate events (e.g. standard ticket, VIP ticket, VIP + hotel package), and the same real-world concert can also turn up under more than one followed artist (a co-headline tour, a support act). Before rendering, group results by venue name + city + date (same day) — **not** by artist — and keep only one item per group. If a group's matches came from more than one followed artist, merge their names into that single item's artist list. Record whether a group had more than one Ticketmaster match, or an Eventim show with VIP/package variants (i.e. multiple ticket options existed). Eventim shows that Ticketmaster already has are folded into the Ticketmaster entry (same city and day, matching venue or shared artist), keeping the card's id stable. Groups whose venue names differ (Ticketmaster listing none, the shops spelling it differently) are still one card when they share the day, start time and city, and a followed artist of one is billed on the other or the event names are equal; the card keeps the first group's id. A group of nothing but Ticketmaster add-on listings (VIP, premium packages, ... - by their wording) needs no same start time: Ticketmaster sells some as events of their own at the venue's lounge a minute after the show ("Teddy Swims | Venue Premium Packages" at "Ziggo Dome Club", 20:01), so it joins its artist's show that day in that city, and the card takes the show's id rather than the add-on's. A card's id is normally its venue + city + date key (`concertId(venue, city, date)`), but a card can keep a previous card's id instead (when the key changed - e.g. an Eventim-only card that Ticketmaster now lists under its own venue spelling - the card standing in for it keeps the old id), so stored ids must never be recomputed from a card's fields.
5. Compare the deduplicated, sorted list against the previously stored list in `localStorage`, using the same venue + city + date key: any item not present in the previous list is flagged "new". If there is no previous stored list at all (the very first fetch ever), every item is flagged "new" — nothing was known before, so the whole result set counts as newly found. When an item did already exist, carry forward its stored `addedToCalendar` and attending flags onto the freshly fetched version, so neither "Add to calendar" state nor the "I'm attending" toggle is lost across re-fetches.
6. Sort the list ascending by date and render one item per concert. Every item always gets a rounded, plain grayish border as its base style; items flagged "new" additionally get an accent-colored border (`#7407B0`) on top, to highlight what changed since the last fetch. If the deduplicated list ends up empty, show "No upcoming concerts found in the selected cities." instead of a blank area. Re-enable the "Fetch concert dates" button once rendering is done.
7. Save the full result (plus a "last fetched" timestamp) to `localStorage`, overwriting any previous fetch. The "new" flags are stored too (their ids, as `lastFound`), so they stay marked across reloads until the next fetch replaces them — like the Discogs page's finds. A cancelled fetch that found nothing new leaves them; a retry of the failed artists adds its finds to them, since it completes the same fetch. The **New** filter is disabled while none of the upcoming concerts is marked.
8. Once the fetch finishes, if the "failed artists" list from step 2 isn't empty, show a small dismissible notice, grouped by source: one line per shop with a bold label ("Ticketmaster:", "Eventim:"), each entry reading "Artist (reason)" ("Artist (Austria, reason)" on the Ticketmaster line when the fetch looked in more than one country) - reasons are "request failed", "no answer", "unexpected answer" or "blocked" - plus "(showing last known dates)" when the artist's earlier dates from that shop stay on screen. A source with more than 10 failures shows the first 10 and an "and N more" button that expands the rest; a source with no failures has no line. "Retry" checks both shops again for every artist listed by name. When Eventim was paused, its line reads "Eventim stopped answering after Artist X; the remaining N artists use their last known Eventim dates" instead of listing them, and Retry skips those. No notice appears if nothing failed.

**Cities:** set in Settings' **Concerts** section (`public/js/concert-cities.js`), stored as `concertCities: { off: [names], custom: [{ name, country }] }` under the `settings` key - nothing stored means every default city. The default cities, all in Germany and each with an on/off switch: Berlin, Hamburg, München, Köln, Frankfurt am Main, Düsseldorf, Stuttgart, Leipzig, Dortmund, Essen, Bremen, Hannover, Nürnberg, Offenbach am Main. Below them, the user adds their own cities (a name and a country from a dropdown; switch and remove button each), shown grouped by country. The countries: every EU country Ticketmaster's Discovery API lists concerts in - Germany, Austria, Belgium, Czechia, Denmark, Estonia, Finland, France, Greece, Ireland, Italy, Luxembourg, Netherlands, Poland, Portugal, Spain, Sweden - plus Switzerland and the United Kingdom (`TICKETMASTER_COUNTRIES` in `lib/cities.js`; the API lists no concerts in the other EU countries). Cities in Germany are looked up on Ticketmaster and Eventim, cities in the other countries on Ticketmaster only - each country with a city switched on is one more Ticketmaster call per artist. A shop's city name matches a city when they're the same after folding case, accents and punctuation, or two spellings of one city the app knows (Köln / Cologne / Koeln, Wien / Vienna, Praha / Prague, ...) - so adding "Cologne" in Germany says it's already on the list as Köln. Ticketmaster's names abroad often carry a district, so a shop's city is also tried without it: a district number ("Praha 9", "Dublin 2"), a Danish postal district ("København S", "Aarhus C"), "City" ("Limerick City"), the city named in brackets ("Forest (Brussels)") and each half of a pair ("Gdańsk/Sopot"); "St" / "Sankt" before a name is "Saint" ("St Denis" = "Saint-Denis"). The towns just outside a city that hold its big arenas count as that city: Frederiksberg (Copenhagen), Johanneshov / Skärholmen (Stockholm), Assago (Milano), Nanterre and Saint-Denis (Paris), Décines-Charpieu (Lyon), Floirac (Bordeaux), Saint-Herblain (Nantes). With every city switched off, the page doesn't fetch and says to switch one on in Settings. A full fetch keeps the concerts still to come in cities it didn't look in (switched off, or removed) as they are instead of dropping them as gone.

**Each concert item shows:**

- Artist name(s) — a merged list when the concert matches more than one followed artist (e.g. co-headline tour, support act)
- Event/tour name
- Event image (from Ticketmaster's `images` array; a card without one - every Eventim-only card - shows its headliner's Spotify picture from the stored followed artists, whole and centred over a blurred copy of itself, since cropping the square picture to the wide frame cuts off the face)
- Date & time
- Venue name & city
- Ticket links: the whole card opens the Ticketmaster event page (the Eventim page on an Eventim-only card) in a new tab, and small "Ticketmaster" / "Eventim" pills (28px, with a 40px tap area) in a row of their own link to each shop the card has (new tab, `aria-label` like "Eventim tickets for Sido at Festhalle Frankfurt"; they wrap on narrow screens). The search field above the cards matches the shop names too, so "eventim" lists every card Eventim sells
- An **"Add to calendar"** button (see Google Calendar integration below), in the row below the ticket pills, on the left
- An **"I'm attending"** toggle, in the same row on the right (also when a narrow card wraps it), independent of "Add to calendar" — it only sets a flag on the stored concert (`attending: true`/`false`), with no Google Calendar API call at all. This is for when the user already has the show in their calendar some other way (added manually, imported elsewhere) and just wants to mark it as one they're going to inside Music Hub, without creating a duplicate calendar entry.
- **Coins for going:** the first time a concert is marked as attended — with the toggle, or by adding it to the calendar — 1,000 coins fly out of the middle of its card into the wallet, as coins do anywhere. Only ever once per concert (its card id - normally its venue + city + date key, but a card can keep a previous id, see step 4, so never recompute it): switching attending off and on again, updating the concert list, or even clearing this page's saved data pays nothing more — the paid concerts are remembered in the wallet's own `store` data (`rewarded`, e.g. `"concert:<key>"`), not with the concert list.
- A small info note, shown only when the dedup step collapsed more than one match for that concert — e.g. "Multiple ticket options available (VIP, packages, etc.) — check the ticket shop for details"
- Card styling: rounded corners and a plain grayish border on every item; items newly found by the current fetch (which on the very first fetch is all of them) additionally get an accent-colored (`#7407B0`) border instead of the plain gray one

**Status bar:** visible only while fetching; a short progress line updated as each followed artist is checked (frontend-driven, no SSE, per the chosen approach).

**Persistence:** on page load, if `localStorage` already holds a saved concert list, render it immediately (the last fetch's finds still marked "new"), along with a small "Last fetched: \<timestamp>" label near the button, so closing and reopening the page keeps the last results. The button always triggers a fresh fetch, overwriting the stored list, updating the timestamp, and re-rendering. Either way (cached render or fresh fetch), any concert whose date has already passed is filtered out before rendering, so reopening the page after some time doesn't show stale, already-happened shows at the top of the list. One external mutation to be aware of: Setlist Fetcher can remove an artist (or a whole entry) from this same stored data once that artist's setlist has been added to a playlist there — see Setlist Fetcher's "Shows from Concert Date Fetcher" section for details. This doesn't affect what's shown here, since this page already excludes past concerts from its own display regardless of what remains in storage.

Stored under a `concertDateFetcher` key:

```
{
  lastFetchedAt: "2026-09-20T10:00:00Z",
  concerts: [
    {
      id: "venue|city|date",
      artists: ["Artist A", "Artist B"],
      eventName: "...",
      imageUrl: "...",
      date: "2026-11-05T20:00:00+01:00",
      venueName: "...",
      city: "Berlin",            // as named on the Settings city list
      country: "DE",             // missing on concerts stored before there was a choice: Germany
      ticketUrl: "...",          // Ticketmaster; null on an Eventim-only card
      ticketmasterId: "...",     // null on an Eventim-only card
      eventimUrl: "...",         // null when Eventim doesn't list the show
      eventimId: "...",
      hasMultipleTicketOptions: false,
      addedToCalendar: false,
      attending: false
    }
  ]
}
```

**Google Calendar integration:**

- If Google isn't connected yet, clicking it starts the `/auth/google` flow first.
- Otherwise (refreshing the access token first if it's expired), it calls the Google Calendar API directly from the frontend: `POST https://www.googleapis.com/calendar/v3/calendars/primary/events` with `Authorization: Bearer <googleAccessToken>`.
- Event title (`summary`): `"<Artist> – <City>"` — the artist name(s) plus the location (city), no venue name. If the item has multiple merged artists, join them (e.g. `"Artist A, Artist B – City"`).
- Event description: the event name followed by every ticket link the card has (Ticketmaster, Eventim).
- Event time: uses the concert's exact start date/time if a shop provided one, defaulting to a 3-hour duration; falls back to an all-day event if only a date (no time) is available. Each event uses the time zone of its concert's country (`Europe/Berlin` for Germany, `Europe/Vienna` for Austria, ...), as does the date and time on the card.
- On success, the concert's stored record gets both `addedToCalendar: true` and `attending: true` (persisted in `localStorage` — adding it to the calendar obviously means the user is going, so the "I'm attending" toggle flips on too), and the button switches to a disabled/muted "Added" state — this persists across reloads and re-fetches. On failure, an inline error message; the button stays clickable so the user can retry.

Google's tokens follow the same shape as Spotify's, stored separately under a `googleAuth` key, plus the scopes the user actually granted (the login asks for `calendar.events`, `drive.appdata` for the Google Drive sync and `drive.metadata.readonly` for the Gallery's Drive folder; the consent screen lets the user untick one):

```
{
  accessToken: "...",
  refreshToken: "...",
  expiresAt: 1735689600000,
  scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.metadata.readonly"
}
```

**Backend endpoints needed:**

- `GET /api/concerts?artist=<name>&country=<code>` — proxies the Ticketmaster Discovery API call above and returns `{ artist, country, events }`, the parsed events with the city Ticketmaster names (the page keeps the ones in its cities). `country` defaults to `DE`; one that isn't in `TICKETMASTER_COUNTRIES` is a 400.
- `GET /api/eventim/concerts?artist=<name>` — proxies Eventim's website search API on eventim.de (`sort=Recommendation`, `top=50`, one request per artist; Germany only) and returns `{ artist, shows }` with Eventim's city names (the page keeps the ones in its cities); paced 2 s apart, no key.
- `GET /auth/google` / `GET /auth/google/callback` — Google OAuth authorization and token exchange.
- `POST /api/google/refresh` — silent Google access-token refresh.

**New environment variables:** `TICKETMASTER_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` — all added to `.env` / `.env.example`. `GOOGLE_REDIRECT_URI` is environment-dependent, same pattern as `SPOTIFY_REDIRECT_URI`: locally `http://127.0.0.1:8080/auth/google/callback`, live (Render) `https://music-hub-r9w6.onrender.com/auth/google/callback` (both already registered in the Google Cloud project's OAuth client). No separate Google "API key" is needed: writing events to a user's calendar goes through OAuth (client ID/secret + user consent), not an API key — those are only for public, unauthenticated requests.

### Followed Artists Graph

Route: `/followed-artists-graph`.

**Data source:** artist-to-artist connections — for both followed artists and the recommended/unfollowed suggestions — come from the **Last.fm API**'s `artist.getsimilar` endpoint, which returns real "fans also like" similarity data by artist name. (Spotify's own equivalent, `related-artists`, was permanently removed for new apps in November 2024, which is why this data comes from Last.fm instead.)

**Initial state:** just a **"Generate graph"** button in the middle of the page, below the navbar - no title, no message (subject to the usual page-level Spotify-login gating from Step 1). Once it's clicked, the progress bar and any note (e.g. followed artists not fetched yet) appear centred under it. Once a graph has been generated at least once (i.e. `localStorage` already holds one), that button is replaced by two buttons for all later visits: **"Update graph"** (adds newly-followed artists and drops unfollowed ones, reusing everyone else's cached Last.fm data) and **"Reload graph"** (rebuilds everything from scratch, re-fetching fresh Last.fm data for *every* followed artist and discarding the old cache — for when the cached similarity data has gone stale). Since "Reload graph" discards the cache and can take well over a minute for a large follow count, clicking it asks for confirmation first (mentioning it'll re-fetch everyone), similar to other destructive/slow confirmations elsewhere in the app.

**Generating the graph, triggered by the button:**

1. Fetch all followed artists via the same `GET /me/following?type=artist` call (paginated) used elsewhere. This response already includes each artist's full object (id, name, images, `external_urls.spotify`) — no extra per-artist Spotify calls needed for this step. If the user follows no artists at all, show "You don't follow any artists on Spotify yet." instead of an empty graph area.
2. For every followed artist whose Last.fm data needs fetching — all of them on "Generate graph" or "Reload graph", only the newly-added ones on "Update graph" — call a backend endpoint — `GET /api/similar-artists?artist=<name>` — that proxies Last.fm's `artist.getsimilar` server-side (the Last.fm API key stays server-side, same as every other third-party key in this project): `GET https://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&artist=<name>&api_key=<LASTFM_API_KEY>&format=json&limit=30`. These calls are made sequentially with a small fixed delay between each (e.g. \~220ms, capping the rate at roughly 4–4.5 requests/second) to stay safely under Last.fm's 5-requests-per-second limit. While this runs, whichever button was clicked is disabled and a **progress bar** is shown (a determinate one, since the total count of artists to fetch is known upfront) along with the current count (e.g. "Fetching similar artists… 120/360") — for someone following hundreds of artists this can take a while on "Generate" or "Reload," so visible, accurate progress matters here. Any single artist's failed lookup (rate limit, name not found, network error) is skipped rather than aborting the whole thing.
3. **"Generate graph" (no cached graph yet) or "Reload graph" (rebuild everything):** for every followed artist, cache their raw Last.fm similar-artist name list alongside their Spotify data — for "Reload graph" this replaces any previously cached lists entirely, rather than reusing them. Build an edge between two followed artists whenever either one's similar-artist list contains the other's name (a case-insensitive match, checked in both directions since Last.fm's similarity data isn't always symmetric). Artists whose list doesn't overlap with any other followed artist (or who have no Last.fm data at all) still appear as standalone, unconnected nodes rather than being filtered out.
4. **"Update graph" (a cached graph already exists):** fetch Last.fm data only for the newly-followed artists, plus every artist that still has no connection or no similar artists of its own (their similar-artist lists are fetched again, in case Last.fm's data has grown) and every artist still without a genre (other already-cached artists reuse their stored data, no re-fetching them) — the same throttling and progress bar from step 2 apply, but the request count is usually much smaller since it's just the new artists. Add the new artists as nodes, with edges computed against *all* artists in the graph — existing and newly added — using the same both-directions name match as above. Artists already in the graph are left as they are, except anyone unfollowed since the last generation: they're dropped from the graph, along with their edges.
5. Render as an SVG force-directed graph using **D3.js** (loaded via a CDN `<script>` tag — a layout/rendering library, not a UI framework, so it doesn't conflict with the "plain HTML/CSS/JS, no framework" rule). Each followed artist is a circle node with the artist's Spotify profile image as its background and the artist name as a label (if an artist has no image at all — Spotify sometimes returns an empty images array — fall back to a plain accent-colored circle instead of a broken image); solid lines connect artists linked by Last.fm similarity.
6. Save the resulting graph data (followed artists, their cached Last.fm similar-artist lists, and the computed edges) to `localStorage`, overwriting the previous cache either way, so reopening the page shows the latest graph immediately without re-fetching. If the "Recommended artists" toggle was on when "Update graph" or "Reload graph" was clicked, it switches off and its gray nodes disappear — the base graph just changed, so that recommendation set is stale; the user can switch it back on afterward to get a fresh one.
7. Once the fetch finishes, if any artists' Last.fm lookups failed (per step 2), show a small dismissible notice/popup listing them (e.g. "Couldn't fetch similarity data for: Artist A, Artist B"), mirroring Concert Date Fetcher's failed-artists notice — so the user knows the graph might be missing some connections. No popup appears if nothing failed.

Stored under a `followedArtistsGraph` key:

```
{
  lastGeneratedAt: "2026-09-20T10:00:00Z",
  artists: [
    {
      spotifyArtistId: "...",
      name: "...",
      imageUrl: "...",
      spotifyUrl: "...",
      similarArtistNames: ["...", "..."]
    }
  ],
  edges: [
    ["spotifyArtistIdA", "spotifyArtistIdB"]
  ]
}
```

**Concert-count badge:** each followed-artist node shows a small circular badge (top-right of the node, per the reference image) with the number of concert subfolders that artist has under Concert History — shown only when that count is ≥ 1. Clicking the badge navigates to `/concert-history?artist=<spotifyArtistId>`; Concert History reads that query param on load and, if a matching artist folder exists, opens straight into that artist's Concerts view.

**"Recommended artists" toggle:** a toggle switch in the page's upper-right corner, labeled "Recommended artists," off by default.

- **When switched on:** pool every followed artist's already-cached Last.fm similar-artist names (from when the graph was generated/updated — no additional Last.fm calls needed here), discard any name that matches an already-followed artist, and dedupe the rest into one flat candidate pool.
- **Selecting 20:** pick 20 names from that pool by fully uniform random selection — no weighting, just a flat random draw (or all of them, if fewer than 20 exist).
- **Resolving to Spotify:** since Last.fm only gives names, search Spotify directly from the frontend (`GET /search?type=artist&q=<name>`, with the stored access token — a standard, non-gated endpoint) for each of the 20 picked names, to get its Spotify id, image, and `external_urls.spotify` link. Any name that doesn't resolve to a confident match is simply dropped rather than backfilled with another pick, so the rendered set can occasionally be slightly under 20.
- **Rendering:** each resolved candidate is a gray circle (using its own Spotify profile image as the node background), connected by a dashed line to *every* followed artist whose cached Last.fm list included it (there can be more than one — the reference image's single generic "unfollowed artists" node is just illustrative of the visual style, not literal). When the toggle is switched on, each new recommended node plays a small "bubbling up" entrance animation (e.g. scaling/fading in, growing from small to full size) as it's added to the graph, rather than just appearing instantly. If the candidate pool ends up empty after resolving (nothing to recommend), show "No recommended artists found." instead of silently rendering nothing. Recommended nodes never get a concert-count badge, since they have no Concert History folder.
- This always re-runs fresh and is never cached — switching the toggle off and on again (or reloading with it on) draws a new random set of 20 each time. It reuses the already-cached Last.fm data from graph generation, so only the Spotify-resolution search calls happen here, not new Last.fm lookups.
- **Switched off:** these nodes and their dashed edges simply aren't rendered; the underlying cached followed-artist graph is untouched.
- **"Followed <artist>":** while a recommended artist is picked in the stepper, a button under it, named after that artist, tells the page the user has just followed that artist on Spotify, so it joins the graph without an update. The page takes the user's word for it — nothing is asked of Spotify. One connected followed artist after another: the view zooms onto it, it flashes gold (the Gold Navbar's gold: a turning gold ring, glow and name, with a shimmer), and a gold beam shoots along its dashed connection into the recommendation, the view flying with it; the strike plays a hit and the wallet's coin clink, and adds 100 coins to a coin stash shown above the recommendation. It speeds up a little after the first three. Once all have struck, the view settles on the recommendation, it bursts with a bang and rings of gold light, glowing gold from then on, and the stash flies into the wallet as coins do anywhere. Only then does it become a followed artist like the rest — full size, purple, its dashed green connections plain purple lines, with a warm rising chord — and it is stored in the graph, marked to fetch its own Last.fm similar artists with the next update. That update keeps it if it really is followed by then (the followed list fetched with the navbar's refresh button has it), and drops it like any unfollowed artist if not. Nothing on the page can be pressed, dragged or zoomed while it plays; with reduced motion the zooms and beams are skipped, the payout and the result are the same.

**Node interactions (all nodes, followed and recommended alike):**

- Hover: a small scale-up animation on the circle (smooth CSS transition).
- Click: opens that artist's page in the **Spotify app** rather than the browser, via the `spotify:artist:<id>` URI scheme (built from the artist's Spotify id), not the `external_urls.spotify` web link. If the Spotify app isn't installed, the browser's own fallback handling applies (typically a prompt to install it, or nothing happens) — a known trade-off of using the app URI scheme instead of a plain web link.
- **Pan & zoom:** the graph area supports panning and zooming everywhere, not just on mobile — drag-to-pan and scroll-wheel-to-zoom with a mouse on desktop, pinch-to-zoom and drag-to-pan via touch on mobile (e.g. using D3's built-in zoom behavior for both). This matters most on narrow viewports, where a node graph can't just collapse to a single column like the card-grid pages do — panning/zooming keeps individual nodes reachable rather than squeezed into unreadable overlap — but it's useful at any screen size once the graph gets large. Nodes can be dragged to a new place with the mouse only: on a touch screen a finger landing on a node while panning or pinching used to move it by accident, so a touch on a node pans and zooms like anywhere else (a tap still picks the artist).
- **Legend:** a small, unobtrusive key on the page explaining the visual language — solid line = Last.fm similarity connection between followed artists, dashed line = a recommended (unfollowed) artist's connection, gray circle = not followed, small badge = concert count (links to Concert History).
- **On phones** (900px and narrower, like the navbar's hamburger): the upper-right controls - search, the three toggles, the recommendation stepper and both legends - would always sit over the graph, so they fold away behind a round hamburger button in that corner ("Graph options"). Tapping it drops them down under it as a card, scrolling within itself when it doesn't fit; a tap anywhere else, Escape, picking an artist from the search or pressing "Followed" (its welcome plays on the graph) closes it again. A tap on the graph while it's open only closes it - it doesn't pan, pick a node or bring the whole graph back; once it's closed, the graph takes taps as usual. Switches and genres keep it open. On desktop there's no button and the controls stay where they are.

**Backend:** one endpoint is needed — `GET /api/similar-artists?artist=<name>` — proxying Last.fm's `artist.getsimilar` call described above. **New environment variable:** `LASTFM_API_KEY` (added to `.env` / `.env.example`).

### Setlist Fetcher

Route: `/setlist-fetcher`.

**Search:** two text inputs — **Artist name** and **City**, both required — plus a "Search setlists" button (subject to the usual page-level Spotify-login gating from Step 1). While a search is running (whether started from this button or from a "Fetch setlist" shortcut below), that button and every "Fetch setlist" button are disabled, preventing a second search from starting concurrently, and the one that was actually clicked shows a "Searching…" label while it runs — the same pattern used elsewhere in the app (e.g. Concert Date Fetcher's fetch button).

**Shows from Concert Date Fetcher:** in addition to the manual search above, the page also lists past concerts the user has flagged as ones they're going to on Concert Date Fetcher — read directly from that page's own `localStorage` data (no separate storage needed here, since Concert Date Fetcher already keeps every fetched concert, including ones its own display filters out once their date has passed): any stored concert where `addedToCalendar: true` **or** `attending: true` (either signal qualifies — a concert only needs one of them, not both), whose date is now in the past, sorted most-recently-occurred first.

- Each item shows the artist name(s), date, and venue/city — no setlist is loaded yet.
- For a merged item (a concert matching more than one followed artist, per Concert Date Fetcher's dedup logic), show one **"Fetch setlist"** button per artist, rather than one for the whole item, since setlist.fm needs a single artist name to search by.
- Clicking a button immediately runs the search below, pre-filled with that artist's name and the concert's city — the exact same flow as a manual search (newest-show selection, empty-setlist fallback, links, everything described below).
- Once a setlist has actually been **added to a playlist** (not just fetched/viewed) for an artist + venue + city + date matching one of these entries — whether that search started from this shortcut or was just a manual search that happened to match — that artist is removed from the underlying concert entry in Concert Date Fetcher's own `localStorage` data, deleting the whole entry if it was the only (or last remaining) artist on it. Since that's the same data this list is read from, the artist (or the whole item, once every artist on it has been handled) simply stops appearing here — no separate tracking needed. Concert Date Fetcher's own page is unaffected either way, since it already excludes past concerts from what it displays regardless of what's still in storage.
- If Concert Date Fetcher has no data yet, or nothing qualifies (no past concerts flagged as added-to-calendar or attending, or everything's already been handled), this section simply doesn't appear, rather than showing an empty placeholder.

**Flow:**

1. On search, call a backend endpoint — `GET /api/setlists?artist=<name>&city=<city>` — that proxies the setlist.fm search API server-side (the setlist.fm API key stays server-side, same reasoning as Ticketmaster's): `GET https://api.setlist.fm/rest/1.0/search/setlists?artistName=<name>&cityName=<city>` with the `x-api-key` header and `Accept: application/json`. If no setlists match, show "No setlists found for that artist and city." instead of an empty area.
2. If more than one setlist matches for that artist+city, determine the newest one by explicitly sorting the results by their `eventDate` — don't rely on the API's response order, which isn't guaranteed to already be date-sorted — and use that one automatically, with no selection step for the user.
3. If that newest match has no songs listed (setlist.fm sometimes has placeholder entries with an empty setlist), fall back to that **artist's** next most recent show overall, regardless of city — a separate search by artist name only, again explicitly sorted by `eventDate`, skipping any entries with no songs. Make it clear to the user when this fallback happened (e.g. "No setlist found for \<city> — showing \<artist>'s most recent show instead, in \<fallback city>.").
4. Show a small header above the song list with the chosen show's date and venue/city (e.g. "Setlist from 12 Jun 2024 at Mercedes-Benz Arena, Berlin"), so it's clear which show was picked — including when the fallback in step 3 kicked in. The header also includes two links to setlist.fm itself: one to that specific setlist's own page (the setlist object's `url` field), and one to the artist's setlist.fm page listing all of their recent shows (the artist object's `url` field, nested in the setlist result).
5. Flatten the chosen setlist's sets (including encores) into one ordered list of songs in their original order, and render them with a remove ("✕") control on each. Entries marked by setlist.fm as played from tape (intros/outros rather than a song performed live) stay in the list, marked with a "Tape" label next to the title. Entries setlist.fm marks as a cover get a "Cover" label next to the title (both labels styled like Concert Date Fetcher's "Support" pill), using the original artist's name from that data for the matching step below instead of the artist that was searched for.
6. Removing a song only affects this working list — it's local curation before the playlist step; nothing is fetched or changed remotely.

**Auto-matching to Spotify tracks:** as soon as the songs are shown, the app searches Spotify for each one in the background, sequentially (`GET /search?type=track&q=track:<song title> artist:<artist name>`, called directly from the frontend with the stored access token), taking the top result as that song's track. Any song with no confident match is flagged with a small warning indicator right away — before the user even reaches the playlist step — rather than surfacing failures only after clicking "Add to playlist."

**Manual resolution for unmatched songs:** clicking a flagged song's warning opens an inline Spotify track search for that song specifically, pre-filled with the song title and the correct artist (the original artist for a marked cover, otherwise the searched artist) as a starting query — the user can adjust it, see results, and pick the correct track, or explicitly mark that song as skipped, excluding it from the playlist add. The search opens under its row, square-cornered like the rows, with a primary **Search** button; each result has the Gallery's add-card "+" (in white) to add it as one more track for the entry (a medley), and the tracks picked so far show above as rounded chips in the primary purple, each with the app's round ✕. A click on the row again or anywhere outside the song closes the search (a partly matched medley keeps the tracks picked so far). The row's own ✕ is the same round button as the other pages' remove buttons; once "Add to playlist" is clicked, nothing can be edited any more and the ✕ disappear (back only if the add fails). The setlist's title links to its setlist.fm page - with the external-site arrow beside it, in the link colour on hover, never underlined - and "All recent <artist> shows" beside it is an external link like the Discogs page's (with the arrow, no underline). When the added songs pay out, each song's name turns to polished gold (the Gold Shine lettering) as its coins fly.

**Adding to a playlist:**

- A dropdown of the user's own Spotify playlists, filtered to only ones the user can actually edit (owned by them, or marked `collaborative`) — playlists they merely follow aren't shown, since adding tracks to those would fail. The list is read from the stored `spotifyPlaylists` key (see **Spotify playlists** below), never fetched here; before its first fetch the page says "Fetch your playlists first, with the refresh button in Settings." After a successful add, that playlist's stored song count goes up by the songs added. If the filtered list is empty, show "You don't have any editable playlists yet — create one in Spotify, then refresh your playlists in Settings." instead of the dropdown, and keep "Add to playlist" disabled.
- An "Add to playlist" button, enabled once a playlist is selected. It stays disabled while any song is still unresolved (no auto-match, no manual pick, and not explicitly skipped) — every remaining song has to be resolved one way or another first.
- On click: `POST` the resolved, ordered list of track URIs (in the same order as the — possibly trimmed — setlist) to `/playlists/{playlist_id}/items` (Spotify retired the older `/tracks` endpoint in its February 2026 API changes), appending them to the end of the selected playlist.
- On success, every added song pays 50 coins, one song row after another: the row is scrolled into view and lit up, then the Gold Navbar's dark gold plate runs into it from left to right (its glare sweeping along, its shimmering gold edge at the bottom, a gold glow rising round the row) with the sound of it pouring in - a rising whoosh and glide, and a run of little bells climbing as it goes; full, it hits the right end and shakes, dying down, with a knock and a little bell, and the coins fly out of its right side up to the wallet (`MusicHub.wallet.earn`, the usual flight), while the next row starts. Every add pays, the same setlist added again included. Meanwhile the rows can't be edited, and leaving the page asks first. With reduced motion the rows turn gold at once and the coins count up without flying.
- Then the setlist clears away, the artist and city fields are emptied, and a confirmation shows how many songs were added, and the coins (e.g., "14 of 14 songs added to \<playlist name> +700 coins").

**Persistence:** this page's own working state (current search, curated song list, match results) is **not** cached in `localStorage` — it's a one-off task (search → curate → add), not something meant to be revisited later, so a fresh page load always starts back at the search form. It doesn't maintain any storage of its own at all: the "Shows from Concert Date Fetcher" list is read directly from Concert Date Fetcher's existing data, and the one write this page ever makes is back into that same data — removing an artist (or the whole entry) once its setlist has been added to a playlist, as described above.

**Backend endpoint needed:** `GET /api/setlists?artist=<name>&city=<city>` — proxies the setlist.fm search API call above and returns the matching setlist(s) as JSON. `city` is optional: the fallback search in Flow step 3 (artist's next most recent show overall) calls this same endpoint with only `artist` set, and the backend omits `cityName` from the setlist.fm request when `city` isn't provided.

**New environment variable:** `SETLISTFM_API_KEY` (added to `.env` / `.env.example`).

### Concert History

Route: `/concert-history`.

**Data model** (all stored in `localStorage`, e.g. under a `concertHistory` key — this data is user-authored and is the *source of truth*, not a re-fetchable cache like Concert Date Fetcher's; clearing browser storage or switching browsers loses the folder structure, though the media itself stays safe in Google Drive):

```
{
  artists: [
    {
      spotifyArtistId: "...",
      artistName: "...",
      concerts: [
        {
          id: "...",
          name: "...",
          images: [ { id, embedSrc } ],
          videos: [ { id, embedSrc } ]
        }
      ]
    }
  ]
}
```

**Navigation:** a single page with client-side folder browsing and a breadcrumb ("Artists > \<Artist> > \<Concert>"). Below the breadcrumb (at the top on the Artists view, which has none), one toolbar for every level: the round refresh button (the Drive sync, below) and a round "+" button (the Albums page's add button) on the left, which adds to the level on screen - an artist, a concert or media (none on Favorites); on the right the artist search (Artists view) or the media sort and filter (Media view). On a phone the search takes its own row.

1. **Artists view** (top level): a grid of artist folders already created, each showing the artist's Spotify profile image alongside the name (from the followed-artists API response) — same missing-image fallback as Followed Artists Graph: a plain accent-colored circle instead of a broken image if an artist has no image at all. If no artist folders exist yet, the grid holds just the Favorites folder - no message (likewise an artist with no concerts yet shows an empty grid). The toolbar's "+" opens a searchable dropdown/autocomplete of the user's Spotify followed artists (the same `GET /me/following?type=artist` call, paginated, used by Concert Date Fetcher — worth sharing as one small helper, e.g. `public/js/spotify.js`), excluding artists that already have a folder — if that leaves nothing to pick from (no followed artists, or every one of them already has a folder), the dropdown shows "No more artists to add" instead of an empty dropdown. Picking one creates the folder.
2. **Concerts view** (inside an artist folder): a grid of concert subfolders, sorted alphabetically by name (like the artist folders above them). The toolbar's "+" opens a plain text input where the user types a name (e.g. "Berlin, Summer 2024") to create a new subfolder.
3. **Media view** (inside a concert subfolder): two sections — **Images** (a grid of embedded Drive previews) and **Videos** (a single-column list of embedded Drive previews, larger). Each section has its own "+ Add image" / "+ Add video" control: a text area where the user pastes one or more Drive links/embed snippets — either Google Drive's **embed code** (the `<iframe>` snippet from Drive's *Share → Embed item*) or a plain Drive share link (`.../file/d/FILE_ID/view...`), one per line, mixed formats allowed. Submitting adds all of them at once. Which section the user adds it in determines whether they're stored as images or videos — Drive's URL format doesn't distinguish file type on its own. On touch screens (no hover) a finger on an image's embed would go to Drive's viewer inside it and pan the image rather than scroll the page, so a transparent cover lies over each image there (under its heart and X): a swipe on it scrolls the page, and a tap opens the image large in a viewer modal - the same Drive embed, as big as the screen allows, its X above it - where it can be zoomed and panned. Closing the viewer takes its embed out again. Videos keep their plain embed - it scrolls the page as it is. With a mouse nothing changes.
4. The breadcrumb lets the user step back up a level at any point.
5. The page also supports a `?artist=<spotifyArtistId>` query param on load: if a matching artist folder already exists, the page opens directly into that artist's Concerts view instead of the top-level Artists view. Used by the Followed Artists Graph page's concert-count badge to deep-link here.

**Parsing pasted input:** the text area accepts multiple lines at once, each either a full `<iframe>` embed snippet or a plain Drive share link. Split the input by line, and for each non-empty line extract the Drive file ID (from the `src` of an `<iframe>`, or from the `/file/d/<ID>/` segment of a share link) via a simple regex, then build the page's own `<iframe src="https://drive.google.com/file/d/<ID>/preview">` with consistent, fixed dimensions for that section (grid cell vs. video list item) — never inserting the user's raw pasted HTML directly into the page, and ignoring whatever width/height attributes an embed snippet included. Lines with no recognizable Drive file ID are skipped and listed in an inline error ("Couldn't recognize N of the pasted lines") rather than blocking the valid ones from being added.

**Folder/media management:** every artist folder, concert subfolder, and individual media item can be deleted — all of them ask for confirmation first (for a folder, because deleting one removes everything nested inside it); concert subfolder names can be renamed. Deleting an artist folder makes that artist available again in the "+ Add artist" dropdown. Deleting a media item only removes its reference from this list — it never touches or deletes anything in the user's actual Google Drive.

**Filled from a Google Drive folder:** besides pasting links, the Gallery fills itself from a folder in the user's Google Drive - Settings' **Gallery folder** (a pasted folder link), or by default the folder called "Concerts" at the top of My Drive (the oldest, if there are two). Inside it one folder per artist, one per concert inside those, and the images and videos in those; files lying directly in an artist folder aren't read.

- **When:** only on the round refresh button (the circular arrows, "Sync with Google Drive") - and when "Show hidden" brings hidden Drive items back - never on its own when the page opens; the Drive level by level - the artist folders, then all concert folders, then all their files, several folders per request (`MusicHub.google.findFolder` / `listChildren`). The refresh button's arrows turn while a sync runs; afterwards a note below the toolbar, fading out like every note, says how it went ("Synced with "Concerts" in your Google Drive.", or what's missing: the Google login, its folder access, the followed artists, the folder itself, or the error).
- **Artists:** a folder is matched by name - ignoring case, accents and extra spaces - to a Gallery artist, else to a followed Spotify artist, who is added then (Spotify's name and picture). Folders without a match are listed in that note ("No followed artist found for these folders: ..."); a second folder for the same artist is too.
- **Concerts** are named after their folders and follow a rename in Drive (so they have no rename button here); a hand-made concert of the same name becomes that folder's. **Images and videos** go by file type (anything else is skipped), dated by when the file was added to Drive. A file already in the concert as a pasted link isn't added twice; hearts stay on a file across syncs.
- **Removed in Drive:** what came from Drive goes with it - files, and concerts or artists that were added for a folder once they're empty. Hand-made artists, concerts and pasted links are never removed by the sync.
- **Deleted here:** a Drive artist, concert or file is only hidden (`hiddenDriveFolders` on the data / an artist, `hiddenDriveFiles` on a concert), and its confirm dialog says so - otherwise the next sync would bring it back. "Show N hidden Drive folders/files" in the toolbar, after the refresh and "+" buttons, brings back what the level on screen has hidden. Hidden ids of things gone from Drive are dropped.
- **Sharing tip:** when the folder isn't shared, the note after a sync suggests sharing it as "Anyone with the link can view" - Drive's preview only shows a private file where the browser is logged in to that Google account and lets Google's cookies into the embed (not Safari).
- **Data:** the Drive items carry their Drive id (`driveFolderId` on artists and concerts, `driveFileId` on media, `fromDrive` on what was added for a folder); hand-made data stores exactly as before.
- Needs the Google login's `drive.metadata.readonly` scope (names and types of the user's Drive files, read-only - a restricted scope, so the Google login shows "Google hasn't verified this app" until the app is verified). It only reads, so it also runs in local development.

**Backend:** none needed — this page is entirely client-side, reusing the same Spotify followed-artists endpoint as Concert Date Fetcher and storing everything in `localStorage`; the Drive folder is read straight from the browser with the Google login. No new environment variables.

### Discogs

Route: `/discogs`.

**Spotify playlists:** Settings has a **Spotify playlists** section (with the Setlists default playlist as a subsection) with the app's round refresh button — the one and only place the playlists are fetched from Spotify (`GET /me/playlists`, paginated, filtered to the ones the user can edit: owned or `collaborative`). The result is stored as `{ fetchedAt, playlists: [{ id, name, imageUrl, trackCount }] }` under the `spotifyPlaylists` key (in `APP_DATA_KEYS`, so it travels with Export/Import and the Drive sync), and a note beside the button says how many there are and when they were fetched. Every page that needs the playlists — Settings' default playlist, Setlists — reads them through `MusicHub.playlists.list()` (`public/js/playlists.js`) and re-renders on its change event.

**Discogs username:** nothing is hardcoded — each user saves their own Discogs username on the Settings page (a "Discogs" section with a text field, Save and Remove; a pasted profile or collection link is accepted too and reduced to the username). It's stored like every other setting, as `discogsUsername` under the `settings` key in `localStorage`, so it travels with Export/Import. Everything on this page that needs a username reads it from there. The collection has to be public on Discogs, since requests go out with the app's own token, not the user's.

**Discogs collection link:** a plain link labeled "Your Discogs collection" pointing to `https://www.discogs.com/user/<username>/collection`, shown in the page header's top-right corner. Hidden while no username is saved.

**Pick of the Day:** the page's other feature, shown at the top, above "Check for new releases" below. On every page load — no button, nothing cached — the app picks one random item from the user's Discogs collection and suggests it as something to listen to today; reloading the page picks again.

- A backend endpoint — `GET /api/discogs/random-collection-item?username=<username>` — proxies this efficiently rather than downloading the whole collection on every load: it first requests a single item (`GET https://api.discogs.com/users/<username>/collection/folders/0/releases?per_page=1&page=1`, folder `0` being Discogs's built-in "All" folder) purely to read the total item count from the response's `pagination.items`, picks a random index between 1 and that count, converts it to a page number + position using a fixed page size (e.g. `per_page=50`), then makes one more request for that specific page and returns just the item at that position (title, artist, cover image, and a link to that entry on Discogs).
- Rendered as a small card: cover image, title, artist, and a link that opens that item on Discogs in a new tab. While it's loading (both requests need to complete first), the card shows a small loading state rather than staying blank. If the lookup fails (rate limit, network error) or the collection turns out to be empty, the card shows a short message instead (e.g. "Couldn't load a pick for today" or "Your Discogs collection is empty") rather than an empty space. An unknown username (Discogs answers 404) and a private collection (401/403) get their own messages. With no username saved, no request is made and the card points to Settings instead.
- Not persisted anywhere in `localStorage` — this is intentionally ephemeral, changing every time the page loads, per the request. It's still subject to the same page-level Spotify-login gating as the rest of the page, even though it doesn't itself use any Spotify data, for consistency with every other internal page.

**Initial state:** on page load, "Pick of the Day" (above) loads automatically per its own description, and below it just a **"Check for new releases"** button — both subject to the usual page-level Spotify-login gating from Step 1.

**Flow, triggered by the button:**

1. Fetch all followed artists via the same `GET /me/following?type=artist` call (paginated) used elsewhere. If the user follows no artists at all, show "You don't follow any artists on Spotify yet."
2. Determine the look-back window: it starts on the first day of the month six months back (e.g. a check on 2026-09-23 covers everything released since 2026-03-01, plus future-dated pre-orders). The window is fixed rather than moving with each check because Discogs often lists a record days or weeks after its release date: a cutoff at the last check's time would rule such a late entry out for good. What's *new* is decided in step 6 by the release ids already shown, not by the date.
3. For each followed artist, call a backend endpoint — `GET /api/discogs/releases?artist=<name>&since=<window start ISO date>` — that proxies the Discogs API server-side (the Discogs token stays server-side, same reasoning as every other third-party key in this project):
   - Searches `GET https://api.discogs.com/database/search?type=release&format=Vinyl&artist=<name>&sort=year&sort_order=desc` — vinyl only (bootlegs included); every other format would cost a detail fetch per pressing for no use (with an `Authorization: Discogs token=<DISCOGS_TOKEN>` header and a descriptive `User-Agent` header — both required by Discogs), walking result pages newest-year-first and stopping as soon as a page's results drop below the window start's year — no need to page through an artist's entire back catalog every time.
   - For each candidate release whose year is at or after the window start's year, fetches its full detail (`GET https://api.discogs.com/releases/<id>`) to get the exact `released` date — search results only give a coarse year, not a full date — then keeps only the ones whose exact release date is on or after the window start (a month-only date, `YYYY-MM`, is compared at month precision). Candidates missing a year or a release date entirely (incomplete Discogs catalog entries happen) are skipped for now; once someone adds the date on Discogs, a later check picks them up, since they were never marked as seen.
   - Returns the filtered list (id, title, artist, Discogs release URL, cover image, exact release date) as JSON.
4. The page asks about one artist after another with no pause of its own; the backend paces the Discogs requests themselves. Every request the server makes (search, detail, Pick of the Day) takes the next slot on one shared clock, one every \~1050ms measured from when requests *start* (so Discogs's response time doesn't add to the gap), just under Discogs's 60-requests-per-minute limit for authenticated requests. Discogs's `X-Discogs-Ratelimit-Remaining` header adds a short pause when its window is nearly used up, and a 429 a longer one.

   **Known releases:** so that later checks don't pay for the same detail fetches again, the page keeps, per followed artist, every release id already looked at in detail (`known`) and sends that artist's list as `skip=<id>,<id>,…`; the backend leaves those out before fetching details. Besides the releases it returns, the backend reports the ones it ruled out (`rejected`: id → release date, or the search year when the detail credits other artists) and the ones Discogs only dates by year (`undated`); the page adds all of them to `known`. Undated entries are only skipped for 30 days and then looked at again, in case Discogs has added a full date since; dated entries are dropped once their year falls out of the window (the search stops returning them anyway). A finished check also drops artists no longer followed. With this, a follow-up check costs about one search request per artist plus whatever is genuinely new — a few minutes for a few hundred artists, instead of repeating the whole first check.

   While this runs, the button is disabled and shows a "Checking…" state, with a progress bar/count similar to Followed Artists Graph's Last.fm fetch. Any single artist's failed lookup (rate limit, network error) is skipped and recorded, continuing with the rest rather than aborting the whole thing.
5. Once the check finishes, if any artists' Discogs lookups failed, show a small dismissible notice listing them (e.g. "Couldn't check Discogs for: Artist A, Artist B"), mirroring the same pattern used on Concert Date Fetcher and Followed Artists Graph.
6. Dedupe the found releases (by Discogs release id, in case two followed artists both turn up on the same release) and sort them descending by release date (most recent first). Keep only the ones whose id isn't in the stored `seen` map yet — those are this check's new releases. Then add every found release to `seen` (id → release date), and drop entries whose release date has left the window, since the backend won't return those again anyway.
7. Append this run's new releases to the list and save it to `localStorage` — the previously shown releases stay, and the new finds join them, the whole list sorted by release date (most recent first). If the list is still empty, show "No new releases found since your last check." instead of an empty area. A failed artist lookup needs no special handling: that artist's releases just aren't marked as seen, so the next check that gets through to them still shows them. A cancelled check still appends and stores the new releases it found up to that point, handled exactly like a finished check — the artists it never got to aren't marked as seen, so the next check covers them. If it hadn't found anything new yet, the previous list stays as it was. After every check, finished or cancelled, a short note under the progress bar says what it found — worded and fading out exactly like Concert Date Fetcher's ("Found 12 new releases for 8 artists." / "No new releases found." / "Check cancelled — found 3 new releases for 2 artists."): shown for 6 seconds, then faded out over 0.6 seconds, and hidden straight away when the next check starts.
8. The releases a check added are marked as new — styled exactly like Concert Date Fetcher's newly found concerts: the primary-colour border, the tinted card body and the "New" tag in the top-left corner. As there, they're stored (their ids, as `lastFound`), so they stay marked across reloads until the next check that counts replaces them (a cancelled check that found nothing leaves them). Next to the search, in the same place and style as Concert Date Fetcher's filters, an **All / New** filter group shows every release or only those; "New" is disabled while nothing is marked, and the search applies within either. The header count then reads "3 of 120 new releases".

**Each release item shows:**

- Cover image (Discogs's `cover_image`/`thumb`)
- Release title
- Artist name
- Release date
- Format, written the way Discogs does, colour/variant included (e.g. "Vinyl, LP, Album, Limited Edition, Pink Marble"). The colour is the format's free-text part, which only the release detail carries, so it's built from the detail fetched for the date anyway; it also tells apart the separate Discogs releases of one album's pressings.
- A link to the release's Discogs page, opens in a new tab
- Grid: four big cards per row on desktop, so there's room to see each record come out, three on tablets (≤ 900px) and two on phones (≤ 600px).
- Card styling: rounded corners with a plain grayish border, and the concert cards' lift on hover — but instead of their purple glow and foil sheen, **the record itself slides out of its sleeve**: the cover art slides left, and the vinyl, drawn in CSS to match its Discogs format, glides out to the right and spins (at 33⅓, 45 or 78 RPM, per the format), while the card glows in the record's own colours. `public/js/vinyl.js` reads the format text:
  - **Colours** — words and phrases ("Oxblood", "Baby Blue", "Coke Bottle Clear", …) map to `--vinyl-*` tokens in `variables.css` (real-world pressing colours; never hex values anywhere else): black, white, cream, grey, charcoal, silver, gold, rose gold, bronze, red, oxblood, coral, orange, rust, peach, amber, yellow, butter, tan, brown, green, forest green, emerald, sage, lime, mint, olive, teal, turquoise, petrol, blue, cobalt, navy, indigo, baby blue, periwinkle, purple, plum, lilac, pink, dusty rose, hot pink, magenta, clear and Coke Bottle Clear (see-through only, like clear), plus glow and black ice. Phrases are read before single words, so "Rose Gold", "Hot Pink" or "Coke Bottle Clear" is one colour, not two; the glitter's colour can be a phrase too ("Plum With Rose Gold Glitter"). Phrases like "Black Friday" or "White Label" don't count; a bracketed marketing name ("[Portofino Orange Glitter]") is only read when the plain description names no colour. No colour at all means classic black. "Rainbow" (also "Multicolour", "Spectrum", "Prism") means the whole spectrum — red, orange, yellow, green, blue, purple — in place of named colours: a rainbow swirl gets one twisted arm per colour filling the disc, plain "Rainbow" a smooth colour wheel, and rainbow splatter / stripes / marble / smash use the spectrum as their colours (after the base colour when one is named, e.g. "White With Rainbow Splatter").
  - **Pattern** — marble (stripes bent into veins by an SVG turbulence filter), swirl / galaxy (twisted spiral arms, galaxy with stars), zoetrope (rings of 16 frames printed on the record, black unless another colour is named: a ball bouncing outwards and a propeller turning. Instead of spinning smoothly, the disc turns in steps of exactly one frame slot, the way a strobe light shows a real zoetrope, so every figure animates in place while the record seems to stand still. It turns once every 0.9s whatever the rpm - the turn doesn't show, and it makes about 18 frames a second, smooth rather than jerky; on the Collection's turntable it keeps stepping the same way. The frame count and turn time, `ZOETROPE_FRAMES` and `ZOETROPE_TURN_MS` in `vinyl.js`, have to match the `steps(16)` and `0.9s` on `.vinyl--zoetrope .vinyl__disc` in `style.css`), colour smash / blob / merge (big blobs of the colours pressed together and torn into irregular, crisp-edged patches by strong turbulence; while the record spins the turbulence swells and eases, so the patches squish and flow like molten vinyl in the press), peppermint / candy cane (candy stripes, red and white unless another colour is named, that twist tighter and relax again while the record spins — an SVG shape animation; like the smash's, it's paused whenever the record isn't out and never runs with reduced motion), splatter, half & half, tri-colour / stripes, colour-in-colour ("Yellow In Clear"), smoke (fractal-noise wisps) and picture disc (the cover art as the record). Randomised per release id, so each card's marbling or splatter is its own but the same on every visit.
  - **Finish** — metallic (brushed-metal bands that shimmer as it spins), glitter (in its named colour: "With Gold Glitter"), translucent / clear (see-through with light coming through), glow in the dark (it glows).
  - Every record has grooves, the cover art as its centre label and a spindle hole; a still reflection sits on top, with a highlight that follows the cursor.
  - **The card's text area takes on the record's pattern too**: as the record comes out, the same drawing (same seed, so the same marbling or swirl) fades in behind the title, artist and details, under a dark wash that keeps the text readable on even the lightest records. On touch screens it's always shown, like the peeking record.
  - The record is only drawn on a card's first hover (or keyboard focus), so hundreds of cards stay light. Touch screens can't hover, so there, as the page scrolls, the row crossing the middle of the screen (an IntersectionObserver on a thin band there, `-48%` in from top and bottom) plays as a hovered card does (sleeve aside, record out and spinning, the card glowing, the pattern behind its text), gliding back in as the next row takes over - every other card looks like an unhovered one on desktop. Each record is drawn as its card comes near the screen. With reduced motion, nothing slides or spins. There's no new-vs-old distinction here (unlike Concert Date Fetcher and Followed Artists Graph) — since every render only ever contains the current check's fresh finds, there's nothing "old" left on screen to distinguish from.

**Release count:** in the same label as "Last checked" (same size, same line, separated by a dot), the heading line shows how many releases the list holds, e.g. "12 new releases across 8 artists" (hidden while the list is empty). While a check runs it becomes a running count, "5 new releases found so far", updated after each artist.

**Search:** once there are releases, a search field sits at the right end of the toolbar (its own full-width row on phones) and filters the cards as you type. It matches artist name and release title, ignoring case and accents ("bjork" finds "Björk"); several words must all match, in any order. While searching, the header count reads "3 of 12 new releases", and no matches shows "No releases match "…"." instead of an empty grid. The search term isn't stored.

**Persistence:** on page load, if `localStorage` already holds a result from the last check, render it immediately, along with a small "Last checked: \<timestamp>" label at the right end of the "New releases" heading line (below the heading on narrow screens), so closing and reopening the page keeps showing the last run's finds. The button always triggers a fresh check, and its new releases **fully replace** the shown list — nothing accumulates on screen across checks, unlike Concert Date Fetcher or Followed Artists Graph. Only the `seen` map carries over between checks. Stored under a `discogsVinylReleases` key:

```
{
  checkedAt: "2026-09-20T10:00:00Z",   // when the shown list was found
  since: "2026-03-01",                  // the window start that check used
  releases: [                           // that check's new releases
    {
      id: "...",
      title: "...",
      artist: "...",
      imageUrl: "...",
      releaseUrl: "...",
      releasedDate: "2026-08-15",       // or "2026-08" if Discogs has no day
      format: "Vinyl, LP, Album"
    }
  ],
  known: {                              // per artist: every release already looked at in detail
    "Taylor Swift": {
      "37653978": "2026-06-19",         // shown, or ruled out: its release date (or year)
      "37368645": "?2026-09-23"         // Discogs only knows the year: looked at on this day
    }
  },
  seen: {                               // every release id shown so far
    "12345678": "2026-08-15"
  }
}
```

**Clear saved data:** a "Clear saved data" button next to "Check for new releases", the same as Concert Date Fetcher's (trash icon, the app's confirm dialog). It removes the `discogsVinylReleases` key — the list, "Last checked", `seen` and `known` — so the next check starts from scratch, showing the whole window again at the cost of a first check. The Discogs username in Settings stays. Disabled while a check runs or when nothing is saved.

**Backend endpoint needed:** `GET /api/discogs/releases?artist=<name>&since=<window start ISO date>` — proxies the Discogs search + detail-fetch logic above and returns the filtered release list as JSON.

**New environment variable:** `DISCOGS_TOKEN` — a personal access token generated in Discogs' account settings (Settings → Developers), not a full OAuth app; the simplest option for a single-user project, same shape as the other simple-key integrations (Ticketmaster, setlist.fm, Last.fm). Added to `.env` / `.env.example`.

**Known limitation:** matching relies on searching Discogs by the artist's name text, and Discogs's naming conventions occasionally differ from Spotify's (e.g. articles moved to the end — "Beatles, The" instead of "The Beatles"), which can cause an occasional artist to be missed or mismatched. Same category of limitation as the Last.fm name-matching on Followed Artists Graph — not something to engineer around, just worth knowing.

**Known limitation:** a record Discogs lists more than the six-month window after its release date is still missed. The window length is a single constant (`WINDOW_MONTHS` in `public/js/discogs.js`); a longer one costs more detail fetches per check. A new browser without imported data (or after clearing it) has an empty `seen` map, so its first check shows the whole window once.

### Store & Collection

Routes: `/store` and `/collection`, both tabs after Albums (the Album Suggester's tab, labelled "Albums"), behind the usual Spotify-login gating.

**Coins:** earned on the Album Suggester — every revealed suggestion (first open and every re-roll) pays its rarity tier: blue 50, purple 100, pink 250, red 500, gold 1,000 (`TIER_COINS` in `album-suggester.js`). Marking that album listened pays the same amount again, but only when it actually joins the album history. The balance sits in the Store tab next to its label (on phones, where the tabs fold into the hamburger menu, as a coin chip beside the profile pill), with the coin icon: gold, a quaver in the middle (the `#coin-icon` symbol in `navbar.ejs`). However coins are earned, `MusicHub.wallet.earn(amount, { from })` stores them straight away and plays the same effect: a "+N" label and coins bursting out of `from`, flying up to the balance and counting it up as each lands with a synthesised clink. More coins, more flying, each rarity clearly more than the one below: 10 for 50, 16 for 100, 31 for 250, 50 for 500, 81 for 1,000 (at most 90). They all set off within 1.8 s, so a big shower comes thicker, not longer, and at most 30 of them clink. Spending counts the balance down.

**Username styles:** Rainbow (1,000) — the spectrum sliding through the name and the pill's border alike, in step — and Gold Shine (2,000) — a turning gold border and a shine sweeping across the name — on the navbar's profile pill. An item not bought yet shows a lock over its preview; without enough coins the card is greyed out and its Buy button disabled, from the first paint. Buying plays the unlock (the lock strains, the shackle springs open, the lock lifts away, a shine sweeps across the item), then the item can be equipped / unequipped. The equipped style is set on `<html data-name-style>` by the head partial before the first paint, so it never flashes.

**Vinyl player styles:** Gold Player (4,000) — the Collection's record player (the Play view's turntable) in polished gold: the plinth in the Gold Navbar's dark gold plate, edged in gold and glowing, with its gold shine sweeping across; the platter's mat in dark gold with its thin ring in gold, inside a polished gold rim that turns like the lit buttons' frames and glows softly; a polished gold headshell; and the power and track buttons ringed in gold and lit in gold instead of purple. Only the Collection's player wears it - the Album Suggester's turntable keeps its look. Its Store card previews it on a small turntable, switched on with the needle on a record. Bought, unlocked and equipped like the other styles; the equipped one is set on `<html data-player-style>` by the head partial.

**Vinyl:** one Mystery Vinyl offer, 1,000 coins. Unbox first opens an album picker - the Album Suggester's album history, newest first, searchable by album or artist (an empty history points to the Albums page instead) - and the new vinyl is pressed for the album chosen: its cover becomes the record's centre label and, on the Collection, its sleeve. Then the unboxing drops a mailer box in, which keeps hopping and rattling ("Click to open") until it's clicked; then the lid slides off, the record peeks out over the rim and ducks back in, and waits there with "Drag the vinyl out" underneath. The user drags it up and out (Enter, Space or Arrow Up does it too): it grows to full size as it rises, the box falls away and a burst of light comes up behind it, over the whole dialog, text included. Let go past halfway and it comes the rest of the way; short of that it slides back into the box - with its name, the album it was pressed for, "Added to collection" and a "View collection" button - closed with the Wheel of Fortune's round X in the top-right corner. The coins are only taken, and the record only picked and added to the collection, when the box is opened; the X, Escape or a click outside before that closes the dialog at no cost. While the box opens and the record comes out, nothing closes it (the X is greyed out); once the record is out, any of them closes it. The dialog keeps one size throughout: the hint and the result share one slot, sized for the result. The record is a Discogs-style format ("Oxblood & Cream Marble") drawn by `vinyl.js`, from a catalog of 12,287 in `vinyl-catalog.js`: a family is rolled by weight first (zoetrope and glow in the dark rarest), then a record from it that the collection doesn't hold — never a duplicate. Picture discs (the album's cover printed across the whole record - plain, with glitter, metallic, clear or glow in the dark) are only rolled for an album with cover art. The Collection page ("Your vinyl collection", with "12 of 12,287 collected" beside it) lists them newest first on the Discogs page's release cards: the album's cover as the sleeve, the record sliding out and spinning on hover (on touch screens playing as its row crosses the middle of the screen while scrolling, as on the Discogs page), the pattern behind the card's text, the record's style as a tag in the cover's top-left corner (the Concert cards' "New" tag; cut short with its full text in a tooltip if too long), and below it the album, the artist, "Added <date>" and a **Play** button. A vinyl unboxed before albums were picked has the app's logo for a sleeve and label, and no Play. Between the heading and the cards, once there's a vinyl, a toolbar like the album history's: a search field on the left (style, album and artist; ignoring case and accents, every word has to match; "No vinyls match "…"." when nothing does; not stored) and on the right a Date sort switch, newest first by default, flipped by clicking it, followed at the far end - placed and styled like the other pages' filters - by an **All / Exclusives / Custom** filter group (Exclusives: only the Wheel of Fortune's wheel exclusives; Custom: only the records pressed on the Pressing page; each disabled while there's none, falling back to All; the search applies within it, "No wheel exclusives match "…"." / "No custom vinyls match "…"."; the page always opens on All - only the user switches the filter, never a link). **Custom records** (see Pressing) sit among the others on the same cards, drawn from their recipe (`vinyl.renderAny` / `backdropAny` / `glowColorsAny`, which every caller drawing a stored record uses, so `describe()` never reads a custom record's name): the style tag shows the record's name with a small "Custom" stamp beside it, and the card gets a dashed accent-purple frame (the exclusives' is gold). The search also matches "custom" and the names of their parts ("marble" finds one with a Marble pattern or a marble shard). They aren't catalog formats: the count reads "12 of 12,287 collected · 3 custom", `vinylCatalog.pick()` / `pickExclusive()` and the wheel's "already won" check skip them (a custom record named "Teal" or "Supernova" holds nothing back), and none is ever a wheel exclusive, whatever its name - so it plays at the normal listening rate. Removing one (the confirm reads "Remove <name> from your collection?" / "The record goes back to Your pressings ...") doesn't destroy it: `wallet.removeVinyl` takes it out of `store.vinyls` and puts it back into `pressing.pressings` as it was pressed (`{ id: pressingId, name, recipe, pressedAt }`, the album dropped) in the same write; the record slides out of its sleeve, its label turns back into the Test Pressing label, and it flies along the items' path to the navbar's Pressing tab (`vinylParts.flyRecord`; the tear's sound and a soft landing pop, no item chime, nothing on the badge) while the sleeve tears in two as usual. On phones the search takes its own full-width row, the sort and the filter below it on the right.

**Wheel of Fortune:** under the Mystery Vinyl, a "Wheel of Fortune" section with one offer card built like it: one more spin on the navbar's wheel for 3,000 coins (`SPIN_PRICE` in `store.js`, `MusicHub.wallet.buySpin`). A bought spin joins the wheel's saved respins (`store.wheel.respins`), so it waits there - the navbar's wheel glowing - until it's spun; any number can be bought. The card previews the navbar's wheel icon, large and glowing, nudging round like the navbar's while a spin waits; hovering or tabbing to **Buy spin** sets it turning, and a purchase gives it two quick turns and counts the balance down. While it turns it ticks like the Wheel of Fortune's wheel (its own `tick` sound, `MusicHub.dailyWheel.tick`), once for each of its eight spokes passing the top, so the ticks follow its speed. A copy of the wheel then flies to the navbar's Wheel of Fortune button the way coins fly to the balance: a burst up out of the card, then a curve pulled in faster and faster, its wheel spinning under the pointer as it shrinks to the navbar icon's size, with a rising whoosh. The button pops as it lands, with a click and a little chime. While spins are saved, a badge in the preview's corner says how many ("2 spins left"). Without enough coins the card is greyed out with its lock and the button disabled, from the first paint, like the vinyl offer.

**Play:** the collection makes way for the turntable from the Album Suggester (`turntable.js`, shared by both), as big as the page allows, with a bar above it - "Back to collection" on the left, and at the far right the round "Find vinyl on Discogs" link (the Discogs vinyl search for the album, `https://www.discogs.com/search/?q=<artist> <album>&type=release&format=Vinyl`, in a new tab) - and the album's name and artist in the top-left corner of its container, beside the turntable (on narrower screens, a row of their own at the top of the container, the turntable below). The record drops onto it with the landing sound, the platter spins up and the tonearm lowers the needle - no crackle - and it keeps turning. At the same moment the album starts on the user's Spotify via the Web API (`PUT /me/player/play` with the album as context, `MusicHub.spotify.playAlbum`): when Spotify is already playing somewhere, it takes over there; otherwise the Spotify app is opened on the album first (`spotify:album:<id>` - started if it isn't running; a device Spotify still lists can be an app closed a while ago), and the album starts once the app is up - tried every second, this computer's Spotify first, for up to 30 seconds, since a starting app may not be listed yet or not be ready. The status line says what happened. This needs the `user-read-playback-state` and `user-modify-playback-state` scopes - a login from before they were added gets a "Log in again" button - and Spotify only allows it for Premium accounts; either way there's "Open in Spotify" as a fallback (a primary button, like "Log in again"). The turntable's power button is a real button here: switched off, its light goes out, the platter coasts to a stop and the tonearm lifts and swings back to its rest, and Spotify pauses (`PUT /me/player/pause`); switched on, the light comes back, the platter spins up and the arm swings over and lowers the needle, and Spotify resumes (`PUT /me/player/play` without a body) - or, if the album never started, it tries to start it again, and if Spotify let go of the device meanwhile, starts it afresh. Every switch picks up from wherever each part is at that moment (`MusicHub.turntable.setPower`), so it can be flipped mid-way through anything, the opening drop included. Going back leaves the album playing. **The song's progress:** the player's plinth is taller at the bottom (`--plinth-grow`, 1.16 - the record and arm keep their size), and centred under the record runs a groove cut into it, a layer deeper (dark, shadowed at the top, its lower lip catching the light), with the previous and next track buttons on either side. A fill shows how far through the song Spotify is (`MusicHub.turntable.setProgress`: from each look at Spotify, sliding on by itself while it plays - a composited `translate` - and back to the start on a skip; empty while Spotify plays something else). It glows like the lit buttons while the turntable is on and goes dark - held where it is - when it's switched off. With the Gold Player it's ringed in gold, filled with polished gold glowing gold, the Gold Navbar's band of light running through it. The Store's preview shows it too, part-filled.

**The song's playlists:** beside the track name sits a small round **+** (28px, in the track count's colours, the app's add button; its tap area stays 44px). Pressing it puts the playing song on every playlist chosen in Settings' **Collection** subsection (under Spotify playlists: a checklist of Liked Songs plus the stored playlists, stored as `collectionPlaylists: [{ id, name }]` under the `settings` key) - the + then turns into the accent heart with a short pop and a ring spreading out, and 5 coins fly out of it to the wallet. The modal doesn't open then - only if a playlist failed, to name it (after the coins have landed). The modal (search field, like the artist searches) lists every playlist, Liked Songs first, ticked where the song already is - the ticked ones on top, then the playlists the modal last added a song to, most recent first (stored as a list of ids under the `recentSongPlaylists` key, in `APP_DATA_KEYS`; the + doesn't count), then the rest in the usual order; ticking adds, unticking removes, and the primary button says what it will do ("Add to 2 playlists", "Remove from 1 playlist", "Save changes"). Once the song is a heart, pressing it opens the song's playlist modal - the Settings playlists already have it. With no Settings playlists, the + only opens the modal. The app remembers which playlists each song (its Spotify URI) went on only while its album is on the turntable - in memory, never stored: skipping back to a song keeps its heart, but "Back to collection" (or leaving the page) forgets it all, and every song is a + again. Taking a song off every playlist turns it back into a + too. Spotify calls: `POST` / `DELETE /playlists/{id}/items` (`{ uris }` / `{ items: [{ uri }] }`), and `PUT` / `DELETE /me/library?uris=` for Liked Songs. The playlists come from the stored list (`MusicHub.playlists`), never fetched here; each one that goes through is remembered at once, and one that fails is named in the modal's error. Every press of the + that puts the song on a playlist pays **5 coins**, however many playlists it went on at once - taking it off everywhere (back to a +) and pressing it again pays again. Adding in the modal pays nothing.

**Rotation playlists:** any chosen playlist in Settings' Collection checklist except Liked Songs can be a rotation playlist: in a ticked row, on the right just before its tick, a **Rotation** switch (outside the row's labels, so it doesn't tick the row) and, under the row while it's on, "Keep the newest [N] songs" (a whole number, 1-10,000 - Spotify's own cap; turned on, it starts at the playlist's current song count, else 10, so switching it on takes nothing off). Stored as `rotation: N` on the playlist's `collectionPlaylists` entry, so unticking the playlist drops it. The subsection's text explains it (without the details below). Adding a song to a rotation playlist from the record player (the + or the modal) first reads the playlist's songs (`GET /playlists/{id}/items`, every page, with each one's `added_at`), then adds the song, then takes off the songs that have been on it longest (no date counts as oldest; then the playlist's order) until it's back at N - every copy of each, as Spotify removes by URI, and never the song just added. Under N, it's a plain add. Reading the songs failing fails that playlist's add (named in the modal like any failure), so the playlist never grows past N; a removal failing after the add is only logged, and the next add catches up. Songs pushed out lose that playlist in the song memory too. Songs added in Spotify itself count towards N but rotate nothing.

**Sounds:** Settings has a **Sounds** section with three switches (the Artist Graph's switch style), all on by default and stored under the `settings` key: **Sound effects** (`soundEffects`) turns every synthesised sound in the app off - `MusicHub.wallet.audioContext()` then returns null, and so does the Album Suggester's own context, so nothing is played - **Coin sound while playing an album** (`listenCoinSound`) keeps the coins earned in the Play view - by listening and by putting a song on a playlist - silent (`earn`'s `silent` option): they still fly in, without their clink over the music - and **Item sound while playing an album** (`listenItemSound`) does the same for the Pressing items earned in the Play view (the listening item, or a Wheel of Fortune spin made there; see Pressing). With every sound off, the other two switches are greyed out but keep their choices. Music on Spotify isn't affected.

**Persistence:** one `store` key (in `APP_DATA_KEYS`, so it travels with Export/Import). Settings' "Clear all data" removes it along with everything else - coins, bought and equipped items, the vinyl collection, the Wheel of Fortune state and the Pressing parts, pressings and custom records - and its confirm dialog says so; only the Spotify and Google logins stay. With Google Drive sync on, it's deleted from Drive and the other synced devices too.

```
{
  credits: 1550,
  owned: ["username:rainbow"],
  equipped: { username: "rainbow" },
  vinyls: [{
    format: "Oxblood & Cream Marble", family: "Marble", seed: "k3j9x2pq", unboxedAt: "2026-09-25T10:00:00Z",
    // The album it was pressed for (missing on vinyls unboxed before albums were picked).
    album: { id: "<spotify album id>", name: "...", artist: "...", imageUrl: "...", spotifyUrl: "..." }
  }]
}
```

### Pressing

Route: `/pressing`, the tab after Collection ("Vinyl pressing"), behind the usual Spotify-login gating. The full plan is `docs/Pressing – Page Plan.md`: the parts catalog (`vinyl-parts.js`, drawn by `vinyl.js`), earning items, the page with its mold, parts shelf, trading up, the press and Your pressings (`pressing.js`), pressing onto an album and the Collection's custom records (see Store & Collection), and the phone layout (On phones, below).

**Earning items:** an item is one roll of the catalog (a part 85% of the time, a shard 15%), handed out by `MusicHub.vinylParts.grant(source, key, { from })`:

| Source | Items | Limit |
| --- | --- | --- |
| Rating an album (Albums' two "add to history" modals and its Edit rating, the Collection's rating pill) | 1 | the album's first rating, `part:album:<spotifyAlbumId>` |
| "I'm attending" a concert (on top of its 1,000 coins) | 1 | once per concert, `part:concert:<id>` |
| A setlist put on a playlist (after its songs' coins) | 1 | once per setlist, `part:setlist:<setlist.fm id>` |
| Listening on the Collection's record player | 1 per 10 minutes | none; the count (`pressing.listenMs`) runs across albums and visits, saved once a minute and when the listening stops |
| Wheel of Fortune's **Pressing Item** slice (17.5%, common - in place of the old 750 coins) | 1 | per spin; rolled with the spin and kept in its `unclaimed` prize, so a reload mid-spin keeps it; the result shows its preview and name, and a shard gets the "good" celebration |

A keyed grant does nothing once its key is in `store.rewarded`; the key and the item are one `store` write (`wallet.updatePressing`). Saving an empty rating pays nothing. On the first page load with items (inside `MusicHub.sync.ready`), every distinct album already rated in the history pays one item once, all in one write that also sets `pressing.backfilled`; a card in the middle of the screen says "12 items from albums you've already rated" and the items stream out of it.

**The flight:** each item is stored straight away, then a small card (its mini preview, glowing purple - or gold with sparkles for a shard) bursts out of where it was earned (the middle of the screen when that's gone or off-screen; the glows are the `--item-*` tokens) and flies along the coins' path to the navbar's Pressing tab (the hamburger button on phones), shrinking as it goes, with its name rising like the coins' "+50". It lands on the tab's name, which hops (on phones, on the hamburger button); the tab (or the button) looks selected - purple, or the gold navbar's selected frame - from the moment a card sets off until half a second after the last one lands, fading in and out, so it's clear where the item goes. There's no badge or count of new items. Where coins come from the same action, the item sets off as they land; items from different sources at once queue up; a stream flies at most 10 cards. Over the open Wheel of Fortune it flies in the wheel's top layer, to a copy of the tab laid over the backdrop. Reduced motion: no flight, just the chime and the tab lit for a moment. Every item is announced in a polite live region ("New item: Coral Marble").

**The item sound** (`MusicHub.sfx.item({ shard })`): a soft vinyl pop with a breath of crackle and an airy whoosh as the card leaves, a detuned music-box bell (root, then fifth) as it lands - a shard adds a higher third note and a glittering shimmer. It follows Sound effects, and in the Play view Settings' "Item sound while playing an album".

**The page** (`views/pressing.ejs`, `public/js/pressing.js`): two columns - the mold, its name as the heading, and one row under it (Remix and Clear as round icon buttons, their names in the tooltip, then Press vinyl) on the left; a panel with two tabs, **Parts shelf** and **Your pressings** ("Your pressings · 3"), on the right, the panel exactly as tall as the mold's column (about three rows of tiles; its own content never sizes it, so fewer tiles, a search, the trade-up box or many pressings change nothing below), the shelf's grid and Your pressings' list scrolling within (Your pressings has a search by name over its list, staying put: every word of it in the name, case and accents ignored; "No pressings match …" when none do; hidden while nothing is pressed) - and the recipe across the full width under both, taking the rest of the screen's height down to the page's end (its cards as tall as that, their previews growing with it, 52-128px). The mold (280-520px) shrinks on shorter screens so the recipe stays in view. Stacked (mold, recipe, panel) at 900px and narrower. The panel opens on the shelf; the chosen tab is remembered for the visit only.

- **The mold** (max 440px) shows the record live (`vinyl.renderCustom`, blank Test Pressing label), standing still; empty, it's Standard Black with a dashed outline and "Drag parts here". Parts go in by dragging a tile onto it (pointer events; on touch only after a short press-and-hold, so a swipe scrolls), a tap/click, or Enter on a focused tile. At most 6 layers (`MAX_PARTS`) over the base, of any kinds - patterns, shards and effects as fit; the base never counts (a new one replaces it, even with 6 layers on) - one more is refused with a shake and two buzzes, no text ("6 layers max" only read out to screen readers); the same effect twice is refused. A part's seed is rolled as it's placed; it goes on top of every layer and is selected. A play button right of Press (the wheel exclusives' preview's) spins the record on the mold, or stops it - coasting on, slowing, to its next full turn, so it rests upright again; it starts still each visit, and a selected part's outline hides while it spins. Opening the page selects the top layer (else the base, unless it's Standard Black).
- **The recipe** ("Recipe · 4 of 6 layers") shows everything, top layer first: on wide screens as cards side by side under both columns, straight on the page (no box around them), with no heading (screen readers only) so it all fits, each numbered from 1 (the base, last, unnumbered), none overlapping (number and × in the top corners with the mini preview between them, then name, kind and angle, ⟲, its own Remix and ⟳ along the bottom, spaced apart). A row - or a tap on the mold (the shards under it, top one first, then the layers covering the whole record top down, then the base; tapping the same spot again goes a layer deeper) - selects a part, outlined on the mold (dashed, turning with it; no handle). Every part but the base turns (an effect's finish too): dragging round the mold (snapping to 5°, Shift free), the ⟲ / ⟳ buttons (15°) or ←/→ (5°, Shift 15°), with a tick every 15° (a dial's dry detent click, varied a little each time). Dragging a part's card (the hand cursor over it; a mouse drags once it moves 6px, a finger after a short hold, and a click without a drag selects it) moves it to any other layer - patterns, shards and effects in any order over each other, the recipe's `order` (a slot name per layer, bottom first; `vinyl.layerOrder` reads it, and a recipe without one stacks patterns, shards, effects as before); Alt + an arrow key on a focused card moves it a layer at a time; × sends it back. **Remix** rolls every pattern's, shard's and effect's seed again (a card's own dice only that part's, the row updated in place); **Clear** sends everything back.
- **Name:** the mold's heading - "New vinyl" (with a pencil) until named. A click turns it into a field in its place (the automatic name, from the parts - "Teal Translucent With Gold Marble & 4 Shards"; counted - "3 Patterns", "18 Parts" - when that's over 40 characters - as its hint); Enter or leaving it keeps the name (max 40, in the draft), Escape leaves it, an empty one makes it unnamed again. Pressed unnamed, a record takes the automatic name. There's no name field under the mold.
- **Press vinyl 500** (the coin and price right after the label, no dot) needs a part from the shelf and 500 coins (`PRESS_PRICE`); short of coins it's greyed with "Not enough coins" from the first paint (an inline script, like the Store's offers). Pressing takes the parts and the coins (the balance counting down), stores the record in `pressing.pressings` as `{ id: "p_<random>", name, recipe, pressedAt }` (the recipe with its seeds and angles, so it looks exactly as built) and empties the draft - one `store` write, before the animation starts, so a reload mid-press loses nothing.
- **The press** (about 10 s, slow enough to watch, played on the mold itself, no dialog; the mold and the recipe wait while it plays): the record as it lay in the mold and the parts sliding in melt into a glowing puck (rising hum, sizzle); a steel plate with the app's vinyl logo engraved drops onto the mold (thud and boom, the mold shakes 3px, steam jets hiss out left and right); a pressure gauge in the mold's corner sweeps into the red (creak, ticks speeding up) while the glow under the plate pulses; the plate lifts off the still-hot record, a blade goes round once and the ragged flash ring drops away (hydraulic hiss, panned whirr, clatter); the heat fades into the record's colours (sizzle, ping, shimmer with the sheen). Then the record spins slowly in the glowing mold, its name in the heading, and under it, in place of Remix / Clear / Press, only **Keep for later** and **Press onto an album**. Keep for later (also Escape, or going on building: a part added, the mold or the recipe used, a pressing loaded, the name clicked) flies the record out of the mold to the Your pressings tab, whose count only goes up as it lands, and the mold shows what it holds again. Reduced motion: straight to the result, with only the ping. New colours: the `--press-*` tokens.
- **Your pressings:** the pressed records not on an album yet, newest first. Each card: the record with its Test Pressing label (spinning on hover or focus; on touch screens while the card crosses the middle of the screen), its pattern behind the text (`vinyl.backdropCustom`), the name, "Pressed 3 Dec 2026 · 4 parts" and **Press onto album** (no Rename: a record is renamed in the mold). Empty: "Nothing pressed yet." Under the list, "3 custom vinyls in your collection" (the `store.vinyls` entries with `custom: true`) links to `/collection` (which opens on All), shown only when there are any. **Press onto album** (and the press result's **Press onto an album**) is `pressOntoAlbum(id)`: the shared album picker (`MusicHub.unbox.pickAlbum`, the album history newest first, searchable; an empty history points to Albums) with the hint "Your <name> is pressed for one of the albums in your album history - its cover goes on the sleeve and the record's label." Closed without an album, the record stays (highlighted) in Your pressings. Once one is picked, one `store` write moves it out of `pressing.pressings` into `store.vinyls` as `{ format: <name>, family: "Custom", custom: true, pressingId, recipe, unboxedAt, album: { id, name, artist, imageUrl, spotifyUrl }, pressedAt }` (a record loaded into the mold falls back to the new vinyl), then the onto dialog (the glow of the record and a round X, greyed out until it lands) shows it spinning with its blank label while the album's cover drops onto the label - square, rounding as it falls - with a dull thunk, a short flash and sparkle (`sfx.pressing.onto`); then "Added to collection", the name, the album and **View collection** (`/collection`, on All). Its name is fixed while it's on an album; removed from the Collection it comes back here exactly as pressed, renamable and pressable onto any album again.
- **Adding to a pressed record:** a click anywhere else on a card loads it into the mold - its heading just its name, with a **New vinyl** button to go back, the card highlighted. Everything already on it is locked (a lock in its recipe rows instead of ×, ⟲ / ⟳ and no handle; a new base is refused with "A pressed record keeps its base"); new parts go on top within the usual limits, old and new counted together, and can be turned, moved past the locked ones and removed. Remix only rolls the new ones, Clear only takes them off. A click on the heading renames it straight away in Your pressings, the same way as naming (an empty name changes nothing). **Press vinyl 500** (the same label as for a new record) needs a new part and updates the same record in one write (same id and pressed date, the recipe grown); the mold then stays on it. None of this is stored until it's pressed: switching to New vinyl or another record, or leaving the page, puts the added parts back on the shelf, and the stored new-vinyl draft is never touched meanwhile (its parts stay in use on the shelf). A loaded record that disappears (another tab) sends the mold back to the new vinyl.
- **Draft:** `pressing.draft` = `{ name, recipe }` (null when empty), stored as it changes (typing and key turns after a short pause), so it survives a reload or device switch; its parts count as in use on the shelf. A draft holding copies that are gone (traded in another tab) lets go of them.
- **The shelf:** category tabs Bases / Patterns / Effects / Shards with their copies and new ones ("Patterns 41 · 3 new"; with a search, only the matches), a search (name, colour, family), "N of 3,700 collected" (`pressing.received`), a **New** toggle and **Trade up**. Tiles come 60 at a time, the next 60 as the shelf scrolls near the end of the shown ones (a new tab, search or the trade-up starts over at 60) - with all 3,000 shards held, the whole list at once made every scroll lag. Each has a preview drawn while it's within 400px of the visible shelf and dropped again beyond (IntersectionObservers on what scrolls the shelf: its own box on wide screens, the page on phones), animated only while on screen - kept once drawn, every preview scrolled past held on to its animations (a glitter shard has dozens) and slowed every frame after; the name, "×3", "×2 left" when copies are in the mold, greyed at 0, a purple bar along the bottom (gold for a shard). Sorted new first, then catalog order; Standard Black (∞) leads the bases. The page opens on the first tab with something new.
- **New labels:** the copies in `pressing.fresh` wear a New tag ("×2 new", gold on a shard). A tile's tag goes when one of its copies is placed; the rest go when the page is left (`pagehide`, or hidden) - only those the page has shown, so items arriving afterwards keep theirs. Items arriving while the page is open (`musichub:items`) land on the shelf with their tag and a hop.
- **Trading up:** five spare copies (beyond an item's first, not counting the draft's; Standard Black never) make one new item. Trade up (disabled with "Needs 5 spare copies" until there are five) opens 5 slots over the shelf, which then lists only spares ("×3 spare"). A tile puts a copy in the next slot, a filled slot takes it back, **Auto-fill** (primary, bottom left; its tooltip says how it fills) fills from the most-duplicated items first; Close or Escape leaves everything as it was. **Trade up** takes the five and adds one random shard (`vinylParts.receive`) in one `store` write, then the five spin into a glowing ball in the middle slot, it bursts into the new item's card (168px; purple glow, gold with sparkles for a shard) and that flies into the Parts shelf tab's name and is gone with the landing pop (`sfx.pressing.land`; the tab stays still); the trade-up stays open on the same shelf tab, ready for the next one (Auto-fill focused).
- **Sounds** (`MusicHub.sfx.pressing`, through `wallet.audioContext()`, so Sound effects off plays nothing): a soft clack as a part seats, two low buzzes when refused, a tick every 15° turned, a rattle for Remix; trading up: a click a step higher per slot filled (falling when one is taken back), a whir gliding up with crackle for the spin, a reversed swell as they fuse, a pop and the item sound's landing chime for the burst; the press: `puck`, `stamp`, `pressure`, `trim`, `cool` (one per step, as above), `ping` alone with reduced motion, a soft `land` as a kept record reaches its tab (and as one removed from the Collection reaches the navbar's), and `onto`, the cover's thunk and sparkle. Reduced motion: no shake, spin or flight - the trade-up shows its result with only the burst's sound, the press only its ping.

**On phones** (900px and narrower, where the navbar folds into the hamburger; checked at 360px and 390px, portrait and landscape): one column - the mold (as wide as the screen minus the page padding, max 440px, and in landscape no taller than the screen under the navbar), the name and Press vinyl, the recipe (a list, each row numbered), then the panel full width with its two tabs side by side. Nothing scrolls sideways but the shelf's category tabs, which scroll if they don't fit.

- **Press vinyl stays in view:** whenever the mold's own button has scrolled away (or under the navbar), a copy sticks to the bottom of the screen, above the safe area, with the 500-coin price, greyed out and labelled ("Press vinyl for") in step with it (`watchPressButton`); the page keeps room at its end so it never covers the last of it.
- **The recipe** folds into one line ("Recipe · 4 of 6 layers") that opens on a tap, and opens by itself when a part is picked on the mold. Rows keep 44px targets; a row drags up or down after a short hold (a swipe still scrolls), the ⟲ / ⟳ buttons only in the selected row, on a line of their own under its name, the × (or the lock) always on the right.
- **Adding and turning:** a tap on a tile drops it in (the main way); a drag only starts after a short press-and-hold, and the tile picked up shows its full name above the finger (the tile cuts long names short). A part that was just added is selected, but a finger on the mold still scrolls the page; only once a part is picked - on the mold or in the recipe - does dragging round the mold turn it (`mold--grip`, `touch-action: none` only then). The ⟲ / ⟳ buttons are the main way to turn.
- **The shelf:** the search on its own full-width row, the collected count, New and Trade up the row under it (the count wraps before they do; "Needs 5 spare copies" under Trade up). Tiles at least 96px wide: 3 to a row at 360px, 4 from about 480px. Trading up: the five slots in one row (about 56px each), its buttons 44px tall.
- **Your pressings:** one card per row, the actions full-width buttons under the card's text; the record spins while its card crosses the middle of the screen, as on the Collection.
- **The onto dialog** fills the screen width up to 480px wide, the record scaled down, the round X (44px) in the corner; on a short landscape screen the record is a size smaller and the result sits beside it rather than under it, so the dialog fits the height. The press on the mold scales with the mold, its gauge with it; the result's buttons under it take the full width.

```
store.pressing: {
  parts: { "pattern:marble:gold": 3, ... },   // on the shelf
  fresh: { "pattern:marble:gold": 2 },         // the New labels: received since the page was last left
  received: ["pattern:marble:gold", ...],      // every item id ever received
  listenMs: 372000,                            // listening towards the next item
  backfilled: true,                            // the one-off backfill has run
  draft: { name: null, recipe: { base, patterns: [{ part, angle, seed }], shards: [...], effects: [{ part, seed }] } },
                                               // the mold (null when empty); name null = the automatic one
  pressings: [{ id: "p_k3j9x2", name, recipe, pressedAt }]   // pressed, not on an album yet
}
store.vinyls: [..., { format: "Teal Dream", family: "Custom", custom: true, pressingId: "p_k3j9x2",
  recipe, unboxedAt, album: { id, name, artist, imageUrl, spotifyUrl }, pressedAt }]   // pressed onto an album
```

## Deployment

This is a manual, one-time setup on Render's side — not something Claude Code can do, since it has no access to the Render dashboard:

1. Create a new **Web Service** on Render, connected to this GitHub repo.
2. Set the **runtime to Docker** — Render builds and runs the project's own `Dockerfile` directly, so no separate build/start command configuration is needed.
3. Set the **branch** to deploy from (typically `main`) — Render auto-deploys on every push to it by default.
4. Under the service's **Environment** settings, add every variable from `.env.example` with its real value: `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI` (the live one, `https://music-hub-r9w6.onrender.com/callback`), `SESSION_SECRET` (from `make generate-secret`), `TICKETMASTER_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (the live one, `https://music-hub-r9w6.onrender.com/auth/google/callback`), `SETLISTFM_API_KEY`, `LASTFM_API_KEY`, `DISCOGS_TOKEN`. Do **not** set `PORT` — Render assigns and injects its own, which the app already reads via `process.env.PORT`.
5. Make sure `https://music-hub-r9w6.onrender.com/callback` and `https://music-hub-r9w6.onrender.com/auth/google/callback` are registered as redirect URIs in the Spotify Developer Dashboard and the Google Cloud OAuth client respectively (already done per earlier notes in this plan).
6. For the Google Drive sync: in the Google Cloud project, the **Google Drive API** is enabled and the `.../auth/drive.appdata` and `.../auth/drive.metadata.readonly` scopes are on the OAuth consent screen (Google Auth Platform → Data Access), next to `calendar.events`. The second is a restricted scope: until the app passes Google's verification, the login shows "Google hasn't verified this app" (Advanced → Go to ...). The app is published ("In production"), so Google logins don't expire after 7 days. Don't set `NODE_ENV=development` on Render - that switches the sync off.

**Known limitations of the free plan** (already factored into this plan's design): the service spins down after a period of inactivity and cold-starts on the next request — which is why the app avoids any server-side session state — and there's no persistent disk or database, which is why everything user-specific lives in `localStorage` (mirrored to the user's own Google Drive by the sync).
