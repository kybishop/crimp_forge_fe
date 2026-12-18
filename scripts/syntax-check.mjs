// `node --check` every first-party ES module, so a new file can't silently skip the syntax gate
// (the old hand-written list missed src/ui/orderClient.js, src/ui/exporter.js and src/cv/*).
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(m?js)$/.test(name) ? [path] : [];
  });
}

const files = [...walk('src'), ...walk('scripts'), ...walk('tests')];
let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) failed += 1;
}
console.log(`syntax:check: ${files.length - failed}/${files.length} files OK`);
process.exit(failed === 0 ? 0 : 1);
