import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { browserBridge, browserProvider, playlistId } from '../src/browser.js';
import { library } from '../src/library.js';
import { synchronize } from '../src/sync.js';

test('browser mode only accepts playlist IDs and links from the selected service', () => {
  const id = 'S'.repeat(22);
  assert.equal(playlistId('spotify',`https://open.spotify.com/intl-pt/playlist/${id}?si=123`),id);
  assert.equal(playlistId('youtube','https://music.youtube.com/playlist?list=PLabcdefghij'),'PLabcdefghij');
  for (const bad of [`https://evil.test/playlist/${id}`, `https://open.spotify.com/track/${id}`, '', '../']) {
    assert.throws(() => playlistId('spotify',bad));
  }
  assert.throws(() => playlistId('youtube','https://music.youtube.com/watch?v=123&list=PLabcdefghij'));
});

test('one command goes to one tab in the paired profile and only the matching reply settles it', async () => {
  const bridge = browserBridge();
  const profile = crypto.randomUUID(), other = crypto.randomUUID(), clients = [];
  function poll(profile,reply) {
    const client = new EventEmitter();
    client.end = value => { client.value = JSON.parse(value); };
    clients.push(client);
    bridge.poll({profile,reply},client);
    return client;
  }
  const wrong = poll(other), first = poll(profile), second = poll(profile);
  const request = bridge.request(profile,'spotify','read');
  const { id } = first.value;
  assert.equal(first.value.op,'read');
  assert.equal(wrong.value,undefined);
  assert.equal(second.value,undefined);
  poll(other,{ id,result:1 });
  poll(profile,{ id:crypto.randomUUID(),result:2 });
  poll(profile,{ id,result:3 });
  assert.equal(await request,3);
  for (const client of clients) client.emit('close');
});

test('browser synchronization verifies the baseline, moves and adds without duplicates or deletions', async () => {
  const a = 'a'.repeat(22), b = 'b'.repeat(22), extra = 'x'.repeat(22);
  const current = library({ version:1, name:'Test', tracks:[
    { title:'Beta', artist:'Artist', spotify:b }, { title:'Alpha', artist:'Artist', spotify:a }
  ] });
  const target = { id:'P'.repeat(22), name:'Demo' };
  const browser = crypto.randomUUID(), grant = crypto.randomUUID();
  let remote = [extra,b], calls = 0;
  const api = browserProvider('spotify',{browser,grant},{
    async request(profile,service,op,args) {
      assert.equal(profile,browser);
      assert.equal(service,'spotify');
      assert.equal(args.playlist,target.id);
      if (op === 'read') return { tracks:remote.map(spotify => ({spotify,title:'Example',artist:'Tester'})) };
      assert.equal(op,'apply');
      assert.equal(args.grant,grant);
      assert.deepEqual(args.before,[extra,b]);
      assert.deepEqual(args.changes.map(({ id, from, position }) => [id,from,position]),[[a,-1,0],[b,2,1]]);
      calls++;
      remote = [a,b,extra];
      return {count:2};
    }
  });
  const run = () => synchronize({service:'spotify',api,target,current,attempted:new Set()});
  assert.equal((await run()).count,2);
  assert.equal((await run()).count,0);
  assert.equal(calls,1);
});

test('extension metadata cannot inject another service link and incomplete reads stop synchronization', async () => {
  const youtube = 'V'.repeat(11);
  let row = { title:'Example', artist:'Artist', spotify:'s'.repeat(22), youtube, topic:true };
  const api = browserProvider('youtube',{}, { request:async () => ({ tracks:[row] }) });
  const [item] = await api.items('PLabcdefghij');
  assert.equal(item.song.spotify,'');
  assert.equal(item.song.topic,true);
  row = { ...row, youtube:'' };
  await assert.rejects(api.items('PLabcdefghij'),/identificador/);
});
