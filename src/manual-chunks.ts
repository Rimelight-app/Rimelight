/**
 * What nearly everything stands on, in files of its own (0.8.1). Without this
 * the bundler counted React to the first library that uses it, the carousel:
 * whoever needs React then loaded that, and the start of the app and the mini
 * player loaded libraries that nothing on the screen used.
 */
export const isBase = (id: string) =>
  /[\\/]node_modules[\\/](?!.*[\\/]node_modules[\\/])(react|react-dom|scheduler|use-sync-external-store|zustand|clsx|class-variance-authority|tailwind-merge|react-fast-marquee|@radix-ui[\\/]react-(slot|compose-refs))[\\/]/.test(
    id,
  )

export function createManualChunks(id: string) {
  const vendor = ['react-dom', 'react-router-dom']

  if (id.includes('node_modules')) {
    const modulePath = id.split('node_modules/')[1]
    const topLevelFolder = modulePath.split('/')[0]

    if (topLevelFolder !== '.pnpm') {
      return topLevelFolder
    }

    const scopedPackageName = modulePath.split('/')[1]
    const includes = (id: string) => scopedPackageName.includes(id)

    if (includes('tailwind')) return 'tailwind'
    if (includes('linkify-it')) return 'formatters'
    if (includes('lucide')) return 'lucide'
    if (includes('embla')) return 'embla'
    if (includes('dayjs')) return 'date-time'
    if (includes('lodash')) return 'lodash'
    if (includes('tanstack')) return 'tanstack'
    if (includes('radix')) return 'radix'
    if (includes('markdown') || includes('remark') || includes('rehype'))
      return 'markdown'
    if (includes('react-hook-form') || includes('zod')) return 'forms'
    if (vendor.some((name) => scopedPackageName.startsWith(name))) {
      return 'vendor-dom'
    }
    if (scopedPackageName.startsWith('react')) return 'vendor'

    return undefined
  }

  return undefined
}
