/**
 * A small frame-rate readout in the bottom-left corner, only when Rimelight
 * was started with RIMELIGHT_FPS=1 (it adds ?fps=1). For testing speed on a
 * real computer: frames per second over the last second, and the longest
 * frame in it. Not shown otherwise and never saved.
 */
export function installFpsMeter() {
  if (new URLSearchParams(window.location.search).get('fps') !== '1') return
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  Object.assign(box.style, {
    position: 'fixed',
    left: '6px',
    bottom: '6px',
    zIndex: '2147483647',
    pointerEvents: 'none',
    font: '600 11px/1.3 ui-monospace, monospace',
    color: '#fff',
    background: 'rgb(0 0 0 / 0.75)',
    padding: '3px 6px',
    borderRadius: '6px',
  })
  document.body.appendChild(box)
  let last = performance.now()
  let start = last
  let frames = 0
  let worst = 0
  const tick = (t: number) => {
    worst = Math.max(worst, t - last)
    last = t
    frames++
    if (t - start >= 1000) {
      const fps = Math.round((frames * 1000) / (t - start))
      box.textContent = `${fps} fps · worst ${Math.round(worst)} ms`
      start = t
      frames = 0
      worst = 0
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
