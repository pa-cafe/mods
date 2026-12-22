import { setInterval, clearInterval } from 'node:timers'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const block = 512 * 1024
const maxAudio = 32 * 1024 * 1024
const maxPacket = 1024 * 1024

function word(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}

export function previewSource(port, request = fetch) {
  const ports = Array.isArray(port) ? port : [port]
  const local = async (path, target = ports[0]) => {
    const response = await request('http://127.0.0.1:' + target + path, { redirect:'error', signal:AbortSignal.timeout(15000) })
    if (!response.ok) throw Error('Source offline')
    return response
  }
  let reviewToken, current, audio, urgent, playing, pipeline
  async function frame(key, index, target) {
    const response = await local('/' + key + '/frame/' + index, target)
    if (response.headers.get('content-type') !== 'image/jpeg') throw Error('Invalid frame')
    const jpeg = Buffer.from(await response.arrayBuffer())
    if (!jpeg.length || jpeg.length + 20 > maxPacket) throw Error('Invalid frame size')
    return jpeg
  }
  function prefetch(key, start) {
    if (pipeline?.key !== key || pipeline.next !== start) {
      pipeline = { key, origin:start, next:start, scheduled:start, frames:new Map(), lanes:ports.map(() => Promise.resolve()) }
    }
    const run = pipeline
    const limit = Math.min(current.frames, start + 24)
    while (run.scheduled < limit) {
      const index = run.scheduled++
      const lane = Math.floor((index - run.origin) % 8 * ports.length / 8)
      const work = run.lanes[lane].then(() => {
        if (pipeline === run) return frame(key, index, ports[lane])
      }).catch(() => undefined)
      run.frames.set(index, work)
      run.lanes[lane] = work
    }
    return run
  }
  async function metadata() {
    const {revision, fps, frames, movie, editable, cues, token} = await (await local('/meta')).json()
    if (!/^[a-f0-9]{64}$/.test(revision) || !Number.isSafeInteger(frames) || frames < 1 || !Number.isFinite(fps) || fps < 1 || fps > 240) throw Error('Invalid composition')
    reviewToken = editable === true && typeof token === 'string' ? token : undefined
    if (current?.revision !== revision) {
      pipeline = undefined
      if (movie === true) void local('/' + revision + '/movie/0').then(response => response.body?.cancel()).catch(() => {})
      const wav = await local('/' + revision + '/audio')
      const size = Number(wav.headers.get('content-length'))
      if (wav.headers.get('content-type') !== 'audio/wav' || !size || size > maxAudio) throw Error('Invalid track')
      const bytes = Buffer.from(await wav.arrayBuffer())
      if (bytes.length !== size) throw Error('Incomplete track')
      audio = bytes
      current = {revision, fps, frames, ...(movie === true && {movie:true}),
        ...(reviewToken && Array.isArray(cues) && Buffer.byteLength(JSON.stringify(cues)) < 256 * 1024 && {cues}), audioHash:createHash('sha256').update(bytes).digest('hex'), audioBytes:size}
    }
    return Buffer.from(JSON.stringify(current))
  }
  async function handle(message, send) {
    if (typeof message !== 'string' || message.length > 512) return
    const match = /^([a-f0-9]{16}):(meta|([a-f0-9]{64})\/(audio|frame|play|movie|caption|draft)\/(\d{1,10})(?:\/(\d{1,10})\/([^\r\n]{1,160}))?)$/.exec(message)
    if (!match) return
    const [, id, path, key, type, index, at, text] = match
    const start = Number(index)
    const reply = data => send(Buffer.concat([Buffer.from(id), data]))
    try {
      if (path === 'meta') return reply(await metadata())
      if (!current) throw Error('Not ready')
      if (type === 'caption' || type === 'draft') {
        const cue = current.cues?.[start]
        const n = Number(at)
        if (!reviewToken || key !== current.revision || !text?.trim() || !cue || n >= current.frames ||
            n < Math.round(cue[0] * current.fps) || n >= Math.round(cue[1] * current.fps)) throw Error('Invalid caption')
        const res = await request('http://127.0.0.1:' + ports[0] + '/' + key + '/' + type, {
          method:'POST', redirect:'error', signal:AbortSignal.timeout(10000), headers:{'X-Review':reviewToken,'Content-Type':'application/json'},
          body:JSON.stringify({index:start, frame:n, text}),
        })
        if (!res.ok) throw Error('Caption changed')
        const data = Buffer.from(await res.arrayBuffer())
        if (type === 'caption') {
          if (!/^[a-f0-9]{64}$/.test(data.toString())) throw Error('Invalid receipt')
          return reply(data)
        }
        if (!data.length || data.length + 20 > maxPacket || res.headers.get('content-type') !== 'image/jpeg') throw Error('Invalid draft')
        return reply(Buffer.concat([word(data.length),data]))
      }
      if (text) throw Error('Invalid request')
      if (type === 'movie') {
        if (!current.movie || key !== current.revision || start >= 64 * 1024 * 1024) throw Error('Invalid movie')
        const part = await local('/' + key + '/movie/' + start)
        if (part.status === 202) return reply(word(0))
        const bytes = Buffer.from(await part.arrayBuffer())
        if (bytes.length <= 4 || bytes.length > block + 4 || part.headers.get('content-type') !== 'application/octet-stream') throw Error('Invalid segment')
        return reply(bytes)
      }
      if (type === 'audio') {
        if (key !== current.audioHash || start >= audio.length) throw Error('Track changed')
        return reply(audio.subarray(start, start + block))
      }
      if (key !== current.revision || start >= current.frames) throw Error('Frame changed')
      if (type === 'frame') {
        urgent = id
        playing = undefined
        pipeline = undefined
        const jpeg = await frame(key, start, ports[0])
        if (urgent === id) reply(Buffer.concat([word(jpeg.length), jpeg]))
        return
      }
      playing = id
      const run = prefetch(key, start)
      const pieces = []
      let length = 16
      const end = Math.min(current.frames, start + 8)
      for (let i = start; i < end; i++) {
        const jpeg = await run.frames.get(i)
        if (playing !== id) return
        if (!jpeg || run !== pipeline) throw Error('Preview interrupted')
        length += 4 + jpeg.length
        if (length > maxPacket) break
        pieces.push(word(jpeg.length), jpeg)
        run.frames.delete(i)
        run.next++
      }
      reply(Buffer.concat(pieces))
    } catch { reply(Buffer.alloc(0)) }
  }
  let running = false, pending
  return async (message, send) => {
    if (typeof message !== 'string' || !message.includes('/frame/')) return handle(message, send)
    pending = {message, send}
    if (running) return
    running = true
    try {
      while (pending) {
        const item = pending
        pending = undefined
        await handle(item.message, item.send)
      }
    } finally { running = false }
  }
}

export function previewPort(folder, project, task) {
  if (!/^[a-f0-9-]{36}$/.test(project)) return
  const file = join(folder, '.pa-cafe-preview-' + project + '.json')
  try {
    const info = lstatSync(file)
    if (!info.isFile() || info.size > 1024) return
    const value = JSON.parse(readFileSync(file,'utf8'))
    const ports = [value.port, ...(value.extraPorts ?? [])]
    if (value.taskId !== task || ports.length > 4 || !ports.every(n => Number.isInteger(n) && n >= 1024 && n <= 65535)) return
    return ports.length === 1 ? value.port : ports
  } catch { return }
}

export async function publishPreview({ url, protocols, port, active }) {
  let failures = 0
  while (active()) {
    const source = port()
    if (!source) { await delay(1500); continue }
    const handle = previewSource(source)
    void handle('0000000000000000:meta', () => {})
    const code = await new Promise(resolve => {
      const socket = new globalThis.WebSocket(url, protocols)
      const check = setInterval(() => {
        if (!active() || JSON.stringify(port()) !== JSON.stringify(source)) socket.close(1000)
      }, 1500)
      socket.onmessage = event => {
        failures = 0
        void handle(event.data, bytes => {
          if (socket.readyState === 1 && socket.bufferedAmount < 2 * maxPacket) socket.send(bytes)
        })
      }
      socket.onerror = () => socket.close()
      socket.onclose = e => { clearInterval(check); resolve(e.code) }
    })
    if (code === 1008 || code === 4001 || ++failures > 8) return
    await delay(Math.min(15000, 500 * 2 ** failures))
  }
}
