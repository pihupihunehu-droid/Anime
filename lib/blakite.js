'use strict'

const API_BASE = 'https://blakiteapi.xyz'
const CDN_BASE = 'https://hugh.cdn.rumble.cloud/video/'
const ID_PREFIX = 'ha:'

const QUALITY_CODES = { 240: 'oaa', 360: 'baa', 480: 'caa', 720: 'gaa', 1080: 'haa' }
const QUALITY_ORDER = [240, 360, 480, 720, 1080]

const CATALOG_TTL = 30 * 60 * 1000
const STREAM_TTL = 5 * 60 * 1000

let catalogCache = { data: null, ts: 0 }
const streamCache = new Map()

async function fetchJson(url, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'HelloAnimeHindiStremioAddon/1.0' }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

// Hindi catalog = ORG (Hindi Dubbed), Fandub (Hindi Fan Dubbed), Hindi Subbed
function isHindi(language) {
  return /hindi|\bORG\b|fan\s?dub/i.test(String(language || ''))
}

async function getCatalog(force = false) {
  if (!force && catalogCache.data && Date.now() - catalogCache.ts < CATALOG_TTL) {
    return catalogCache.data
  }
  const json = await fetchJson(`${API_BASE}/api/getAllAnime.php`)
  if (!json || !json.success || !json.data) {
    throw new Error('Invalid response from getAllAnime.php')
  }

  const items = []
  for (const [source, kind] of [['movies', 'movie'], ['series', 'series'], ['dramas', 'movie']]) {
    const bucket = json.data[source] || {}
    for (const [tmdbId, raw] of Object.entries(bucket)) {
      if (!isHindi(raw.language)) continue
      const tmdb = raw.TMDB_DATA || {}
      const images = raw.IMAGES || {}
      items.push({
        id: ID_PREFIX + tmdbId,
        tmdbId: String(tmdbId),
        type: kind,
        source,
        name: raw.title || 'Unknown',
        language: raw.language || '',
        poster: images.poster || '',
        background: images.backdrop || images.poster || '',
        description: typeof tmdb.synopsis === 'string' ? tmdb.synopsis : '',
        genres: Array.isArray(tmdb.genres) ? tmdb.genres : [],
        releaseInfo: tmdb.releaseDate ? String(tmdb.releaseDate).slice(0, 4) : '',
        seasons: raw.seasons || {}
      })
    }
  }

  catalogCache = { data: items, ts: Date.now() }
  return items
}

async function getById(type, id) {
  if (typeof id !== 'string' || !id.startsWith(ID_PREFIX)) return null
  const tmdbId = id.slice(ID_PREFIX.length).split(':')[0]
  const items = await getCatalog()
  return items.find((it) => it.tmdbId === tmdbId && it.type === type) || null
}

function toMetaPreview(item) {
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    poster: item.poster,
    posterShape: 'poster',
    genres: item.genres,
    releaseInfo: item.releaseInfo
  }
}

function buildVideos(item) {
  if (item.type !== 'series') return []
  const videos = []
  const seasons = Object.keys(item.seasons || {}).sort((a, b) => Number(a) - Number(b))
  for (const s of seasons) {
    const seasonData = item.seasons[s] || {}
    const rid = seasonData.rid || {}
    // totalEpisodes is authoritative; `rid` only lists a subset of recently added episodes.
    const total = Math.min(Math.max(Number(seasonData.totalEpisodes) || 0, 0), 1000)
    const episodeSet = new Set()
    for (let i = 1; i <= total; i++) episodeSet.add(i)
    for (const key of Object.keys(rid)) {
      const n = Number(key)
      if (Number.isInteger(n) && n > 0) episodeSet.add(n)
    }
    const episodes = [...episodeSet].sort((a, b) => a - b)
    for (const ep of episodes) {
      videos.push({
        id: `${item.id}:${s}:${ep}`,
        title: `Episode ${ep}`,
        season: Number(s),
        episode: ep
      })
    }
  }
  return videos
}

function toMeta(item) {
  return {
    ...toMetaPreview(item),
    background: item.background,
    description: item.description,
    videos: buildVideos(item)
  }
}

function parseStreamId(type, id) {
  if (typeof id !== 'string' || !id.startsWith(ID_PREFIX)) return null
  const rest = id.slice(ID_PREFIX.length)
  if (type === 'movie') return { tmdbId: rest }
  const parts = rest.split(':')
  if (parts.length >= 3) return { tmdbId: parts[0], season: parts[1], episode: parts[2] }
  return { tmdbId: parts[0], season: '1', episode: '1' }
}

async function getEpisodeData(tmdbId, season, episode) {
  const key = `${tmdbId}|${season || ''}|${episode || ''}`
  const cached = streamCache.get(key)
  if (cached && Date.now() - cached.ts < STREAM_TTL) return cached.data

  const url = season && episode
    ? `${API_BASE}/api/get.php?id=${encodeURIComponent(`${season}-${episode}`)}&tmdbId=${encodeURIComponent(tmdbId)}`
    : `${API_BASE}/api/get.php?tmdbId=${encodeURIComponent(tmdbId)}`

  const json = await fetchJson(url)
  if (!json || !json.success || !json.data || !json.data.dataId) return null
  streamCache.set(key, { data: json.data, ts: Date.now() })
  return json.data
}

// Builds direct CDN URLs from dataId / format / ranges (no embed player involved)
function buildDirectStreams(data) {
  const dataId = data.dataId
  const format = String(data.format || '').toUpperCase()
  const label = data.language || 'Hindi'
  const streams = []

  if (format === 'M3U8' && data.ranges) {
    const qualities = []
    for (const line of String(data.ranges).split(/\r?\n/)) {
      const m = line.match(/(\d+-\d+)\s*\(\s*(\d+)\s*p\s*\)/i)
      if (!m) continue
      const code = QUALITY_CODES[Number(m[2])]
      if (code) qualities.push({ height: Number(m[2]), range: m[1], code })
    }
    // Highest quality first so Stremio auto-selects the best available stream
    for (const q of qualities.sort((a, b) => b.height - a.height)) {
      streams.push({
        name: `HindiAnime ${q.height}p (Direct HLS)`,
        description: `${label} · ${q.height}p · direct CDN`,
        url: `${CDN_BASE}${dataId}.${q.code}.tar?r_file=chunklist.m3u8` +
          `&r_type=application%2Fvnd.apple.mpegurl&r_range=${q.range}`,
        behaviorHints: {
          notWebReady: true,
          bingeGroup: `helloanime-hindi-hls-${q.height}`
        }
      })
    }
  } else if (format === 'MP4') {
    const qid = Math.min(Number(data.qid) || QUALITY_ORDER.length, QUALITY_ORDER.length)
    for (let i = qid - 1; i >= 0; i--) {
      const height = QUALITY_ORDER[i]
      const code = QUALITY_CODES[height]
      streams.push({
        name: `HindiAnime ${height}p (Direct MP4)`,
        description: `${label} · ${height}p · direct CDN`,
        url: `${CDN_BASE}${dataId}.${code}.mp4`,
        behaviorHints: { bingeGroup: `helloanime-hindi-mp4-${height}` }
      })
    }
  }

  return streams
}

async function getStreams(type, id) {
  const parsed = parseStreamId(type, id)
  if (!parsed) return []
  const data = await getEpisodeData(parsed.tmdbId, parsed.season, parsed.episode)
  return data ? buildDirectStreams(data) : []
}

module.exports = {
  ID_PREFIX,
  getCatalog,
  getById,
  getStreams,
  toMetaPreview,
  toMeta,
  buildDirectStreams
}
