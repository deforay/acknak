// Compiles the program, the page and the tests at the same time, and copies what the page needs.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
const compile = project => new Promise((resolve, reject) =>
  spawn(process.execPath, ['node_modules/typescript/bin/tsc', '-p', project], { stdio: 'inherit' })
    .on('exit', code => code ? reject(new Error(`${project} has errors`)) : resolve()));
try {
  await Promise.all(['tsconfig.json', 'tsconfig.page.json', 'tsconfig.test.json'].map(compile));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
mkdirSync('dist/page/icons', { recursive: true });
for (const file of ['index.html', 'style.css']) cpSync(`src/page/${file}`, `dist/page/${file}`);
for (const file of ['style.css', 'Phosphor.woff2']) cpSync(`node_modules/@phosphor-icons/web/src/regular/${file}`, `dist/page/icons/${file}`);
cpSync('build/icon.png', 'dist/page/icon.png');
