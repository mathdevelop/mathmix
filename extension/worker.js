import { player } from './player.js';

const app = 'http://127.0.0.1:43821/';
const origins = { spotify:'https://open.spotify.com', youtube:'https://music.youtube.com' };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = (ok, message) => { if (!ok) throw new Error(message); };
const same = (a,b) => a.length === b.length && a.every((id,i) => id === b[i]);
const ids = page => page.tracks.map(row => row.spotify || row.youtube);

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url:app }));
chrome.runtime.onMessage.addListener((command, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || sender.url?.split(/[?#]/)[0] !== app) return;
  run(command).then(respond, error => respond({ error:error.message }));
  return true;
});

// Only inject the bundled function in a fresh temporary tab, never in
// a user's music player. Neither arbitrary URLs nor scripts cross the bridge.
async function visit(url, input) {
  const tab = await chrome.tabs.create({ url, active:false });
  try {
    const deadline = Date.now() + 24000;
    while (true) {
      const current = await chrome.tabs.get(tab.id);
      if (current.status === 'complete' && current.url && current.url !== 'about:blank') {
        check(new URL(current.url).origin === new URL(url).origin, 'Confira o login no serviço.');
        break;
      }
      check(Date.now() < deadline, 'A página demorou para carregar. Confira o login no Chrome.');
      await pause(300);
    }
    const [{ result }] = await chrome.scripting.executeScript({
      target:{ tabId:tab.id }, world:'MAIN', func:player, args:[input]
    });
    check(result && !result.error, result?.error || 'O player não respondeu.');
    return result;
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function run({ op, service, playlist, before, changes, query }) {
  if (op === 'profile') {
    let { profile } = await chrome.storage.local.get('profile');
    if (!profile) {
      profile = crypto.randomUUID();
      await chrome.storage.local.set({ profile });
    }
    return { profile };
  }
  check(Object.hasOwn(origins, service), 'Serviço inválido.');
  const spotify = service === 'spotify';
  const root = origins[service];
  const valid = spotify ? /^[a-zA-Z0-9]{22}$/ : /^PL[\w-]{8,80}$/;
  if (op === 'ping') return { result:true };
  if (op === 'tabs') {
    const tabs = await chrome.tabs.query({ url:`${root}/*` });
    const lists = new Map();
    for (const tab of tabs) {
      const url = new URL(tab.url);
      const id = spotify ? url.pathname.match(/^\/(?:intl-[\w-]+\/)?playlist\/(\w+)\/?$/)?.[1]
        : url.pathname === '/playlist' && url.searchParams.get('list');
      if (valid.test(id)) lists.set(id, { id, name:tab.title || id });
    }
    return { result:[...lists.values()] };
  }
  const search = (term, add) => {
    check(typeof term === 'string' && term.trim() && term.length <= 250, 'Busca inválida.');
    const url = spotify ? `/search/${encodeURIComponent(term)}/tracks` : `/search?q=${encodeURIComponent(term)}`;
    return visit(root + url, { service, op:'search', add:add || null, playlist:playlist || null });
  };
  if (op === 'search') return { result: (await search(query)).tracks };
  check(valid.test(playlist), 'Playlist inválida.');
  const url = root + (spotify ? '/playlist/' : '/playlist?list=') + playlist;
  const open = (op, args = {}) => visit(url, { service, op, playlist, ...args });
  if (op === 'read') return { result:await open('read') };
  if (op === 'authorize') {
    const { name } = await open('authorize');
    return { result:{ name } };
  }
  check(op === 'apply' && Array.isArray(changes) && changes.length > 0 && changes.length <= (spotify ? 6 : 2),
    'Lote de alterações inválido.');
  const expected = before.slice();
  for (const { id, from, position } of changes) {
    check((spotify ? /^[a-zA-Z0-9]{22}$/ : /^[\w-]{11}$/).test(id) &&
      Number.isInteger(position) && position >= 0 && position <= expected.length &&
      expected.indexOf(id) === from && (from === -1 || from > position), 'Posição ou faixa inválida.');
    if (from >= 0) expected.splice(from,1);
    expected.splice(position,0,id);
  }

  // YouTube Music's Save dialog appends (or prepends) a song. Locate it by
  // ID after the save, then perform only the required forward moves.
  const additions = changes.filter(c => c.from === -1);
  if (!spotify && additions.length) {
    const current = await open('authorize');
    check(same(ids(current),before), 'A playlist mudou. Sincronize novamente.');
    for (const item of additions) await search(item.query, item.id);
  }
  await open('apply', { before, changes, expected });
  const saved = await open('read');
  check(same(ids(saved), expected), 'A ordem salva não foi confirmada. Confira a playlist e a ordenação manual.');
  return { result:{ count:changes.length } };
}
