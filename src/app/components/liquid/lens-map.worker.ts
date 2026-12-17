/// <reference lib="webworker" />
import { drawDisplacement, type MapRequest } from './lens-map'

/**
 * Draws and PNG-encodes Liquid Glass displacement maps off the main thread
 * (0.7.1). Until 0.7.0 every new piece size (each tooltip and menu, every
 * frame of a window resize) did this on the main thread.
 */
self.onmessage = async (e: MessageEvent<{ id: number } & MapRequest>) => {
  const { id, ...req } = e.data
  try {
    const { data, cw, ch } = drawDisplacement(req)
    const canvas = new OffscreenCanvas(cw, ch)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.putImageData(new ImageData(data, cw, ch), 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    self.postMessage({ id, blob })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
