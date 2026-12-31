import { check, track } from './library.js';

const offline = 'Abra o mathmix no perfil do Chrome com a extensão instalada e atualize a página.';
const uuid = /^[0-9a-f-]{36}$/;

// The server serializes actions. Hand each command to one waiting tab, once.
// A lost reply to a write must never trigger a blind retry.
export function browserBridge() {
  const waiting = new Set();
  let pending;
  function deliver() {
    if (!pending || pending.sent) return;
    const client = [...waiting].find(c => c.profile === pending.profile);
    if (client) {
      pending.sent = true;
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => pending.finish({
        error:'Tempo esgotado no Chrome. Confira a playlist antes de sincronizar novamente.'
      }), 150000);
      client.finish(pending.command);
    }
  }
  function poll({ profile, reply }, res) {
    check(uuid.test(profile), 'Perfil inválido.');
    if (reply && pending?.sent && pending.profile === profile && reply.id === pending.command.id) {
      pending.finish(reply);
    }
    const client = { profile, finish(value) {
      waiting.delete(client);
      clearTimeout(timer);
      if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify(value));
    } };
    const timer = setTimeout(() => client.finish(null), 18000);
    res.once('close', () => client.finish(null));
    waiting.add(client);
    deliver();
  }
  function request(profile, service, op, args = {}) {
    check(uuid.test(profile), offline);
    check(!pending, 'A extensão está ocupada.');
    return new Promise((resolve, reject) => {
      pending = {
        profile, command: { id: crypto.randomUUID(), service, op, ...args },
        timer:setTimeout(() => pending.finish({ error:offline }), 3500),
        finish({ error, result }) {
          clearTimeout(this.timer);
          pending = undefined;
          if (error) reject(new Error(String(error).slice(0, 280)));
          else resolve(result);
        }
      };
      deliver();
    });
  }
  return { poll, request };
}

export function playlistId(service, value) {
  let id = String(value || '').trim();
  const url = URL.canParse(id) ? new URL(id) : null;
  if (url) {
    id = '';
    if (url.protocol === 'https:' && service === 'spotify' && url.hostname === 'open.spotify.com')
      id = url.pathname.match(/^\/(?:intl-[\w-]+\/)?playlist\/(\w+)\/?$/)?.[1] || '';
    if (url.protocol === 'https:' && service === 'youtube' && ['music.youtube.com','www.youtube.com','youtube.com'].includes(url.hostname)
        && url.pathname === '/playlist') id = url.searchParams.get('list') || '';
  }
  check((service === 'spotify' ? /^[a-zA-Z0-9]{22}$/ : /^PL[\w-]{8,80}$/).test(id), 'Confira o link da playlist.');
  return id;
}

export function browserProvider(service, account, bridge) {
  const call = (op, args) => bridge.request(account.browser, service, op, args);
  function song(row) {
    const result = track({ title:row.title, artist:row.artist, album:row.album, seconds:row.seconds,
      [service]:row[service], topic:service === 'youtube' && row.topic === true });
    check(result[service], 'Faixa sem identificador. A operação foi interrompida.');
    return result;
  }
  return {
    playlists: () => call('tabs'),
    async authorize(value) {
      const id = playlistId(service, value);
      const { name, grant } = await call('authorize', { playlist:id });
      check(typeof name === 'string' && name && uuid.test(grant), 'Destino não autorizado no Chrome.');
      return { target:{ id, name:name.slice(0,300) }, grant };
    },
    async items(value) {
      const id = playlistId(service, value);
      const { tracks } = await call('read', { playlist:id });
      return tracks.map(song).map(song => ({ id:song[service], song }));
    },
    async search({ title, artist }) {
      const rows = await call('search', { query:`${title} ${artist}`.trim().slice(0,250) });
      return rows.map(song);
    },
    async apply(target, remote, operations, tracks) {
      const changes = operations.map(({ id, from, position }) => {
        const song = tracks.find(t => t[service] === id);
        return { id, from, position, query:`${song.title} ${song.artist}`.slice(0,250) };
      });
      const result = await call('apply', { playlist:target.id, grant:account.grant,
        before:remote.map(t => t.id), changes });
      check(result?.count === changes.length, 'O Chrome não confirmou todas as alterações.');
    }
  };
}
