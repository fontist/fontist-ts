#!/usr/bin/env node
// Fetch the fontist/formulas corpus (the v5 branch's Formulas/ tree) at the
// revision pinned in FORMULAS_REV, for the corpus conformance spec.
// usage: node scripts/corpus-fetch.mjs [dest]   (default ./.corpus/formulas)
// FONTIST_FORMULAS_SRC may name an existing formulas checkout holding Formulas/ at the pinned rev.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dest = resolve(process.argv[2] ?? join(root, '.corpus', 'formulas'));
const rev = readFileSync(join(root, 'FORMULAS_REV'), 'utf8').trim();
const formulas = join(dest, 'Formulas');

if (!existsSync(formulas)) {
  mkdirSync(dest, { recursive: true });
  if (process.env.FONTIST_FORMULAS_SRC) {
    cpSync(join(process.env.FONTIST_FORMULAS_SRC, 'Formulas'), formulas, { recursive: true });
  } else {
    const tmp = join(dest, '_clone');
    const git = (...a) => execFileSync('git', a, { stdio: 'inherit' });
    git('clone', '--quiet', '--filter=blob:none', '--no-checkout', 'https://github.com/fontist/formulas', tmp);
    git('-C', tmp, 'checkout', '--quiet', rev, '--', 'Formulas');
    renameSync(join(tmp, 'Formulas'), formulas);
    rmSync(tmp, { recursive: true, force: true });
  }
}
const count = execFileSync('find', [formulas, '-name', '*.yml'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).length;
console.log(`corpus-fetch: ${count} formulas at ${rev}`);
