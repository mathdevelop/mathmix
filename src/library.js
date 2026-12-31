import { randomUUID } from 'node:crypto';

export const services = ['spotify', 'youtube'];
const patterns = { spotify: /^[a-zA-Z0-9]{22}$/, youtube: /^[a-zA-Z0-9_-]{11}$/ };
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
export const emptyLibrary = () => ({ version: 1, name: 'Minha playlist', tracks: [] });

export function check(ok, message) {
  if (!ok) throw new Error(message);
}

function text(value, max = 300) {
  if (value == null) return '';
  check(typeof value === 'string' && value.length <= max, 'Texto inválido ou muito longo.');
  return value.trim();
}

export function parseLink(service, value) {
  value = text(value, 2048);
  if (!value || patterns[service].test(value)) return value;
  let id;
  if (service === 'spotify' && value.startsWith('spotify:track:')) {
    id = value.slice(14);
  } else {
    const url = URL.canParse(value) ? new URL(value) : null;
    if (url?.protocol === 'https:') {
      if (service === 'spotify' && url.hostname === 'open.spotify.com') {
        id = url.pathname.match(/^\/(?:intl-[\w-]+\/)?track\/(\w+)\/?$/)?.[1];
      } else if (service === 'youtube') {
        if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
        if (['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
          id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/shorts\/([^/]+)/)?.[1];
        }
      }
    }
  }
  check(id && patterns[service].test(id), `Link de música inválido: ${service}.`);
  return id;
}

export function track(input) {
  const title = text(input.title);
  const artist = text(input.artist);
  check(title && artist, 'Informe o nome da música e o artista.');
  const seconds = Number(input.seconds || 0);
  const year = Number(input.year || 0);
  check(Number.isInteger(seconds) && seconds >= 0 && seconds < 86400, 'Duração inválida.');
  check(year === 0 || (Number.isInteger(year) && year >= 1000 && year <= 9999), 'Ano inválido.');
  const isrc = text(input.isrc, 20).toUpperCase().replaceAll('-', '');
  check(!isrc || /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc), 'ISRC inválido.');
  return {
    id: typeof input.id === 'string' && /^[a-f0-9-]{36}$/.test(input.id) ? input.id : randomUUID(),
    title, artist, album: text(input.album), year, seconds, isrc,
    spotify: parseLink('spotify', input.spotify), youtube: parseLink('youtube', input.youtube),
    topic: !!input.youtube && input.topic === true
  };
}

export function normalize(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function library(input) {
  check(input?.version === 1 && Array.isArray(input.tracks), 'Backup incompatível. Use um arquivo .mathmix versão 1.');
  const name = text(input.name, 100);
  check(name, 'Dê um nome à playlist.');
  const tracks = input.tracks.map(track);
  for (const key of ['id', ...services]) {
    const values = tracks.map(t => t[key]).filter(Boolean);
    check(new Set(values).size === values.length, `Identificador repetido na playlist: ${key}.`);
  }
  tracks.sort((a,b) => collator.compare(a.title, b.title) || collator.compare(a.artist, b.artist) ||
    collator.compare(a.album, b.album) || a.id.localeCompare(b.id));
  return { version: 1, name, tracks };
}

// A shared identifier is stronger evidence than a similar display title.
function matches(a, b) {
  if (a.isrc && b.isrc) return a.isrc === b.isrc;
  if (normalize(a.title) !== normalize(b.title) || normalize(a.artist) !== normalize(b.artist)) return false;
  if (a.album && b.album && normalize(a.album) !== normalize(b.album)) return false;
  if (a.year && b.year && a.year !== b.year) return false;
  if (a.seconds && b.seconds) return Math.abs(a.seconds - b.seconds) <= 2;
  // Personal Spotify exports lack duration. Require an exact album from
  // the release metadata of a YouTube art track before pairing these.
  return !!(a.album && b.album && (a.topic || b.topic));
}

export function choose(source, candidates, service) {
  const exact = candidates.filter(c => matches(source, c) && (service !== 'youtube' || c.topic));
  return exact.length === 1 ? exact[0] : null;
}

export function merge(current, rows) {
  const tracks = structuredClone(current.tracks);
  let added = 0, linked = 0;
  for (const raw of rows) {
    const row = track(raw);
    if (tracks.some(t => services.some(s => row[s] && t[s] === row[s]))) continue;
    const same = tracks.filter(t => matches(t, row));
    if (same.length === 1) {
      const target = same[0];
      for (const key of ['seconds', 'album', 'year', 'isrc']) target[key] ||= row[key];
      for (const s of services) {
        if (row[s] && !target[s]) {
          target[s] = row[s];
          if (s === 'youtube') target.topic = row.topic;
          linked++;
        }
      }
      continue;
    }
    // Repeated plain entries in a personal export may have no stable ID.
    if (tracks.some(t => !row.spotify && !row.youtube && t.title === row.title &&
      t.artist === row.artist && t.album === row.album && t.seconds === row.seconds)) continue;
    tracks.push(row);
    added++;
  }
  return { result: library({ ...current, tracks }), added, linked };
}

export function spotifyExport(playlist) {
  check(Array.isArray(playlist?.items), 'Playlist do Spotify inválida.');
  const rows = [];
  for (const { track: item } of playlist.items) {
    if (!item?.trackName || !item.artistName) continue;
    const uri = item.trackUri || item.trackURI || '';
    if (uri && !/^spotify:track:[a-zA-Z0-9]{22}$/.test(uri)) continue;
    rows.push({ title: item.trackName, artist: item.artistName, album: item.albumName, spotify: uri });
  }
  return rows;
}
