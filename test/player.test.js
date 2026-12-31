import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { player } from '../extension/player.js';

// Execute the same self-contained function shipped to a temporary player tab.
// Use synthetic view models only. Network and extension globals are absent.
function run(document, href, input) {
  return runInNewContext(`(${player})(input)`, {
    document, location:{ href }, input, URL, setTimeout:fn => fn()
  });
}

const playlist = 'PL' + 'p'.repeat(20);
const video = name => name.repeat(11);
const href = `https://music.youtube.com/playlist?list=${playlist}`;
function youtube(names) {
  const moves = [];
  const contents = names.map(key => ({ musicResponsiveListItemRenderer:{
    playlistItemData:{ videoId:video(key) },
    flexColumns:[key,'Artist'].map(text => ({ musicResponsiveListItemFlexColumnRenderer:{ text:{ runs:[{text}] } } }))
  } }));
  const shelf = {
    data:{ contents, playlistId:playlist, contentsReorderable:true },
    onReorderDrop(from,to) {
      moves.push([from,to]);
      contents.splice(to,0,contents.splice(from,1)[0]);
    }
  };
  const root = {
    querySelectorAll:() => [{ ariaLabel:'Editar playlist' }],
    querySelector:() => ({ textContent:`100 visualizações • ${contents.length} itens • 12 minutos` })
  };
  const document = { querySelector:selector => selector.includes('h1')
    ? { textContent:'Demo', closest:() => root } : shelf };
  return { document,moves,shelf };
}

test('YouTube Music places exact additions whether saved at the beginning or end', async () => {
  const input = { service:'youtube', op:'apply', playlist,
    before:['a','c'].map(video), expected:['a','b','c','d'].map(video),
    changes:[{ id:video('b'), from:-1, position:1 }, { id:video('d'), from:-1, position:3 }] };
  for (const names of [['d','b','a','c'],['a','c','b','d']]) {
    const { document, moves, shelf } = youtube(names);
    const result = await run(document,href,input);
    assert.equal(result.done,true,result.error);
    assert.ok(moves.length <= 2);
    assert.deepEqual(shelf.data.contents.map(c => c.musicResponsiveListItemRenderer.playlistItemData.videoId),input.expected);
  }
});

test('YouTube Music refuses concurrent edits or missing additions before moving anything', async () => {
  for (const names of [['b','a','c'],['a','b'],['a','b','c','c']]) {
    const { document,moves } = youtube(names);
    const result = await run(document,href,{ service:'youtube', op:'apply', playlist,
      before:['a','b'].map(video), expected:['a','c','b'].map(video),
      changes:[{ id:video('c'), from:-1, position:1 }] });
    assert.match(result.error,/mudou/);
    assert.deepEqual(moves,[]);
  }
});

test('Spotify uses the selected occurrence and refuses a stale baseline or another playlist', async () => {
  const a = 'A'.repeat(22), b = 'B'.repeat(22), list = 'P'.repeat(22);
  const rows = [b,a,b].map((id,i) => ({ uri:`spotify:track:${id}`, uid:`row-${i}`,
    name:id, artists:[{name:'Tester'}] }));
  const moves = [];
  const row = { __reactFiber$test:{ memoizedProps:{
    outerRef:{ current:{ getRows:() => rows } }, contextUri:`spotify:playlist:${list}`,
    uri:rows[0].uri, canRemovePlaylistItems:true,
    onMove([item],position,side) {
      moves.push([item.uid,position,side]);
      rows.splice(position,0,rows.splice(rows.indexOf(item),1)[0]);
    }
  } } };
  const grid = { querySelector:key => key.includes('tracklist-row') ? row : null, getAttribute:() => '4' };
  const document = { querySelector:key => key.includes('h1') ? {textContent:'Demo'} : grid };
  const url = `https://open.spotify.com/playlist/${list}`;
  const input = { service:'spotify', op:'apply', playlist:list, before:[b,a,b],
    changes:[{ id:a, from:1, position:0 }] };
  assert.ok((await run(document,url,{ ...input, playlist:'Z'.repeat(22) })).error);
  assert.match((await run(document,url,{ ...input, before:[a,b,b] })).error,/mudou/);
  assert.equal((await run(document,url,input)).done,true);
  assert.deepEqual(moves,[['row-1',0,1]]);
  assert.deepEqual(rows.map(row => row.uid),['row-1','row-0','row-2']);
});
