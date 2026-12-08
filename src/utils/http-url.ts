import { z } from 'zod'

/**
 * The address check of the Settings pages' address fields (LRCLIB, the live
 * cover service, the podcast service) and of a settings restore: a URL zod
 * accepts, with http: or https: only (zod alone also takes javascript:,
 * file:, ftp: …). Pure: also imported by the unit checks under Node.
 */
const anyUrl = z.string().url()

export function isHttpUrl(value: unknown): value is string {
  if (!anyUrl.safeParse(value).success) return false
  try {
    const p = new URL(value as string).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

/** For the Settings forms: the message keys are the login form's own. */
export const httpUrlSchema = z
  .string()
  .url({ message: 'login.form.validations.url' })
  .refine((v) => isHttpUrl(v), {
    message: 'login.form.validations.protocol',
  })
