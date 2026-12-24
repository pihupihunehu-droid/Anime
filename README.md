# Hiotaku Hindi Anime Direct

Stremio-compatible addon that exposes the Hindi catalog of Hello Anime / Blakite (`blakiteapi.xyz`) with direct HLS and MP4 stream URLs. It is intended for Hiotaku and Stremio clients that support the Stremio add-on protocol. No embed player or iframe is returned in the stream response.

## Features

- Three Hindi catalogs (movies, series, dramas) filtered to `ORG`, `Fandub`, and `Hindi Subbed` entries, with `search`, `skip`, and `genre` extras.
- Metadata with poster, backdrop, synopsis, genres, release year, and full episode lists built from each season's `totalEpisodes` (union with `rid` entries). Episodes with no upstream stream return an empty `streams` array rather than a broken URL.
- Direct CDN stream URLs built from the upstream `dataId`, `format`, `qid`, and byte `ranges`: HLS playlists for `M3U8` sources and progressive MP4 for `MP4` sources, sorted highest quality first.
- Health endpoint (`/healthz`) for process monitoring and Render health checks.
- Landed install page generated from the manifest.

## Architecture

```mermaid
flowchart LR
  Client[Hiotaku / Stremio client] -->|HTTP JSON| Addon[this addon]
  Addon -->|getAllAnime.php| Catalog[blakiteapi.xyz]
  Addon -->|get.php| StreamMeta[blakiteapi.xyz]
  Addon -->|direct HLS / MP4 URL| Client
  Client -->|media request| CDN[hugh.cdn.rumble.cloud]
```

The addon is stateless. Catalog data and resolved stream metadata are cached in memory for 5 minutes, and all HTTP responses use `Cache-Control: max-age=300, public` (except `/healthz`, which is `no-store`). No database or persistent storage is used.

## Technology Stack

- Node.js 18–26 (pinned to `22.22.1` for deployment via `.node-version` and `render.yaml`)
- `express` 4 and `stremio-addon-sdk` 1.6.10
- Native `fetch` for upstream HTTP requests

## Prerequisites

- Node.js 18 or newer and npm.
- Network access to `blakiteapi.xyz` and `hugh.cdn.rumble.cloud`.

## Installation

```bash
git clone https://github.com/pihupihunehu-droid/Anime.git
cd Anime
npm install
npm start
```

On filesystems that do not support symlinks (such as Android `/sdcard` FUSE), use `npm install --no-bin-links`.

The server binds to `0.0.0.0:7000` by default and prints the local manifest URL on startup.

## Configuration

Environment variables are read directly by `index.js`. No `.env` loader is bundled; set them in the process environment or in the hosting platform's settings.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `7000` | HTTP listening port; Render injects this automatically. |
| `HOST` | No | `0.0.0.0` | Bind address. |
| `PUBLISH_TO_CENTRAL` | No | unset | When set to a non-empty value at startup, calls `publishToCentral` with `https://<PUBLIC_HOST>/manifest.json`. |
| `PUBLIC_HOST` | Only with `PUBLISH_TO_CENTRAL` | unset | Public hostname used for the Stremio community add-on submission. |

`render.yaml` also sets `NODE_VERSION=22.22.1` (matching [.node-version](.node-version)), `NODE_ENV=production`, and `HOST=0.0.0.0`; the application code does not read `NODE_VERSION` or `NODE_ENV`. `PORT` is injected by Render and must not be hardcoded in the Blueprint.

No credentials or API keys are required.

## Usage

Open `http://localhost:7000/` to use the generated install page, or install `http://localhost:7000/manifest.json` (desktop Stremio: `stremio://localhost:7000/manifest.json`). Stremio Web and mobile clients require the addon to be served over HTTPS. For a local tunnel, use a tool such as `cloudflared` and install the resulting `https://<host>/manifest.json` URL.

## API Reference

All responses include `Access-Control-Allow-Origin: *`. Item IDs use the `ha:` prefix; episode video IDs append `:{season}:{episode}`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/manifest.json` | Add-on manifest (`id`, `logo`, `resources`, `types`, `catalogs`). |
| GET | `/healthz` | Liveness check for Render: `{"status":"ok","id":"com.hiotaku.hindi.direct","version":"1.0.0","uptime":0,"timestamp":"..."}`. Does not query upstream services. |
| GET | `/` | HTML install page. |
| GET | `/catalog/movie/hindi-movies.json` | Hindi movie previews (100 per page). |
| GET | `/catalog/series/hindi-series.json` | Hindi series previews (100 per page). |
| GET | `/catalog/movie/hindi-dramas.json` | Hindi drama previews (100 per page). |
| GET | `/meta/{type}/ha:{tmdbId}.json` | Full metadata; series responses include `videos`. |
| GET | `/stream/movie/ha:{tmdbId}.json` | Direct streams for a movie. |
| GET | `/stream/series/ha:{tmdbId}:{season}:{episode}.json` | Direct streams for a series episode. |

Catalog routes accept `extra` path segments: `search=<query>`, `skip=<offset>`, and `genre=<value>`. Multiple extras are separated by `&` (for example `/catalog/series/hindi-series/search=dragon&genre=Action.json`).

Stream URLs are constructed from the `dataId`, `format`, `qid`, and `ranges` fields returned by `https://blakiteapi.xyz/api/get.php`:

- `M3U8`: `https://hugh.cdn.rumble.cloud/video/{dataId}.{code}.tar?r_file=chunklist.m3u8&r_type=application%2Fvnd.apple.mpegurl&r_range={start-end}`
- `MP4`: `https://hugh.cdn.rumble.cloud/video/{dataId}.{code}.mp4`

Quality codes are `240=oaa`, `360=baa`, `480=caa`, `720=gaa`, `1080=haa`. HLS streams set `behaviorHints.notWebReady: true`; MP4 streams allow direct web playback. Each quality has a `bingeGroup` so the selected quality persists between episodes.

Upstream endpoints discovered during development are documented in [helloanime_endpoints.json](helloanime_endpoints.json).

Examples:

```bash
curl http://localhost:7000/healthz
curl 'http://localhost:7000/catalog/series/hindi-series/search=first%20dragon.json'
curl http://localhost:7000/meta/series/ha:105869.json
curl http://localhost:7000/stream/series/ha:105869:1:1.json
curl http://localhost:7000/stream/movie/ha:012477.json
```

## Deployment

[render.yaml](render.yaml) defines a Render Blueprint for a single free Node web service named `hiotaku-hindi-direct` in the `singapore` region, deploying the `main` branch on every commit (`autoDeployTrigger: commit`). It runs `npm ci --omit=dev` at build time and `npm start` at runtime, with `/healthz` as the HTTP health check. Render injects `PORT` automatically; no secrets or custom domains are configured.

To deploy, in Render choose **New + → Blueprint** and select `pihupihunehu-droid/Anime`; Render reads `render.yaml` and creates the web service automatically. Do not use **New Static Site** — this project runs a Node/Express server and has no static build output or publish directory.

If configuring manually instead of using the Blueprint, choose **New + → Web Service** with:

| Field | Value |
| --- | --- |
| Runtime | Node |
| Branch | `main` |
| Root Directory | leave blank |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` |
| Health Check Path | `/healthz` |
| Environment Variables | `NODE_VERSION=22.22.1`, `NODE_ENV=production`, `HOST=0.0.0.0` (`PORT` is injected by Render) |

The addon manifest will be available at `https://hiotaku-hindi-direct.onrender.com/manifest.json` (the exact `onrender.com` subdomain is assigned by Render).

## Limitations

- Stream availability and quality ranges depend on third-party upstream services; individual range entries returned by `get.php` may be expired or unplayable even when the endpoint responds successfully. Episodes missing from `get.php` (for example `The Ramparts of Ice` S1E7/S1E8) also return an empty `dataId` on Blakite's own embed page and yield `streams: []`. The legacy Ruby (`rubyvidhub.com`) fallback referenced in old Hello Anime scripts is no longer usable: it redirects to a different host with Cloudflare 403 on embed paths, and the current streaming page does not provide Ruby EID data.
- Metadata is sourced from the upstream catalog; TMDB IDs are used as internal item IDs and are not IMDb IDs.
- No automated test suite or CI workflow is configured yet.

## Security

No credentials are stored in the repository. The addon does not require authentication and does not proxy arbitrary user-supplied URLs; upstream hostnames and CDN paths are fixed in `lib/blakite.js`.

## License

`package.json` declares `MIT`, but no `LICENSE` file is included in the repository yet.
