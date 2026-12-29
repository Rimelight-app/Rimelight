import { IFeaturedArtist } from './artist'
import { SubsonicResponse } from './subsonicResponse'

export interface IReplayGain {
  trackGain: number
  trackPeak: number
  albumGain: number
  albumPeak: number
}

export interface IGenre {
  name: string
}

export interface ILyric {
  artist?: string
  title?: string
  value?: string
  lang?: string
}

export interface ILyricsList {
  structuredLyrics: IStructuredLyric[]
}

export interface IStructuredLyric {
  displayArtist: string
  displayTitle: string
  lang?: string
  offset?: number
  synced: boolean
  line: IStructuredLine[]
  /** Only when asked with `enhanced=true`: the song's own text is `main`. */
  kind?: 'main' | 'translation' | 'pronunciation'
  /** The words of its lines, where the file has times for them. */
  cueLine?: IStructuredCueLine[]
}

/** The words of one voice in one line. */
export interface IStructuredCueLine {
  /** Which line. */
  index: number
  start?: number
  end?: number
  value: string
  cue: {
    start: number
    end?: number
    /** Where it stands in `value`, in bytes of UTF-8 (the end included). */
    byteStart: number
    byteEnd: number
    value: string
  }[]
}

export interface IStructuredLine {
  start?: number
  value: string
}

export interface IContributor {
  role: string
  artist: IFeaturedArtist
}

export interface ISong {
  /** Only in the queue: this entry's own key (utils/queue-entries.ts). */
  queueKey?: string
  id: string
  parent: string
  isDir: boolean
  title: string
  album: string
  artist: string
  track: number
  year: number
  genre?: string
  coverArt: string
  size: number
  contentType: string
  suffix: string
  duration: number
  bitRate: number
  path: string
  playCount?: number
  discNumber: number
  created: string
  albumId: string
  artistId?: string
  type: string
  isVideo: boolean
  played?: string
  bpm: number
  starred?: string
  /** 1–5, or absent when not rated. */
  userRating?: number
  comment: string
  sortName: string
  mediaType: string
  musicBrainzId: string
  genres: IGenre[]
  replayGain: IReplayGain
  channelCount?: number
  samplingRate?: number
  bitDepth?: number
  moods?: string[]
  artists?: IFeaturedArtist[]
  displayArtist?: string
  albumArtists?: IFeaturedArtist[]
  displayAlbumArtist?: string
  contributors?: IContributor[]
  displayComposer?: string
  explicitStatus?: string
}

export interface SongList {
  song: ISong[]
}

export interface RandomSongsResponse
  extends SubsonicResponse<{ randomSongs: SongList }> {}

export interface SongsByGenreResponse
  extends SubsonicResponse<{ songsByGenre: SongList }> {}

export interface TopSongsResponse
  extends SubsonicResponse<{ topSongs: SongList }> {}

export interface FavoritesResponse
  extends SubsonicResponse<{ starred2: SongList }> {}

export interface LyricsResponse extends SubsonicResponse<{ lyrics: ILyric }> {}
export interface StructuredLyricsResponse
  extends SubsonicResponse<{ lyricsList: ILyricsList }> {}

export interface GetSongResponse extends SubsonicResponse<{ song: ISong }> {}
