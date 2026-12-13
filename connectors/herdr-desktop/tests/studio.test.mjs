import assert from 'node:assert/strict';
import test from 'node:test';
import { runStudio } from '../pacafe-desktop/studio.mjs';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('the desktop does no local work before both desk and native permission', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'studio-permission-'));
  t.after(() => rmSync(folder, {recursive:true,force:true}));
  const device = {url:'https://cafe.test/api/herdr/desktop/device/test', house:'house', secret:'test-only'};
  let paired = false;
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, device.url+'/studio');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    assert.equal(options.headers['X-PA-Cafe-House'], 'house');
    seen.push(JSON.parse(options.body));
    return Response.json({result:{paired}});
  });
  assert.equal(await runStudio(folder, device, () => { throw Error('unexpected check'); }),false);
  paired = true;
  assert.equal(await runStudio(folder, device, () => false),true);
  assert.deepEqual(seen,[{operation:'probe'},{operation:'probe'},{operation:'status',state:'permission'}]);
  assert.deepEqual(readdirSync(folder),[]);
});
