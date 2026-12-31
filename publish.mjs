#!/usr/bin/env node
// Publishes at most one due post to Instagram per run.
//
//   node publish.mjs           test mode: checks everything, posts nothing
//   node publish.mjs --live    posts for real (needs IG_ACCESS_TOKEN)
//
// posts/<yyyy-mm-dd>-<name>/
//   caption.md, slide-1.jpg ... slide-10.jpg
//   status.json   written here before posting; a post that has one is never tried again

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const ACCOUNT_ID = '17841474858270615'
const USERNAME = 'celindagoddess'
const API = process.env.IG_API_URL || 'https://graph.facebook.com/v27.0'
const TOKEN = process.env.IG_ACCESS_TOKEN?.trim()
const LIVE = process.argv.includes('--live')

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

async function api(method, path, params) {
  const query = new URLSearchParams(params)
  const res = await fetch(`${API}/${path}${method === 'GET' ? `?${query}` : ''}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}` },
    body: method === 'GET' ? undefined : query,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) {
    const reason = String(data.error?.message ?? '').replaceAll(TOKEN, '***')
    throw new Error(`${method} ${path}: HTTP ${res.status} ${reason}`)
  }
  return data
}

async function waitUntilReady(id) {
  for (let i = 0; i < 30; i++) {
    const { status_code: status } = await api('GET', id, { fields: 'status_code' })
    if (status === 'FINISHED') return
    if (status === 'ERROR' || status === 'EXPIRED') throw new Error(`Instagram rejected ${id}: ${status}`)
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
  throw new Error(`Instagram did not finish processing ${id}`)
}

function pickPost() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())
  const pending = readdirSync('posts')
    .filter((name) => /^\d{4}-\d{2}-\d{2}-/.test(name) && !existsSync(`posts/${name}/status.json`))
    .sort()
  const due = pending.find((name) => name.slice(0, 10) <= today)
  return { today, due, next: pending[0] }
}

function load(name) {
  const caption = readFileSync(`posts/${name}/caption.md`, 'utf8').replace(/^\uFEFF/, '').trim()
  const count = readdirSync(`posts/${name}`).filter((file) => file.endsWith('.jpg')).length
  if (!caption) throw new Error('Empty caption')
  if (caption.length > 2200) throw new Error(`Caption is ${caption.length} characters (max 2200)`)
  if ((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) throw new Error('More than 30 hashtags')
  if (count < 1 || count > 10) throw new Error(`${count} images (needs 1 to 10)`)

  const base = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/${git('rev-parse', 'HEAD')}`
  const images = Array.from({ length: count }, (_, i) => `slide-${i + 1}.jpg`)
  for (const file of images) {
    if (!existsSync(`posts/${name}/${file}`)) throw new Error(`Missing ${file}`)
  }
  return { caption, images: images.map((file) => `${base}/posts/${name}/${file}`) }
}

async function checkImages(images) {
  for (const link of images) {
    const res = await fetch(link, { method: 'HEAD' })
    const type = res.headers.get('content-type') ?? 'unknown'
    if (!res.ok || !type.startsWith('image/jpeg')) {
      throw new Error(`Not a reachable JPEG (HTTP ${res.status}, ${type}): ${link}`)
    }
  }
}

async function checkAccount() {
  const { username } = await api('GET', ACCOUNT_ID, { fields: 'username' })
  if (username !== USERNAME) throw new Error(`Token opens @${username}, expected @${USERNAME}`)
}

async function publish({ caption, images }) {
  const media = (params) => api('POST', `${ACCOUNT_ID}/media`, params)
  let container
  if (images.length === 1) {
    container = await media({ image_url: images[0], caption })
  } else {
    const children = []
    for (const link of images) {
      const { id } = await media({ image_url: link, is_carousel_item: 'true' })
      await waitUntilReady(id)
      children.push(id)
    }
    container = await media({ media_type: 'CAROUSEL', children: children.join(','), caption })
  }
  await waitUntilReady(container.id)
  return (await api('POST', `${ACCOUNT_ID}/media_publish`, { creation_id: container.id })).id
}

function saveStatus(name, status) {
  const file = `posts/${name}/status.json`
  writeFileSync(file, `${JSON.stringify({ ...status, at: new Date().toISOString() }, null, 2)}\n`)
  git('add', file)
  git('commit', '-m', `${status.status}: ${name}`)
  git('push')
}

async function main() {
  const { today, due, next } = pickPost()
  const name = due ?? (LIVE ? undefined : next)
  console.log(`Today: ${today}. Due: ${due ?? 'nothing'}. Next: ${next ?? 'nothing'}.`)

  if (TOKEN) {
    await checkAccount()
    console.log(`Token works for @${USERNAME}.`)
  } else if (LIVE) {
    throw new Error('IG_ACCESS_TOKEN is missing')
  } else {
    console.log('No IG_ACCESS_TOKEN yet.')
  }
  if (!name) return

  const post = load(name)
  await checkImages(post.images)
  console.log(`${name}: ${post.images.length} images and caption are valid.`)
  if (!LIVE) return console.log('TEST MODE, nothing posted.')

  // Saved first: if anything fails after this, the post is not repeated.
  saveStatus(name, { status: 'publishing' })
  let mediaId
  try {
    mediaId = await publish(post)
  } catch (error) {
    saveStatus(name, { status: 'failed', error: error.message })
    throw error
  }
  console.log(`Posted ${name}. Media id: ${mediaId}`)
  saveStatus(name, { status: 'posted', mediaId })
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
