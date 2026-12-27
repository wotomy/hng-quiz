// No flags: compare the existing bundle. --publish: rebuild, update and verify.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const owner = 'wotomy';
const args = process.argv.slice(2);
const publish = args.includes('--publish');
const dataOnly = args.includes('--data-only');
const dataName = 'hng-content-data.json';
const blob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');

function credential() {
  const result = execFileSync('git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
    cwd: root, encoding: 'utf8', windowsHide: true,
    input: 'protocol=https\nhost=github.com\nusername=' + owner + '\n\n',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    stdio: ['pipe', 'pipe', 'ignore']
  });
  const token = result.match(/^password=(.+)$/m)?.[1];
  if (!token) throw Error('GitHub authentication unavailable');
  return token;
}

async function main() {
  if (args.some(a => !['--publish','--data-only'].includes(a))) throw Error('Unknown option');
  process.chdir(root);
  if (publish) {
    for (const script of ['build_index.py','build_bundle.py']) {
      execFileSync('python', [script], {stdio:'inherit', windowsHide:true});
    }
  }
  const names = dataOnly ? [dataName] : readdirSync('bundle').filter(n => /^hng-content-(data|images|q\d+)\.json$/.test(n));
  if (!names.includes(dataName)) throw Error('Missing data bundle');
  const token = credential();
  async function api(path, body) {
    const response = await fetch('https://api.github.com/gists' + path, {
      method:body ? 'PATCH' : 'GET', redirect:'error', signal:AbortSignal.timeout(90000),
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json', 'Cache-Control':'no-cache'},
      body:body && JSON.stringify(body)
    });
    if (!response.ok) throw Error('Gist API HTTP ' + response.status);
    return response.json();
  }
  function validate(g, name) {
    if (g.public !== false || g.owner?.login !== owner || !/^[a-f0-9]+$/.test(g.id) ||
        Object.keys(g.files).length !== 1 || g.files[name]?.filename !== name)
      throw Error('Unexpected Gist for ' + name);
    return g.files[name];
  }
  const remote = new Map();
  for (let page=1; ; page++) {
    const list = await api('?per_page=100&page=' + page);
    for (const g of list) for (const name of Object.keys(g.files)) {
      if (!names.includes(name)) continue;
      validate(g,name);
      if (remote.has(name)) throw Error('Duplicate Gist for ' + name);
      remote.set(name,g);
    }
    if (list.length < 100) break;
  }
  const changes = [];
  for (const name of names) {
    const g = remote.get(name);
    if (!g) throw Error('No existing private Gist for ' + name);
    const bytes = readFileSync('bundle/' + name);
    const hash = blob(bytes);
    if (g.files[name].raw_url.includes('/' + hash + '/')) continue;
    const value = JSON.parse(bytes);
    if (!Object.keys(value).length || (name === dataName && !value.questions?.length))
      throw Error('Empty bundle ' + name);
    changes.push({name, id:g.id, bytes, hash});
  }
  console.log(names.length, 'checked,', changes.length, 'changed');
  for (const {name,id,bytes,hash} of changes) {
    if (!publish) { console.log('Would update', name); continue; }
    const path = '/' + id;
    validate(await api(path), name);
    const updated = validate(await api(path, {files:{[name]:{content:bytes.toString('utf8')}}}),name);
    const url = new URL(updated.raw_url);
    if (url.origin !== 'https://gist.githubusercontent.com' || !url.pathname.includes('/'+id+'/raw/'+hash+'/'))
      throw Error('Unexpected remote revision for ' + name);
    const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(90000)});
    if (!response.ok || !bytes.equals(Buffer.from(await response.arrayBuffer())))
      throw Error('Verification failed for ' + name);
    console.log('Verified', name, bytes.length, 'bytes');
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
