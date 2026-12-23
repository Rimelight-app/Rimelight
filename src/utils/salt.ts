import { MD5 } from 'crypto-js'

/** Part of every sign-in; the saved tokens were made with it. */
export const saltWord = '40n50kuPl4y3r'

/** What the server gets instead of the password: md5(password + salt). */
export function genPasswordToken(password: string) {
  return MD5(`${password}${saltWord}`).toString()
}

/**
 * Up to 0.7.5 a sign-in could be saved as the password itself ("enc:" and its
 * letters in hex), when the server refused the token once. Navidrome always
 * takes the token (tools/dev-rig/auth-unit.mjs), so such a sign-in becomes one
 * (0.8.0). null: not in that form.
 */
export function tokenFromEncodedPassword(saved: string | undefined) {
  const hex = /^enc:((?:[0-9a-f]{2})+)$/i.exec(saved ?? '')?.[1]
  if (!hex) return null
  const password = (hex.match(/../g) ?? [])
    .map((c) => String.fromCharCode(Number.parseInt(c, 16)))
    .join('')
  return genPasswordToken(password)
}
