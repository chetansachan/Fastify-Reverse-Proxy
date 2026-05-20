import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteConfig } from '../../config/types.js';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors.js';

export function authPolicy(route: RouteConfig, app: FastifyInstance) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (route.auth === 'none') return;

    const header = request.headers.authorization;
    if (!header) {
      if (route.auth === 'required') {
        request.gw?.trace.push('auth=missing');
        throw new UnauthorizedError('INVALID_TOKEN', 'Missing bearer token');
      }
      return;
    }

    try {
      await app.authenticate(request, reply);
    } catch (error) {
      request.gw?.trace.push('auth=fail');
      throw error;
    }
    request.gw?.trace.push('auth=ok');

    if (route.roles && route.roles.length > 0) {
      const roles = Array.isArray(request.user?.roles) ? request.user.roles : [];
      if (!route.roles.some((role) => roles.includes(role))) {
        request.gw?.trace.push('authz=403');
        throw new ForbiddenError('The token does not grant access to this route');
      }
      request.gw?.trace.push('authz=ok');
    }
  };
}
