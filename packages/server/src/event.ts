import type { HeadersBag } from '@workos/authkit-session'

/**
 * The part of an h3 event this library touches. Loose on purpose: it accepts
 * h3 v1 events (Nitro 2, where `req`/`res` are the Node objects), h3 v2
 * events (Nitro 3) and Nuxt's portable `RequestEvent`, and never imports h3.
 */
export interface AuthKitEvent {
  context: Record<string, unknown>
  req?: unknown
  res?: unknown
  url?: unknown
  method?: string
  path?: string
  headers?: unknown
  node?: unknown
}

interface WebEvent {
  req: Request
  /** `errHeaders` (h3 >= 2.1) are the headers kept on error responses. */
  res: { headers: Headers, errHeaders?: Headers }
  url: URL
}

interface NodeEvent {
  method?: string
  path?: string
  headers?: Headers
  node?: {
    req: AsyncIterable<Uint8Array> & { headers: Record<string, string | string[] | undefined>, rawBody?: unknown, body?: unknown }
    res: { appendHeader: (name: string, value: string | string[]) => unknown }
  }
  _requestBody?: unknown
  web?: { request?: Request }
}

function isWeb(event: AuthKitEvent): event is AuthKitEvent & WebEvent {
  const { req, res } = event as Partial<WebEvent>
  return typeof req?.headers?.get === 'function' && typeof res?.headers?.append === 'function'
}

const asNode = (event: AuthKitEvent) => event as unknown as NodeEvent

export function getHeader(event: AuthKitEvent, name: string): string | undefined {
  if (isWeb(event)) return event.req.headers.get(name) ?? undefined
  const node = asNode(event)
  if (node.headers) return node.headers.get(name) ?? undefined
  const value = node.node?.req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value.join(', ') : value
}

export function getMethod(event: AuthKitEvent): string {
  return (isWeb(event) ? event.req.method : asNode(event).method ?? 'GET').toUpperCase()
}

/** Path with query string, as the browser sent it. */
export function getPath(event: AuthKitEvent): string {
  if (isWeb(event)) return event.url.pathname + event.url.search
  return asNode(event).path ?? '/'
}

export function getQuery(event: AuthKitEvent): URLSearchParams {
  const path = getPath(event)
  const index = path.indexOf('?')
  return new URLSearchParams(index === -1 ? '' : path.slice(index + 1))
}

export function appendSetCookie(event: AuthKitEvent, values: readonly string[]): void {
  if (values.length === 0) return
  if (isWeb(event)) {
    // h3 v2 drops staged headers on 4xx/5xx responses. A refreshed or cleared
    // session must reach the browser even when the route then returns 401/403,
    // or the next request replays a rotated refresh token.
    const { headers, errHeaders } = event.res
    for (const value of values) {
      headers.append('set-cookie', value)
      errHeaders?.append('set-cookie', value)
    }
  }
  else {
    asNode(event).node?.res.appendHeader('set-cookie', [...values])
  }
}

export function setCookiesFromBag(event: AuthKitEvent, bag: HeadersBag | undefined): void {
  appendSetCookie(event, setCookiesOf(bag))
}

export function setCookiesOf(bag: HeadersBag | undefined): string[] {
  if (!bag) return []
  const values: string[] = []
  for (const [key, value] of Object.entries(bag)) {
    if (key.toLowerCase() !== 'set-cookie') continue
    values.push(...(Array.isArray(value) ? value : [value]))
  }
  return values
}

export async function readText(event: AuthKitEvent): Promise<string> {
  if (isWeb(event)) return event.req.text()
  // h3 v1 keeps the body in different places depending on the runtime, the
  // same lookup as its own `readRawBody`.
  const v1 = asNode(event)
  const req = v1.node?.req
  const raw = await (v1._requestBody ?? v1.web?.request?.body ?? req?.rawBody ?? req?.body)
  if (raw === undefined || raw === null) {
    if (!req) return ''
    const decoder = new TextDecoder()
    let text = ''
    for await (const chunk of req) text += decoder.decode(chunk, { stream: true })
    return text + decoder.decode()
  }
  if (typeof raw === 'string') return raw
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) return new TextDecoder().decode(raw)
  if (raw instanceof ReadableStream) return new Response(raw).text()
  return JSON.stringify(raw)
}

export function parseCookieHeader(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>()
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    const name = part.slice(0, index).trim()
    if (name && !cookies.has(name)) cookies.set(name, part.slice(index + 1).trim())
  }
  return cookies
}

export function getCookie(event: AuthKitEvent, name: string): string | null {
  const raw = parseCookieHeader(getHeader(event, 'cookie')).get(name)
  if (raw === undefined) return null
  try {
    return decodeURIComponent(raw)
  }
  catch {
    return null
  }
}

const fetchEvents = new WeakMap<Request, AuthKitEvent>()

/**
 * The AuthKit event of a standard `Request`, for fetch servers without h3
 * (Hono, Elysia, a bare `fetch` handler). The same request always gives the
 * same event, so call it wherever you need one, then pass the response to
 * `withCookies`.
 */
export function toEvent(request: Request): AuthKitEvent {
  let event = fetchEvents.get(request)
  if (!event) {
    event = { req: request, res: { headers: new Headers() }, url: new URL(request.url), context: {} }
    fetchEvents.set(request, event)
  }
  return event
}

// Caches that honor these over `cache-control` (Cloudflare, Fastly, Akamai).
export const CDN_CACHE_HEADERS = ['cdn-cache-control', 'cloudflare-cdn-cache-control', 'surrogate-control']

/**
 * Adds to `response` the cookies AuthKit set during `request` (a refreshed or
 * cleared session, a sign-in verifier), and marks it uncacheable so a shared
 * cache never stores one user's session. Mutates `response`, as frameworks like Hono expect: never
 * return one `Response` object to several requests. Copies it only when its
 * headers are immutable, as on a response from `fetch()`.
 */
export function withCookies(request: Request | AuthKitEvent, response: Response): Response {
  const own = new Set(response.headers.getSetCookie().map(cookieName))
  // A cookie the response sets itself is the app's final word.
  const cookies = pendingCookies(request).filter(cookie => !own.has(cookieName(cookie)))
  if (cookies.length === 0) return response
  let target = response
  try {
    target.headers.set('cache-control', NO_STORE)
  }
  catch {
    target = new Response(response.body, response)
    target.headers.set('cache-control', NO_STORE)
  }
  for (const name of CDN_CACHE_HEADERS) target.headers.delete(name)
  for (const cookie of cookies) target.headers.append('set-cookie', cookie)
  return target
}

/**
 * The cookies AuthKit set during `request`, the last one per name, for
 * adapters that write headers their own way. Send them with
 * `cache-control: private, no-store`. Prefer `withCookies`.
 */
export function pendingCookies(request: Request | AuthKitEvent): string[] {
  const event = request instanceof Request ? fetchEvents.get(request) : request
  const latest = new Map<string, string>()
  for (const cookie of event && isWeb(event) ? event.res.headers.getSetCookie() : []) {
    const name = cookieName(cookie)
    latest.delete(name)
    latest.set(name, cookie)
  }
  return [...latest.values()]
}

export const NO_STORE = 'private, no-store'

function cookieName(cookie: string): string {
  return cookie.slice(0, cookie.indexOf('=')).trim()
}
