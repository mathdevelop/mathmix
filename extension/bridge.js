// Chrome match patterns cannot restrict ports. Do nothing outside the app.
if (location.origin === 'http://127.0.0.1:43821' && location.pathname === '/' &&
    document.querySelector('meta[name="application-name"][content="mathmix"]')) {
  connect().catch(() => delete document.documentElement.dataset.mathmix);
}

async function connect() {
  const { profile } = await chrome.runtime.sendMessage({ op:'profile' });
  document.documentElement.dataset.mathmix = profile;
  let reply;
  while (chrome.runtime.id) {
    let command;
    try {
      const response = await fetch('/api/browser', {
        method:'POST', headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify({ profile, reply }), redirect:'error', signal:AbortSignal.timeout(30000)
      });
      if (!response.ok) throw new Error();
      command = await response.json();
      reply = undefined;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 3000));
      continue;
    }
    if (!command) continue;
    const { id, op, service, playlist, grant } = command;
    try {
      if (op === 'apply') {
        const approval = (await chrome.storage.local.get(service))[service];
        if (!approval || approval.grant !== grant || approval.playlist !== playlist)
          throw new Error('Autorize novamente o destino em Gerenciar.');
      }
      const { result, error } = await chrome.runtime.sendMessage(command);
      if (error) throw new Error(error);
      if (op === 'authorize') {
        const label = service === 'spotify' ? 'Spotify' : 'YouTube Music';
        if (!confirm(`mathmix · ${label}\n\nAutorizar inclusões e mudanças automáticas de ordem em “${result.name}” (${playlist})?\n\nConfira se é a sua playlist. Ela pode ser pública.`))
          throw new Error('Autorização cancelada.');
        result.grant = crypto.randomUUID();
        await chrome.storage.local.set({ [service]: { grant:result.grant, playlist } });
      }
      reply = { id, result };
    } catch (error) {
      reply = { id, error:error.message || 'Não foi possível usar a extensão. Atualize a página.' };
    }
  }
}
