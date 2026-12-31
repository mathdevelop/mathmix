import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { emptyLibrary, library } from './library.js';

function atomic(file, data) {
  writeFileSync(file + '.tmp', data, { mode: 0o600, flush: true });
  renameSync(file + '.tmp', file);
}

// Never put OAuth secrets on the command line or in a playlist.
function protect(data, decrypt = false) {
  if (process.platform !== 'win32') return data;
  const action = decrypt ? 'Unprotect' : 'Protect';
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = "Stop"
    Add-Type -AssemblyName System.Security
    $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $result = [Security.Cryptography.ProtectedData]::${action}($bytes, $null, "CurrentUser")
    [Console]::Write([Convert]::ToBase64String($result))
  `], { input: Buffer.from(data).toString('base64'), encoding: 'utf8', windowsHide: true });
  return Buffer.from(output, 'base64');
}

export function storage(folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, 'playlist.mathmix');
  const vault = join(folder, 'accounts.local');
  const load = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  if (!existsSync(file)) atomic(file, JSON.stringify(emptyLibrary(), null, 2));
  return {
    initial: library(JSON.parse(load(file))),
    accounts: existsSync(vault) ? JSON.parse(protect(readFileSync(vault), true).toString()) : {},
    saveAccounts(accounts) {
      atomic(vault, protect(JSON.stringify(accounts)));
    },
    save(input, restoring = false) {
      const next = library(input);
      const data = JSON.stringify(next, null, 2);
      const old = load(file);
      if (data !== old) {
        atomic(join(folder, restoring ? 'before-restore.mathmix' : 'previous.mathmix'), old);
        atomic(file, data);
      }
      return next;
    }
  };
}
