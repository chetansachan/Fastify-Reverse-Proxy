// [fastify-proxy]: draft implementation v1
const gatewayUrl = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8080';
const sub = process.argv[2] ?? 'u_demo';
const roles = (process.argv[3] ?? 'customer').split(',');

const response = await fetch(`${gatewayUrl}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ sub, roles }),
});

if (!response.ok) {
  console.error(`login failed: ${response.status} ${await response.text()}`);
  process.exit(1);
}

const body = (await response.json()) as { token: string; expiresIn: number };
console.log(body.token);
console.error(`minted token for ${sub} (roles: ${roles.join(', ')}), expires in ${body.expiresIn}s`);
