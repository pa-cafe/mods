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
  let current, audio, urgent, playing
  async function metadata() {
    const {revision, fps, frames} = await (await local('/meta')).json()
    if (!/^[a-f0-9]{64}$/.test(revision) || !Number.isSafeInteger(frames) || frames < 1 || !Number.isFinite(fps) || fps < 1 || fps > 240) throw Error('Invalid composition')
    if (current?.revision !== revision) {
      const wav = await local('/' + revision + '/audio')
      const size = Number(wav.headers.get('content-length'))
      if (wav.headers.get('content-type') !== 'audio/wav' || !size || size > maxAudio) throw Error('Invalid track')
      const bytes = Buffer.from(await wav.arrayBuffer())
      if (bytes.length !== size) throw Error('Incomplete track')
      audio = bytes
      current = {revision, fps, frames, audioHash:createHash('sha256').update(bytes).digest('hex'), audioBytes:size}
    }
    return Buffer.from(JSON.stringify(current))
  }
  async function handle(message, send) {
    if (typeof message !== 'string' || message.length > 160) return
    const match = /^([a-f0-9]{16}):(meta|([a-f0-9]{64})\/(audio|frame|play)\/(\d{1,10}))$/.exec(message)
    if (!match) return
    const [, id, path, key, type, index] = match
    const start = Number(index)
    const reply = data => send(Buffer.concat([Buffer.from(id), data]))
    try {
      if (path === 'meta') return reply(await metadata())
      if (!current) throw Error('Not ready')
      if (type === 'audio') {
        if (key !== current.audioHash || start >= audio.length) throw Error('Track changed')
        return reply(audio.subarray(start, start + block))
      }
      if (key !== current.revision || start >= current.frames) throw Error('Frame changed')
      const batch = type === 'play'
      if (batch) playing = id
      else { urgent = id; playing = undefined }
      const pieces = []
      let length = 16
      const end = Math.min(current.frames, start + (batch ? 8 : 1))
      for (let i = start; i < end && length < maxPacket; i += ports.length) {
        if ((batch ? playing : urgent) !== id) return
        const images = await Promise.all(ports.slice(0, end - i).map(async (target, offset) => {
          const response = await local('/' + key + '/frame/' + (i + offset), target)
          if (response.headers.get('content-type') !== 'image/jpeg') throw Error('Invalid frame')
          return Buffer.from(await response.arrayBuffer())
        }))
        if ((batch ? playing : urgent) !== id) return
        for (const jpeg of images) {
          length += 4 + jpeg.length
          if (length > maxPacket) break
          pieces.push(word(jpeg.length), jpeg)
        }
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
