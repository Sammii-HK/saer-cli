// The release script against a stand-in for npm. Nothing here reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../npm-release.mjs', import.meta.url));
const V = '9.8.7';
const ENGINES = ['darwin-arm64', 'linux-arm64', 'linux-x64'].map(p => `@lunar-computing/saer-${p}`);
const file = name => `${name.replace('@', '').replace('/', '-')}-${V}.tgz`;

function setup(change = {}) {
  const top = mkdtempSync(join(tmpdir(), 'npm-release-'));
  const files = join(top, 'files'), store = join(top, 'npm');
  mkdirSync(files); mkdirSync(store);
  for (const name of [...ENGINES, 'saer-cli']) {
    const pkg = join(top, 'package'); mkdirSync(pkg, { recursive: true });
    const json = { name, version: V, ...(name === 'saer-cli' ? { optionalDependencies: Object.fromEntries(ENGINES.map(e => [e, change.pin || V])) } : {}) };
    writeFileSync(join(pkg, 'package.json'), JSON.stringify(json));
    execFileSync('tar', ['-czf', join(files, file(name)), '-C', top, 'package']);
  }
  const sums = join(top, 'sums');
  writeFileSync(sums, readdirSync(files).map(f => `${createHash('sha256').update(readFileSync(join(files, f))).digest('hex')}  ${f}\n`).join(''));
  // The stand-in keeps one file for each published package, shows it only when asked a second time, and writes down each publish.
  const npm = join(top, 'npm.mjs');
  writeFileSync(npm, `#!${process.execPath}
import { createHash } from 'node:crypto'; import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const [c, a, ...rest] = process.argv.slice(2); const at = n => ${JSON.stringify(store)} + '/' + n.replace(/[@/]/g, '_');
if (process.env.FAKE_DOWN) { console.error('npm error code ECONNREFUSED'); process.exit(1); }
if (c === 'view') { const n = at(a.slice(0, a.lastIndexOf('@')));
  if (existsSync(n + '.new')) { writeFileSync(n, readFileSync(n + '.new')); (await import('node:fs')).rmSync(n + '.new'); console.error('npm error code E404'); process.exit(1); }
  if (!existsSync(n)) { console.error('npm error code E404'); process.exit(1); } console.log(readFileSync(n, 'utf8')); }
if (c === 'publish') { if (!/^(\\/|[A-Za-z]:|\\.)/.test(a)) { console.error('npm would read this as a GitHub repository'); process.exit(128); }
  if (rest.includes('--dry-run')) { appendFileSync(${JSON.stringify(join(top, 'rehearsed'))}, a + '\\n'); process.exit(0); }
  const p = JSON.parse(execFileSync('tar', ['-xzOf', a, 'package/package.json'], { encoding: 'utf8' }));
  if (process.env.FAKE_FAIL === p.name) process.exit(1);
  appendFileSync(${JSON.stringify(join(top, 'log'))}, p.name + ' ' + rest.join(' ') + '\\n'); writeFileSync(at(p.name) + '.new', 'sha512-' + createHash('sha512').update(readFileSync(a)).digest('base64')); }
`, { mode: 0o755 });
  // from the folder above, with a relative folder, as the workflow does
  const run = (command, env = {}, version = V) => spawnSync(process.execPath, [SCRIPT, command, 'files', version, sums], { cwd: top, encoding: 'utf8', env: { ...process.env, SAER_NPM: npm, SAER_WAIT_MS: '1', ...env } });
  const sent = () => existsSync(join(top, 'log')) ? readFileSync(join(top, 'log'), 'utf8').trim().split('\n').map(l => l.split(' ')[0]) : [];
  return { top, files, store, sums, run, sent, log: () => readFileSync(join(top, 'log'), 'utf8'), end: () => rmSync(top, { recursive: true, force: true }) };
}

test('publishes the engines first and saer-cli last, as the default version', () => {
  const s = setup(); const r = s.run('publish');
  assert.equal(r.status, 0, r.stderr); assert.deepEqual(s.sent(), [...ENGINES, 'saer-cli']);
  assert.equal(s.log().match(/--tag latest --access public --provenance=false/g).length, 4); s.end();
});
test('verify publishes nothing', () => { const s = setup(); assert.equal(s.run('verify').status, 0); assert.deepEqual(s.sent(), []); s.end(); });
test('rehearse sends the same four commands with --dry-run, publishes nothing, and skips what is out', () => {
  const s = setup(); const r = s.run('rehearse'); const seen = () => readFileSync(join(s.top, 'rehearsed'), 'utf8').trim().split('\n').length;
  assert.equal(r.status, 0, r.stderr); assert.equal(seen(), 4); assert.deepEqual(s.sent(), []); assert.match(r.stdout, /nothing was sent/);
  s.run('publish', { FAKE_FAIL: ENGINES[2] }); s.run('verify'); assert.deepEqual(s.sent(), ENGINES.slice(0, 2)); s.end();
});
test('a second run after a break sends only what is missing', () => {
  const s = setup(); assert.notEqual(s.run('publish', { FAKE_FAIL: ENGINES[2] }).status, 0);
  assert.deepEqual(s.sent(), ENGINES.slice(0, 2)); s.run('publish'); s.run('publish');
  assert.equal(s.sent().filter(n => n === 'saer-cli').length, 1); s.end();
});
test('stops before sending anything when npm holds another file under this version', () => {
  const s = setup(); writeFileSync(join(s.store, 'saer-cli'), 'sha512-other'); const r = s.run('publish');
  assert.equal(r.status, 1); assert.match(r.stderr, /another file/); assert.deepEqual(s.sent(), []); s.end();
});
test('a network fault is not read as "not published"', () => {
  const s = setup(); const r = s.run('publish', { FAKE_DOWN: '1' }); assert.equal(r.status, 1); assert.match(r.stderr, /could not be asked/); assert.deepEqual(s.sent(), []); s.end();
});
test('refuses a changed file, an extra file, a missing file, another version and a beta number', () => {
  let s = setup(); writeFileSync(join(s.files, file('saer-cli')), 'x'); assert.match(s.run('publish').stderr, /not the file that was approved/); s.end();
  s = setup(); writeFileSync(join(s.files, 'extra.tgz'), 'x'); assert.match(s.run('publish').stderr, /must hold exactly/); s.end();
  s = setup(); rmSync(join(s.files, file(ENGINES[0]))); assert.match(s.run('publish').stderr, /must hold exactly/); s.end();
  s = setup(); assert.match(s.run('publish', {}, '9.8.6').stderr, /must list exactly/); assert.match(s.run('publish', {}, '9.8.7-beta.1').stderr, /plain version/); s.end();
});
test('refuses a saer-cli that asks for other engines', () => { const s = setup({ pin: '9.8.6' }); assert.match(s.run('verify').stderr, /exactly these three engines/); s.end(); });
