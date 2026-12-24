import { WorkOS } from '@workos-inc/node'
import {
  AuthKitCore,
  AuthService,
  CookieSessionStorage,
  OAuthStateMismatchError,
  PKCECookieMissingError,
  SessionEncryptionError,
  selectStalePKCEVerifierCookieNames,
  sessionEncryption,
} from '@workos/authkit-session'
import type { AuthKitConfig as CoreConfig, GetAuthorizationUrlOptions, Session } from '@workos/authkit-session'
import { name as packageName, version as packageVersion } from '../package.json' with { type: 'json' }
import type { AuthKitEvent } from './event'
import { getCookie, getHeader, getMethod, getPath, getQuery, parseCookieHeader, readText, setCookiesFromBag, setCookiesOf } from './event'
import { AuthKitHTTPError, isTransientError } from './errors'
import { checkRecentAuth, evaluateRule, safeReturnTo } from './rules'
import type {
  AccessTokenClaims,
  Auth,
  AuthKitConfig,
  AuthKitHookEvents,
  AuthKitHooks,
  AuthKitOptions,
  AuthKitRuntimeConfig,
  AuthRequirement,
  AuthRule,
  ClientSession,
  SignedInAuth,
  SignInOptions,
} from './types'

const SIGNED_OUT: Auth = Object.freeze({ user: null })
const CONTEXT_KEY = 'authkit'

class EventCookieStorage extends CookieSessionStorage<AuthKitEvent, undefined> {
  async getCookie(event: AuthKitEvent, name: string): Promise<string | null> {
    return getCookie(event, name)
  }
}

const ENV_KEYS = {
  clientId: 'WORKOS_CLIENT_ID',
  apiKey: 'WORKOS_API_KEY',
  redirectUri: 'WORKOS_REDIRECT_URI',
  cookiePassword: 'WORKOS_COOKIE_PASSWORD',
  cookieName: 'WORKOS_COOKIE_NAME',
  cookieDomain: 'WORKOS_COOKIE_DOMAIN',
  webhookSecret: 'WORKOS_WEBHOOK_SECRET',
} as const

function env(key: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[key] || undefined
}

/** Explicit values win, `WORKOS_*` environment variables fill the gaps. */
export function resolveConfig(input: Partial<AuthKitConfig>): AuthKitConfig & CoreConfig {
  const pick = <K extends keyof typeof ENV_KEYS>(key: K) => input[key] || env(ENV_KEYS[key])
  const config = {
    ...input,
    clientId: pick('clientId') ?? '',
    apiKey: pick('apiKey'),
    redirectUri: pick('redirectUri') ?? '',
    cookiePassword: pick('cookiePassword') ?? '',
    cookieName: pick('cookieName') ?? 'wos-session',
    cookieDomain: pick('cookieDomain'),
    webhookSecret: pick('webhookSecret'),
    cookieMaxAge: input.cookieMaxAge ?? 60 * 60 * 24 * 400,
    apiHttps: input.apiHttps ?? true,
  }

  const problems: string[] = []
  if (!config.clientId) problems.push('clientId is missing (WORKOS_CLIENT_ID)')
  if (!config.redirectUri) problems.push('redirectUri is missing (WORKOS_REDIRECT_URI)')
  else if (!URL.canParse(config.redirectUri)) problems.push(`redirectUri must be an absolute URL, got "${config.redirectUri}"`)
  if (!config.cookiePassword) problems.push('cookiePassword is missing (WORKOS_COOKIE_PASSWORD)')
  else if (config.cookiePassword.length < 32) problems.push(`cookiePassword must be at least 32 characters, got ${config.cookiePassword.length}. Generate one with: openssl rand -base64 32`)
  if (problems.length > 0) {
    throw new Error(`[authkit] Invalid configuration:\n  - ${problems.join('\n  - ')}`)
  }
  return config as AuthKitConfig & CoreConfig
}

function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  const response = Response.json(body, { status, headers })
  response.headers.set('cache-control', 'private, no-store')
  return response
}

function redirect(location: string, cookies: readonly string[] = [], status = 302): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status, headers })
}

/**
 * Cookies are `SameSite=Lax` by default, so a cross-site POST carries no
 * session anyway. This check also covers `SameSite=None` setups.
 */
function isCrossSite(event: AuthKitEvent): boolean {
  const site = getHeader(event, 'sec-fetch-site')
  if (site) return site === 'cross-site'
  const origin = getHeader(event, 'origin')
  if (!origin || origin === 'null') return origin === 'null'
  return URL.canParse(origin) && new URL(origin).host !== getHeader(event, 'host')
}

function callbackErrorCode(error: unknown): string {
  if (error instanceof OAuthStateMismatchError) return 'state_mismatch'
  if (error instanceof PKCECookieMissingError) return 'pkce_cookie_missing'
  if (error instanceof SessionEncryptionError) return 'invalid_state'
  // WorkOS authentication errors carry a code such as `sso_required` or `email_verification_required`.
  const code = (error as { code?: unknown })?.code
  return typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? code : 'authentication_failed'
}

/** Optional WorkOS authorize parameters `@workos/authkit-session` does not forward yet. */
function withExtraAuthorizeParams(url: string, options: SignInOptions): string {
  const { provider, connectionId, domainHint, providerScopes, invitationToken } = options
  if (!provider && !connectionId && !domainHint && !providerScopes?.length && !invitationToken) return url
  const parsed = new URL(url)
  const params = parsed.searchParams
  if (connectionId) {
    params.delete('provider')
    params.set('connection_id', connectionId)
  }
  else if (provider) {
    params.set('provider', provider)
  }
  if (domainHint) params.set('domain_hint', domainHint)
  if (invitationToken) params.set('invitation_token', invitationToken)
  for (const scope of providerScopes ?? []) params.append('provider_scopes', scope)
  return parsed.href
}

function readSignInOptions(query: URLSearchParams): SignInOptions {
  const get = (...keys: string[]) => keys.map(key => query.get(key)).find(Boolean) ?? undefined
  return {
    returnTo: get('returnTo', 'return_to'),
    organizationId: get('organizationId', 'organization_id'),
    loginHint: get('loginHint', 'login_hint'),
    invitationToken: get('invitationToken', 'invitation_token'),
    provider: get('provider'),
    connectionId: get('connectionId', 'connection_id'),
    domainHint: get('domainHint', 'domain_hint'),
  }
}

export type AuthKit = ReturnType<typeof createAuthKit>

/**
 * Create the AuthKit instance for an h3 or Nitro app. Pass a function to read
 * the configuration lazily, on the first request (Nitro runtime config).
 */
export function createAuthKit(config: Partial<AuthKitConfig> | (() => Partial<AuthKitConfig>), options: AuthKitOptions = {}) {
  const { hooks = {} } = options

  interface Instance {
    config: AuthKitConfig & CoreConfig
    client: WorkOS
    core: AuthKitCore
    service: AuthService<AuthKitEvent, undefined>
    storage: EventCookieStorage
  }
  let instance: Instance | undefined

  function init(): Instance {
    if (instance) return instance
    const resolved = resolveConfig(typeof config === 'function' ? config() : config)
    const client = new WorkOS({
      apiKey: resolved.apiKey,
      clientId: resolved.clientId,
      apiHostname: resolved.apiHostname,
      port: resolved.apiPort,
      https: resolved.apiHttps,
      appInfo: { name: packageName, version: packageVersion },
    })
    const storage = new EventCookieStorage(resolved)
    instance = {
      config: resolved,
      client,
      storage,
      core: new AuthKitCore(resolved, client, sessionEncryption),
      service: new AuthService(resolved, storage, client, sessionEncryption),
    }
    return instance
  }

  // The decrypted session behind each request, so organization switches and
  // forced refreshes start from tokens refreshed earlier in the same request.
  const sessions = new WeakMap<object, Session>()

  function toAuth(session: Session, claims: AccessTokenClaims): SignedInAuth {
    return {
      user: session.user,
      sessionId: claims.sid,
      organizationId: claims.org_id,
      role: claims.role,
      roles: claims.roles ?? (claims.role ? [claims.role] : []),
      permissions: claims.permissions ?? [],
      entitlements: claims.entitlements ?? [],
      featureFlags: claims.feature_flags ?? [],
      impersonator: session.impersonator,
      claims,
      accessToken: session.accessToken,
    }
  }

  async function writeSession(event: AuthKitEvent, session: Session): Promise<void> {
    const { core, storage } = init()
    const { headers } = await storage.saveSession(undefined, await core.encryptSession(session))
    setCookiesFromBag(event, headers)
    sessions.set(event.context, session)
  }

  async function clearSession(event: AuthKitEvent): Promise<void> {
    const { headers } = await init().storage.clearSession(undefined)
    setCookiesFromBag(event, headers)
    sessions.delete(event.context)
  }

  async function report(event: AuthKitEvent, error: unknown, transient: boolean): Promise<void> {
    try {
      await hooks.error?.({ event, error, transient })
    }
    catch (hookError) {
      console.error('[authkit] The error hook threw:', hookError)
    }
  }

  async function readSession(event: AuthKitEvent): Promise<Session | null> {
    const cached = sessions.get(event.context)
    if (cached) return cached
    const { core, storage } = init()
    const sealed = await storage.getSession(event)
    if (!sealed) return null
    const session = await core.decryptSession(sealed)
    if (typeof session?.accessToken !== 'string' || typeof session.refreshToken !== 'string' || !session.user) {
      throw new SessionEncryptionError('Session cookie has an unexpected shape')
    }
    return session
  }

  function organizationOf(token: string): string | undefined {
    try {
      return init().core.parseTokenClaims(token).org_id
    }
    catch {
      return undefined
    }
  }

  async function load(event: AuthKitEvent): Promise<Auth> {
    const { core } = init()
    let session: Session | null
    try {
      session = await readSession(event)
    }
    catch (error) {
      // Tampered, foreign or outdated cookie: drop it.
      await clearSession(event)
      await report(event, error, false)
      return SIGNED_OUT
    }
    if (!session) return SIGNED_OUT

    try {
      const result = await core.validateAndRefresh<AccessTokenClaims>(session, {
        // Keep the organization when an expired token is refreshed.
        organizationId: organizationOf(session.accessToken),
      })
      const auth = toAuth(result.session, result.claims)
      if (result.refreshed) {
        await writeSession(event, result.session)
        await hooks.refreshed?.({ event, auth })
      }
      else {
        sessions.set(event.context, session)
      }
      return auth
    }
    catch (error) {
      const transient = isTransientError(error)
      // WorkOS down or rate limited: keep the cookie, a later request refreshes it.
      if (!transient) await clearSession(event)
      await report(event, error, transient)
      return SIGNED_OUT
    }
  }

  /**
   * The current user, refreshing expired tokens and writing the new cookie on
   * the response. Memoized per request, and shared with internal fetches made
   * during SSR, so a page and its API calls refresh once.
   */
  function getAuth(event: AuthKitEvent): Promise<Auth> {
    event.context[CONTEXT_KEY] ??= load(event)
    return event.context[CONTEXT_KEY] as Promise<Auth>
  }

  function setAuth(event: AuthKitEvent, auth: Auth): void {
    event.context[CONTEXT_KEY] = Promise.resolve(auth)
  }

  /** The current user, or a 401 (signed out) / 403 (requirement not met) error. */
  async function requireAuth(event: AuthKitEvent, requirement?: AuthRequirement): Promise<SignedInAuth> {
    const auth = await getAuth(event)
    const outcome = evaluateRule(auth, requirement ?? true)
    if (outcome === 'sign-in') throw new AuthKitHTTPError({ status: 401, message: 'Unauthorized' })
    if (outcome === 'forbidden') throw new AuthKitHTTPError({ status: 403, message: 'Forbidden' })
    return auth as SignedInAuth
  }

  /**
   * Apply a route rule to a request, as a server middleware does. Returns
   * nothing to let the request through, a redirect for a page (to sign-in, or
   * away from a `'guest'` page), or throws a 401/403 for anything else.
   * `signInPath` is where pages go to sign in, with `?returnTo=`; `false`
   * answers 401 instead. `basePath` prefixes both redirects.
   */
  async function guard(event: AuthKitEvent, rule: AuthRule | undefined, input: { signInPath?: string | false, basePath?: string } = {}): Promise<Response | undefined> {
    if (rule === undefined || rule === false) return
    const outcome = evaluateRule(await getAuth(event), rule)
    if (outcome === 'allow') return
    const base = (input.basePath ?? '').replace(/\/$/, '')
    const wantsPage = getMethod(event) === 'GET' && (getHeader(event, 'accept') ?? '').includes('text/html')
    if (outcome === 'sign-in') {
      if (!wantsPage || input.signInPath === false) throw new AuthKitHTTPError({ status: 401, message: 'Unauthorized' })
      const query = new URLSearchParams({ returnTo: getPath(event) })
      return redirect(`${base}${input.signInPath ?? '/auth/sign-in'}?${query}`)
    }
    if (outcome === 'signed-in') return wantsPage ? redirect(base + (options.afterSignInPath ?? '/')) : undefined
    throw new AuthKitHTTPError({ status: 403, message: 'Forbidden' })
  }

  async function toClientSession(event: AuthKitEvent, auth: Auth): Promise<ClientSession> {
    let session: ClientSession
    if (auth.user) {
      const { accessToken: _token, claims: _claims, ...rest } = auth
      session = rest as ClientSession
    }
    else {
      session = { user: null } as ClientSession
    }
    return (await hooks.session?.({ event, session, auth })) ?? session
  }

  async function createAuthorizationUrl(event: AuthKitEvent, screenHint: 'sign-in' | 'sign-up', input: SignInOptions = {}): Promise<string> {
    const { service } = init()
    const returnTo = safeReturnTo(input.returnTo, '') || options.afterSignInPath
    const authorization: GetAuthorizationUrlOptions = {
      screenHint,
      returnPathname: returnTo,
      organizationId: input.organizationId,
      loginHint: input.loginHint,
      prompt: input.prompt,
      state: input.state,
      redirectUri: input.redirectUri,
      ...(input.maxAge !== undefined ? { maxAge: input.maxAge } : {}),
    }
    const { url, headers, cookieName } = await service.createAuthorization(undefined, authorization)
    setCookiesFromBag(event, headers)

    // Links built but never followed leave verifier cookies behind; keep at
    // most a handful so the Cookie header never grows into a 431.
    const names = parseCookieHeader(getHeader(event, 'cookie')).keys()
    for (const stale of selectStalePKCEVerifierCookieNames(names, { keep: cookieName })) {
      const cleared = await service.clearPendingVerifierByName(undefined, { cookieName: stale, redirectUri: input.redirectUri })
      setCookiesFromBag(event, cleared.headers)
    }
    return withExtraAuthorizeParams(url, input)
  }

  /** Start a sign-in. Sets the PKCE verifier cookie on the response, so only call it when you redirect. */
  function getSignInUrl(event: AuthKitEvent, input?: SignInOptions): Promise<string> {
    return createAuthorizationUrl(event, 'sign-in', input)
  }

  /** Start a sign-up. Same caveat as `getSignInUrl`. */
  function getSignUpUrl(event: AuthKitEvent, input?: SignInOptions): Promise<string> {
    return createAuthorizationUrl(event, 'sign-up', input)
  }

  async function forceRefresh(event: AuthKitEvent, organizationId?: string): Promise<SignedInAuth> {
    const { core } = init()
    let session: Session | null = null
    try {
      // Runs the regular check first so a refresh earlier in this request is reused.
      if ((await getAuth(event)).user) session = await readSession(event)
    }
    catch {
      session = null
    }
    if (!session) throw new AuthKitHTTPError({ status: 401, message: 'Unauthorized' })
    const result = await core.validateAndRefresh<AccessTokenClaims>(session, {
      force: true,
      organizationId: organizationId ?? organizationOf(session.accessToken),
    })
    const auth = toAuth(result.session, result.claims)
    await writeSession(event, result.session)
    setAuth(event, auth)
    await hooks.refreshed?.({ event, auth })
    return auth
  }

  /** Get fresh tokens now, for example after changing the user's roles. */
  function refreshSession(event: AuthKitEvent): Promise<SignedInAuth> {
    return forceRefresh(event)
  }

  /**
   * Scope the session to another organization the user belongs to. WorkOS
   * rejects it (for example when the organization requires SSO) with an error
   * you can catch.
   */
  function switchOrganization(event: AuthKitEvent, organizationId: string): Promise<SignedInAuth> {
    return forceRefresh(event, organizationId)
  }

  /**
   * Clear the session cookie and return where to send the browser: the WorkOS
   * logout URL (ends the WorkOS session too), or `returnTo` when there is no
   * session to end.
   */
  async function signOut(event: AuthKitEvent, input: { returnTo?: string } = {}): Promise<string> {
    const { config, core, client } = init()
    const auth = await getAuth(event)
    // Read the sealed session even when it could not be refreshed, so a WorkOS
    // outage at sign-out time still ends the WorkOS session.
    let sessionId = auth.user ? auth.sessionId : undefined
    if (!sessionId) {
      try {
        const session = await readSession(event)
        if (session) sessionId = core.parseTokenClaims(session.accessToken).sid
      }
      catch {
        sessionId = undefined
      }
    }

    await hooks.signedOut?.({ event, auth })
    await clearSession(event)
    setAuth(event, SIGNED_OUT)

    const path = safeReturnTo(input.returnTo, '') || options.afterSignOutPath
    const returnTo = path ? new URL(path, config.redirectUri).href : undefined
    if (!sessionId) return returnTo ?? '/'
    return client.userManagement.getLogoutUrl({ sessionId, returnTo })
  }

  /** Verify a WorkOS webhook (`workos-signature` header) and return the typed event. */
  async function readWebhookEvent(event: AuthKitEvent, input: { secret?: string, tolerance?: number } = {}) {
    const { client, config } = init()
    const secret = input.secret ?? config.webhookSecret
    if (!secret) throw new Error('[authkit] readWebhookEvent needs a secret (WORKOS_WEBHOOK_SECRET)')
    const sigHeader = getHeader(event, 'workos-signature')
    if (!sigHeader) throw new AuthKitHTTPError({ status: 400, message: 'Missing workos-signature header' })
    try {
      return await client.webhooks.constructEvent({ payload: await readText(event), sigHeader, secret, tolerance: input.tolerance })
    }
    catch (error) {
      throw new AuthKitHTTPError({ status: 400, message: 'Invalid webhook signature', data: { cause: String(error) } })
    }
  }

  async function failSignIn(event: AuthKitEvent, code: string, error: unknown, state: string | undefined): Promise<Response> {
    const { service } = init()
    const cookies: string[] = []
    if (state) {
      try {
        cookies.push(...setCookiesOf((await service.clearPendingVerifier(undefined, { state })).headers))
      }
      catch {
        // The verifier expires on its own after 10 minutes.
      }
    }
    await hooks.signInFailed?.({ event, error, code })
    if (options.errorPath) {
      const target = new URL(safeReturnTo(options.errorPath), 'https://authkit.invalid')
      target.searchParams.set('error', code)
      return redirect(target.pathname + target.search, cookies)
    }
    const response = json({ error: code, message: 'Sign-in failed. Try again.' }, 400)
    for (const cookie of cookies) response.headers.append('set-cookie', cookie)
    return response
  }

  const handlers = {
    /** `GET`: redirect to AuthKit sign-in. Use as the "Initiate login URI" in the WorkOS dashboard. */
    async signIn(event: AuthKitEvent): Promise<Response> {
      return redirect(await getSignInUrl(event, readSignInOptions(getQuery(event))))
    },

    /** `GET`: redirect to AuthKit sign-up. Accepts `invitation_token` for invitation links. */
    async signUp(event: AuthKitEvent): Promise<Response> {
      return redirect(await getSignUpUrl(event, readSignInOptions(getQuery(event))))
    },

    /** `GET`: the redirect URI. Verifies PKCE, exchanges the code, sets the session cookie. */
    async callback(event: AuthKitEvent): Promise<Response> {
      const { service, core } = init()
      const query = getQuery(event)
      const code = query.get('code')
      const state = query.get('state') ?? undefined
      const oauthError = query.get('error')

      if (oauthError) {
        return failSignIn(event, oauthError === 'access_denied' ? 'access_denied' : 'oauth_error', new Error(query.get('error_description') ?? oauthError), state)
      }
      if (!code) return failSignIn(event, 'missing_code', new Error('Missing code in the callback URL'), state)

      let staged = false
      try {
        const result = await service.handleCallback(event, undefined, { code, state })
        const { authResponse } = result
        const session: Session = {
          accessToken: authResponse.accessToken,
          refreshToken: authResponse.refreshToken,
          user: authResponse.user,
          impersonator: authResponse.impersonator,
        }
        const auth = toAuth(session, core.parseTokenClaims<AccessTokenClaims>(session.accessToken))
        sessions.set(event.context, session)
        setAuth(event, auth)

        // Staged before the hook, so a hook that signs the user out or switches
        // organization writes a later cookie, and the later cookie wins.
        setCookiesFromBag(event, result.headers)
        staged = true
        const returnTo = safeReturnTo(result.returnPathname)
        const override = await hooks.signedIn?.({ event, auth, authResponse, returnTo, state: result.state })
        return redirect(override ? safeReturnTo(override) : returnTo)
      }
      catch (error) {
        // A failing signedIn hook must not leave the user signed in.
        if (staged) {
          await clearSession(event)
          setAuth(event, SIGNED_OUT)
        }
        return failSignIn(event, callbackErrorCode(error), error, state)
      }
    },

    /** `POST`: clear the session and redirect to the WorkOS logout URL. Optional `?returnTo=/path`. */
    async signOut(event: AuthKitEvent): Promise<Response> {
      if (getMethod(event) !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST' })
      if (isCrossSite(event)) return json({ error: 'cross_site_request' }, 403)
      const location = await signOut(event, { returnTo: getQuery(event).get('returnTo') ?? undefined })
      // 303 turns the POST into a GET on the next hop.
      return redirect(location, [], 303)
    },

    /** `GET`: the browser-safe session (no tokens). */
    async session(event: AuthKitEvent): Promise<Response> {
      return json(await toClientSession(event, await getAuth(event)))
    },

    /** `POST` `{ organizationId? }`: refresh tokens now, or switch organization. */
    async refresh(event: AuthKitEvent): Promise<Response> {
      if (getMethod(event) !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST' })
      if (isCrossSite(event)) return json({ error: 'cross_site_request' }, 403)
      let organizationId: string | undefined
      try {
        const text = await readText(event)
        const body = text ? JSON.parse(text) as { organizationId?: unknown } : {}
        if (body.organizationId !== undefined && typeof body.organizationId !== 'string') throw new TypeError('organizationId')
        organizationId = body.organizationId
      }
      catch {
        return json({ error: 'invalid_body' }, 400)
      }
      try {
        const auth = organizationId ? await switchOrganization(event, organizationId) : await refreshSession(event)
        return json(await toClientSession(event, auth))
      }
      catch (error) {
        if (error instanceof AuthKitHTTPError) return json({ error: 'unauthorized' }, error.status)
        const transient = isTransientError(error)
        await report(event, error, transient)
        const reason = (error as { cause?: { error?: string } })?.cause?.error
        return json({ error: transient ? 'temporarily_unavailable' : reason ?? 'refresh_failed' }, transient ? 503 : 400)
      }
    },

    /** `GET`: the access token, for apps that call APIs from the browser. Register it only if you need it. */
    async accessToken(event: AuthKitEvent): Promise<Response> {
      if (isCrossSite(event)) return json({ error: 'cross_site_request' }, 403)
      let auth = await getAuth(event)
      if (!auth.user) return json({ accessToken: null, expiresAt: null })
      // Hand out a token the caller can still use for a while.
      if (typeof auth.claims.exp === 'number' && auth.claims.exp * 1000 - Date.now() < 60_000) {
        try {
          auth = await refreshSession(event)
        }
        catch (error) {
          await report(event, error, isTransientError(error))
        }
      }
      const exp = auth.claims.exp
      return json({ accessToken: auth.accessToken, expiresAt: typeof exp === 'number' ? exp * 1000 : null })
    },
  }

  return {
    getAuth,
    requireAuth,
    guard,
    getSignInUrl,
    getSignUpUrl,
    refreshSession,
    switchOrganization,
    signOut,
    readWebhookEvent,
    toClientSession,
    checkRecentAuth: async (event: AuthKitEvent, maxAgeSeconds: number) => checkRecentAuth(await getAuth(event), maxAgeSeconds),
    /** The WorkOS Node client, configured like this instance. Management APIs need an API key. */
    getWorkOS: (): WorkOS => init().client,
    /** The resolved configuration. Throws when it is invalid. */
    getConfig: () => init().config,
    handlers,
  }
}

/**
 * `AuthKitHooks` that forward to a named-event hook system, such as Nitro's
 * `useNitroHooks().callHook`. Listeners change `context.returnTo` or
 * `context.session` in place.
 */
export function hooksFrom(callHook: <K extends keyof AuthKitHookEvents>(name: K, context: Parameters<AuthKitHookEvents[K]>[0]) => unknown): AuthKitHooks {
  return {
    async signedIn(context) {
      const ctx = { ...context }
      await callHook('authkit:signedIn', ctx)
      return ctx.returnTo === context.returnTo ? undefined : ctx.returnTo
    },
    signInFailed: context => callHook('authkit:signInFailed', context),
    refreshed: context => callHook('authkit:refreshed', context),
    signedOut: context => callHook('authkit:signedOut', context),
    async session(context) {
      await callHook('authkit:session', context)
      return context.session
    },
    error: context => callHook('authkit:error', context),
  }
}

export const runtimeConfigDefaults: AuthKitRuntimeConfig = {
  clientId: '',
  apiKey: '',
  redirectUri: '',
  cookiePassword: '',
  cookieName: '',
  cookieDomain: '',
  cookieSameSite: '',
  cookieMaxAge: 0,
  issuer: '',
  webhookSecret: '',
  apiHostname: '',
  apiPort: 0,
  apiHttps: '',
}

/** `createAuthKit` config from a runtime config entry: empty values become unset, env values are coerced. */
export function fromRuntimeConfig(config: AuthKitRuntimeConfig): AuthKitConfig {
  const https = String(config.apiHttps)
  return {
    clientId: config.clientId,
    apiKey: config.apiKey,
    redirectUri: config.redirectUri,
    cookiePassword: config.cookiePassword,
    cookieName: config.cookieName,
    cookieDomain: config.cookieDomain,
    cookieSameSite: config.cookieSameSite || undefined,
    cookieMaxAge: Number(config.cookieMaxAge) || undefined,
    issuer: config.issuer || undefined,
    webhookSecret: config.webhookSecret,
    apiHostname: config.apiHostname || undefined,
    apiPort: Number(config.apiPort) || undefined,
    apiHttps: https === '' ? undefined : https !== 'false',
  }
}
