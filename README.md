# Hiotaku · Hindi Anime Direct (Stremio Addon)

Stremio-compatible addon built with `stremio-addon-sdk` for **Hiotaku**, using the **Hindi** catalog of Hello Anime / Blakite (`blakiteapi.xyz`), exposing **direct HLS (`.m3u8`) and MP4 CDN streams** — no embed iframes.

Icon: `https://cdn.rafled.com/anime-icons/images/SCQns4FuDQOE.jpg` (`logo` + legacy `icon` in manifest).

## Run locally

```bash
npm install --no-bin-links   # --no-bin-links needed on sdcard/FUSE filesystems
npm start
```

Open **http://localhost:7000/** and click **Install** (or `stremio://localhost:7000/manifest.json` on desktop). To use Stremio Web, the addon must be publicly reachable over HTTPS; e.g. via a tunnel (`cloudflared tunnel --url http://localhost:7000`), then install `https://<tunnel>/manifest.json`.

Set `PORT` to change the listening port. Set `PUBLISH_TO_CENTRAL=1 PUBLIC_HOST=your.host` to submit the manifest to Stremio's community addon collection.

Health check: `GET /healthz` → `{ status: "ok", id, version, uptime, timestamp }` (used by `render.yaml`).

## Deploy to Render

`render.yaml` is a Render Blueprint. Push this repo to GitHub, then in Render choose **New + → Blueprint** and select the `Anime` repository. Render auto-detects `render.yaml`, runs `npm install`, starts `npm start` on the injected `PORT`, and monitors `/healthz`. The resulting URL is `https://<service-name>.onrender.com/manifest.json`.

## What it serves

| Resource | Path | Source |
|---|---|---|
| Manifest | `/manifest.json` | static |
| Catalog | `/catalog/{movie\|series}/hindi-{movies\|series\|dramas}.json` | `https://blakiteapi.xyz/api/getAllAnime.php` (filtered to `ORG`, `Fandub`, `Hindi Subbed`) |
| Meta | `/meta/{type}/ha:{tmdbId}.json` | same catalog + `seasons`/`rid` → `videos` |
| Stream | `/stream/movie/ha:{tmdbId}.json` | `https://blakiteapi.xyz/api/get.php?tmdbId={tmdbId}` |
| Stream | `/stream/series/ha:{tmdbId}:{season}:{episode}.json` | `https://blakiteapi.xyz/api/get.php?id={season}-{episode}&tmdbId={tmdbId}` |

Catalog extras: `search`, `skip`, `genre` (Hindi language labels + TMDB genres).

## Direct stream construction

`api/get.php` returns `dataId`, `format`, `qid`, and byte `ranges`. Stream URLs point straight at `https://hugh.cdn.rumble.cloud/video/`:

- `M3U8`: `{CDN}{dataId}.{code}.tar?r_file=chunklist.m3u8&r_type=application%2Fvnd.apple.mpegurl&r_range={start-end}`
- `MP4`: `{CDN}{dataId}.{code}.mp4` (HTTP Range supported)

Quality codes: `240→oaa`, `360→baa`, `480→caa`, `720→gaa`, `1080→haa`. Highest quality is listed first; `bingeGroup` keeps the same quality across episodes.

## Quick check

```bash
curl http://localhost:7000/manifest.json
curl 'http://localhost:7000/catalog/series/hindi-series/search=first%20dragon.json'
curl http://localhost:7000/meta/series/ha:105869.json
curl http://localhost:7000/stream/series/ha:105869:1:1.json
curl http://localhost:7000/stream/movie/ha:012477.json
```
