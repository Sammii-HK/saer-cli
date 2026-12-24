// Publishes the four Saer packages from finished files. Used by .github/workflows/release.yml.
//   node scripts/npm-release.mjs verify  DIR VERSION SUMS     the files are the ones listed, each with the right name and version
//   node scripts/npm-release.mjs rehearse DIR VERSION SUMS   the publish commands themselves with --dry-run: nothing is sent
//   node scripts/npm-release.mjs publish DIR VERSION SUMS     engines first, then saer-cli once every engine can be installed
// Safe to run again: a package that is on npm already is skipped when it is the same file, and stops the release when it is not.
// SAER_NPM names another npm command and SAER_WAIT_MS another pause, both for the tests.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ENGINES = ['darwin-arm64', 'linux-arm64', 'linux-x64'].map(p => `@lunar-computing/saer-${p}`);
export const PACKAGES = [...ENGINES, 'saer-cli'];
const fileOf = (name, version) => `${name.replace('@', '').replace('/', '-')}-${version}.tgz`;
const stop = message => { console.error(`Stopped: ${message}`); process.exit(1); };
const npm = process.env.SAER_NPM || 'npm';
const pause = Number(process.env.SAER_WAIT_MS || 20000);
const TRIES = 60;

function verified(dir, version, sums) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) stop(`"${version}" is not a plain version such as 0.2.1`);
  const wanted = new Map(readFileSync(sums, 'utf8').split('\n').filter(Boolean).map(line => {
    const m = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line);
    if (!m) stop(`a line of ${sums} is not a SHA-256 and a file name`);
    return [m[2], m[1]];
  }));
  const files = PACKAGES.map(name => fileOf(name, version));
  const same = list => JSON.stringify([...list].sort()) === JSON.stringify([...files].sort());
  if (!same(wanted.keys())) stop(`${sums} must list exactly: ${files.join(', ')}`);
  if (!same(readdirSync(dir))) stop(`${dir} must hold exactly: ${files.join(', ')}`);
  return PACKAGES.map((name, i) => {
    // The whole path: npm reads "files/x.tgz" as a repository on GitHub.
    const path = resolve(join(dir, files[i]));
    const bytes = readFileSync(path);
    if (createHash('sha256').update(bytes).digest('hex') !== wanted.get(files[i])) stop(`${files[i]} is not the file that was approved`);
    const pkg = JSON.parse(execFileSync('tar', ['-xzOf', path, 'package/package.json'], { encoding: 'utf8' }));
    if (pkg.name !== name || pkg.version !== version) stop(`${files[i]} holds ${pkg.name} ${pkg.version}`);
    if (name === 'saer-cli') {
      const pinned = pkg.optionalDependencies || {};
      if (JSON.stringify(Object.keys(pinned).sort()) !== JSON.stringify([...ENGINES].sort()) || Object.values(pinned).some(v => v !== version)) stop('saer-cli does not ask for exactly these three engines');
    }
    return { name, path, integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}` };
  });
}

// null: not on npm. Any other failure than "not found" stops the release, so a network fault is never read as "not published".
function onNpm(name, version) {
  try {
    return execFileSync(npm, ['view', `${name}@${version}`, 'dist.integrity', '--prefer-online'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || null;
  } catch (error) {
    if (/E404/.test(`${error.stderr}${error.stdout}`)) return null;
    return stop(`npm could not be asked about ${name}: ${String(error.stderr || error).trim().split('\n')[0]}`);
  }
}

const sleep = () => new Promise(done => setTimeout(done, pause));
async function arrived({ name, integrity }, version) {
  for (let i = 0; i < TRIES; i++) {
    const there = onNpm(name, version);
    if (there === integrity) return console.log(`On npm: ${name}@${version}`);
    if (there) stop(`${name}@${version} on npm is another file`);
    await sleep();
  }
  stop(`${name}@${version} was sent, but npm does not show it yet. Run this again later: what is published is skipped`);
}

const [command, dir, version, sums] = process.argv.slice(2);
if (!['verify', 'rehearse', 'publish'].includes(command) || !sums) stop('use: npm-release.mjs verify|rehearse|publish DIR VERSION SUMS');
const packages = verified(dir, version, sums);
console.log(`The four files for ${version} are the approved ones.`);
if (command !== 'verify') {
  const rehearsal = command === 'rehearse';
  const send = p => {
    const there = onNpm(p.name, version);
    if (there && there !== p.integrity) stop(`${p.name}@${version} is on npm already, with another file`);
    if (there) return console.log(`Already there: ${p.name}@${version}`);
    execFileSync(npm, ['publish', p.path, '--tag', 'latest', '--access', 'public', '--provenance=false', ...(rehearsal ? ['--dry-run'] : [])], { stdio: 'inherit' });
  };
  const engines = packages.filter(p => p.name !== 'saer-cli');
  for (const p of packages) { // look at all four before sending any
    const there = onNpm(p.name, version);
    if (there && there !== p.integrity) stop(`${p.name}@${version} is on npm already, with another file`);
  }
  engines.forEach(send);
  if (rehearsal) {
    send(packages.find(p => p.name === 'saer-cli'));
    console.log('Rehearsed: npm accepts every command, and nothing was sent.');
    process.exit(0);
  }
  for (const p of engines) await arrived(p, version);
  const main = packages.find(p => p.name === 'saer-cli');
  send(main);
  await arrived(main, version);
}
