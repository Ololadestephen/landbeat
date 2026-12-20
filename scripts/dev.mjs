import { execFileSync, spawn } from 'node:child_process';

execFileSync('npm', ['run', 'build:server'], { stdio: 'inherit' });

const server = spawn('node', ['dist-server/server.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT ?? '4173' },
});
const vite = spawn('npx', ['vite'], { stdio: 'inherit', env: process.env });

function shutdown() {
  server.kill('SIGTERM');
  vite.kill('SIGTERM');
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.on('exit', (code) => {
  if (code && code !== 0) {
    vite.kill('SIGTERM');
    process.exitCode = code;
  }
});
