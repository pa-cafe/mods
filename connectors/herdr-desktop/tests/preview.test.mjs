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
    assert.equal(Number(new URL(url).port),18432+Number(path.split('/').pop())%2)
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
