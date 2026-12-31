import { randomBytes, createHash } from 'node:crypto';
import { check } from './library.js';

const providers = {
  spotify: {
    auth: 'https://accounts.spotify.com/authorize',
    token: 'https://accounts.spotify.com/api/token',
    scope: 'playlist-read-private playlist-modify-private playlist-modify-public'
  },
  youtube: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.force-ssl'
  }
};
const nonce = () => randomBytes(32).toString('base64url');

async function exchange(service, account, fields) {
  const body = new URLSearchParams({ client_id: account.clientId, ...fields });
  if (account.secret) body.set('client_secret', account.secret);
  const response = await fetch(providers[service].token, {
    method: 'POST', body, signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  check(response.ok && result.access_token, `Autorização recusada (${service}). Confira as credenciais e conecte novamente.`);
  account.access = result.access_token;
  account.expires = Date.now() + result.expires_in * 1000;
  account.refresh = result.refresh_token || account.refresh;
  check(account.refresh, 'Autorize o acesso offline e tente novamente.');
}

export function authorization(store, origin) {
  const { accounts } = store;
  const pending = new Map();
  function set(service, value) {
    if (!value || value.browser) pending.delete(service);
    store.saveAccounts({ ...accounts, [service]: value });
    accounts[service] = value;
  }
  return {
    set,
    begin(service, input) {
      const account = { clientId: String(input.clientId || '').trim() };
      if (service === 'youtube') {
        account.secret = String(input.secret || '').trim();
        check(account.secret && account.clientId.endsWith('.apps.googleusercontent.com'), 'Use o JSON de um cliente Google para computador.');
      } else check(/^[\da-f]{32}$/i.test(account.clientId), 'Confira o Client ID do Spotify.');
      const verifier = nonce();
      const state = nonce();
      const redirect = `${origin}/callback/${service}`;
      pending.set(service, { account, state, verifier, redirect, expires: Date.now() + 600000 });
      const { auth, scope } = providers[service];
      const query = new URLSearchParams({
        response_type: 'code', client_id: account.clientId, scope, redirect_uri: redirect, state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256'
      });
      if (service === 'youtube') {
        query.set('access_type', 'offline');
        query.set('prompt', 'consent');
      }
      return `${auth}?${query}`;
    },
    async finish(service, params) {
      const flow = pending.get(service);
      check(flow && flow.expires > Date.now() && flow.state === params.get('state'), 'Sessão de autorização inválida ou expirada.');
      pending.delete(service);
      const code = params.get('code');
      check(code, 'Conexão cancelada.');
      await exchange(service, flow.account, { code, grant_type: 'authorization_code',
        redirect_uri: flow.redirect, code_verifier: flow.verifier });
      set(service, flow.account);
    },
    async token(service) {
      const account = accounts[service];
      check(account, 'Conecte a conta primeiro.');
      if (account.expires < Date.now() + 60000) {
        const updated = { ...account };
        await exchange(service, updated, { grant_type: 'refresh_token', refresh_token: account.refresh });
        set(service, updated);
      }
      return accounts[service].access;
    }
  };
}
