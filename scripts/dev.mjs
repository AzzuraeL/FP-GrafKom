import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverScript = path.join(rootDir, 'backend', 'server.py');
const winVenvPython = path.join(rootDir, 'backend', '.venv', 'Scripts', 'python.exe');
const unixVenvPython = path.join(rootDir, 'backend', '.venv', 'bin', 'python');

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(600);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function findPython() {
  if (fs.existsSync(winVenvPython)) return winVenvPython;
  if (fs.existsSync(unixVenvPython)) return unixVenvPython;
  return process.platform === 'win32' ? 'python' : 'python3';
}

const children = [];

function cleanup() {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});

async function main() {
  const backendAlreadyRunning = await isPortOpen(8000);
  if (!backendAlreadyRunning && fs.existsSync(serverScript)) {
    const py = findPython();
    const backendProc = spawn(py, [serverScript], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    backendProc.on('error', (err) => {
      console.warn('[dev] Could not auto-start Python VTON backend:', err.message);
    });
    children.push(backendProc);
  } else if (backendAlreadyRunning) {
    console.log('[dev] Python VTON backend already listening on http://127.0.0.1:8000');
  }

  const viteBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite'
  );
  const viteProc = spawn(viteBin, process.argv.slice(2), {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  children.push(viteProc);

  viteProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main();
