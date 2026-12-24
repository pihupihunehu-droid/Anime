'use strict'

const express = require('express')
const { addonBuilder, getRouter, publishToCentral } = require('stremio-addon-sdk')
const landingTemplate = require('stremio-addon-sdk/src/landingTemplate')
const blakite = require('./lib/blakite')

const ICON_URL = 'https://cdn.rafled.com/anime-icons/images/SCQns4FuDQOE.jpg'

const GENRE_OPTIONS = [
  'ORG',
  'Fandub',
  'Hindi Subbed',
  'Animation',
  'Action & Adventure',
  'Sci-Fi & Fantasy',
  'Comedy',
  'Drama',
  'Fantasy',
  'Mystery',
  'Adventure',
  'Science Fiction',
  'Romance',
  'Crime',
  'Family',
  'Action',
  'Thriller',
  'Horror',
  'War & Politics',
  'History',
  'Kids'
]

const EXTRA = [
  { name: 'search' },
  { name: 'skip' },
  { name: 'genre', options: GENRE_OPTIONS }
]

const manifest = {
  id: 'com.hiotaku.hindi.direct',
  version: '1.0.0',
  name: 'Hiotaku · Hindi Anime Direct',
  description: 'Hindi dubbed & fan-dubbed anime for Hiotaku / Stremio with direct HLS & MP4 streams (no embeds)',
  logo: ICON_URL,
  icon: ICON_URL,
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie', 'series'],
  idPrefixes: [blakite.ID_PREFIX],
  catalogs: [
    { type: 'movie', id: 'hindi-movies', name: 'Hindi Anime Movies', extra: EXTRA },
    { type: 'series', id: 'hindi-series', name: 'Hindi Anime Series', extra: EXTRA },
    { type: 'movie', id: 'hindi-dramas', name: 'Hindi Dramas', extra: EXTRA }
  ],
  behaviorHints: { configurable: false }
}

const builder = new addonBuilder(manifest)

const SOURCE_BY_CATALOG = {
  'hindi-movies': 'movies',
  'hindi-series': 'series',
  'hindi-dramas': 'dramas'
}

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const source = SOURCE_BY_CATALOG[id]
  if (!source) return { metas: [], cacheMaxAge: 3600 }

  let items = (await blakite.getCatalog()).filter((it) => it.source === source && it.type === type)

  const search = String(extra.search || '').trim().toLowerCase()
  if (search) {
    items = items.filter((it) =>
      it.name.toLowerCase().includes(search) ||
      it.genres.some((g) => g.toLowerCase().includes(search)) ||
      it.language.toLowerCase().includes(search)
    )
  }

  const genre = String(extra.genre || '').trim().toLowerCase()
  if (genre) {
    items = items.filter((it) =>
      it.language.toLowerCase().includes(genre) ||
      it.genres.some((g) => g.toLowerCase().includes(genre))
    )
  }

  const skip = Math.max(0, parseInt(extra.skip, 10) || 0)
  return { metas: items.slice(skip, skip + 100).map(blakite.toMetaPreview), cacheMaxAge: 3600 }
})

builder.defineMetaHandler(async ({ type, id }) => {
  const item = await blakite.getById(type, id)
  if (!item) throw new Error('Meta not found')
  return { meta: blakite.toMeta(item), cacheMaxAge: 3600 }
})

builder.defineStreamHandler(async ({ type, id }) => {
  const streams = await blakite.getStreams(type, id)
  return { streams, cacheMaxAge: 600 }
})

const addon = builder.getInterface()
const app = express()

// Health check for Render / uptime monitors and Hiotaku
app.get('/healthz', (_, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.json({
    status: 'ok',
    id: manifest.id,
    version: manifest.version,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  })
})

app.use((_, res, next) => {
  if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'max-age=3600, public')
  next()
})

app.use(getRouter(addon))

app.get('/', (_, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(landingTemplate(manifest))
})

const PORT = Number(process.env.PORT) || 7000
const HOST = process.env.HOST || '0.0.0.0'

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`HTTP addon accessible at: http://127.0.0.1:${PORT}/manifest.json`)
    console.log(`Health check: http://127.0.0.1:${PORT}/healthz`)
    if (process.env.PUBLISH_TO_CENTRAL) {
      publishToCentral(`https://${process.env.PUBLIC_HOST}/manifest.json`)
    }
  })
}

module.exports = { manifest, addon, app }
