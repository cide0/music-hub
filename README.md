<p align="center"><img src="./public/favicon.png" alt="icon" width="80"/></p>
<h1 align="center">Music Hub</h1>
<p align="center"><img src="https://img.shields.io/github/v/tag/cide0/music-hub?label=latest%20version&style=flat-square"/></p>

**Please note:** This repo and all of its content have been created 100% by AI (Claude Opus 5/5.5). 

**Music Hub** is my personal music dashboard built around Spotify. It brings together everything I like to do with music in one place: finding upcoming concerts of the artists I follow, exploring how these artists are connected, turning setlists into playlists, keeping a gallery of the concerts I went to and checking for new vinyl releases.

Besides Spotify, it uses the Ticketmaster, Eventim, Last.fm, setlist.fm, Discogs, Google Calendar and Google Drive APIs.

There is no database, so everything the app saves is stored in your browser. On the live app this data is also synced between all your browsers via your own Google Drive.

## Current Features

### Pages

- **Concerts:** Fetches the upcoming concerts of all artists you follow on Spotify in your cities. By default that's 14 large German cities; in Settings you can switch any of them off and add your own, in any EU country Ticketmaster sells concerts in (Austria, Belgium, Czechia, Denmark, Estonia, Finland, France, Greece, Ireland, Italy, Luxembourg, the Netherlands, Poland, Portugal, Spain, Sweden), Switzerland or the UK. Cities in Germany are looked up on both Ticketmaster and Eventim, cities in other countries on Ticketmaster only. Each extra country makes fetching take a little longer, as every artist is looked up on Ticketmaster once per country.
  - Duplicate events (e.g. VIP tickets, co-headline tours or the same show listed by both shops) are merged into one item, with a ticket link for each shop.
  - If a lookup fails, the concerts already saved for that artist are kept and the artist is listed in a notice (grouped by shop) with a retry button.
  - Concerts that weren't there during the last fetch are highlighted as new.
  - Every concert can be added to your Google Calendar with one click or simply be marked as attended.
  - The Ticketmaster and Eventim buttons open the tickets you bought there (log in on the shop's site). Ticketmaster's is the site of the country most of your cities are in.
- **Artist Graph:** Shows all artists you follow on Spotify as a graph, where similar artists (based on Last.fm data) are connected to each other.
  - Can be updated with newly followed artists without re-fetching everything;
    an update also asks Last.fm again for every artist still without a
    connection or a genre, so newly added data shows up in the graph.
  - Recommended artists you don't follow yet can be toggled on, and the ones you like can be followed right from the graph.
  - A small badge shows how many concerts of that artist are in your Gallery.
  - Click on an artist to open them in the Spotify app.
- **Setlists:** Searches setlist.fm for the latest setlist of an artist in a city and adds the songs to one of your Spotify playlists.
  - Search by city, by date (picked from a calendar) or both: with a date it's the artist's show on that day, with only a city their latest one there.
  - Songs are matched with Spotify tracks automatically, the ones that couldn't be matched can be picked by hand or skipped.
  - Past concerts you marked as attended on the Concerts page are listed as shortcuts (opening the setlist of that exact show), with the artist’s Spotify picture, until their setlist has been added to a playlist. When the page opens it asks setlist.fm about each one, and a show whose setlist is already up gets a “Setlist” label.
- **Gallery:** A gallery of the concerts you went to, sorted into artist and concert folders, with your images and videos from Google Drive.
  - Fills itself from a "Concerts" folder in your Google Drive (or any other folder set in Settings) when you press its refresh button.
  - The artist folders can be searched by name, and the top level shows how many artists and concerts you have.
  - Images and videos can also be added by pasting Google Drive links.
  - On a phone, a tapped video opens straight in fullscreen (turned sideways when it was filmed in landscape), and arrows step through a concert's images and videos without leaving it. A heart next to the X favorites the item from there too.
- **Discogs:** Checks Discogs for new vinyl releases of all artists you follow on Spotify.
  - A "Pick of the Day" suggests a random record from your own Discogs collection on every page load.
  - Every release card slides its record out of the sleeve on hover, drawn to look like the actual pressing (colour, marble, splatter, picture disc and many more).
- **Albums:** Opens a CS:GO-style case to pick a random album out of your Spotify Saved Albums to listen to.
  - Albums get a rarity tier based on how long they have been saved, so the albums that have waited longest come up most.
  - Listened albums can be added to your album history, with your own rating. The ones the case picked for you are marked "Suggested" there.
  - Click an album's rating to change it; an album you haven't rated yet shows an empty dashed label to click instead.
  - The history can be searched by album, artist or rating (typing 7 also finds the albums rated 78).
  - The same modal also lets you tick whether you own the album on vinyl, on CD, or both (as do the modals adding an album to the history, from a suggestion or from its Spotify link); an owned album gets a "Vinyl" and/or "CD" label next to its name (click one to edit). The history can be filtered to all, suggested, vinyl or CD albums.
- **Store:** Spend the coins you earn around the app on username styles, a golden record player, Mystery Vinyls or extra spins on the Wheel of Fortune.
- **Collection:** Your collection of unboxed vinyls. Press **Play** on any of them to put it on the record player and start the album on your Spotify, or click anywhere else on its card to open the album in Spotify.
  - Shows the rating you gave each album on the Albums page (click it to edit it, or the empty dashed label to rate an album that has none yet), can be sorted by date or rating, and searched by style, album, artist or rating.
  - Filter by **All**, **Exclusives** (the Wheel of Fortune's) or **Custom** (the records you pressed yourself on the Pressing page, on ordinary album cards labelled with the name you gave them; search finds them by name, "custom" or the names of their parts). Removing a custom record doesn't destroy it: its sleeve tears away and the record flies back to Your pressings, ready to be renamed (in the mold) or pressed onto another album.
  - The record player's power button pauses and resumes the album on Spotify. Pausing or resuming in Spotify itself switches the record player off or on too. When Spotify starts playing something else, the record player switches off as well; switching it back on puts the album back on where the needle left it.
  - The track count in the top-right corner of the record player ("5/20") lists all the album's tracks, numbered, when you hover it (or tap it on a phone), with the song playing highlighted. Click a song to play it: the needle lifts and moves over to it (with the record player off, it switches on and the arm swings over). Each song in the list has its own + too, which puts it on your playlists just like the one under the song playing, and turns into a heart that opens the playlist picker to change which ones it's on. Next to the track count, a heart counts how many of the album's songs you've put on playlists while it's playing; it starts again at 0 for every album.
  - The progress bar under the record shows the time played and the song's length. Click or drag on it to jump to that part of the song.
  - Grab the tonearm by its head and drag it: picking it up pauses the album, and while you hold it over the record the track and time under the needle show. Put the needle down anywhere on the record to play the album from that point, or let go off the record to send the arm back to its rest.
  - The big arrows left and right of the record player switch to the previous or next vinyl in your collection (in the order the collection was showing, going round from the last to the first). Hover one to see which album it goes to. The album pauses, the tonearm goes back to its rest, and the record lifts onto the top of a jukebox wheel of your records spanning the page, the wheel turns one record that way, and the new one drops onto the platter as its album starts on Spotify.
  - With the record player switched off, you can also pick the record up off the platter and drag it anywhere: let go, and it lifts onto the top of the jukebox wheel, which then waits for you. Drag or swipe the wheel sideways to turn through your records (or use the arrow keys or the mouse wheel), tap a record further round to turn it to the top, and tap the record at the top to drop it onto the platter and start its album. Tapping anywhere else, or Escape, puts the record back. On phones and narrow windows, where the arrows would cover the record player, this is the way to change records.
  - Add the song that's currently playing to your playlists right from the record player.
  - Playlists can be set to rotate, so they only keep your newest songs.
- **Pressing:** Build your own records out of parts. Every item you earn (see below) lands on the page's parts shelf.
  - The shelf has tabs - **New** (everything you got since your last visit - the page opens on it when there's something new; those items also wear a New tag), then bases, patterns, effects and rare shards - with **Trade up** beside them and a search (name, colour or family) under them.
  - Drag a part onto the round mold (or tap it, or press Enter on it): up to 6 layers of any kinds over the base (the base never counts: a new one just swaps it, even with 6 layers on). The recipe under the shelf (shown once something is in the mold) shows the layers side by side, numbered from the top layer on the left down to the base (on phones a list, top layer first); opening the page selects the top layer. Select a part in the recipe (or tap the mold; tapping the same spot again goes a layer deeper) to turn it by dragging round the mold, with the ⟲ / ⟳ buttons or the arrow keys - every part but the base turns - and drag its card (or press Alt and an arrow key on it) to any other layer - a click on a card still just selects it: patterns, shards and effects can lie over each other in any order, only the base stays at the bottom. The ▶ button right of Press spins the record on the mold to see how it looks turning (it starts still; press again to stop, and it comes to rest upright). Remix rolls new marbling, splatter and break edges (a card's own dice, between its ⟲ / ⟳, only that part's); Clear sends everything back. Drag a selected part off the mold (or click the × on its card) to send it back to the shelf: the layer under it is selected next, so you can take them off one after another. Hover a card's layer number and it turns into an eye: click it to hide that layer on the mold for now (the eye shuts), and again to show it - hidden layers are still pressed, and nothing about it is saved.
  - **Undo** and **Redo** (the round arrows left of Remix under the mold, or Ctrl+Z / Ctrl+Shift+Z) step back and forth through every change to the record in the mold - parts added or taken off, turns, reordering, remixes, Clear, renaming. The history is for the record in the mold: it starts over once it's pressed, or another record is loaded or taken off, and it never brings back parts that have left the shelf meanwhile.
  - The record gets a name from its parts until you give it your own, and the half-built record is kept when you leave or reload.
  - **Press vinyl** (500 coins) plays a record press: the parts melt into a hot puck, a steel plate stamps it with a hiss of steam, the excess vinyl is trimmed off and the record cools into its colours. Name it by clicking its heading above the mold ("New vinyl" until named) and typing in place; left unnamed, it's named after its parts. It lands in **Your pressings**; clicking one there loads it into the mold, its name as the heading - click that to rename it. The trash bin, or dragging the record off the mold, takes it out again.
  - **Press onto an album** (straight after pressing, or later from Your pressings): pick an album from your album history, its cover drops onto the record's label, and the record joins your Collection as a custom vinyl.
  - Click a record in Your pressings to load it back into the mold: what's on it is locked, but you can add more parts and **Press vinyl** (500 coins) again to update it.
  - A search at the top of Your pressings finds records by name.
  - The **X** on a record in Your pressings deletes it for good, after asking: the parts and coins it was pressed from aren't given back.
  - **Trade up:** five spare bases, patterns or effects (copies beyond the first of each, not counting the mold's) turn into one random shard, which flies to the Parts shelf tab - the trade-up stays open for the next one. Shards can't be traded up; you can hold several copies of the same one.
- **Settings:** Export and import your data, choose the Concerts page's cities, manage the Google login and Drive sync, set your Gallery folder, Spotify playlists and Discogs username, and turn the sound effects on or off (and, while an album plays on the record player, the coin and item sounds on their own).
- **External tools:** The navbar also links to some other Spotify tools I like to use (including my own [Spotify Video Matcher](https://github.com/cide0/spotify-video-matcher)).

### Coins & Wheel of Fortune

- Coins are earned by opening album cases, marking albums as listened, going to concerts, adding setlists to playlists and more.
- The Wheel of Fortune in the navbar can be spun for free once a day and pays out coins, respins, a Pressing item, Mystery Vinyls or one of forty exclusive vinyls that can't be found anywhere else.
- Pressing items (record bases - never plain black, as Standard Black is always there - patterns, effects and rare broken shards of Mystery Vinyls) are earned by rating an album for the first time (albums you had already rated each paid one item once), going to a concert, putting a setlist on a playlist, every 10 minutes of listening on the Collection's record player, and on the Wheel of Fortune. Each one flies onto the navbar's Pressing tab (the menu button on phones), which pops as it lands.
- Animations and sound effects everywhere! :partying_face:

### Data & Sync

- All your data is stored in your browser's `localStorage`. There is no database, and no API key ever leaves the server.
- Once you log in to Google with Drive access, your data is synced between all your browsers via a hidden app folder in your Google Drive. It can be turned off in Settings.
- Your data can also be exported to a file and imported on another device.

Notes: The Google Drive sync never runs in local development, so a local setup can't touch the real data in your Drive.
Also, starting an album from the record player needs a Spotify Premium account (otherwise the album is just opened in Spotify).

## Setup

1. Create a new app in the Spotify Developer Dashboard: https://developer.spotify.com/dashboard and add a redirect URI for your app (e.g. `http://127.0.0.1:8080/callback` for local use).

2. Create a new project in the Google Cloud Console: https://console.cloud.google.com/
   - Enable the Google Calendar API and the Google Drive API for your project
   - Create an OAuth client ID (web application) and add a redirect URI for it (e.g. `http://127.0.0.1:8080/auth/google/callback` for local use)
   - Add the `calendar.events`, `drive.appdata` and `drive.metadata.readonly` scopes to your OAuth consent screen

3. Get API keys for the other services:
   - Ticketmaster: https://developer.ticketmaster.com/
   - Eventim needs no API key.
   - setlist.fm: https://www.setlist.fm/settings/api
   - Last.fm: https://www.last.fm/api/account/create
   - Discogs: Create a personal access token at https://www.discogs.com/settings/developers

4. Copy `.env.example` to `.env` and fill in your actual credentials (`make install` creates the `.env` for you if it doesn't exist yet):
   - `SPOTIFY_CLIENT_ID` - Your Spotify application client ID
   - `SPOTIFY_CLIENT_SECRET` - Your Spotify application client secret
   - `SPOTIFY_REDIRECT_URI` - The redirect URI from your Spotify app settings
   - `SESSION_SECRET` - A random secret used to sign the logins, run `make generate-secret` to create one
   - `TICKETMASTER_API_KEY` - Your Ticketmaster API key
   - `GOOGLE_CLIENT_ID` - Your Google OAuth client ID
   - `GOOGLE_CLIENT_SECRET` - Your Google OAuth client secret
   - `GOOGLE_REDIRECT_URI` - The redirect URI from your Google OAuth client settings
   - `SETLISTFM_API_KEY` - Your setlist.fm API key
   - `LASTFM_API_KEY` - Your Last.fm API key
   - `DISCOGS_TOKEN` - Your Discogs personal access token
   - `PORT` - Server port (default: 8080)

5. Run these make targets in order:
   - `make install`
   - `make up`

6. Open your browser and go to [Localhost on port 8080](http://127.0.0.1:8080) (or the port you specified in `.env`).

7. Log in to Spotify and fetch your followed artists with the refresh button in the navbar. To use the Discogs page, save your Discogs username in Settings (your collection has to be public).

## Make Targets

There are different make targets available to install and run this project:
- `make list` - List all available make targets.
- `make build-dev` - Build the Docker image.
- `make npm-install` - Install `npm` dependencies (inside the container).
- `make install` - Run `make build-dev` and `make npm-install`.
- `make up` - Start the container.
- `make down` - Stop the container.
- `make cleanup` - Cleanup all containers, images and volumes.
- `make generate-secret` - Print a random value to use as `SESSION_SECRET`.
