// Compiles the program, the page and the tests at the same time, and copies what the page needs.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const compile = (project, folder) => new Promise((resolve, reject) =>
  spawn(process.execPath, ['node_modules/typescript/bin/tsc', '-p', project, '--outDir', folder], { stdio: 'inherit' })
    .on('exit', code => code ? reject(new Error(`${project} has errors`)) : resolve()));

/** Builds into a new folder first, so a build with errors leaves the one before as it is. */
export async function build(target = 'dist', projects = ['tsconfig.json', 'tsconfig.page.json', 'tsconfig.test.json']) {
  const made = `${target}.new`;
  rmSync(made, { recursive: true, force: true });
  try {
    await Promise.all(projects.map(project => compile(project, made)));
    copyFiles(made);
  } catch (error) {
    rmSync(made, { recursive: true, force: true });
    throw error;
  }
  rmSync(target, { recursive: true, force: true });
  renameSync(made, target);
}

function copyFiles(made) {
  mkdirSync(`${made}/page/icons`, { recursive: true });
  for (const file of ['index.html', 'style.css']) cpSync(`src/page/${file}`, `${made}/page/${file}`);
  for (const file of ['style.css', 'Phosphor.woff2']) cpSync(`node_modules/@phosphor-icons/web/src/regular/${file}`, `${made}/page/icons/${file}`);
  cpSync('node_modules/@phosphor-icons/web/LICENSE', `${made}/page/icons/LICENSE.txt`);
  cpSync('build/icon.png', `${made}/page/icon.png`);
  // The fonts are part of the program, so it needs no internet
  mkdirSync(`${made}/page/fonts`, { recursive: true });
  const RANGES = {
    'latin': 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    'latin-ext': 'U+0100-0130, U+0132-0151, U+0154-02BA, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C0, U+2C60-2C7F, U+A720-A7FF'
  };
  const faces = [['Barlow Semi Condensed', 'barlow-semi-condensed', [400, 600, 700]], ['JetBrains Mono', 'jetbrains-mono', [400, 700]]];
  writeFileSync(`${made}/page/fonts/fonts.css`, faces.flatMap(([family, folder, weights]) => {
    cpSync(`node_modules/@fontsource/${folder}/LICENSE`, `${made}/page/fonts/${folder}-LICENSE.txt`);
    return weights.flatMap(weight => Object.entries(RANGES).map(([part, range]) => {
      const file = `${folder}-${part}-${weight}-normal.woff2`;
      cpSync(`node_modules/@fontsource/${folder}/files/${file}`, `${made}/page/fonts/${file}`);
      return `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url("${file}") format("woff2"); unicode-range: ${range}; }`;
    }));
  }).join('\n') + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await build().catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
