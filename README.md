<h1 align="center">
  <img src="docs/banner.jpg" alt="RailScanner: find your train, anywhere in India" width="100%">
</h1>

<p align="center">
  <a href="https://railscanner-02xt.onrender.com"><b>Open the site</b></a>
  &nbsp;·&nbsp;
  <a href="#run-it">Run it</a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#keyboard-shortcuts">Shortcuts</a>
  &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a>
  &nbsp;·&nbsp;
  <a href="#build">Build</a>
  &nbsp;·&nbsp;
  <a href="#host-it">Host it</a>
  &nbsp;·&nbsp;
  <a href="#data-and-credits">Data and credits</a>
</p>

<p align="center">
  A journey planner and railway map for India.<br>
  Search about 6,000 trains and 8,700 stations, with the quickest trips first.
</p>

<p align="center">
  <a href="https://railscanner-02xt.onrender.com"><img src="https://img.shields.io/badge/Open-RailScanner-ffc813?style=for-the-badge&labelColor=141a46" alt="Open RailScanner"></a><br>
  <sub>It runs on a free server that sleeps when nobody is visiting, so the first page can take about a minute.</sub>
</p>

![The network map, with main lines drawn darker and thicker](docs/network-map.jpg)

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer. [Python 3](https://www.python.org) is needed only for timetable updates.

```sh
git clone https://github.com/Sri8397/india-railway-map.git
cd india-railway-map
npm install
npm start
```

Then open <http://127.0.0.1:3456>. The map and timetables are in the repository, so there is nothing else to download.

### Settings

| Variable | What it does |
| --- | --- |
| `PORT` | The port to use. The default is `3456` |
| `HOST` | The address to listen on. The default, `127.0.0.1`, is for this computer only; a hosted copy needs `0.0.0.0` |
| `TIMETABLE_UPDATES=off` | Stops the [background timetable checks](#timetable-updates) |
| `SITE_URL` | The public address, such as `https://example.com`, for search engines and link previews. Render sets its own |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Turn on the [AI](#ai). Without them, its parts of the site stay hidden |
| `CLOUDFLARE_MODEL` | Another Workers AI model that can call tools. The default is `@cf/google/gemma-4-26b-a4b-it` |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | A [Turso](https://turso.tech) database for the visitor count, in place of a file. Needed on Render, which loses files |
| `SAVED_DIR` | The folder for what the server saves: timetable updates and, without Turso, the visitor count. The default is `saved` |

## Features

| | |
| --- | --- |
| **Journeys** | Direct trains and trips with one or two changes, ranked by total time |
| **Travel date** | Only trains that run that day, or search any day |
| **Say it your way** | Type a trip as a sentence, such as "kal Pune se Nagpur, direct only", in English, Hindi or Hinglish |
| **Enquiry** | Ask about trains, stops and times in a chat |
| **Changes** | At least 40 minutes between trains |
| **Nearby stations** | Also looks at well-served stations within 25 km, and shows the distance |
| **Tickets** | Links to ixigo, ConfirmTkt and IRCTC. RailScanner sells no tickets and shows no fares |
| **Network map** | Tracks across the country, with more stations as you zoom in |
| **Trains** | Route on the map, every stop, running days, and `+1` or `+2` for trains that run past midnight |
| **Stations** | Every train that starts, ends or passes there |
| **Zones** | Filter the map by any of the 17 railway zones |
| **Night mode** | The railway switch in the header changes the whole site, map included |

| Journeys | A train's route |
| --- | --- |
| ![Trips from New Delhi to Mumbai Central, quickest first](docs/journeys.jpg) | ![The route, times and running days of train 12952](docs/train.jpg) |

| Night mode |
| --- |
| ![The network map in night mode](docs/night-map.jpg) |

## Keyboard shortcuts

On the network map:

| Key | Action |
| --- | --- |
| <kbd>/</kbd> | Search |
| <kbd>P</kbd> / <kbd>A</kbd> | Plan a journey / all trains |
| <kbd>Z</kbd> | Choose a zone |
| <kbd>T</kbd> | Day or night |
| <kbd>G</kbd> / <kbd>I</kbd> | Go to the map / the side panel |
| <kbd>↑</kbd> <kbd>↓</kbd> or <kbd>J</kbd> <kbd>K</kbd> | Move through a list |
| <kbd>C</kbd> / <kbd>R</kbd> | Clear the train route / reset the map |
| <kbd>Backspace</kbd> / <kbd>Esc</kbd> | Back / close |
| <kbd>?</kbd> | Show all shortcuts |

## How it works

The front end is [Svelte 5](https://svelte.dev) with [MapLibre GL JS](https://maplibre.org), and the tracks are one [PMTiles](https://docs.protomaps.com/pmtiles/) file. A small Node.js server with no framework answers searches and serves the files.

Trips come from a backward profile connection scan in [`connection-scan.js`](lib/connection-scan.js), which is checked against brute force on random timetables.

### Timetable updates

While the server runs, it checks timetables and running days on ConfirmTkt in the background: one train per second, busiest first, then each train about once a week. If a page fails or looks wrong, the saved timetable stays. If the site refuses or stops answering, the checks pause for at least an hour.

Searches always use the saved data. The page for a chosen trip checks that trip's trains and says when a time has changed.

### AI

The sentence search and the Enquiry page use a model on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/). The model only understands words. [`ai.js`](lib/ai.js) looks up every train, stop and time in RailScanner's own data, and rejects an answer with a train number or time that no lookup returned. Answers can still be wrong.

To turn it on, put your Cloudflare account ID and a Workers AI token in a `.env` file, which Git ignores, or in your host's settings. The token stays on the server. What visitors type is sent to Cloudflare.

Cloudflare's free plan gives 10,000 units ("neurons") a day. The server stops at 9,000, and each visitor gets 8 questions a minute and 60 a day. These counts start again when the server restarts. The journey search never needs the AI.

## Build

`npm start` builds the front end, compresses the map data and starts the server. To only build into `dist/`, run `npm run build`.

These checks need no network:

```sh
node scripts/test_connection_scan.js
node scripts/test_timetable_updater.js
node scripts/test_ai.js
node scripts/test_visits.js
python3 scripts/test_timetable_update.py
```

<details>
<summary>Where things are</summary>

| Path | Contents |
| --- | --- |
| `server.js` | The API and file server |
| `lib` | Journey search, timetable updates and the AI |
| `web` | The Svelte front end |
| `public/data` | Tracks, stations and borders for the map |
| `server_data` | Stations, trains and schedules for searches |
| `raw_data` | Running days and the Vande Bharat set |
| `saved` | What your server saves; not in the repository |
| `scripts` | Data preparation, timetable updates and checks |
| [`DESIGN.md`](DESIGN.md) | Colours, type and shapes |

</details>

<details>
<summary>Rebuild the data</summary>

`npm run prepare-data` makes the files in `public/data` and `server_data` again. It needs the large source downloads in `raw_data`, which are not in the repository: the railways export from [HDX](https://data.humdata.org/organization/hot/), and the trains, stations and schedules from [DataMeet](https://github.com/datameet/railways).

</details>

## Host it

[`render.yaml`](render.yaml) sets up a free server on [Render](https://render.com). In Render, choose **New**, then **Blueprint**, and pick your copy of this repository.

The free plan has limits:

- The site sleeps after 15 minutes without visitors, and takes about a minute to wake up.
- Whatever the server saved is lost when it sleeps, so timetable checks are off, and the visitor count needs a free [Turso](https://turso.tech) database: put its URL and a token in the settings above.

On a server with a permanent disk, set `SAVED_DIR` to a folder on that disk and leave timetable checks on. The server needs 512 MB of memory if you start it with `node --max-old-space-size=256 server.js`.

## Data and credits

| Data | Source |
| --- | --- |
| Tracks | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, through HDX, under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) |
| Stations and schedules | [DataMeet Railways](https://github.com/datameet/railways) (CC0) |
| Vande Bharat trains | [IVB](https://github.com/SyaamantakDas/IVB) (MIT) |
| Newer timetables and running days | [ConfirmTkt](https://www.confirmtkt.com) |
| State borders | [GADM](https://gadm.org), free for non-commercial use |
| Neighbouring countries | [Natural Earth](https://www.naturalearthdata.com) (public domain) |

Times can be wrong or out of date. Check with Indian Railways before you travel.

<sub>An independent project, not connected with Indian Railways, IRCTC or the ticket sites it links to.</sub>
