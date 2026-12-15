export type ApiErrorKind =
  | 'unreachable'
  | 'not_found'
  | 'rate_limited'
  | 'validation'
  | 'server'
  | 'bad_response';

/** Classified failure of a call to the DevDigest REST API. */
export class ApiError extends Error {
  constructor(
    public readonly kind: ApiErrorKind,
    message: string,
    public readonly status?: number,
    /** Server error code from the `{ error: { code } }` envelope, when present. */
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
