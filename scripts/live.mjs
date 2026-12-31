// Starts AckNak, and shows each change of the source at once. It has its own folder, so tests can run beside it.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs';
import { build } from './build.mjs';

const FOLDER = '.live';
mkdirSync(FOLDER, { recursive: true });
const { name, productName, version, main } = JSON.parse(readFileSync('package.json', 'utf8'));
writeFileSync(`${FOLDER}/package.json`, JSON.stringify({ name, productName, version, main }));
const make = () => build(`${FOLDER}/dist`, ['tsconfig.json', 'tsconfig.page.json']);

let program;
function start() {
  const started = program = spawn(electron, [FOLDER], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
  // A person closed AckNak
  started.on('exit', code => { if (program === started) process.exit(code ?? 0); });
}
function restart() {
  const before = program;
  program = undefined;
  before.once('exit', start);
  before.kill();
}

let timer;
let working = false;
const changed = new Set();
async function show() {
  if (working || changed.size === 0) return;
  working = true;
  const onlyPage = [...changed].every(file => file.startsWith('page'));
  changed.clear();
  try {
    await make();
    if (onlyPage) program?.send('reload'); else restart();
    console.log(onlyPage ? 'The window is loaded again.' : 'AckNak started again.');
  } catch (error) {
    console.error(`${error.message}. AckNak still shows the version before.`);
  }
  working = false;
  void show();
}

await make().catch(error => {
  console.error(error.message);
  process.exit(1);
});
start();
watch('src', { recursive: true }, (_event, file) => {
  if (!file || file.endsWith('~') || file.includes('.DS_Store')) return;
  changed.add(file);
  clearTimeout(timer);
  timer = setTimeout(show, 150);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => program ? program.kill() : process.exit(0));
