// [fastify-proxy]: draft implementation v1
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const services: { file: string; env: Record<string, string> }[] = [
  { file: 'demo/auth-service/index.ts', env: { INSTANCE_NAME: 'auth-1', PORT: '3003' } },
  { file: 'demo/users-service/index.ts', env: { INSTANCE_NAME: 'users-1', PORT: '3001' } },
  { file: 'demo/users-service/index.ts', env: { INSTANCE_NAME: 'users-2', PORT: '3002' } },
  { file: 'demo/orders-service/index.ts', env: { INSTANCE_NAME: 'orders-1', PORT: '3010' } },
];

const children: ChildProcess[] = services.map((service) =>
  spawn(process.execPath, ['--import', 'tsx', resolve(root, service.file)], {
    cwd: root,
    env: { ...process.env, ...service.env },
    stdio: 'inherit',
  }),
);

function shutdown(): void {
  for (const child of children) {
    child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

for (const child of children) {
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`demo service exited with code ${code}`);
      shutdown();
    }
  });
}

console.log('demo upstreams listening: users 3001/3002, orders 3010, auth 3003');
console.log('start the gateway with: npm run dev');
