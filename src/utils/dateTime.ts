import dayjs from 'dayjs'
import duration from 'dayjs/plugin/duration'
import localizedFormat from 'dayjs/plugin/localizedFormat'
import relativeTime from 'dayjs/plugin/relativeTime'
import timezone from 'dayjs/plugin/timezone'
import updateLocale from 'dayjs/plugin/updateLocale'
import utc from 'dayjs/plugin/utc'

import en from '@/i18n/en.json'

dayjs.extend(duration)
dayjs.extend(relativeTime)
dayjs.extend(updateLocale)
dayjs.extend(utc)
dayjs.extend(timezone)
dayjs.extend(localizedFormat)

dayjs.updateLocale('en', en.dayjs)

const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
dayjs.tz.setDefault(browserTimezone)

dayjs.locale('en')

const dateTime = dayjs
export default dateTime
