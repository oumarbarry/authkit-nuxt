import type { HeadersBag } from '@workos/authkit-session'

/**
 * The part of an h3 event this library touches. Matches both h3 v1
 * (Nitro 2, Nuxt 4 default) and h3 v2 (Nitro 3), so the package never
 * imports h3 at runtime.
 */
export interface AuthKitEvent {
  context: Record<string, unknown>
  /** h3 v2 */
  req?: Request
  /** h3 v2. `errHeaders` (h3 >= 2.1) are the headers kept on error responses. */
  res?: { headers: Headers, errHeaders?: Headers }
  /** h3 v2 */
  url?: URL
  /** h3 v1 */
  method?: string
  /** h3 v1 */
  path?: string
  /** h3 v1 (since 1.8) */
  headers?: Headers
  /** h3 v1 */
  node?: {
    req: AsyncIterable<Uint8Array> & { headers: Record<string, string | string[] | undefined> }
    res: { appendHeader: (name: string, value: string | string[]) => unknown }
  }
}

function isV2(event: AuthKitEvent): event is AuthKitEvent & { req: Request, res: { headers: Headers, errHeaders?: Headers }, url: URL } {
  return typeof event.req?.headers?.get === 'function' && !!event.res?.headers
}

export function getHeader(event: AuthKitEvent, name: string): string | undefined {
  if (isV2(event)) return event.req.headers.get(name) ?? undefined
  if (event.headers) return event.headers.get(name) ?? undefined
  const value = event.node?.req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value.join(', ') : value
}

export function getMethod(event: AuthKitEvent): string {
  return (isV2(event) ? event.req.method : event.method ?? 'GET').toUpperCase()
}

/** Path with query string, as the browser sent it. */
export function getPath(event: AuthKitEvent): string {
  if (isV2(event)) return event.url.pathname + event.url.search
  return event.path ?? '/'
}

export function getQuery(event: AuthKitEvent): URLSearchParams {
  const path = getPath(event)
  const index = path.indexOf('?')
  return new URLSearchParams(index === -1 ? '' : path.slice(index + 1))
}

export function appendSetCookie(event: AuthKitEvent, values: readonly string[]): void {
  if (values.length === 0) return
  if (isV2(event)) {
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
    event.node?.res.appendHeader('set-cookie', [...values])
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
  if (isV2(event)) return event.req.text()
  // h3 v1 keeps the body in different places depending on the runtime, the
  // same lookup as its own `readRawBody`.
  const v1 = event as AuthKitEvent & { _requestBody?: unknown, web?: { request?: Request } }
  const req = event.node?.req as (AuthKitEvent['node'] & object)['req'] & { rawBody?: unknown, body?: unknown } | undefined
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
