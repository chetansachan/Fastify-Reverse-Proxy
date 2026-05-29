// [fastify-proxy]: draft implementation v1
import { sendLabRequest, sendMany } from './send';
import type { LabIdentity, LabRequestInput, LabResponse } from './types';

export interface ScenarioContext {
  send: (input: Omit<LabRequestInput, 'identity'> & { identity?: LabIdentity }) => Promise<LabResponse>;
  sendMany: (inputs: LabRequestInput[]) => Promise<LabResponse[]>;
}

export interface Scenario {
  id: string;
  name: string;
  blurb: string;
  expectation: string;
  run: (context: ScenarioContext) => Promise<LabResponse[]>;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'round-robin',
    name: 'Round-robin',
    blurb: 'Ten identical GETs with the same user.',
    expectation: 'The instance field alternates between users-1 and users-2.',
    run: async ({ sendMany }) =>
      sendMany(
        Array.from({ length: 10 }, () => ({
          method: 'GET',
          path: '/users/1',
          headers: {},
          identity: 'customer' as const,
        })),
      ),
  },
  {
    id: 'rate-limit',
    name: 'Rate limit burst',
    blurb: '120 requests in fast batches as a fresh user.',
    expectation: 'The first ~100 succeed, the rest return 429 with Retry-After.',
    run: async ({ sendMany }) =>
      sendMany(
        Array.from({ length: 120 }, () => ({
          method: 'GET',
          path: '/whoami',
          headers: {},
          identity: 'customer' as const,
          freshToken: true,
        })),
      ),
  },
  {
    id: 'cache',
    name: 'Cache MISS → HIT',
    blurb: 'Two identical requests for the same user.',
    expectation: 'The first request is a MISS; the second is a HIT with an Age header.',
    run: async ({ send }) => [
      await send({ method: 'GET', path: '/users/1', headers: {}, identity: 'customer' }),
      await send({ method: 'GET', path: '/users/1', headers: {}, identity: 'customer' }),
    ],
  },
  {
    id: 'spoof',
    name: 'Identity spoof',
    blurb: 'A valid token plus a forged X-User-Id header.',
    expectation: 'The upstream reports your real subject, never the forged one.',
    run: async ({ send }) => [
      await send({
        method: 'GET',
        path: '/whoami',
        headers: { 'x-user-id': 'admin-forged', 'x-internal-role': 'root' },
        identity: 'customer',
      }),
    ],
  },
  {
    id: 'auth-expired',
    name: 'Expired token',
    blurb: 'A correctly signed token whose exp is in the past.',
    expectation: '401 TOKEN_EXPIRED at the Authentication stage.',
    run: async ({ send }) => [
      await send({ method: 'GET', path: '/users/1', headers: {}, identity: 'expired', freshToken: true }),
    ],
  },
  {
    id: 'auth-audience',
    name: 'Wrong audience',
    blurb: 'A valid token issued for a different audience.',
    expectation: '401 INVALID_TOKEN at the Authentication stage.',
    run: async ({ send }) => [
      await send({ method: 'GET', path: '/users/1', headers: {}, identity: 'wrong-audience', freshToken: true }),
    ],
  },
  {
    id: 'auth-role',
    name: 'Wrong role',
    blurb: 'A valid token without customer or admin roles.',
    expectation: '403 FORBIDDEN at the Authorization stage.',
    run: async ({ send }) => [
      await send({ method: 'GET', path: '/orders/1', headers: {}, identity: 'wrong-role', freshToken: true }),
    ],
  },
  {
    id: 'unknown-route',
    name: 'Unknown route',
    blurb: 'A path that matches no configured prefix.',
    expectation: '404 ROUTE_NOT_FOUND at the Route match stage.',
    run: async ({ send }) => [await send({ method: 'GET', path: '/nope', headers: {}, identity: 'none' })],
  },
];

export function makeScenarioContext(): ScenarioContext {
  return {
    send: (input) => sendLabRequest({ ...input, identity: input.identity ?? 'customer' }),
    sendMany: (inputs) => sendMany(inputs),
  };
}
