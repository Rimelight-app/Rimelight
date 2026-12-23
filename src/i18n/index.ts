import en from './en.json'

/**
 * The app's texts (0.8.0). English is the only language, so this small
 * module replaces i18next: a key's text from en.json, {{placeholders}}
 * filled in, and "_one" / "_other" chosen by `count`. A key without a text
 * shows itself, so a missing one is seen.
 */
export type TextValues = Record<string, unknown> & { count?: number }

const texts = new Map<string, string>()
const read = (node: object, path: string) => {
  for (const [key, value] of Object.entries(node)) {
    const name = path ? `${path}.${key}` : key
    if (typeof value === 'string') texts.set(name, value)
    else if (value && typeof value === 'object') read(value, name)
  }
}
read(en, '')

export function t(key: string, values?: TextValues): string {
  const count = values?.count
  const text =
    (count !== undefined
      ? texts.get(`${key}_${count === 1 ? 'one' : 'other'}`)
      : undefined) ??
    texts.get(key) ??
    key
  if (!values || !text.includes('{{')) return text
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, name: string) =>
    values[name] === undefined || values[name] === null
      ? ''
      : String(values[name]),
  )
}

export type TFunction = typeof t

/** For dates and numbers written out for the user. */
export const LANGUAGE = 'en-US'

const i18n = { t, language: LANGUAGE }
const translation = { t, i18n }

/** Same shape as before, so components read `const { t } = useTranslation()`. */
export const useTranslation = () => translation

export default i18n
