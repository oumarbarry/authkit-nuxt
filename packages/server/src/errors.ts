/**
 * Refresh failures WorkOS documents as retryable: keep the session and try
 * again on a later request. Anything else (`invalid_grant`, a revoked or
 * replayed refresh token, a malformed session) is terminal: clear the cookie.
 * See https://workos.com/docs/authkit/session-resilience
 */
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])

// A failed fetch surfaces as a TypeError ("fetch failed" in Node, "Failed to
// fetch" in browsers, "terminated" when the socket drops). Matching the message
// keeps an unrelated programming TypeError terminal.
const NETWORK_ERROR = /fetch failed|failed to fetch|network|load failed|terminated|timeout/i

// jose errors raised while downloading the JWKS, not while checking a token.
const JWKS_UNAVAILABLE = new Set(['ERR_JOSE_GENERIC', 'ERR_JWKS_INVALID', 'ERR_JWKS_TIMEOUT'])

export function isTransientError(error: unknown): boolean {
  const seen = new Set<unknown>()
  let current = error
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current)
    const { status, code } = current as { status?: unknown, code?: unknown }
    if (typeof status === 'number' && RETRYABLE_STATUS.has(status)) return true
    if (typeof code === 'string' && JWKS_UNAVAILABLE.has(code)) return true
    if (current instanceof TypeError && NETWORK_ERROR.test(current.message)) return true
    if (current.name === 'AbortError' || current.name === 'TimeoutError') return true
    current = current.cause
  }
  return false
}

export interface AuthKitHTTPErrorInit {
  status: 401 | 403 | 400 | 405
  message: string
  data?: Record<string, unknown>
}

/**
 * Thrown by `requireAuth()`. h3 v1 and v2 both recognize it as their own HTTP
 * error (v1 through `__h3_error__`, v2 through `name`), so it becomes a clean
 * 401/403 response instead of a logged 500.
 */
export class AuthKitHTTPError extends Error {
  static readonly __h3_error__ = true
  override readonly name = 'HTTPError'
  readonly status: number
  readonly statusText: string
  readonly data?: Record<string, unknown>
  readonly unhandled = false
  readonly fatal = false

  constructor({ status, message, data }: AuthKitHTTPErrorInit) {
    super(message)
    this.status = status
    this.statusText = message
    this.data = data
  }

  /** h3 v1 */
  get statusCode(): number {
    return this.status
  }

  /** h3 v1 */
  get statusMessage(): string {
    return this.statusText
  }

  toJSON() {
    return { status: this.status, statusText: this.statusText, message: this.message, data: this.data }
  }

  /** The error as a JSON response. Elysia renders a thrown error with this. */
  toResponse(): Response {
    return Response.json(this.toJSON(), { status: this.status, headers: { 'cache-control': 'private, no-store' } })
  }

  /** Same as `toResponse()`, under the name Hono looks for. */
  getResponse(): Response {
    return this.toResponse()
  }
}
