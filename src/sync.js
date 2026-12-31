import { choose, library } from './library.js';

// Only move items toward the front. This keeps Spotify's insert_before
// and YouTube's final position equivalent. Preserve all unmanaged items.
export function plan(current, wanted, limit = Infinity) {
  const rows = current.slice();
  const operations = [];
  for (const [position, id] of wanted.entries()) {
    if (operations.length >= limit) break;
    if (rows[position]?.id === id) continue;
    const from = rows.findIndex(row => row.id === id);
    const row = from < 0 ? { id } : rows.splice(from, 1)[0];
    operations.push({ id, position, from, key: row.key });
    rows.splice(position, 0, row);
  }
  return operations;
}

export async function synchronize({ service, api, target, current, save, attempted, limit = 30 }) {
  const tracks = structuredClone(current.tracks);
  const missing = tracks.some(song => !song[service]);
  const remote = await api.items(target.id, missing);
  const catalog = remote.map(row => row.song).filter(Boolean);
  const used = new Set(tracks.map(song => song[service]).filter(Boolean));
  let queries = 0, more = false, changed = false, warning;
  for (const song of tracks) {
    if (song[service]) continue;
    let match = choose(song, catalog, service);
    const key = JSON.stringify([service, song]);
    const searchable = song.seconds || (service === 'spotify' ? song.isrc : song.album);
    if (!match && !warning && !attempted.has(key) && searchable) {
      if (queries >= 8) {
        more = true;
        continue;
      }
      queries++;
      try {
        const results = await api.search(song);
        match = choose(song, results, service);
        attempted.add(key);
      } catch (error) {
        // A separate search quota should not stop already identified tracks.
        warning = error.message;
      }
    }
    if (match && !used.has(match[service])) {
      song[service] = match[service];
      if (service === 'youtube') song.topic = match.topic;
      for (const field of ['seconds', 'album', 'year', 'isrc']) song[field] ||= match[field];
      used.add(song[service]);
      changed = true;
    }
  }
  const next = changed ? library({ ...current, tracks }) : current;
  if (changed) save(next);
  const wanted = next.tracks.map(song => song[service]).filter(Boolean);
  const operations = plan(remote, wanted, limit + 1);
  const known = new Set(remote.map(row => row.id).filter(id => used.has(id)));
  const extra = remote.length - known.size;
  const batch = operations.slice(0, limit);
  if (api.apply && batch.length) {
    await api.apply(target, remote, batch, next.tracks);
  } else {
    for (const op of batch) await api.place(target.id, op.id, op.position, op.from, op.key);
  }
  const count = Math.min(limit, operations.length);
  return { count, extra, warning, pending: tracks.length - wanted.length, more: more || operations.length > limit };
}
