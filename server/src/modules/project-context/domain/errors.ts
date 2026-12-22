import { AppError } from '../../../platform/errors.js';

/** Codes and statuses are part of the shared contract (SPEC-01 / SPEC-04). */
export class InvalidDocPathError extends AppError {
  constructor(message = 'Invalid document path', details?: unknown) {
    super('invalid_doc_path', message, 422, details);
  }
}

export class InvalidDocContentError extends AppError {
  constructor(message = 'Invalid document content', details?: unknown) {
    super('invalid_doc_content', message, 422, details);
  }
}

export class DocTooLargeError extends AppError {
  constructor(message = 'Document is larger than 256 KB', details?: unknown) {
    super('doc_too_large', message, 422, details);
  }
}

export class DocConflictError extends AppError {
  constructor(message = 'The document changed since it was loaded', details?: unknown) {
    super('doc_conflict', message, 409, details);
  }
}

export class DocExistsError extends AppError {
  constructor(message = 'A document already exists at this path', details?: unknown) {
    super('doc_exists', message, 409, details);
  }
}

export class RepoNotClonedError extends AppError {
  constructor(message = 'The repository has no working copy yet', details?: unknown) {
    super('repo_not_cloned', message, 409, details);
  }
}
