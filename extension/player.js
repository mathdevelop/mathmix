// Serialized by chrome.scripting.executeScript. Keep all dependencies inside
// this function. Read only music metadata; use the player's own UI actions.
export async function player({ service, op, playlist, add, before, changes, expected }) {
  const spotify = service === 'spotify';
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const text = el => el?.textContent?.trim() || '';
  const visible = el => el.getClientRects().length > 0;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const incomplete = 'Não foi possível ler a playlist inteira. Confira a página, as faixas indisponíveis e o login.';
  const changed = 'A playlist mudou durante a operação. Confira a lista e sincronize novamente.';
  const manual = 'Use uma playlist sua e a ordem personalizada ou manual no serviço.';
  const missing = 'Não encontrei a gravação exata. Confira o link e adicione a faixa no serviço.';
  const failed = 'O player não confirmou a alteração. Confira a playlist antes de tentar novamente.';
  const same = (a,b) => a.length === b.length && a.every((id,i) => id === b[i]);
  const duration = value => /^\d+:\d\d$/.test(value) ? value.split(':').reduce((a,b) => a*60 + Number(b), 0) : 0;
  async function until(fn, message, timeout = 16000) {
    const end = Date.now() + timeout;
    do {
      const result = fn();
      if (result) return result;
      await wait(240);
    } while (Date.now() < end);
    throw new Error(message);
  }

  // The Spotify DOM only contains the visible rows. The same track list
  // used by drag-and-drop exposes loaded rows and stable occurrence IDs.
  function props(el, predicate) {
    let node = el?.[Object.keys(el || {}).find(k => k.startsWith('__reactFiber$'))];
    for (let i = 0; node && i < 55; i++, node = node.return) {
      if (node.memoizedProps && predicate(node.memoizedProps)) return node.memoizedProps;
    }
  }
  function spotifyList() {
    const grid = $('main [data-testid="playlist-tracklist"]');
    const row = grid && $('[data-testid="tracklist-row"]',grid);
    if (!row) return;
    const ref = props(row,p => p.outerRef?.current?.getRows)?.outerRef.current;
    const controls = props(row,p => p.contextUri && p.uri && 'canRemovePlaylistItems' in p);
    if (!ref || !controls) return;
    check(controls.contextUri === `spotify:playlist:${playlist}`, changed);
    const rows = ref.getRows();
    return { grid, row, rows, controls };
  }
  function spotifyTrack(row) {
    const id = row?.uri?.match(/^spotify:track:(\w{22})$/)?.[1];
    check(id && row.name && row.artists?.[0]?.name && !row.isLocal, incomplete);
    return { spotify:id, title:row.name, artist:row.artists[0].name, album:row.album?.name || '',
      seconds:Math.round((row.duration?.milliseconds || 0) / 1000) };
  }
  async function loadSpotify() {
    let last = -1;
    return until(() => {
      const list = spotifyList();
      if (!list) {
        if ($('main [data-testid="edit-image-button"]') && !$('main [data-testid="playlist-tracklist"]') &&
          /(?:vamos encontrar algo|let.s find something|playlist vazia|playlist is empty)/i.test($('main').innerText))
          return { rows:[] };
        return;
      }
      const { rows, grid, row } = list;
      if (Number(grid.getAttribute('aria-rowcount')) !== rows.length + 1) return;
      const index = rows.findIndex(item => !item?.uri);
      if (index < 0) return list;
      if (index === last) return;
      last = index;
      let scroll = grid.parentElement;
      while (scroll && !/scroll|auto/.test(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
      check(scroll, incomplete);
      const top = grid.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      scroll.scrollTop += top + index * row.getBoundingClientRect().height;
    }, incomplete, 45000);
  }
  async function firstSpotifyTrack(item) {
    const selector = 'main input[role="combobox"],main input[type="search"],aside#Desktop_PanelContainer_Id input[role="combobox"]';
    if (!$(selector)) all('main button').find(b => /^(Adicionar|Add)$/i.test(text(b)))?.click();
    const field = await until(() => $(selector), missing);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, item.query);
    field.dispatchEvent(new Event('input',{ bubbles:true }));
    const button = await until(() => {
      for (const row of all('[data-testid="assisted-curation-search-results"] [role="group"],main [data-testid="tracklist-row"]')) {
        const uri = props(row,p => p.uri?.startsWith('spotify:track:'))?.uri;
        if (uri === `spotify:track:${item.id}`) return all('button', row).find(b =>
          /^(Adicionar( à playlist)?|Add( to playlist)?)$/i.test(b.ariaLabel || text(b)));
      }
    }, missing);
    button.click();
  }
  async function spotifyPlaylist() {
    const name = await until(() => text($('main h1')), incomplete);
    const list = await loadSpotify();
    const tracks = list.rows.map(spotifyTrack);
    const checkEdit = ({ rows, grid, controls }) => {
      if (rows.length) check(controls.canRemovePlaylistItems && typeof controls.onMove === 'function' &&
        !grid.querySelector('[aria-sort="ascending"],[aria-sort="descending"]'), manual);
      else check($('main [data-testid="edit-image-button"]'), manual);
    };
    if (op !== 'read') checkEdit(list);
    if (op !== 'apply') return { name, tracks };
    const order = tracks.map(t => t.spotify);
    check(same(order, before), changed);
    for (const item of changes) {
      const { id, position, from } = item;
      const current = await loadSpotify();
      checkEdit(current);
      check(same(current.rows.map(r => spotifyTrack(r).spotify), order), changed);
      const { rows, controls } = current;
      // The player's drop handlers use 1 for before and 2 for after.
      if (from >= 0) {
        check(rows[from]?.uid && rows[position]?.uid && order[from] === id, changed);
        controls.onMove([rows[from]], position, 1);
        order.splice(from,1);
      } else if (rows.length) {
        check(typeof controls.onInsert === 'function', manual);
        controls.onInsert([`spotify:track:${id}`], Math.min(position, rows.length-1), position === rows.length ? 2 : 1);
      } else await firstSpotifyTrack(item);
      order.splice(position,0,id);
      await until(() => {
        const rows = spotifyList()?.rows;
        return rows?.length === order.length && rows[position]?.uri === `spotify:track:${id}`;
      }, failed);
      await wait(600);
    }
    return { done:true };
  }
  async function spotifySearch() {
    const rows = await until(() => {
      const rows = all('main [data-testid="tracklist-row"]');
      if (rows.length || $('main [data-testid="no-search-results"]')) return rows;
    }, 'A busca do Spotify não carregou.');
    return { tracks:rows.slice(0,12).map(row => {
      const link = $('a[href*="/track/"]', row);
      return { spotify:link?.pathname.split('/').at(-1), title:text(link),
        artist:text($('a[href*="/artist/"]',row)), album:text($('a[href*="/album/"]',row)),
        seconds:duration(all('[role="gridcell"]',row).at(-1)?.innerText.trim()) };
    }).filter(t => t.spotify && t.title && t.artist) };
  }

  function musicTrack(item) {
    const runs = item?.flexColumns?.map(c => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
    const endpoint = item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint;
    const parts = runs?.[1]?.map(r => r.text).join('').split(/\s*•\s*/) || [];
    const time = item?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text;
    const artist = runs?.[1]?.find(r => r.navigationEndpoint?.browseEndpoint)?.text || parts[0];
    return { youtube:item?.playlistItemData?.videoId || endpoint?.videoId, title:runs?.[0]?.[0]?.text, artist,
      album:runs?.[1]?.find(r => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPRE'))?.text
        || runs?.[2]?.find(r => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPRE'))?.text || '',
      seconds:duration(time?.runs?.[0]?.text || time?.simpleText || parts.at(-1)),
      topic:endpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV' };
  }
  async function youtubeSearch() {
    const filter = await until(() => all('ytmusic-chip-cloud-chip-renderer').find(el =>
      visible(el) && /^(Músicas|Songs)$/i.test(text(el))), 'Não foi possível abrir o filtro Músicas.');
    if (!filter.hasAttribute('is-selected')) $('a',filter)?.click();
    const results = await until(() => {
      if (!filter.hasAttribute('is-selected') && !$('ytmusic-chip-cloud-chip-renderer[is-selected]')) return;
      const rows = all('ytmusic-shelf-renderer ytmusic-responsive-list-item-renderer').filter(visible);
      const hits = rows.map(row => ({ row, track:musicTrack(row.data) }))
        .filter(({ track:t }) => t.youtube && t.artist && t.title && t.seconds);
      if (hits.length) return hits;
    }, 'Nenhuma música identificada na busca do YouTube Music.');
    if (!add) return { tracks:results.slice(0,12).map(r => r.track) };
    const hit = results.find(r => r.track.youtube === add);
    check(hit && musicTrack(hit.row.data).youtube === add, missing);
    $('ytmusic-menu-renderer button',hit.row)?.click();
    const save = await until(() => all('ytmusic-menu-popup-renderer #items > *').find(e =>
      visible(e) && /^(Salvar na playlist|Save to playlist|Adicionar à playlist|Add to playlist)$/i.test(text(e))), failed);
    save.click();
    const option = await until(() => all('ytmusic-playlist-add-to-option-renderer').find(e =>
      visible(e) && e.data?.playlistId === playlist), manual);
    check(option.data.addToPlaylistServiceEndpoint && !option.data.removeFromPlaylistServiceEndpoint, changed);
    $('button',option)?.click();
    await until(() => !option.isConnected || !visible(option) || option.data?.removeFromPlaylistServiceEndpoint, failed);
    await wait(1200);
    return { done:true };
  }
  async function youtubePlaylist() {
    const header = await until(() => $('ytmusic-responsive-header-renderer h1'), incomplete);
    const name = text(header);
    const root = header.closest('ytmusic-responsive-header-renderer');
    const edit = () => all('button',root).some(b => /^(Editar playlist|Edit playlist)$/i.test(b.ariaLabel));
    if (op !== 'read') check(edit(), manual);
    const shelf = await until(() => {
      const list = $('ytmusic-playlist-shelf-renderer');
      if (list?.data?.playlistId === playlist) return list;
      if (edit() && /^(0 (itens|items|músicas|songs))$/i.test(text($('.second-subtitle',root)))) return { data:{ contents:[] } };
    }, incomplete);
    const count = text($('.second-subtitle',root)).match(/([\d.,\s]+)\s+(?:itens|item[s]?|músicas?|songs?|videos?|vídeos?)\b/i);
    check(count, incomplete);
    const total = Number(count[1].replace(/\D/g,''));
    const rows = () => shelf.data.contents?.map(c => c.musicResponsiveListItemRenderer) || [];
    await until(() => {
      const data = rows();
      if (data.length === total) return true;
      shelf.querySelector?.('#contents')?.lastElementChild?.scrollIntoView({ block:'end' });
    }, incomplete, 45000);
    const tracks = rows().map(musicTrack);
    check(tracks.every(t => t.youtube && t.title && t.artist), incomplete);
    if (op !== 'read' && tracks.length) check(shelf.data.contentsReorderable && !shelf.disableDragging &&
      typeof shelf.onReorderDrop === 'function', manual);
    if (op !== 'apply') return { name, tracks };
    const order = tracks.map(t => t.youtube);
    const added = changes.filter(c => c.from < 0).map(c => c.id);
    check(same(order.filter(id => !added.includes(id)), before) &&
      added.every(id => order.filter(v => v === id).length === 1), changed);
    // Move the changed occurrences only, even when the user's setting
    // inserts new songs at the top of the playlist.
    const future = new Set(added);
    for (const { id, position } of changes) {
      future.delete(id);
      const from = order.indexOf(id);
      check(from >= 0 && same(rows().map(r => musicTrack(r).youtube),order), changed);
      // The plan's positions exclude additions from later operations.
      // Skip those when finding the insertion point in the live list.
      order.splice(from,1);
      let index = 0, seen = 0;
      while (index < order.length && seen < position) {
        if (!future.has(order[index])) seen++;
        index++;
      }
      check(seen === position, changed);
      order.splice(index,0,id);
      if (from === index) continue;
      shelf.onReorderDrop(from,index);
      await until(() => same(rows().map(r => musicTrack(r).youtube),order), failed);
      await wait(900);
    }
    check(same(order,expected), failed);
    return { done:true };
  }

  try {
    const url = new URL(location.href);
    check(url.origin === (spotify ? 'https://open.spotify.com' : 'https://music.youtube.com'), 'Página inesperada.');
    if (op === 'search') {
      check(url.pathname.includes('/search'), 'Confira o login no navegador.');
      return await (spotify ? spotifySearch() : youtubeSearch());
    }
    check(spotify ? url.pathname.endsWith(`/playlist/${playlist}`) :
      url.pathname === '/playlist' && url.searchParams.get('list') === playlist, 'Confira o link e o login no navegador.');
    return await (spotify ? spotifyPlaylist() : youtubePlaylist());
  } catch (error) {
    return { error:error.name === 'Error' ? error.message.slice(0,200) : 'O player mudou ou ainda não carregou. Confira o login e a playlist.' };
  }
}
