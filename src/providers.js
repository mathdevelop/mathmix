import { check, parseLink, track } from './library.js';

// Decode one layer of API text. HTML escaping still happens at render time.
const entities = { amp:'&', quot:'"', apos:"'", lt:'<', gt:'>', nbsp:' ', rsquo:'’', lsquo:'‘',
  ldquo:'“', rdquo:'”', ndash:'–', mdash:'—', hellip:'…' };
function youtubeText(value = '') {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (original, key) => {
    if (key[0] !== '#') return Object.hasOwn(entities, key.toLowerCase()) ? entities[key.toLowerCase()] : original;
    const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : original;
  });
}

export function spotifyTrack(item) {
  if (!item?.id || item.is_local || item.type !== 'track' || !item.artists?.length) return null;
  return track({ title: item.name, artist: item.artists[0].name, album: item.album?.name,
    year: item.album?.release_date?.slice(0, 4), seconds: Math.round(item.duration_ms / 1000),
    spotify: item.id, isrc: item.external_ids?.isrc });
}

export function youtubeTrack(video) {
  if (!video?.snippet || video.status?.privacyStatus === 'private') return null;
  const title = youtubeText(video.snippet.title);
  const channelTitle = youtubeText(video.snippet.channelTitle);
  const [, h, m, s] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(video.contentDetails?.duration) || [];
  const suffix = / - (Topic|Tema)$/i;
  const topic = suffix.test(channelTitle);
  const sections = youtubeText(video.snippet.description).trim().split(/\r?\n\s*\r?\n/);
  const album = topic && /^Provided to YouTube by /.test(sections[0]) &&
    sections[1]?.startsWith(title + ' · ') && sections[2]?.length <= 300 &&
    !sections[2].includes('\n') ? sections[2] : '';
  return track({ title, artist: channelTitle.replace(suffix, ''), youtube: video.id, album, topic,
    seconds: (+h || 0) * 3600 + (+m || 0) * 60 + (+s || 0) });
}

export function provider(service, auth) {
  const spotify = service === 'spotify';
  const root = spotify ? 'https://api.spotify.com/v1/' : 'https://www.googleapis.com/youtube/v3/';
  async function call(path, query = {}, method = 'GET', body) {
    const token = await auth.token(service);
    const url = root + path + '?' + new URLSearchParams(query);
    const response = await fetch(url, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = data.error?.errors?.[0]?.reason;
      if (response.status === 401) throw new Error('Autorização expirada. Reconecte a conta.');
      if (response.status === 429 || /quota|rateLimit/i.test(reason)) {
        throw new Error(`Limite da API atingido. Tente mais tarde (${service}).`);
      }
      if (spotify && response.status === 403) throw new Error('Spotify: confira o Premium do dono do app e as permissões da playlist.');
      if (reason === 'manualSortRequired') throw new Error('Ative a ordem manual na playlist do YouTube.');
      throw new Error(`${spotify ? 'Spotify' : 'YouTube'}: erro ${response.status}${reason ? ' • ' + reason : ''}. Confira o acesso à playlist.`);
    }
    return data;
  }

  async function pages(path, query) {
    const all = [];
    let next;
    do {
      const paging = spotify ? { limit: 50, offset: all.length } : { maxResults: 50, ...(next && { pageToken: next }) };
      const page = await call(path, { ...query, ...paging });
      check(Array.isArray(page.items), 'A API retornou uma página incompleta.');
      all.push(...page.items);
      next = spotify ? page.next : page.nextPageToken;
      check(!next || page.items.length, 'Paginação inválida.');
    } while (next);
    return all;
  }

  async function videos(ids) {
    const result = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const data = await call('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i+50).join(',') });
      for (const video of data.items) result.set(video.id, youtubeTrack(video));
    }
    return ids.map(id => result.get(id)).filter(Boolean);
  }

  return {
    async playlists() {
      if (spotify) {
        const me = await call('me');
        const rows = await pages('me/playlists', {});
        return rows.filter(row => row?.owner?.id === me.id).map(row => ({ id: row.id, name: row.name }));
      }
      const rows = await pages('playlists', { part: 'snippet', mine: true });
      return rows.map(row => ({ id: row.id, name: row.snippet.title }));
    },
    async create(name) {
      const data = spotify
        ? await call('me/playlists', {}, 'POST', { name, public: false })
        : await call('playlists', { part: 'snippet,status' }, 'POST',
          { snippet: { title: name }, status: { privacyStatus: 'private' } });
      check(data.id, 'A API não retornou a playlist criada.');
      return { id: data.id, name };
    },
    async items(id, details = false) {
      if (spotify) {
        const rows = await pages(`playlists/${id}/items`, {});
        return rows.map(row => {
          const item = row.item ?? row.track;
          const song = spotifyTrack(item);
          return { id: song?.spotify, song };
        });
      }
      const rows = await pages('playlistItems', { part: 'snippet', playlistId: id });
      const items = rows.map(row => ({ id: row.snippet.resourceId.videoId, key: row.id }));
      if (details) {
        const found = await videos(items.map(item => item.id));
        const songs = new Map(found.map(song => [song.youtube, song]));
        for (const row of items) row.song = songs.get(row.id);
      }
      return items;
    },
    async lookup(value) {
      const id = parseLink(service, value);
      check(id, 'Informe o link da faixa.');
      const song = spotify ? spotifyTrack(await call(`tracks/${id}`)) : (await videos([id]))[0];
      check(song, 'Faixa indisponível. Confira o link.');
      return song;
    },
    async search(song) {
      const term = `${song.title} ${song.artist}`.trim();
      if (spotify) {
        const q = song.isrc ? `isrc:${song.isrc}` : term.slice(0, 250);
        const data = await call('search', { type: 'track', limit: 10, q });
        return data.tracks.items.map(spotifyTrack).filter(Boolean);
      }
      const data = await call('search', { part: 'snippet', type: 'video', maxResults: 10,
        videoCategoryId: '10', q: term });
      return videos(data.items.map(row => row.id.videoId));
    },
    async place(playlistId, id, position, from, key) {
      if (spotify) {
        const path = `playlists/${playlistId}/items`;
        if (from < 0) return call(path, {}, 'POST', { uris: [`spotify:track:${id}`], position });
        return call(path, {}, 'PUT', { range_start: from, insert_before: position, range_length: 1 });
      }
      const snippet = { playlistId, position, resourceId: { kind: 'youtube#video', videoId: id } };
      if (from < 0) return call('playlistItems', { part: 'snippet' }, 'POST', { snippet });
      return call('playlistItems', { part: 'snippet' }, 'PUT', { id: key, snippet });
    }
  };
}
