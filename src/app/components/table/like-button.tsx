import i18n from '@/i18n'
import { clsx } from 'clsx'
import { Heart } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/app/components/ui/button'
import { usePop } from '@/app/hooks/use-pop'
import { useRefreshFavorites } from '@/app/hooks/use-refresh-favorites'
import { subsonic } from '@/service/subsonic'
import {
  usePlayerActions,
  usePlayerMediaType,
  usePlayerSonglist,
  usePlayerSongStarred,
} from '@/store/player.store'

interface TableLikeButtonProps {
  type: 'song' | 'artist'
  starred: boolean
  entityId: string
}

export function TableLikeButton({
  entityId,
  starred,
  type,
}: TableLikeButtonProps) {
  const [isStarred, setIsStarred] = useState(starred)
  const { currentSong } = usePlayerSonglist()
  const isSongStarred = usePlayerSongStarred()
  const { isRadio, isSong } = usePlayerMediaType()
  const { starSongInQueue } = usePlayerActions()
  const { refreshFavorites } = useRefreshFavorites()
  const { popping, trigger } = usePop(entityId)

  useEffect(() => {
    const active = type === 'song' && !isRadio && currentSong.id === entityId
    setIsStarred(active ? isSongStarred : starred)
  }, [currentSong.id, entityId, isSongStarred, isRadio, type, starred])

  async function handleStarred() {
    const state = !isStarred
    const ok = await trigger(
      subsonic.star
        .handleStarItem({
          id: entityId,
          starred: isStarred,
        })
        .then((saved) => {
          if (saved) {
            if (type === 'song' && isSong) starSongInQueue(entityId, state)
            refreshFavorites()
          }
          return saved
        }),
      state,
    )
    if (!ok) return
    setIsStarred(state)
  }

  return (
    <Button
      variant="ghost"
      aria-label={i18n.t('rimelight.names.favorite')}
      aria-pressed={isStarred}
      className={clsx(
        'w-8 h-8 p-1 rounded-full transition-opacity hover:bg-background/80',
        !isStarred && 'opacity-0 group-hover/tablerow:opacity-100',
      )}
      onClick={(e) => {
        e.stopPropagation()
        handleStarred()
      }}
    >
      <Heart
        className={clsx(
          'w-4 h-4',
          isStarred && 'text-red-500 fill-red-500',
          popping && 'cp-heart-pop',
        )}
        strokeWidth={2}
      />
    </Button>
  )
}
