import type { FastifyRequest } from 'fastify';
import type { Container } from '../../platform/container.js';
import { AppError } from '../../platform/errors.js';

export interface RequestContext {
  workspaceId: string;
  userId: string;
}

/**
 * Resolve the tenancy context for a request via the AuthProvider. In MVP
 * (LocalNoAuthProvider) this always returns the default workspace + system user.
 * Every module uses this so workspace scoping is never forgotten.
 *
 * Fails closed: if the provider cannot resolve a user or a workspace, the
 * request is rejected with 401 instead of running unscoped queries.
 */
export async function getContext(
  container: Container,
  req: FastifyRequest,
): Promise<RequestContext> {
  const [user, workspace] = await Promise.all([
    container.auth.currentUser(req),
    container.auth.currentWorkspace(req),
  ]);
  if (!user?.id || !workspace?.id) {
    throw new AppError('unauthorized', 'No workspace context for this request', 401);
  }
  return { workspaceId: workspace.id, userId: user.id };
}
