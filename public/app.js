const $ = selector => document.querySelector(selector);
const services = ['spotify', 'youtube'];
const labels = { spotify: 'Spotify', youtube: 'YouTube Music' };
const paths = {
  archive: 'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01',
  edit: 'M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  plus: 'M12 5v14M5 12h14', import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  sync: 'M20 10a8.2 8.2 0 0 0-14-4L3 9m0-5v5h5m-4 5a8.2 8.2 0 0 0 14 4l3-3m0 5v-5h-5',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0M16 16l5 5',
  sort: 'M4 5h11M4 10h8M4 15h5M18 9v11m-4-4 4 4 4-4',
  right: 'M4 12h16m-6-6 6 6-6 6', close: 'm6 6 12 12M6 18 18 6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  note: 'M9 17V5l12-2v12M9 9l12-2M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  check: 'M4 12l5 5L20 6'
};
function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
function logo(s) {
  return `<svg aria-hidden="true" class="logo" viewBox="0 0 32 32">${s === 'spotify'
    ? '<circle cx="16" cy="16" r="16" fill="#1ed760"/><g stroke="#121212" fill="none" stroke-linecap="round"><path d="M6 11q11-3.4 20 1.6" stroke-width="3"/><path d="M7.6 16q9-3 17 1.4" stroke-width="2.5"/><path d="M9 20.6q7-2.2 14 1.2" stroke-width="2.1"/></g>'
    : '<circle cx="16" cy="16" r="16" fill="#ff0033"/><circle cx="16" cy="16" r="10" fill="none" stroke="white"/><path d="M13 10.8v10.4l9-5.2z" fill="white"/>'}</svg>`;
}
function icons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => el.outerHTML = icon(el.dataset.icon));
}
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const link = (s, id) => s === 'spotify' ? `https://open.spotify.com/track/${id}` : `https://music.youtube.com/watch?v=${id}`;
const clock = sec => sec ? `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}` : '';
const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const modal = $('#modal');
let state, toastTimer, modalRevision, working = false;

function notify(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => $('#toast').hidden = true, 5500);
}
function fail(error) {
  const message = error.message === 'Failed to fetch' ? 'Servidor indisponível. Abra o start.cmd.' : error.message;
  if (!modal.open) return notify(message);
  $('#error').textContent = message;
  $('#error').hidden = false;
  $('#error').scrollIntoView({ block: 'nearest' });
}
function handle(fn) {
  return async event => {
    event?.preventDefault();
    if (working) return;
    working = true;
    $('#error').hidden = true;
    document.body.classList.add('waiting');
    try { await fn(event); } catch (error) { fail(error); }
    finally { working = false; document.body.classList.remove('waiting'); }
  };
}
function click(id, fn) { $('#' + id).onclick = handle(fn); }
function show(title, content) {
  if (!modal.open) modalRevision = state.revision;
  $('#heading').textContent = title;
  $('#content').innerHTML = content;
  $('#error').hidden = true;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  $('#content input:not([type=file])')?.focus();
}
async function post(action, fields = {}) {
  const indicator = $('#activity');
  const delay = setTimeout(() => {
    indicator.hidden = false;
    indicator.textContent = 'Aguardando o servidor. Se houver sincronização em curso, a operação continuará em seguida.';
    indicator.scrollIntoView({ block:'nearest' });
  }, 600);
  let response;
  try {
    response = await fetch(`/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, revision: modal.open ? modalRevision : state.revision }) });
  } finally {
    clearTimeout(delay);
    indicator.hidden = true;
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
async function update(action, fields, message) {
  await post(action, fields);
  modal.close();
  if (message) notify(message);
  await refresh();
}
async function refresh() {
  const response = await fetch(`/api/state?revision=${state?.revision || ''}`);
  const next = await response.json();
  const changed = !state || state.revision !== next.revision;
  if (!next.playlist) next.playlist = state.playlist;
  const servicesChanged = !state || state.busy !== next.busy ||
    JSON.stringify(state.connections) !== JSON.stringify(next.connections);
  state = next;
  $('#saved').textContent = state.busy ? 'Processando…' : 'Salvo localmente';
  $('#saved').classList.remove('offline');
  if (changed) renderSongs();
  if (servicesChanged) renderServices();
}
function renderServices() {
  const { connections } = state;
  $('#sync').hidden = !services.some(s => connections[s].target);
  $('#sync').disabled = state.busy;
  $('#services').innerHTML = services.map(s => {
    const { connected, target, browser } = connections[s];
    return `<div class="service">${logo(s)}<div>${labels[s]}${connected
      ? `<span>${browser ? 'Chrome · ' : ''}${target ? (browser ? '' : 'Automática · ') + esc(target.name) : 'Sem destino'}</span>` : ''}</div>
      <button id="${s}">${connected ? 'Gerenciar' : 'Conectar'}</button></div>`;
  }).join('');
  $('#reports').innerHTML = services.map(s => {
    const report = connections[s].report;
    if (!report) return '';
    const { error, time, more, pending, extra, count, warning } = report;
    const text = error || [`${count} alterações`, more && 'continuando em lotes', pending && `${pending} pendentes`,
      extra && `${extra} itens extras preservados`, warning].filter(Boolean).join(' · ');
    return `<p class="${error || warning ? 'warning' : ''}"><b>${labels[s]}</b> · ${new Date(time).toLocaleTimeString('pt-BR')} · ${esc(text)}</p>`;
  }).join('');
  services.forEach(s => click(s, () => connection(s)));
}
function renderSongs() {
  const { tracks, name } = state.playlist;
  $('#name').textContent = name;
  document.title = `mathmix · ${name}`;
  const seconds = tracks.reduce((sum, t) => sum + t.seconds, 0);
  const duration = seconds >= 3600 ? `${Math.floor(seconds/3600)} h ${Math.floor(seconds/60)%60} min` :
    seconds >= 60 || !seconds ? `${Math.floor(seconds/60)} min` : `${seconds} s`;
  $('#stats').innerHTML = `${icon('note')} ${tracks.length} música${tracks.length === 1 ? '' : 's'}
    <em></em>${icon('clock')} ${duration}${tracks.some(t => !t.seconds) ? ' (parcial)' : ''}`;
  const pending = tracks.filter(song => !song.spotify || !song.youtube);
  const filter = $('#pending');
  filter.hidden = !pending.length;
  if (!pending.length) filter.ariaPressed = 'false';
  filter.textContent = `${pending.length} pendente${pending.length === 1 ? '' : 's'}`;
  filter.title = 'Filtrar músicas sem link em um ou nos dois serviços';
  const query = fold($('#search').value.trim());
  const rows = (filter.ariaPressed === 'true' ? pending : tracks).filter(t =>
    fold(`${t.title} ${t.artist} ${t.album}`).includes(query));
  const list = $('#songs');
  if (!tracks.length) {
    list.innerHTML = $('#empty').innerHTML;
    icons(list);
    click('guide', help);
    return;
  }
  if (!rows.length) {
    list.innerHTML = '<div class="empty"><h3>Nenhuma música encontrada</h3><p>Confira o filtro e o texto da busca.</p></div>';
    return;
  }
  list.innerHTML = `<div class="row columns"><span>#</span><span>Música</span><span>Álbum</span><span>Duração</span><span>Links</span></div>` +
    rows.map((t, i) => `<div class="row" data-id="${t.id}"><span>${i+1}</span>
      <button class="song" data-edit><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></button>
      <span>${esc(t.album || '—')}${t.year ? ' · ' + t.year : ''}</span><span>${clock(t.seconds) || '—'}</span>
      <div class="links">${services.map(s => t[s] ? `<a target="_blank" rel="noreferrer" href="${link(s,t[s])}" title="Abrir no ${labels[s]}">${logo(s)}</a>` :
        `<button class="plain missing" data-find="${s}" title="Vincular ao ${labels[s]}">${logo(s)}</button>`).join('')}</div>
      <button class="plain" data-edit title="Editar música">${icon('edit')}</button></div>`).join('');
}

function field(key, label, value = '', attrs = '') {
  return `<label>${label}<input name="${key}" value="${esc(value)}" maxlength="300" ${attrs}></label>`;
}
function form(title, html, submit, fn) {
  show(title, `<form>${html}<div class="bottom"><button class="primary">${submit}</button></div></form>`);
  $('#content form').onsubmit = handle(event => fn(Object.fromEntries(new FormData(event.target))));
}
function songForm(song = {}) {
  const editing = !!song.id && state.playlist.tracks.some(t => t.id === song.id);
  const fields = services.map(s => `<div class="pair">${field(s, `${labels[s]} · link ou ID`, song[s])}
    ${state.connections[s].connected ? `<button type="button" id="find-${s}">Buscar</button>` : ''}</div>`).join('');
  form(editing ? 'Editar música' : 'Adicionar música', `
    <div class="grid">${field('title','Título',song.title,'required')}${field('artist','Artista',song.artist,'required')}</div>
    <p>Para buscar a mesma gravação automaticamente, informe a duração e ative um destino. Você também pode colar os links exatos.</p>
    <div class="grid">${field('seconds','Duração',clock(song.seconds),'placeholder="3:45" pattern="[0-9]+:[0-5][0-9]"')}
    ${field('album','Álbum',song.album)}</div>
    <details ${song.year || song.isrc ? 'open' : ''}><summary>Ano e ISRC</summary>
      <div class="grid">${field('year','Ano',song.year || '','type="number" min="1000" max="9999"')}${field('isrc','ISRC',song.isrc)}</div>
    </details>${fields}
    ${editing ? '<button type="button" class="link danger" id="remove">Remover da playlist local</button>' : ''}`,
    editing ? 'Salvar alterações' : 'Adicionar à playlist', async () => {
      const next = readSong();
      if (editing && services.some(s => song[s] && song[s] !== next[s])) {
        if (!confirm('Os links antigos continuarão nas playlists remotas. Salvar as alterações?')) return;
      } else if (editing && (song.title !== next.title || song.artist !== next.artist) &&
        services.some(s => song[s] && song[s] === next[s])) {
        if (!confirm('Título ou artista alterado. Os links atuais ainda correspondem à gravação correta?')) return;
      }
      await update('save', { song: next }, editing ? 'Alterações salvas.' : 'Música adicionada.');
    });
  function readSong() {
    const data = Object.fromEntries(new FormData($('#content form')));
    const [m,s] = data.seconds.split(':');
    const topic = song.topic && song.youtube === data.youtube &&
      ['title','artist','album'].every(key => (song[key] || '') === data[key]);
    return { ...data, id: song.id, topic, seconds: data.seconds ? +m * 60 + +s : 0 };
  }
  for (const s of services) {
    if (state.connections[s].connected) click(`find-${s}`, () => findSong(s, readSong()));
  }
  if (editing) click('remove', () => {
    if (confirm('Remover da playlist local? As cópias nos serviços serão mantidas.')) {
      return update('remove', { id: song.id }, 'Música removida da playlist local.');
    }
  });
}

function findSong(service, draft) {
  const connected = services.filter(s => state.connections[s].connected);
  if (!connected.includes(service)) return songForm(draft);
  show(`Buscar no ${labels[service]}`, `
    <div class="actions">${connected.map(s => `<button id="choose-${s}" ${s === service ? 'disabled' : ''}>${logo(s)}${labels[s]}</button>`).join('')}</div>
    <form><label>Título e artista ou link da faixa<div class="pair"><input required name="query" maxlength="250"
      value="${esc(draft ? `${draft.title} ${draft.artist}`.trim() : '')}"><button class="primary">Buscar</button></div></label></form>
    <div id="results"></div><button id="manual" class="link">${draft ? 'Voltar à edição' : 'Preencher manualmente'}</button>`);
  connected.forEach(s => click(`choose-${s}`, () => findSong(s, draft)));
  click('manual', () => songForm(draft));
  $('#content form').onsubmit = handle(async event => {
    const term = new FormData(event.target).get('query').trim();
    const linkService = /^(spotify:|https:\/\/open\.spotify\.com\/)/i.test(term) ? 'spotify' :
      /^https:\/\/(?:(?:music\.|www\.|m\.)?youtube\.com|youtu\.be)\//i.test(term) ? 'youtube' : null;
    if (linkService && linkService !== service) {
      if (!connected.includes(linkService)) throw new Error(`Conecte ${labels[linkService]} ou use o preenchimento manual.`);
      if (state.connections[linkService].browser) return songForm({ ...draft, [linkService]:term, topic:false });
      const { song } = await post('lookup', { service: linkService, value:term });
      return songForm(withSelection(draft, song, linkService));
    }
    if (linkService && state.connections[service].browser) return songForm({ ...draft, [service]:term, topic:false });
    $('#results').textContent = 'Buscando…';
    let results;
    try {
      results = /^(https:|spotify:)/.test(term)
        ? [(await post('lookup', { service, value: term })).song]
        : (await post('search', { service, term })).results;
    } finally { $('#results').textContent = ''; }
    $('#results').innerHTML = results.map((t,i) => `<div class="result"><div><b>${esc(t.title)}</b>
      <p>${esc([t.artist,t.album,t.year,clock(t.seconds)].filter(Boolean).join(' · '))}</p>
      <a href="${link(service,t[service])}" target="_blank" rel="noreferrer">Abrir no ${labels[service]} ↗</a></div>
      <button id="pick${i}">Escolher</button></div>`).join('') || '<p>Nenhuma versão encontrada.</p>';
    results.forEach((t,i) => click(`pick${i}`, () => songForm(withSelection(draft, t, service))));
  });
}

function withSelection(draft, song, service) {
  const next = { ...draft, [service]: song[service] };
  for (const key of ['title','artist','seconds','album','isrc','year']) next[key] ||= song[key];
  if (service === 'youtube') next.topic = song.topic &&
    ['title','artist','album'].every(key => next[key] === song[key]);
  return next;
}

async function readFile(input) {
  const file = input.files[0];
  if (!file || file.size > 16*1024*1024) throw new Error('Escolha um arquivo de até 16 MB.');
  try { return JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
  catch { throw new Error('Arquivo JSON inválido.'); }
}
function picker(id, label, accept = '.json') {
  return `<label>${label}<input type="file" required id="${id}" accept="${accept}"></label>`;
}
function backup() {
  form('Backup da playlist', `<p>Seu arquivo .mathmix guarda a lista, os metadados e os links. Guarde uma cópia fora deste computador. As contas são reconectadas à parte.</p>
    <a class="button" href="/backup" download>${icon('import')} Baixar backup</a><hr>
    ${picker('restore','Restaurar de um arquivo','.mathmix')}<p>A restauração substitui a playlist local e desativa os destinos automáticos.</p>`,
    'Restaurar backup', async () => {
      const playlist = await readFile($('#restore'));
      if (confirm(`Substituir a playlist local por “${playlist.name}” e desativar a sincronização?`)) {
        await update('restore', { playlist }, 'Backup restaurado. Escolha os destinos para voltar a sincronizar.');
      }
    });
}
function options(lists) {
  return `<label>Playlist<select required name="list"><option value="">Selecione uma playlist</option>
    ${lists.map((list,i) => `<option value="${i}">${esc(list.name)}</option>`).join('')}</select></label>`;
}
async function doImport(action, fields) {
  const r = await post(action, fields);
  modal.close();
  notify(`Adicionadas: ${r.added} · Vínculos: ${r.linked} · Ignoradas: ${r.skipped}`);
  await refresh();
}
function importMenu() {
  show('Importar playlist', `<p>Importe suas músicas para a lista principal. As faixas atuais serão mantidas e os destinos ativos serão atualizados.</p>
    ${services.map(s => `<button class="choice" id="from-${s}">${logo(s)}${labels[s]}<span>${state.connections[s].connected ? 'Escolher playlist' : 'Conectar'}</span></button>`).join('')}
    <hr><b>Spotify sem Premium</b><p>Use o arquivo Playlist1.json dos seus <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer">dados pessoais do Spotify ↗</a>.</p>
    ${picker('export','Arquivo de playlists')}<div id="exportLists"></div>`);
  for (const s of services) click(`from-${s}`, async () => {
    if (!state.connections[s].connected) return connection(s, true);
    if (state.connections[s].browser) return browserPlaylist(s, true);
    const { lists } = await post('playlists', { service: s });
    form(`Importar do ${labels[s]}`, options(lists), 'Importar músicas', data =>
      doImport('import', { service: s, id: lists[data.list].id }));
  });
  $('#export').onchange = handle(async event => {
    $('#exportLists').innerHTML = '';
    const { playlists } = await readFile(event.target);
    if (!Array.isArray(playlists) || !playlists.length) throw new Error('Nenhuma playlist encontrada neste arquivo.');
    $('#exportLists').innerHTML = `<form>${options(playlists)}<div class="bottom"><button class="primary">Importar músicas</button></div></form>`;
    $('#exportLists form').onsubmit = handle(event => doImport('export-file',
      { list: playlists[new FormData(event.target).get('list')] }));
  });
}

async function browserPlaylist(service, importing) {
  const { lists } = await post('playlists', { service });
  const label = labels[service];
  const hint = service === 'spotify' ? 'https://open.spotify.com/playlist/…' : 'https://music.youtube.com/playlist?list=…';
  form(importing ? `Importar do ${label}` : `Destino no ${label}`, `
    <p>${importing ? 'As faixas serão mescladas à lista local. Os destinos ativos receberão as mudanças.' :
      'Escolha uma playlist sua com ordem manual. O mathmix poderá adicionar e mover músicas, inclusive em listas públicas.'}</p>
    ${lists.length ? `<label>Playlists abertas no Chrome<select name="tab"><option value="">Escolha uma aba ou cole o link</option>
      ${lists.map((list,i) => `<option value="${i}">${esc(list.name)} · ${esc(list.id.slice(-5))}</option>`).join('')}</select></label>` : ''}
    <label>Link da playlist<input name="url" maxlength="2048" placeholder="${hint}" ${lists.length ? '' : 'required'}></label>
    <p>O Chrome abrirá abas temporárias. Deixe a página do mathmix aberta até terminar.</p>`,
    importing ? 'Importar músicas' : 'Ativar sincronização', data => {
      const id = data.url.trim() || lists[data.tab]?.id;
      if (!id) throw new Error('Escolha uma aba ou cole o link da playlist.');
      return importing ? doImport('import', { service,id }) :
        update('target', { service,id }, 'Sincronização ativada no Chrome.');
    });
}

function browserSetup(service, importing) {
  const profile = document.documentElement.dataset.mathmix;
  show(`Usar o Chrome · ${labels[service]}`, `
    <p>Use o perfil em que você já entrou no ${labels[service]}. O login fica no Chrome. Não cole senhas nem cookies.</p>
    ${profile ? `<p>Extensão detectada. O mathmix usará abas temporárias para buscar, importar e atualizar músicas. Mantenha esta página aberta.</p>` :
      `<ol class="setup">
        <li>Abra <code>chrome://extensions</code> e ative <b>Modo do desenvolvedor</b>.</li>
        <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>extension</b> dentro de <b>mathmix</b>.
        ${state.canOpenFolder ? '<button class="link" id="folder">Mostrar pasta no Explorador</button>' : ''}</li>
        <li>Volte aqui e atualize esta página. A instalação vale para os dois serviços.</li>
      </ol>`}
    <p>Modo experimental. A automação pode contrariar as regras dos serviços e parar de funcionar quando os sites mudarem. Só ative destinos que você pode editar.</p>
    <div class="bottom"><button class="primary" id="use-browser">${profile ? 'Usar esta sessão' : 'Atualizar página'}</button></div>`);
  if ($('#folder')) click('folder', () => post('extension-folder'));
  click('use-browser', async () => {
    if (!profile) {
      location.hash = service;
      location.reload();
      return;
    }
    await post('browser-connect', { service, profile });
    await refresh();
    if (importing) return browserPlaylist(service, true);
    connection(service);
  });
}

function connection(service, importing = false) {
  const { connected, target, browser } = state.connections[service];
  const spotify = service === 'spotify';
  if (!connected) {
    show(`Conectar ${labels[service]}`, `
      <p>Escolha como o mathmix vai acessar este serviço.</p>
      <button class="choice" id="browser">Usar sessão do Chrome<span>${document.documentElement.dataset.mathmix ? 'Extensão instalada' : 'Experimental'}</span></button>
      <p>Use o login atual, sem ${spotify ? 'Premium ou cadastro de desenvolvedor' : 'configurar o Google Cloud'}. Requer a extensão local e a aba do mathmix aberta.</p>
      <button class="choice" id="oauth">Usar API oficial<span>OAuth</span></button>
      <p>${spotify ? 'Exige Premium do proprietário do aplicativo.' : 'Exige credenciais do Google Cloud.'} Funciona com a aba fechada.</p>`);
    click('browser', () => browserSetup(service, importing));
    click('oauth', () => oauth(service, spotify));
    return;
  }
  show(labels[service], `<p>${target ? 'Destino automático: <b>' + esc(target.name) + '</b>.' : 'Escolha um destino para ativar a sincronização.'}</p>
    ${browser ? '<p>Chrome · experimental. Use sua sessão atual com esta aba aberta. Para criar uma playlist nova, crie-a no serviço e selecione o link aqui.</p><button id="read-list" class="choice">Importar playlist do Chrome</button>' : ''}
    <p>O mathmix adiciona e ordena as faixas vinculadas no início da playlist, sem apagar os itens extras. Para trazer músicas do serviço, use Importar.</p>
    ${browser ? '' : `<button id="create" class="choice">Criar playlist privada ${icon('plus')}</button>`}
    <button id="existing" class="choice">Usar playlist existente ${icon('right')}</button>
    ${target ? '<button id="pause" class="choice">Desativar sincronização</button>' : ''}
    <hr><button id="disconnect" class="link danger">Desconectar conta</button>`);
  if (browser) click('read-list', () => browserPlaylist(service, true));
  else click('create', () => {
    if (confirm(`Criar “${state.playlist.name}” no ${labels[service]} e ativar a sincronização automática?`))
      return update('target', { service, create: true }, 'Sincronização ativada.');
  });
  click('existing', async () => {
    if (browser) return browserPlaylist(service, false);
    const { lists } = await post('playlists', { service });
    form('Escolher destino', `${options(lists)}<p>A lista escolhida pode ser pública. As músicas serão adicionadas e reordenadas automaticamente.</p>`,
      'Ativar sincronização', data => update('target', { service, id: lists[data.list].id }, 'Sincronização ativada.'));
  });
  if (target) click('pause', () => update('target', { service }, 'Sincronização desativada.'));
  click('disconnect', () => {
    if (confirm('Esquecer a autorização local? Sua playlist e os links serão mantidos.'))
      return update('disconnect', { service }, 'Conta desconectada.');
  });
}

function oauth(service, spotify) {
    form(`Conectar ${labels[service]}`, spotify ? `
      <p>O dono do app precisa de <b>Spotify Premium</b>. Sem assinatura, use Importar → Arquivo de playlists.</p>
      <p>Crie um app com Web API no <a target="_blank" rel="noreferrer" href="https://developer.spotify.com/dashboard">Spotify Dashboard ↗</a> e cadastre este endereço de retorno:</p>
      <code>${location.origin}/callback/spotify</code>${field('clientId','Client ID','','required')}` :
      `<p>No <a target="_blank" rel="noreferrer" href="https://console.cloud.google.com/apis/credentials">Google Cloud ↗</a>, ative a YouTube Data API v3, configure o consentimento e crie um cliente OAuth para computador. Se estiver em teste, adicione seu e-mail.</p>
      <p>Selecione o JSON desse cliente. O acesso fica neste computador. O YouTube Music só exibe os vídeos reconhecidos como música.</p>
      ${picker('google','Credenciais do Google')}`, 'Continuar para autorização', async data => {
        if (!spotify) {
          const { installed } = await readFile($('#google'));
          if (!installed) throw new Error('Selecione um cliente OAuth para computador.');
          data = { clientId: installed.client_id, secret: installed.client_secret };
        }
        location.href = (await post('connect', { service, ...data })).url;
      });
}
function help() {
  show('Como começar', `<b>1. Monte sua playlist</b><p>Use Adicionar música para digitar título e artista ou buscar em uma conta conectada. Em Importar, você pode usar uma playlist sua ou o JSON do Spotify.</p>
    <b>2. Conecte os serviços</b><p>Escolha uma playlist de destino em cada conta. O mathmix envia as faixas em ordem A–Z após alterações e confere os destinos a cada 15 minutos com o servidor aberto. No modo Chrome, mantenha esta aba aberta também.</p>
    <b>3. Confira as versões</b><p>Os ícones cinza indicam links pendentes. Clique para buscar a gravação ou colar o link. A duração ajuda a distinguir versões. Exclusões são apenas locais.</p>
    <b>4. Antes de formatar</b><p>Guarde o backup da playlist em local privado fora do computador. Na nova máquina, clone o projeto, restaure o backup, reconecte as contas e escolha os destinos existentes.</p>
    <div class="actions"><button id="start" class="primary">Adicionar música</button><button id="load">Importar playlist</button></div>`);
  click('start', addSong);
  click('load', importMenu);
}
function addSong() {
  const service = services.find(s => state.connections[s].connected);
  service ? findSong(service) : songForm();
}
icons();
click('help', help);
click('close', () => modal.close());
click('backup', backup);
click('import', importMenu);
click('add', addSong);
click('sync', () => update('sync', {}, 'Sincronização solicitada.'));
click('rename', () => form('Renomear playlist', field('name','Nome local',state.playlist.name,'required'),
  'Salvar nome', data => update('rename', data)));
$('#songs').addEventListener('click', event => {
  const row = event.target.closest('[data-id]');
  if (!row) return;
  const song = state.playlist.tracks.find(t => t.id === row.dataset.id);
  const find = event.target.closest('[data-find]');
  if (find) findSong(find.dataset.find, song);
  else if (event.target.closest('[data-edit]')) songForm(song);
});
$('#search').oninput = () => { if (state) renderSongs(); };
click('pending', () => {
  $('#pending').ariaPressed = String($('#pending').ariaPressed !== 'true');
  renderSongs();
});
async function poll() {
  try {
    if (!working && !modal.open) await refresh();
  } catch {
    $('#saved').textContent = 'Sem conexão local';
    $('#saved').classList.add('offline');
  }
  setTimeout(poll, state?.busy ? 1200 : 4500);
}
await poll();
const callback = location.hash.slice(1);
if (state && services.includes(callback)) {
  history.replaceState(null, '', '/');
  connection(callback);
}
