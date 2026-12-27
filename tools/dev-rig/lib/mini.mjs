// The mini player (0.8.1) for the scripts: opening it and reading what it
// shows. On X11 (perf/xrun.sh) its window belongs to the app itself.
const T = { timeout: 15_000 }

/** Its page, once the window is on the screen. */
export async function openMini(s, how = 'button') {
  const arrives = s.app.waitForEvent('window', T)
  if (how === 'button') await s.win.click('[data-testid=player-mini-button]')
  else if (how === 'keys') await s.win.keyboard.press('Control+m')
  else await how()
  const mini = await arrives
  await mini.waitForLoadState('domcontentloaded')
  await mini.waitForSelector('[data-testid=mini-player]', T)
  await until(() => onScreen(s))
  return mini
}

/** Its BrowserWindow: shown, on top, where. null: there is none. */
export const miniWindow = async (s) => {
  try {
    return await s.app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /mini\.html/.test(x.webContents.getURL()))
      return w ? { visible: w.isVisible(), onTop: w.isAlwaysOnTop(), focused: w.isFocused(), ...w.getBounds() } : null
    })
  } catch (e) {
    // Asked at the very moment it goes.
    if (/destroyed/.test(String(e))) return null
    throw e
  }
}
const onScreen = async (s) => (await miniWindow(s))?.visible

export const resizeMini = (s, width, height) =>
  s.app.evaluate(({ BrowserWindow }, [w, h]) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /mini\.html/.test(x.webContents.getURL()))
    win.setBounds({ ...win.getBounds(), width: w, height: h })
  }, [width, height])

/** The main window: minimized, on the screen. */
export const mainWindow = (s) =>
  s.app.evaluate(({ BrowserWindow, webContents }) => {
    // Its window isn't in Electron's own list, its page is.
    const page = webContents.getAllWebContents().find((c) => /index\.html/.test(c.getURL()))
    const w = page && BrowserWindow.fromWebContents(page)
    return w ? { minimized: w.isMinimized(), visible: w.isVisible(), focused: w.isFocused() } : null
  })

/** What it shows, as somebody would read it. */
export const shown = (mini) =>
  mini.evaluate(() => {
    const at = (id) => document.querySelector(`[data-testid=${id}]`)
    const pressed = (id) => at(id)?.getAttribute('aria-pressed') === 'true'
    return {
      title: at('mini-title')?.textContent ?? null,
      artist: at('mini-artist')?.textContent ?? '',
      play: at('mini-play').getAttribute('aria-label'),
      canPlay: !at('mini-play').disabled,
      liked: at('mini-like') ? pressed('mini-like') : null,
      shuffle: pressed('mini-shuffle'),
      previous: !at('mini-previous').disabled,
      next: !at('mini-next').disabled,
      times: at('mini-times')?.textContent ?? null,
      lyrics: at('mini-lyrics')?.textContent ?? null,
      rows: [...document.querySelectorAll('[data-testid=mini-next-song] .mini-row-text')].map((e) => e.textContent),
      covers: document.querySelectorAll('[data-testid=mini-cover]').length,
      said: document.querySelector('.mini-said').dataset.shown === 'true' ? document.querySelector('.mini-said').textContent : null,
      pinned: pressed('mini-pin'),
    }
  })

export async function until(ask, ms = 8000) {
  const end = Date.now() + ms
  for (;;) {
    const answer = await ask()
    if (answer) return answer
    if (Date.now() > end) return null
    await new Promise((r) => setTimeout(r, 40))
  }
}
