import i18n from '@/i18n'

/** Whole seconds, and nothing strange when a server sends none. */
const whole = (seconds: number) =>
  Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
const two = (n: number) => String(n).padStart(2, '0')

/**
 * "03:20", "01:02:03". The hours go on past a day: until 0.8.0 a playlist of
 * 30 hours said "06:00:00".
 */
export function convertSecondsToTime(seconds: number): string {
  const all = whole(seconds)
  const hours = Math.floor(all / 3600)
  const rest = `${two(Math.floor(all / 60) % 60)}:${two(all % 60)}`
  return hours > 0 ? `${two(hours)}:${rest}` : rest
}

/** "3 min 20 s", "1 hr 2 min", "2 days 3 hr 5 min". */
export function convertSecondsToHumanRead(time: number) {
  const { t } = i18n
  const all = whole(time)
  const days = Math.floor(all / 86_400)
  const hours = Math.floor(all / 3600) % 24
  const minutes = Math.floor(all / 60) % 60
  const seconds = all % 60

  const text: string[] = []
  if (days > 0) text.push(t('time.days', { days, count: days }))
  if (hours > 0) text.push(t('time.hour', { hour: hours }))
  if (days === 0 && hours === 0) {
    if (minutes > 0) text.push(t('time.minutes', { minutes }))
    if (seconds > 0 || minutes === 0) text.push(t('time.seconds', { seconds }))
  } else if (minutes > 0) text.push(t('time.minutes', { minutes }))
  return text.join(' ')
}

export function convertMinutesToMs(minutes: number): number {
  return 60 * minutes * 1000
}
