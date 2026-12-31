import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

test('local HTTP: consent, two automatic destinations, backup and safe restore', { timeout:30000 }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'mathmix-http-'));
  process.env.MATHMIX_DATA = folder;
  process.env.MATHMIX_PORT = '0';
  const { server } = await import('../server.js');
  if (!server.listening) await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    rmSync(folder, { recursive:true, force:true });
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const local = globalThis.fetch;
  const writes = [];
  let firstWrite;
  const started = new Promise(resolve => { firstWrite = resolve; });
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address);
    if (url.pathname.endsWith('/token')) {
      return Response.json({ access_token:'private-access', refresh_token:'private-refresh', expires_in:3600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer private-access');
    if (url.pathname.endsWith('/playlists') && options.method === 'POST') {
      const body = JSON.parse(options.body);
      assert.ok(body.public === false || body.status?.privacyStatus === 'private');
      return Response.json({ id:'private-list' });
    }
    if (options.method === 'GET') return Response.json({ items:[] });
    writes.push({ url, body:JSON.parse(options.body) });
    if (writes.length === 1) {
      firstWrite();
      await delay(350);
    }
    return Response.json({ id:'done' });
  });
  const get = async path => (await local(origin + path)).json();
  const state = () => get('/api/state');
  async function post(path, input, source = origin) {
    const response = await local(origin + '/api/' + path, {
      method:'POST', headers:{ 'Content-Type':'application/json', Origin:source },
      body:JSON.stringify({ revision:(await state()).revision, ...input })
    });
    const data = await response.json();
    assert.equal(response.ok, source === origin, data.error);
    return data;
  }
  await post('rename',{ name:'Injection' },'https://example.org');
  assert.equal((await state()).playlist.name,'Minha playlist');
  for (const service of ['spotify','youtube']) {
    const clientId = service === 'spotify' ? 'b'.repeat(32) : 'test.apps.googleusercontent.com';
    const { url } = await post('connect',{ service, clientId, secret:'private-secret' });
    const params = new URL(url).searchParams;
    const callback = new URL(params.get('redirect_uri'));
    assert.equal(callback.origin,origin);
    callback.searchParams.set('state', params.get('state'));
    callback.searchParams.set('code','test');
    const result = await local(callback,{ redirect:'manual' });
    assert.equal(result.status,303);
    assert.equal((await state()).connections[service].connected,true);
  }
  const song = { title:'Example', artist:'Tester', spotify:'s'.repeat(22), youtube:'y'.repeat(11) };
  await post('save',{ song });
  const backup = await get('/backup');
  for (const service of ['spotify','youtube']) await post('target',{ service, create:true });
  await started;
  assert.equal((await state()).busy,true);
  await post('save',{song:{ title:'Queued',artist:'Tester' }});
  assert.equal((await state()).playlist.tracks.length,2);
  const deadline = Date.now() + 8000;
  let status = await state();
  while ((!status.connections.youtube.report || status.busy) && Date.now() < deadline) {
    await delay(100);
    status = await state();
  }
  assert.equal(writes.length,2);
  assert.equal(writes[0].body.uris[0],`spotify:track:${song.spotify}`);
  assert.equal(writes[1].body.snippet.resourceId.videoId,song.youtube);
  assert.equal(status.connections.spotify.report.count,1);
  assert.equal(status.connections.youtube.report.count,1);
  assert.doesNotMatch(JSON.stringify([backup,status]),/private-(access|secret|refresh)/);
  await post('restore',{ playlist:backup });
  assert.equal((await state()).connections.spotify.target,undefined);
  assert.equal((await state()).connections.youtube.target,undefined);
  assert.deepEqual(await get('/backup'),backup);
});
