import clsx from 'clsx'
import { Heart } from 'lucide-react'
import { Button } from '@/app/components/ui/button'
import { SimpleTooltip } from '@/app/components/ui/simple-tooltip'
import { useToggleKey } from '@/app/hooks/use-audio-hotkeys'
import { usePop } from '@/app/hooks/use-pop'
import { useTranslation } from '@/i18n'
import { shortcuts } from '@/shortcuts'
import {
  usePlayerActions,
  usePlayerSongStarred,
  usePlayerStore,
} from '@/store/player.store'

interface PlayerLikeButtonProps {
  disabled: boolean
}

export function PlayerLikeButton({ disabled }: PlayerLikeButtonProps) {
  const { t } = useTranslation()
  const isSongStarred = usePlayerSongStarred()
  const {
    id,
    title: song,
    artist,
  } = usePlayerStore((state) => state.songlist.currentSong)
  const { starCurrentSong } = usePlayerActions()
  const { popping, trigger } = usePop(id)

  const like = () => {
    trigger(starCurrentSong(), !isSongStarred)
  }
  useToggleKey(shortcuts.like.keys, like, !disabled)

  const translationLabel = `player.tooltips.${isSongStarred ? 'dislike' : 'like'}`
  const likeTooltip = t(translationLabel, { song, artist })

  return (
    <SimpleTooltip text={likeTooltip}>
      <Button
        variant="ghost"
        className="rounded-full w-10 h-10 p-3 text-secondary-foreground"
        disabled={disabled}
        onClick={like}
        aria-label={likeTooltip}
        aria-pressed={isSongStarred}
        data-testid="player-like-button"
      >
        <Heart
          className={clsx(
            'w-5 h-5',
            isSongStarred && 'text-red-500 fill-red-500',
            popping && 'cp-heart-pop',
          )}
          data-testid="player-like-icon"
        />
      </Button>
    </SimpleTooltip>
  )
}
