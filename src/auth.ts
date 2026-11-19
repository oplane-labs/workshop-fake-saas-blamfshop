import { randomBytes, scrypt as scryptCb, timingSafeEqual, type BinaryLike } from 'node:crypto'
import { promisify } from 'node:util'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { config, isLocal } from './config.ts'
import { store } from './store.ts'
import type { Account } from './types.ts'

const scrypt = promisify(scryptCb) as (password: BinaryLike, salt: BinaryLike, keylen: number) => Promise<Buffer>

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 32)).toString('hex')}`
}

// Unknown users are checked against this hash so response time does not reveal which usernames exist.
const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'))

async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':')
  const actual = await scrypt(password, Buffer.from(salt, 'hex'), 32)
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'))
}

export async function authenticate(username: string, password: string) {
  const account = await store.getAccount(username)
  const ok = await verifyPassword(password, account?.passwordHash ?? DUMMY_HASH)
  return ok ? account : undefined
}

const COOKIE = 'blf_session'
const TTL_SECONDS = 8 * 60 * 60

export async function startSession(c: Context, username: string) {
  const expires = Math.floor(Date.now() / 1000) + TTL_SECONDS
  await setSignedCookie(c, COOKIE, `${username}|${expires}`, config.sessionSecret, {
    httpOnly: true,
    secure: !isLocal,
    sameSite: 'Lax',
    path: '/',
    maxAge: TTL_SECONDS,
  })
}

export const endSession = (c: Context) => deleteCookie(c, COOKIE, { path: '/', secure: !isLocal })

export type SessionEnv = { Variables: { account: Account } }

// The account is reloaded on every request so a deleted or changed account takes effect immediately.
export async function readAccount(c: Context): Promise<Account | undefined> {
  const value = await getSignedCookie(c, config.sessionSecret, COOKIE)
  const [username, expires] = value ? value.split('|') : []
  if (!username || Number(expires) <= Date.now() / 1000) return undefined
  return store.getAccount(username)
}

export const requireSession = createMiddleware<SessionEnv>(async (c, next) => {
  const account = await readAccount(c)
  if (!account) return c.redirect('/login', 303)
  c.set('account', account)
  await next()
})

export const requireRole = (role: Account['role']) =>
  createMiddleware<SessionEnv>(async (c, next) => {
    if (c.var.account.role !== role) return c.text('Forbidden', 403)
    await next()
  })
