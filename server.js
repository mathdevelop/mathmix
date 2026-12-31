import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { storage } from './src/storage.js';
import { check, library, merge, services, spotifyExport, track } from './src/library.js';
import { authorization } from './src/auth.js';
import { provider } from './src/providers.js';
import { browserBridge, browserProvider } from './src/browser.js';
import { synchronize } from './src/sync.js';

const port = Number(process.env.MATHMIX_PORT || 43821);
let host, origin, auth;
const store = storage(process.env.MATHMIX_DATA || fileURLToPath(new URL('./data/', import.meta.url)));
const { accounts } = store;
const attempted = new Set();
const reports = {};
const bridge = browserBridge();
const adapter = service => accounts[service]?.browser
  ? browserProvider(service, accounts[service], bridge) : provider(service, auth);
let current = store.initial;
let revision = crypto.randomUUID();
let busy = false;
let syncTask;
let timer;

function state(clientRevision) {
  const connections = {};
  for (const s of services) {
    connections[s] = { connected: !!accounts[s], browser: !!accounts[s]?.browser,
      target: accounts[s]?.target, report: reports[s] };
  }
  return { playlist: clientRevision === revision ? undefined : current, revision, connections, busy,
    canOpenFolder:process.platform === 'win32' };
}

function save(next, restoring = false) {
  current = store.save(next, restoring);
  revision = crypto.randomUUID();
}

function schedule(delay = 1500) {
  clearTimeout(timer);
  if (services.some(s => accounts[s]?.target)) {
    timer = setTimeout(() => {
      if (busy) return schedule(3000);
      syncTask = runSync().finally(() => { syncTask = undefined; });
    }, delay);
  }
}

async function runSync() {
  busy = true;
  clearTimeout(timer);
  let more = false;
  try {
    for (const service of services) {
      const target = accounts[service]?.target;
      if (!target) continue;
      try {
        const result = await synchronize({
          service, api: adapter(service), target, current, save, attempted,
          limit: accounts[service]?.browser ? (service === 'youtube' ? 2 : 6) : 30
        });
        reports[service] = { ...result, time: Date.now() };
        more ||= result.more;
      } catch (error) {
        reports[service] = { error: error.message, time: Date.now() };
      }
    }
  } finally {
    busy = false;
    schedule(more ? 60000 : 900000);
  }
}

async function action(path, input) {
  const { service } = input;
  if (['connect', 'browser-connect', 'disconnect', 'playlists', 'target', 'import', 'search', 'lookup'].includes(path)) {
    check(services.includes(service), 'Serviço inválido.');
  }
  const api = adapter(service);
  switch (path) {
    case 'extension-folder': {
      check(process.platform === 'win32', 'Abra a pasta extension no diretório do projeto.');
      const folder = fileURLToPath(new URL('./extension/', import.meta.url));
      const child = spawn('explorer.exe', [folder], { detached:true, stdio:'ignore' });
      child.on('error', () => {});
      child.unref();
      return { ok:true };
    }
    case 'browser-connect':
      check(!accounts[service], 'Desconecte a conta atual primeiro.');
      await bridge.request(input.profile, service, 'ping');
      auth.set(service, { browser:input.profile });
      attempted.clear();
      break;
    case 'connect':
      check(!accounts[service]?.browser, 'Desconecte a extensão primeiro.');
      return { url: auth.begin(service, input) };
    case 'disconnect':
      auth.set(service, undefined);
      delete reports[service];
      break;
    case 'playlists': return { lists: await api.playlists() };
    case 'target': {
      check(accounts[service], 'Conecte a conta primeiro.');
      if (accounts[service].browser) {
        check(!input.create, 'Crie a playlist no serviço e selecione o link.');
        const approved = input.id ? await api.authorize(input.id) : {};
        auth.set(service, { browser:accounts[service].browser, ...approved });
        delete reports[service];
        attempted.clear();
        break;
      }
      let target;
      if (input.create) target = await api.create(current.name);
      else if (input.id) {
        target = (await api.playlists()).find(row => row.id === input.id);
        check(target, 'Selecione uma playlist sua.');
      }
      auth.set(service, { ...accounts[service], target });
      delete reports[service];
      attempted.clear();
      break;
    }
    case 'search': {
      const term = String(input.term || '').trim();
      check(term && term.length <= 250, 'Digite o título e o artista.');
      return { results: await api.search({ title: term, artist: '' }) };
    }
    case 'lookup':
      check(api.lookup, 'Use Preencher manualmente e cole o link da faixa.');
      return { song: await api.lookup(input.value) };
    case 'sync':
      check(services.some(s => accounts[s]?.target), 'Escolha uma playlist de destino em Conexões.');
      schedule(10);
      return { started: true };
    case 'rename':
      save({ ...current, name: input.name });
      break;
    case 'save': {
      const song = track(input.song);
      const others = current.tracks.filter(row => row.id !== song.id);
      check(!others.some(t => t.title.toLowerCase() === song.title.toLowerCase() &&
        t.artist.toLowerCase() === song.artist.toLowerCase() && t.album === song.album &&
        t.seconds === song.seconds && !song.spotify && !song.youtube), 'Essa música já está na playlist.');
      save({ ...current, tracks: [...others, song] });
      break;
    }
    case 'remove':
      save({ ...current, tracks: current.tracks.filter(song => song.id !== input.id) });
      break;
    case 'import':
    case 'export-file': {
      let rows, total;
      if (path === 'import') {
        check(accounts[service]?.browser || (await api.playlists()).some(p => p.id === input.id), 'Selecione uma playlist sua.');
        const items = await api.items(input.id, true);
        total = items.length;
        rows = items.map(row => row.song).filter(Boolean);
      } else {
        rows = spotifyExport(input.list);
        total = input.list.items.length;
      }
      const { result, added, linked } = merge(current, rows);
      save(result);
      schedule();
      return { added, linked, skipped: total - added - linked };
    }
    case 'restore': {
      const next = library(input.playlist);
      for (const s of services) {
        if (accounts[s]?.target) auth.set(s, { ...accounts[s], target: undefined, grant: undefined });
        delete reports[s];
      }
      attempted.clear();
      save(next, true);
      break;
    }
    default: throw new Error('Operação desconhecida.');
  }
  schedule();
  return { ok: true };
}

const assets = { '/': 'text/html', '/app.js': 'text/javascript', '/style.css': 'text/css',
  '/mark.svg': 'image/svg+xml', '/cover.svg': 'image/svg+xml' };

async function readBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    check(length <= 16 * 1024 * 1024, 'O arquivo ultrapassa 16 MB.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const send = data => res.end(JSON.stringify(data));
  try {
    check(req.headers.host === host, `Endereço inválido. Abra ${origin}/ no navegador.`);
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (req.method === 'GET' && Object.hasOwn(assets, path)) {
      res.setHeader('Content-Type', `${assets[path]}; charset=utf-8`);
      return res.end(readFileSync(new URL(`./public${path === '/' ? '/index.html' : path}`, import.meta.url)));
    }
    if (req.method === 'GET' && path === '/api/state') return send(state(url.searchParams.get('revision')));
    if (req.method === 'GET' && path === '/backup') {
      res.setHeader('Content-Disposition', 'attachment; filename="playlist.mathmix"');
      return res.end(JSON.stringify(current, null, 2));
    }
    if (req.method === 'GET' && /^\/callback\/(spotify|youtube)$/.test(path)) {
      const service = path.split('/').pop();
      check(!busy, 'Operação em andamento. Recarregue esta página em alguns instantes.');
      busy = true;
      try {
        await auth.finish(service, url.searchParams);
        delete reports[service];
        res.writeHead(303, { Location: `/#${service}` });
      } finally { busy = false; }
      return res.end();
    }
    check(req.method === 'POST' && path.startsWith('/api/') && req.headers.origin === origin &&
      req.headers['content-type'] === 'application/json', 'Requisição inválida.');
    const input = await readBody(req);
    // Replies must be received while an action or synchronization is waiting.
    if (path === '/api/browser') return bridge.poll(input, res);
    // Wait for the current batch, then recheck for conflicting edits.
    if (syncTask) {
      const before = current;
      const upToDate = input.revision === revision;
      await syncTask;
      if (res.destroyed) return;
      if (upToDate && path === '/api/save') {
        const previous = before.tracks.find(t => t.id === input.song?.id);
        const latest = current.tracks.find(t => t.id === input.song?.id);
        if (JSON.stringify(previous) === JSON.stringify(latest)) input.revision = revision;
      }
    }
    check(!busy, 'Operação em andamento. Aguarde um instante e tente novamente.');
    check(input.revision === revision, 'Playlist alterada. Feche a janela, confira as mudanças e tente de novo.');
    busy = true;
    try {
      send(await action(path.slice(5), input));
    } finally { busy = false; }
  } catch (error) {
    res.statusCode = 400;
    send({ error: error.message });
  }
});

function openBrowser() {
  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('explorer.exe', [origin], { detached: true, stdio: 'ignore' }).unref();
  }
}
server.on('error', error => {
  if (error.code !== 'EADDRINUSE') throw error;
  origin = `http://127.0.0.1:${port}`;
  console.error(`Porta em uso: ${origin}. Confira se o mathmix já está aberto.`);
  openBrowser();
});
server.on('close', () => clearTimeout(timer));
server.listen(port, '127.0.0.1', () => {
  host = `127.0.0.1:${server.address().port}`;
  origin = `http://${host}`;
  auth = authorization(store, origin);
  console.log(`mathmix  •  ${origin}\nMantenha esta janela aberta para sincronizar. Ctrl+C para encerrar.`);
  schedule();
  openBrowser();
});
