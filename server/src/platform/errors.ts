/**
 * Domain error taxonomy + structured API error envelope. The UX taxonomy
 * (toast/inline/full-screen) is the frontend's concern; the API returns a
 * stable structured body (ApiErrorBody): { error: { code, message, details } }.
 */

import type { StructuredOutputInfo } from '@devdigest/reviewer-core';

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found', details?: unknown) {
    super('not_found', message, 404, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super('validation_error', message, 422, details);
  }
}

export class ExternalServiceError extends AppError {
  constructor(message: string, details?: unknown) {
    super('external_service_error', message, 502, details);
  }
}

/**
 * The model answered, but its output stayed invalid after every attempt. Same
 * code and status as `ExternalServiceError`; satisfies reviewer-core's
 * `isStructuredOutputError` guard.
 */
export class InvalidModelOutputError extends ExternalServiceError implements StructuredOutputInfo {
  readonly isStructuredOutput = true;
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number | null;

  constructor(message: string, info: StructuredOutputInfo, details?: unknown) {
    super(message, details);
    this.model = info.model;
    this.tokensIn = info.tokensIn;
    this.tokensOut = info.tokensOut;
    this.costUsd = info.costUsd;
  }
}

export class ConfigError extends AppError {
  constructor(message: string, details?: unknown) {
    super('config_error', message, 500, details);
  }
}

/** An unexpected failure, reported with a message that is safe to show. */
export class InternalError extends AppError {
  constructor(message: string, details?: unknown) {
    super('internal_error', message, 500, details);
  }
}

/** The request clashes with existing state (e.g. a name already taken). */
export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super('conflict', message, 409, details);
  }
}
