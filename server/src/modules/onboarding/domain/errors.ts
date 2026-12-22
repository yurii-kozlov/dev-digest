import { AppError } from '../../../platform/errors.js';

/** Code and status are part of the shared contract (SPEC-06 AC-13). */
export class RepoNotClonedError extends AppError {
  constructor(message = 'The repository has no working copy yet', details?: unknown) {
    super('repo_not_cloned', message, 409, details);
  }
}
