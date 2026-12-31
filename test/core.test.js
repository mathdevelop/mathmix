import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { library, emptyLibrary, choose, track, parseLink, merge, spotifyExport } from '../src/library.js';
import { provider, youtubeTrack, spotifyTrack } from '../src/providers.js';
import { plan, synchronize } from '../src/sync.js';
import { authorization } from '../src/auth.js';
import { storage } from '../src/storage.js';

const sp = '1'.repeat(22), yt = 'a'.repeat(11);
const base = { title: 'Blue', artist: 'Example', album: 'Test', seconds: 182 };
const fixture = JSON.parse(readFileSync(new URL('./playlist.json', import.meta.url))).playlists[0];
const make = (...tracks) => library({ ...emptyLibrary(), tracks });
const video = { id: yt, snippet: { title: 'Blue', channelTitle: 'Example - Topic',
  description: 'Provided to YouTube by Example\n\nBlue · Example\n\nTest\n\n℗ 2026 Example' },
  contentDetails: { duration: 'PT3M3S' } };

test('personal export, title sort, deduplication, no episodes or local files', () => {
  const rows = spotifyExport({ items: [...fixture.items,
    { track: { trackName:'Local', artistName:'Example', trackUri:'spotify:local:x' } }] });
  const { result, added } = merge(make(), rows);
  assert.equal(added, 2);
  assert.deepEqual(result.tracks.map(t => t.title), ['Água','Blue']);
  assert.equal(merge(result, rows).added, 0);
  assert.equal(result.tracks[1].spotify, sp);
});

test('Spotify and YouTube art tracks merge in either order, even after a restore', () => {
  const spotify = spotifyExport(fixture).slice(0, 1);
  const youtube = [youtubeTrack(video)];
  for (const [first, second] of [[spotify,youtube], [youtube,spotify]]) {
    const initial = merge(make(),first).result;
    const restored = library(JSON.parse(JSON.stringify(initial)));
    const { result, added, linked } = merge(restored,second);
    assert.equal(added,0);
    assert.equal(linked,1);
    assert.equal(result.tracks.length,1);
    assert.equal(result.tracks[0].topic,true);
    assert.equal(result.tracks[0].youtube,yt);
    assert.equal(result.tracks[0].spotify,sp);
  }
  const ordinary = make({ ...youtube[0], topic:false });
  assert.equal(merge(ordinary,spotify).linked,0);
});

test('YouTube text decodes common HTML references once before album extraction and matching', () => {
  const song = youtubeTrack({ ...video, snippet:{
    title:'I&#39;m &quot;Blue&quot; &#x26; Gold', channelTitle:'Example &amp; Friends - Topic',
    description:`Provided to YouTube by Label\n\nI'm "Blue" & Gold · Example & Friends\n\nOne &amp; Two`
  } });
  const source = { ...base, title:`I'm "Blue" & Gold`, artist:'Example & Friends', album:'One & Two' };
  assert.equal(song.album,source.album);
  assert.equal(choose(source,[song],'youtube'),song);
  assert.equal(youtubeTrack({ ...video,snippet:{ ...video.snippet,title:'&amp;lt; &#99999999;' } }).title,
    '&lt; &#99999999;');
});

test('links accept supported domains and reject malformed IDs', () => {
  assert.equal(parseLink('spotify', `https://open.spotify.com/intl-pt/track/${sp}?si=abc`), sp);
  assert.equal(parseLink('youtube', `https://music.youtube.com/watch?v=${yt}&list=x`), yt);
  assert.equal(parseLink('youtube', `https://youtu.be/${yt}?t=2`), yt);
  assert.throws(() => parseLink('youtube', `https://youtube.com.fake/watch?v=${yt}`));
  assert.throws(() => parseLink('spotify', `spotify:playlist:${sp}`));
  assert.throws(() => make({ ...base, year: 'bad' }));
  assert.throws(() => make({ ...base, spotify: sp }, { ...base, spotify: sp }));
});

test('only one compatible version is automatically selected', () => {
  const candidate = youtubeTrack(video);
  assert.equal(candidate.seconds, 183);
  assert.equal(choose(base, [candidate], 'youtube'), candidate);
  assert.equal(choose(base, [candidate, { ...candidate, youtube: 'b'.repeat(11) }], 'youtube'), null);
  for (const field of [{ title:'Blue (Live)' }, { seconds:190 }, { artist:'Cover' }, { album:'Remix' }, { topic:false }]) {
    assert.equal(choose(base, [{ ...candidate, ...field }], 'youtube'), null);
  }
  assert.equal(choose(spotifyExport(fixture)[0], [candidate], 'youtube'), candidate);
  assert.equal(choose({ ...base, seconds: 0 }, [{ ...candidate, album:'' }], 'youtube'), null);
  const isrc = 'BRXXX2600001';
  const song = spotifyTrack({ type:'track', id:sp, name:'Blue', artists:[{ name:'Artist' }],
    duration_ms:181600, external_ids:{ isrc }, album:{ name:'Test', release_date:'2026-01-02' } });
  assert.equal(song.year, 2026);
  assert.equal(choose({ ...base, isrc }, [song], 'spotify'), song);
  assert.equal(choose({ ...base, isrc:'BRXXX2600002' }, [song], 'spotify'), null);
});

test('restore whitelists fields, keeps previous version and ignores credentials', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mathmix-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const store = storage(dir);
  const old = store.save(make(base));
  store.save({ ...make({ ...base, youtube:yt }), accounts:{ token:'secret' } }, true);
  assert.equal(storage(dir).initial.tracks[0].youtube, yt);
  assert.equal(storage(dir).initial.accounts, undefined);
  assert.deepEqual(JSON.parse(readFileSync(join(dir,'before-restore.mathmix'))), old);
  assert.throws(() => store.save({ version:2, tracks:[] }, true));
  assert.equal(storage(dir).initial.tracks.length, 1);
});

test('order is idempotent and preserves extras and duplicate remote entries', () => {
  const remote = ['z','b','a','a'].map((id,key) => ({ id,key }));
  const wanted = ['a','b','c'];
  assert.deepEqual(plan(remote, wanted).map(op => [op.id,op.position,op.from,op.key]),
    [['a',0,2,2],['b',1,2,1],['c',2,-1,undefined]]);
  assert.deepEqual(plan(['a','b','c','z','a'].map(id => ({ id })), wanted), []);
  assert.equal(plan(remote, wanted, 1).length, 1);
});

test('sync resolves remote IDs first, resumes after partial write, then makes no changes', async () => {
  const remote = [{ id:yt, song:youtubeTrack(video), key:'existing' }];
  const config = {
    current:make({ ...base, spotify:sp },{ ...base, title:'A', youtube:'b'.repeat(11) },
      { ...base, title:'C', youtube:'c'.repeat(11) }),
    save(next) { config.current = next; },
    api:{ items:async () => remote, search:async () => assert.fail('Unnecessary search'),
      place:async (id, item, index) => remote.splice(index,0,{ id:item }) },
    service:'youtube', target:{ id:'playlist' }, attempted:new Set(), limit:1
  };
  const first = await synchronize(config);
  assert.equal(first.more, true);
  assert.equal(first.warning, undefined);
  assert.equal(config.current.tracks[1].youtube, yt);
  assert.equal((await synchronize(config)).count, 1);
  assert.equal((await synchronize(config)).count, 0);
  assert.deepEqual(remote.map(row => row.id), config.current.tracks.map(t => t.youtube));
});

test('failed search does not block valid IDs, unavailable remote blocks all writes', async () => {
  let count = 0;
  const config = { current:make(base,{ ...base,title:'Other',youtube:yt }), attempted:new Set(),
    service:'youtube',target:{id:'list'},api:{ items:async () => [], search:async () => { throw Error('quota'); },
      place:async () => count++ } };
  assert.equal((await synchronize(config)).warning, 'quota');
  config.api.items = async () => { throw Error('offline'); };
  await assert.rejects(synchronize(config), /offline/);
  assert.equal(count, 1);
});

test('OAuth validates state, exchanges PKCE, refreshes and disconnects without external requests', async t => {
  const store = { accounts:{}, saveAccounts() {} };
  const auth = authorization(store,'http://127.0.0.1:43821');
  const url = new URL(auth.begin('spotify',{ clientId:'a'.repeat(32) }));
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  await assert.rejects(auth.finish('spotify',new URLSearchParams('state=bad')));
  t.mock.method(globalThis, 'fetch', async (url, {body}) => {
    if (body.has('code')) assert.ok(body.get('code_verifier'));
    return Response.json({ access_token:body.has('code') ? 'first' : 'second', refresh_token:'example', expires_in:3600 });
  });
  await auth.finish('spotify',new URLSearchParams({ state:url.searchParams.get('state'),code:'test' }));
  assert.equal(await auth.token('spotify'),'first');
  store.accounts.spotify.expires = 0;
  assert.equal(await auth.token('spotify'),'second');
  auth.set('spotify',undefined);
  await assert.rejects(auth.token('spotify'));
});

test('YouTube pagination, inserts and moves use playlist item IDs', async t => {
  const api = provider('youtube',{ token:async () => 'test' });
  const writes = [];
  t.mock.method(globalThis,'fetch',async (address,options) => {
    const url = new URL(address);
    if (options.method === 'GET') {
      if (url.searchParams.has('pageToken')) return Response.json({items:[]});
      return Response.json({ items:[{ id:'key', snippet:{ resourceId:{ videoId:yt } } }], nextPageToken:'next' });
    }
    writes.push([options.method,JSON.parse(options.body)]);
    return Response.json({});
  });
  assert.deepEqual(await api.items('list'), [{id:yt,key:'key'}]);
  await api.place('list',yt,1,-1);
  await api.place('list',yt,0,1,'key');
  assert.equal(writes[0][0],'POST');
  assert.equal(writes[0][1].snippet.resourceId.videoId,yt);
  assert.equal(writes[1][0],'PUT');
  assert.equal(writes[1][1].id,'key');
  assert.equal(writes[1][1].snippet.position,0);
});

test('Spotify Personal uses /items, reads item and sends positional changes', async t => {
  const api = provider('spotify',{ token:async () => 'test' });
  const writes = [];
  t.mock.method(globalThis,'fetch',async (address,options) => {
    assert.equal(new URL(address).pathname,'/v1/playlists/list/items');
    if (options.method === 'GET') return Response.json({ items:[{ item:{ type:'track', name:'Blue', id:sp, artists:[{name:'Example'}] } }] });
    writes.push([options.method,JSON.parse(options.body)]);
    return Response.json({snapshot_id:'updated'});
  });
  assert.equal((await api.items('list'))[0].id,sp);
  await api.place('list',sp,1,-1);
  await api.place('list',sp,0,1);
  assert.deepEqual(writes, [['POST',{uris:[`spotify:track:${sp}`], position:1}],['PUT',{range_start:1,insert_before:0,range_length:1}]]);
});
