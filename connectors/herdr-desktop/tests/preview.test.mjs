import { setImmediate } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { previewPort, previewSource } from '../pacafe-desktop/preview.mjs'

test('a local composition opts into its own assignment only', t => {
  const root = mkdtempSync(join(tmpdir(),'preview-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  const project = globalThis.crypto.randomUUID()
  const path = join(root,'.pa-cafe-preview-'+project+'.json')
  writeFileSync(path,JSON.stringify({taskId:'a',port:18432,extraPorts:[18433,18434,18435]}))
  assert.deepEqual(previewPort(root,project,'a'),[18432,18433,18434,18435])
  writeFileSync(path,JSON.stringify({taskId:'a',port:18432,extraPorts:[80]}))
  assert.equal(previewPort(root,project,'a'),undefined)
  for (const port of [80, 65536, '18432', 18432]) {
    writeFileSync(path,JSON.stringify({taskId:'a',port}))
    assert.equal(previewPort(root,project,'b'),undefined)
    assert.equal(previewPort(root,project,'a'),port === 18432 ? port : undefined)
  }
})

test('only read-only media leaves the renderer, with stable audio identity and bounded batches', async () => {
  let revision='a'.repeat(64), bytes='wav', reads=0
  const source = previewSource([18432,18433], async url => {
    const path = new URL(url).pathname
    if (path === '/meta') return Response.json({revision, frames:9, fps:30, token:'private'})
    if (path.endsWith('/audio')) {
      reads++
      return new Response(bytes,{headers:{'Content-Type':'audio/wav','Content-Length':String(bytes.length)}})
    }
    assert.equal(Number(new URL(url).port),18432+Math.floor(Number(path.split('/').pop())%8/4))
    return new Response('jpeg',{headers:{'Content-Type':'image/jpeg'}})
  })
  const get = async path => {
    let reply
    await source('1234567890abcdef:'+path, data=>{reply=data.subarray(16)})
    return reply
  }
  const meta = JSON.parse(await get('meta'))
  assert.equal(meta.token,undefined)
  assert.equal(await get('/approve'),undefined)
  assert.equal((await get(meta.audioHash+'/audio/0')).toString(),'wav')
  assert.equal((await get(revision+'/play/0')).length,64)
  assert.equal((await get(revision+'/play/8')).length,8)
  await get('meta')
  assert.equal(reads,1)
  revision='b'.repeat(64)
  assert.equal(JSON.parse(await get('meta')).audioHash,meta.audioHash)
  assert.equal((await get(meta.revision+'/frame/0')).length,0)
  bytes='new'
  revision='c'.repeat(64)
  assert.notEqual(JSON.parse(await get('meta')).audioHash,meta.audioHash)
  assert.equal((await get(meta.audioHash+'/audio/0')).length,0)
})

test('renders consecutive pairs ahead of demand, preserves order and reuses a partial batch', async () => {
  const revision = 'b'.repeat(64)
  const calls = []
  const source = previewSource([18432,18433,18434,18435], async url => {
    const {pathname, port} = new URL(url)
    if (pathname === '/meta') return Response.json({revision,frames:40,fps:30})
    if (pathname.endsWith('/audio')) return new Response('a',{headers:{'Content-Type':'audio/wav','Content-Length':'1'}})
    const index = Number(pathname.split('/').pop())
    calls.push([index, Number(port)])
    const bytes = Buffer.alloc(index < 3 ? 300000 : 160000, index)
    return new Response(bytes,{headers:{'Content-Type':'image/jpeg'}})
  })
  const get = async path => {
    let bytes
    await source('1234567890abcdef:'+path, data=>{bytes=data.subarray(16)})
    const frames = []
    while (bytes.length) {
      frames.push(bytes[4])
      bytes = bytes.subarray(bytes.readUInt32BE(0)+4)
    }
    return frames
  }
  await source('1234567890abcdef:meta',()=>{})
  assert.deepEqual(await get(revision+'/play/0'),[0,1,2])
  await setImmediate()
  assert.equal(calls.length,24)
  for (const [index,port] of calls) assert.equal(port,18432+Math.floor(index%8/2))
  assert.deepEqual(await get(revision+'/play/3'),[3,4,5,6,7,8])
  assert.equal(calls.filter(([i])=>i===3).length,1)
  assert.deepEqual(await get(revision+'/frame/39'),[39])
})

test('caption requests are scoped to the current cue and the renderer keeps its token', async () => {
  const key='a'.repeat(64)
  const writes=[]
  const handle=previewSource(18700, async (url,init)=>{
    if(url.endsWith('/meta'))return Response.json({revision:key,frames:30,fps:30,token:'private',editable:true,cues:[[0,.5,'hello']],movie:true})
    if(url.endsWith('/audio'))return new Response('wav',{headers:{'Content-Type':'audio/wav','Content-Length':'3'}})
    if(url.endsWith('/movie/0'))return new Response(null,{status:202})
    assert.equal(init.headers['X-Review'],'private')
    writes.push(JSON.parse(init.body))
    return new Response('b'.repeat(64))
  })
  async function read(path){
    let part
    await handle('1234567890abcdef:'+path,d=>{part=d.subarray(16)})
    return part
  }
  assert.equal(JSON.parse(await read('meta')).token,undefined)
  assert.equal((await read(key+'/movie/0')).readUInt32BE(),0)
  await read(key+'/caption/0/16/no')
  await read('f'.repeat(64)+'/caption/0/3/no')
  assert.equal((await read(key+'/caption/0/3/改/字')).toString(),'b'.repeat(64))
  assert.deepEqual(writes,[{index:0,frame:3,text:'改/字'}])
})

test('warms one local movie per published revision', async () => {
  let revision = 'a'.repeat(64)
  const paths = []
  const handle = previewSource(18700, async url => {
    if (url.endsWith('/meta')) return Response.json({revision,frames:30,fps:30,movie:true})
    if (url.endsWith('/audio')) return new Response('wav',{headers:{'Content-Type':'audio/wav','Content-Length':'3'}})
    paths.push(new URL(url).pathname)
    return new Response(null,{status:202})
  })
  for (const c of ['a','a','b']) {
    revision = c.repeat(64)
    await handle('0000000000000000:meta', () => {})
  }
  assert.deepEqual(paths, ['a','b'].map(c => '/' + c.repeat(64) + '/movie/0'))
})
