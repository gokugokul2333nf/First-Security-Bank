import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

/* Passwords are stored as `scrypt$<salt>$<hash>`. Accounts saved before that hold the plain password. */

const derive = promisify(scrypt)
const HASH = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{64})$/

export const isHashed = (stored) => HASH.test(String(stored ?? ''))

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt, 32)
  return `scrypt$${salt}$${key.toString('hex')}`
}

/** True when `password` matches what is stored, whether that is a hash or an old plain password. */
export async function checkPassword(password, stored) {
  if (typeof password !== 'string' || !password || typeof stored !== 'string' || !stored) return false
  const parts = HASH.exec(stored)
  const salt = parts ? parts[1] : 'plain'
  const expected = parts ? Buffer.from(parts[2], 'hex') : await derive(stored, salt, 32)
  return timingSafeEqual(await derive(password, salt, 32), expected)
}
