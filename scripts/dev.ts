import { spawn } from 'node:child_process';

const server = spawn('npm', ['run', 'start'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT ?? '4173' },
});
const vite = spawn('npx', ['vite'], { stdio: 'inherit', env: process.env });

function shutdown(): void {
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
