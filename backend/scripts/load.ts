// [fastify-proxy]: draft implementation v1
import autocannon from 'autocannon';

const directUrl = process.env.DIRECT_URL ?? 'http://127.0.0.1:3001/whoami';
const gatewayUrl = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8080/whoami';
const token = process.env.TOKEN;
const duration = Number(process.env.DURATION ?? 10);
const connections = Number(process.env.CONNECTIONS ?? 50);

function run(name: string, url: string, headers: Record<string, string>) {
  return new Promise<autocannon.Result>((resolve, reject) => {
    const instance = autocannon({ url, duration, connections, headers }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
    autocannon.track(instance, { renderProgressBar: false });
  });
}

const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
const direct = await run('direct', directUrl, headers);
const throughGateway = await run('gateway', gatewayUrl, headers);

function report(name: string, result: autocannon.Result): void {
  console.log(
    `${name.padEnd(10)} rps=${result.requests.average.toFixed(0).padStart(6)} ` +
      `p50=${(result.latency.p50 ?? 0).toFixed(1)}ms p99=${(result.latency.p99 ?? 0).toFixed(1)}ms ` +
      `errors=${result.errors} non2xx=${result.non2xx}`,
  );
}

report('direct', direct);
report('gateway', throughGateway);
console.log(
  `added p50 latency: ${((throughGateway.latency.p50 ?? 0) - (direct.latency.p50 ?? 0)).toFixed(2)}ms, ` +
    `added p99: ${((throughGateway.latency.p99 ?? 0) - (direct.latency.p99 ?? 0)).toFixed(2)}ms`,
);
