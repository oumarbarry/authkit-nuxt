import { describe, expect, it } from 'vitest'
import { toEvent, withCookies } from '../src'
import { appendSetCookie } from '../src/event'

const request = () => new Request('http://localhost:3000/page')

describe('withCookies', () => {
  it('gives the same event for the same request', () => {
    const req = request()
    expect(toEvent(req)).toBe(toEvent(req))
    expect(toEvent(req)).not.toBe(toEvent(request()))
  })

  it('leaves a response alone when nothing was staged', () => {
    const response = Response.json({ ok: true }, { headers: { 'cache-control': 'public, max-age=60' } })
    expect(withCookies(request(), response).headers.get('cache-control')).toBe('public, max-age=60')
  })

  it('adds staged cookies and makes the response uncacheable, CDN headers included', () => {
    const req = request()
    appendSetCookie(toEvent(req), ['wos-session=new; Path=/; HttpOnly'])
    const response = Response.json({}, { headers: { 'cache-control': 'public, max-age=60', 'cdn-cache-control': 'max-age=600', 'surrogate-control': 'max-age=600' } })
    const out = withCookies(req, response)
    expect(out.headers.getSetCookie()).toEqual(['wos-session=new; Path=/; HttpOnly'])
    expect(out.headers.get('cache-control')).toBe('private, no-store')
    expect(out.headers.get('cdn-cache-control')).toBeNull()
    expect(out.headers.get('surrogate-control')).toBeNull()
  })

  it('keeps the cookie the response sets over one staged earlier, like a new session after a cleared one', () => {
    const req = request()
    appendSetCookie(toEvent(req), ['wos-session=; Max-Age=0; Path=/', 'other=1; Path=/'])
    const response = new Response(null, { status: 302, headers: [['location', '/'], ['set-cookie', 'wos-session=fresh; Path=/']] })
    expect(withCookies(req, response).headers.getSetCookie()).toEqual(['wos-session=fresh; Path=/', 'other=1; Path=/'])
  })

  it('copies a response whose headers are immutable', async () => {
    const req = request()
    appendSetCookie(toEvent(req), ['wos-session=new; Path=/'])
    const immutable = Response.redirect('http://localhost:3000/', 302)
    expect(() => immutable.headers.set('x', '1')).toThrow()
    const out = withCookies(req, immutable)
    expect(out).not.toBe(immutable)
    expect(out.status).toBe(302)
    expect(out.headers.getSetCookie()).toEqual(['wos-session=new; Path=/'])
  })
})
