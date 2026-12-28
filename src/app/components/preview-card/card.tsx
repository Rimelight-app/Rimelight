import { Pause, Play } from 'lucide-react'
import React, { ComponentPropsWithoutRef } from 'react'
import { Cover } from '@/app/components/cover'
import { ListLink } from '@/app/components/list/list-link'
import { Button } from '@/app/components/ui/button'
import i18n from '@/i18n'
import { cn } from '@/lib/utils'
import type { CoverArt } from '@/types/coverArtType'

interface Children {
  children: React.ReactNode
}

type RootProps = ComponentPropsWithoutRef<'div'>

function Root({ className, children, ...props }: RootProps) {
  return (
    <div className={cn('cursor-pointer', className)} {...props}>
      {children}
    </div>
  )
}

interface ImageWrapperProps extends Children {
  link: string
  /** For screen readers, also when there is no cover to name it. */
  name: string
}

function ImageWrapper({ children, link, name }: ImageWrapperProps) {
  return (
    <div
      data-stretch
      className="group flex-1 aspect-square rounded-2xl bg-white/5 ring-1 ring-white/[0.06] relative overflow-hidden shadow-cover-card transition-transform duration-300 ease-out hover:-translate-y-0.5"
    >
      <ListLink
        to={link}
        data-testid="card-image-link"
        aria-label={name}
        className="flex h-full w-full"
      >
        {children}
      </ListLink>
    </div>
  )
}

interface ImageProps {
  src?: string
  alt: string
  of?: CoverArt
}

function Image({ src, alt, of }: ImageProps) {
  return (
    <Cover
      src={src}
      alt={alt}
      of={of}
      className="aspect-square object-cover w-full h-full absolute inset-0 z-0"
      data-testid="card-image"
      lazy
    />
  )
}

type CardButtonProps = ComponentPropsWithoutRef<'button'> & {
  onClick: () => void
  dataTestId: string
  label: string
}

function CardButton({ onClick, dataTestId, label, children }: CardButtonProps) {
  return (
    <div className="cp-card-shade w-full h-full flex items-end justify-end p-3 rounded-2xl absolute inset-0 z-10">
      <Button
        className="opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[opacity,transform] duration-300 rounded-full size-11 z-20 bg-white/95 text-ink hover:bg-white shadow-play-card"
        variant="default"
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          onClick()
        }}
        data-testid={dataTestId}
        aria-label={label}
      >
        {children}
      </Button>
    </div>
  )
}

interface PlayPauseButtonProps {
  onClick: () => void
}

function PlayButton({ onClick }: PlayPauseButtonProps) {
  return (
    <CardButton
      dataTestId="card-play-button"
      label={i18n.t('rimelight.names.play')}
      onClick={onClick}
    >
      <Play className="size-4 fill-current" strokeWidth={2.5} />
    </CardButton>
  )
}

function PauseButton({ onClick }: PlayPauseButtonProps) {
  return (
    <CardButton
      dataTestId="card-pause-button"
      label={i18n.t('rimelight.names.pause')}
      onClick={onClick}
    >
      <Pause className="size-4 fill-current" strokeWidth={2.5} />
    </CardButton>
  )
}

interface InfoWrapperProps extends Children {}

function InfoWrapper({ children }: InfoWrapperProps) {
  // Positioned, as the cover is: else the cover's shadow would lie over it.
  return <div className="relative flex flex-col cursor-default">{children}</div>
}

interface TitleProps {
  link: string
  className?: string
  children: string
}

function Title({ link, children, className }: TitleProps) {
  return (
    <div className="w-full truncate mt-0.5" data-testid="card-title">
      <ListLink
        to={link}
        className={cn(
          'max-w-full truncate hover:underline leading-7 text-sm font-semibold',
          className,
        )}
        data-testid="card-title-link"
      >
        {children}
      </ListLink>
    </div>
  )
}

interface SubtitleProps {
  link?: string
  children: React.ReactNode
  enableLink?: boolean
  className?: string
}

function Subtitle({
  link,
  children,
  enableLink = true,
  className,
}: SubtitleProps) {
  if (!enableLink || !link) {
    return (
      <div className="w-full">
        <p
          className={cn(
            'leading-5 truncate text-xs text-muted-foreground -mt-0.5',
            className,
          )}
          data-testid="card-subtitle"
        >
          {children}
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full truncate -mt-0.5" data-testid="card-subtitle">
      <ListLink
        to={link}
        data-testid="card-subtitle-link"
        className={cn(
          'max-w-full truncate text-xs text-muted-foreground hover:underline',
          className,
        )}
      >
        {children}
      </ListLink>
    </div>
  )
}

export const PreviewCard = {
  Root,
  ImageWrapper,
  Image,
  PlayButton,
  InfoWrapper,
  Title,
  Subtitle,
  PauseButton,
}
