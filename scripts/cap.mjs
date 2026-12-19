import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const shimPath = path.join(__dirname, 'cap-ts-compat.cjs');
const capBin = path.join(rootDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
const args = process.argv.slice(2);

const result = spawnSync(
  process.execPath,
  ['--require', shimPath, capBin, ...args],
  {
    cwd: rootDir,
    stdio: 'inherit',
  }
);

process.exit(result.status ?? 1);
