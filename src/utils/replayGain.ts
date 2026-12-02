export interface ReplayGainParams {
  gain: number
  peak: number
  preAmp: number
}

// https://wiki.hydrogenaud.io/index.php?title=ReplayGain_1.0_specification&section=19
export function calculateReplayGain({ gain, peak, preAmp }: ReplayGainParams) {
  const baseGain = Math.pow(10, (gain + preAmp) / 20)

  return Math.min(baseGain, 1 / peak)
}

type ReplayGainSource = {
  replayGain?: {
    albumGain?: number
    albumPeak?: number
    trackGain?: number
    trackPeak?: number
  }
}

/**
 * The ReplayGain values to use for a song (album or track gain; the default
 * gain when the song has none or 0).
 */
export function replayGainFor(
  song: ReplayGainSource | null | undefined,
  type: string,
  preAmp: number,
  defaultGain: number,
): ReplayGainParams {
  if (!song || !song.replayGain) {
    return { gain: defaultGain, peak: 1, preAmp }
  }

  if (type === 'album') {
    let { albumGain = defaultGain, albumPeak = 1 } = song.replayGain

    if (albumGain === 0) {
      albumGain = defaultGain
    }

    return { gain: albumGain, peak: albumPeak, preAmp }
  }

  let { trackGain = defaultGain, trackPeak = 1 } = song.replayGain

  if (trackGain === 0) {
    trackGain = defaultGain
  }
  return { gain: trackGain, peak: trackPeak, preAmp }
}
