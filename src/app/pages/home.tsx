import { HomeHeader } from '@/app/components/home/carousel/header'
import { Explore } from '@/app/components/home/explore'
import { MostPlayed } from '@/app/components/home/most-played'
import { RecentlyAdded } from '@/app/components/home/recently-added'
import { RecentlyPlayed } from '@/app/components/home/recently-played'
import { Rediscover } from '@/app/components/home/rediscover'
import { LoadProblem } from '@/app/components/load-problem'
import {
  useGetMostPlayed,
  useGetRandomAlbums,
  useGetRandomSongs,
  useGetRecentlyAdded,
  useGetRecentlyPlayed,
} from '@/app/hooks/use-home'
import { useTranslation } from '@/i18n'

export default function Home() {
  return (
    <div className="w-full">
      <HomeHeader />
      <HomeProblem />

      <div className="px-8 pb-6">
        <RecentlyPlayed />
        <MostPlayed />
        <Rediscover />
        <RecentlyAdded />
        <Explore />
      </div>
    </div>
  )
}

/** Rows that couldn't be loaded are missing: one line says so (0.8.0). */
function HomeProblem() {
  const { t } = useTranslation()
  const rows = [
    useGetRandomSongs(),
    useGetRecentlyPlayed(),
    useGetMostPlayed(),
    useGetRecentlyAdded(),
    useGetRandomAlbums(),
  ]
  const failed = rows.filter((r) => r.isError && !r.data)
  if (!failed.length) return null

  const all = failed.length === rows.length
  return (
    <LoadProblem
      className={all ? 'py-32' : 'px-8 pt-6'}
      title={t(`rimelight.pageFailed.${all ? 'home' : 'homeRows'}`)}
      error={failed[0].error}
      busy={failed.some((r) => r.isFetching)}
      onRetry={() => {
        for (const r of failed) r.refetch()
      }}
    />
  )
}
