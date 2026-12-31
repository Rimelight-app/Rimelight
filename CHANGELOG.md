# Changelog

All notable changes to Rimelight (called ClearPlay up to 0.6.1). Format loosely follows Keep a Changelog.

## [0.8.3] - Unreleased

### Word-by-word lyrics are calmer

- **The lyrics stand still while the words light up.** With every word the lines below jumped by up to a pixel and back, on every screen, most visibly at 125 %. Now not a single pixel moves.
- **Words no longer get darker when their line comes.** At every new line the words still to come dropped to half their brightness for a moment, which looked like a flicker. Now they go evenly from the brightness they had to the one they keep, and the first word lights up together with its line.
- **A word fades in where it stands**, a little quicker than before, and in fast passages as quick as the singer. The lines glide exactly as they did.
- After a seek the right words are there at once, without a second fade. With *Reduce visual effects* or the system's reduced motion a word goes straight from dim to bright.
- No work for words while the window is hidden.

### The Queue stays where you are reading

- When you have scrolled away in the Queue, a new song no longer pulls you back. A small *Back to playing* button brings you to the song. While you are looking at the playing song, the Queue follows it as before.

### Fixed

- **Lyrics of another recording.** A studio and a live version with the same artist and title shared their lyrics: the wrong ones showed first, and those from LRCLIB stayed for good. Now every song has its own. A recording without lyrics of its own shows none instead of the other one's. The lyrics already saved on your computer are kept, except where two songs have the same name: those are looked up again, once.
- When LRCLIB doesn't answer, Rimelight shows the plain lyrics meanwhile and asks again the next time. Until now it stayed with the plain ones.
- *Rescan library* no longer drops the saved lyrics of the playing song before it has found new ones.

### Smoother

- **Settings opens faster the first time.** Its page is made in small pieces, and the options of a drop-down only when you come to it.
- **The moving background of the fullscreen player rests while the song is paused** and goes on from the same place. That saves power.

## [0.8.2] - 2026-12-30

### New

- **Word-by-word lyrics.** Where a song's lyrics have a time for every word, each word of the current line lights up when it is sung, in the side panel and in the fullscreen player. The lines glide as they did, and lyrics without such times look as before. It works with `.lrc` files that have word times, with `.ttml` files, with lyrics inside the song, and with *Music on this computer*.
- **Drag the songs of a playlist into another order.** Or let the song's menu do it: *Move to top*, *Move to end*. It works while the playlist shows its own order, not a sorted or searched one, and for up to 9 900 songs: Navidrome doesn't take more at once.
- **Rediscover, on Home.** Albums you liked, rated with four or five stars or heard at least twice, and haven't played for months. Every day others. Rimelight finds them on your computer, without asking the server.
- **Version history** in Settings, above About: every version of Rimelight, newest first, with a few words about what it brought. It comes with the app, so it also works offline.

### The song menu

- **Go to album, Go to artist and Like**, for one song and for several. A song with more than one artist lets you choose.
- **The same menu in the Queue and in the fullscreen player**, with *Remove from queue*.
- **Rimelight asks before a song goes into a playlist that has it already.** You can add it anyway, or only the others. A short message says when it is done.
- A heart that you change in one place changes everywhere: in the list, the player, the mini player and Favorites.

### Keyboard

- Four new shortcuts: **Ctrl+D** likes the song that is playing, **Ctrl+J** shows the Queue, **Ctrl+L** the Lyrics, and **Ctrl+Shift+M** mutes.
- The list of shortcuts (**Ctrl+/**) is complete now. A few that had always worked were missing in it.

### Your playlists are safer

- **The wrong song could be removed from a playlist.** It happened when a song's file was missing on the server (Navidrome 0.64 and older), and when the playlist had been changed on the phone a moment before. Now Rimelight asks the server first. If the playlist there isn't the one on your screen, it changes nothing and says why. *Music on this computer* had the same mistake.
- A song's menu and the selected songs keep the songs you opened them for, also when the playlist changes meanwhile.

### Smoother, with less work

- **Home needs less than half the processor time while it is open.** The large cards at the top turn exactly as before, but the page has almost nothing to do for it. Behind the fullscreen player they wait.

### Changed

- Tested with **Navidrome 0.66**, and still with 0.64.
- On a new computer the first window is larger (1440x900, if the screen has room) and stands in the middle. Your own size and place stay as they are.

### Fixed

- Shift and a click selected the wrong songs in a sorted or searched list.
- Short messages and *Undo* didn't show over the fullscreen player.
- A like given in the player was forgotten in the list once the next song played, and didn't show up in Favorites.
- The close button of messages at the top had no name for screen readers.
- With two accounts on the same server, likes and ratings of one could show for the other until the next start.

Idea by @dimovvv1. Thank you!

## [0.8.1] - 2026-12-29

### New: the mini player

A small player that stays above your other windows, also above fullscreen ones. Open it with its button in the player bar or with **Ctrl+M**. Rimelight goes out of the way meanwhile, and comes back to its place when you press *Back*, double-click the cover, press Ctrl+M again or start Rimelight again.

The idea came from [@dimovvv1](https://github.com/dimovvv1). Thank you!

- **Make it any size.** From a thin strip to a tall window with the cover on top. The layout follows the size: cover, title and buttons first, then the like button, Shuffle and the times.
- **The line being sung**, for songs with synced lyrics, and **the next three songs** when there is room. A click plays one of them.
- **The scroll wheel changes the volume**, in the same steps as in the player bar.
- **It snaps to the edges and corners** of your screen, and remembers its size and place.
- The pin button lets it go under other windows again.
- It looks like the rest of Rimelight: Glass or Liquid Glass, with your background setting.
- **Settings → Desktop Application** has a switch for each of these. They are part of the settings backup.

On Linux it was tested with GNOME 46, 50 and 51, on Ubuntu's and Fedora's own packages, and with Hyprland. On Hyprland, drag it by the cover or the title; Hyprland places it, so nothing snaps. Where a desktop can't keep a window on top, it opens as a normal window and says so.

### Changed

- **The button with the two arrows in the player bar is gone.** Click the cover to open the fullscreen player, or press **Ctrl+Enter**. Also an idea of [@dimovvv1](https://github.com/dimovvv1).
- Covers and Play buttons have the soft shadows they were always meant to have. A mistake in the styles had hidden them.
- **The same quiet scrollbar everywhere.** The song list on Now playing, the artists in Search and a few other places had the bright one of the system.
- An icon stands where an artist or album has no picture, instead of an empty box or the server's star.
- Large numbers are easier to read: 50 543 songs. In Statistics, a little is no longer shown as 0 %.
- Settings and questions say more clearly what a switch or button does: *Delete*, *Remove* and *Log out* instead of *Continue*.
- A page that can't be found, or that breaks, says so in plain words.
- **The app starts with a third less code to load.** Settings and other parts are loaded when you open them.

### Private

- **No spell check, and nothing sent to Google.** Chromium, which Rimelight is built on, fetched a spelling dictionary from a Google server at the first start. It no longer does, and the old file is deleted.

### When the connection breaks

- **Bit-perfect engine: a connection that breaks in the middle of a song no longer ends it.** Rimelight took it for the end of the song and went on to the next one. Now it loads the song again and goes on from there. If the server is away, it stops at that place and says so.
- **A server that never answers no longer leaves a song "playing" at 0:00.** After 20 seconds Rimelight says so and tries once more, then goes on to the next song.

### Fixed

- **Hyprland (Omarchy):** Rimelight's own minimize button did nothing. It now goes to the workspace for minimized windows and comes back to where it was.
- On GNOME and Hyprland, *Show* in the tray's menu brings back a minimized window.
- A very short error answer from the server could be saved as a song and called *downloaded*.
- Playlists longer than a day showed a wrong length: 30 hours were *06:00:00*.
- The account button jumped to the middle of the title bar on Home, Search, Now playing and Statistics (Glass).
- After a cancelled drag on the time line, the arrow keys on it did nothing until the next click.

## [0.8.0] - 2026-12-26

Large parts of Rimelight are new underneath in 0.8.0. It looks the same, but it keeps your library on your computer, gives the processor and the graphics card much less to do, and tells you when the server doesn't answer. To get there, a few things from the time before Rimelight had to go. Please read the next section first.

### Before you update: what is no longer there

- **Navidrome only.** Gonic, Airsonic and other Subsonic servers don't work any more. If you're signed in to one, Rimelight says so, keeps your sign-in and changes nothing.
- **English only.** The other languages are gone. They never covered the parts that are new in Rimelight.
- **No podcasts and no internet radio.** Nothing is deleted on your server. *Start radio* and *Keep playing similar music* are something else, and they stay.

If you need one of these, stay on [0.7.5](https://github.com/Rimelight-app/Rimelight/releases/tag/v0.7.5) and choose *Remind Me Later* when it offers this version.

Everything else comes along: servers, settings, queue, position and sign-in. If you go back to 0.7.5 later, you may have to sign in once more; the address and your name are still filled in.

### Your library, on this computer

- **Pages open without waiting for the server.** Rimelight reads your library once in the background, keeps it in a small file on your computer, and from then on asks only for what changed. Albums, Songs, Playlists, Search and Statistics read that file first. With 50 000 songs, the Songs page used to send 24 requests and Statistics 104. Now both send none.
- You can use the app while it reads. 50 000 songs took 10 seconds on the test computer, next to the server. The file needs about 2 MB for every 1 000 songs, and it goes when you remove the server.
- Likes, playlists and plays from your phone show up when you open the page, when you come back to the window, and every five minutes.
- The same server under two addresses, at home and through Tailscale, shares one library.
- Settings → Servers shows how far it is, and lets you read everything again.

### Smoother, with less work

- **Scrolling no longer waits for the app.** Lists, album grids, the queue and Settings now move on their own, also while a page is still loading something.
- **Long lists are one system now.** Tables, grids and the queue reuse their rows and cards instead of building new ones all the time.
- **No more freeze with a very long queue.** With 10 000 songs in the queue, every song change used to stop the window for a moment.
- **The Queue and Lyrics panel** asks the page for its new layout once, not for every picture. The motion is the same.
- Fullscreen, Settings, menus and hovering over covers no longer make the whole page redraw. Covers load in the size they are shown in, and only when they are in sight.
- Playing music needs about 30 % less processor time.

### Queue and playback

- **Two very quick skips end at the right song.** With the bit-perfect engine the sound could stay one song behind what the window showed.
- **Songs found late go to the right queue.** *Keep playing similar music* could add its songs to a queue you had started in the meantime.
- With gapless playback off, one song on *repeat all* no longer stops at its end.
- If mpv keeps failing, Rimelight stops restarting it after three tries in five minutes and says so.
- The line under the player no longer shows the last song's sample rate, or "Not playing", for a moment after a skip.
- After you switch to another server, the old server's queue no longer stays behind, unable to play.

### When the server is away

- **"No answer" never looks like "empty".** Every page, search, the lyrics and the playlist menu now say that the server didn't answer, offer Retry, and load by themselves when it is back.
- **Play brings a song back.** A song that couldn't be played because the server was away stayed silent afterwards: the player said it was playing, and only another song helped. The same happened when Rimelight started before the network was there. Now Play loads it again and goes on from where it was, with both engines.
- Hearts, stars and playlist changes no longer claim success when the server didn't take them.
- **Plays are no longer lost.** They wait for as long as the server is away, and go to the account that listened. They used to be dropped after about 50 minutes.

### Your sign-in

- **Kept in your system's safe storage.** On Windows that is your user account's protection, on Linux your keyring (GNOME Keyring, for example). The old copy is taken out only after the new one has been read back. If the keyring is locked, your desktop may ask for its password when Rimelight starts. Without a keyring the sign-in stays where it was, and Settings → Servers says so.
- Rimelight never saves your password. What it keeps is the token Navidrome accepts instead of it.

### Fixed

- Closing the app in the moment a song starts could end in an error window, with the app still running behind it.
- Escape closes the fullscreen player also while the pointer is still over the progress bar, the volume or a button. After a click on a bar it did nothing, and on a button it only closed the button's tooltip.
- A download that fails says so and gives up. The message *Download started* used to stay for ever. With two downloads at once, it said *downloaded* when the first one was done.
- A few hundred songs can be added to a playlist at once also when there is a server like nginx in front of Navidrome.
- *Quit* in the tray's menu didn't save the queue for your other devices, and the server went on showing the song as playing.
- One damaged settings file, for example after a power cut, kept the app from starting at all. Now that file starts over, and the rest stays.
- If the window's page ever crashes, it loads again with your queue and place. It used to stay empty.
- *Add to playlist* in a song's right-click menu opened a list nobody could see.
- On some Linux desktops with Wayland and no graphics driver, the app ran without ever showing its window.
- In Liquid Glass, rows showed through the pinned column titles in Songs and Favorites.
- A performance recording could contain your server's address. It is always hidden now.
- Albums keeps its place even when you leave the page right after scrolling.
- Synced lyrics of songs longer than an hour jumped back to the beginning after the first hour.
- Music on this computer: a second folder added while the first was still being read was left out, and a song on a drive that had been pulled out could end in an error window.

### For keyboard and screen reader

- Every button, switch, slider, menu and field has a name now, also in Settings, in dialogs and on the sign-in page. In 0.7.5 about 35 controls in Settings alone had none.
- In the fullscreen player Tab reaches every button. It used to stay on the progress bar for good.
- The title bar that appears when you scroll an album can no longer be reached with Tab while it is invisible.

### By the numbers

On a ThinkPad with Intel Iris Xe graphics (Linux, 60 Hz), 0.7.5 and 0.8.0 one after the other, with a library of 50 000 songs. The 0.8.0 numbers come from its last test builds before the release.

- Longest pause at a song change, 10 000 songs in the queue: 91 ms, now **5 ms**
- The same with 300 songs in the queue: 29 ms, now **7 ms**
- Longest pause when a playlist with 10 000 songs opens: 83 ms, now **26 ms**
- Longest pause when Settings opens: 59 ms, now **14 ms**
- Work for one long scroll through Albums, Liquid Glass: 724 ms, now **327 ms**
- Work for one long scroll through Songs: 1 199 ms, now **734 ms**
- Work to restyle the page when the fullscreen player opens: 123 ms, now **15 ms**
- Times the page is laid out while the side panel slides: 10, now **1**
- Processor while playing, Glass: 4.7 %, now **3.3 %**
- Processor while playing, Liquid Glass: 5.2 %, now **3.7 %**
- Memory while browsing: 506 MB, now **465 MB**

Memory is the one goal this version missed: it was meant to fall by about 30 %, and it fell by 8 %.

### Under the hood

- Electron 45.8.2, React 19, Vite 8 and TypeScript 7. About 29 000 lines of old code are gone.
- 75 test programs with about 1 900 checks run on every change, together with the measurements above next to 0.7.5. On a real Windows, too, every change now installs 0.7.5, lets it update itself and uses the result.

## [0.7.5] - 2026-12-23

Rimelight 0.7.5 is about staying where you are. The album you were looking at stays put while the Queue or Lyrics panel opens, Back returns to it, a song removed by mistake comes back with one click, and a drag along the progress bar moves the music once, when you let go. The fullscreen player now opens out of the cover in the player bar, as it does on Android.

### Fullscreen player

- **The cover travels.** Opening the fullscreen player carries the small cover from the player bar into the big one, and closing it carries it back, on the same curve and in the same 300 ms as the player itself. Press again half-way and both turn round from where they are. It works in Glass and Liquid Glass and with the queue, the lyrics or nothing beside it. With reduced motion, without a cover or with a live cover, the player simply opens.
- The player opens at once, without waiting for the big picture. It starts from the one that is already there.
- Escape and the arrow give the keyboard back to the button you came from.

### Queue and Lyrics panel

- **The album under your eyes stays there.** Opening or closing the panel deep in Albums used to move the page by hundreds of pixels, sometimes thousands, because every card above changes its height. The first album you see now keeps its place, also when you turn the panel round half-way or resize the window.
- **It starts moving sooner.** The slide begins with the first frame that has the queue or the lyrics in it, and no longer always waits for two.
- The last click wins, whatever happens in between: tab changes, a theme change, a new window size or reduced motion in the middle of a slide.
- Escape closes the panel the keyboard is in. The keyboard goes back to where it was, and nothing in a closed panel can be reached with Tab.
- In Liquid Glass the panel no longer changes to its resting look a moment before it has arrived on a busy computer.

### Queue

- **Remove a song, and undo it.** Point at a row (or select it with the arrow keys and press Delete) to remove that one song. If it is in the queue twice, the other one stays. A message above the player bar offers Undo for eight seconds; it puts the song back exactly where it was, also in a shuffled queue, and never interrupts what is playing.
- The queue can be used from the keyboard: arrow keys, Home, End, Page Up and Page Down, Enter to play, Delete to remove.
- Closing the panel in the middle of a drag leaves the queue as it was.

### Seeking

- **One drag, one seek.** While you drag along the progress bar the music plays on and the time shows where you would land. The song moves once, when you let go. A click or a drag used to seek twice.
- Escape, or a song that ends while you drag, cancels it. The next song is never moved by accident.
- The progress bar works from the keyboard: arrows for 5 seconds, Shift or Page Up and Page Down for 30, Home and End. Screen readers hear the time in words.
- The time stays inside the window and no longer changes width at one hour.

### Lyrics

- **Read ahead in peace.** Scrolling through synced lyrics no longer pulls you back at every new line. With the current line still in sight it follows again after a moment; from further away it stays, and "Follow lyrics" takes you back.

### Library

- **Back really goes back.** To the same album at the same height, with the keyboard on it, and to the same filter, search, sort order and page of a table. Each step of the history remembers its own place, and another account never sees it.
- **What went wrong, and what to do.** Albums, Songs, Artists and Search tell a failed connection apart from an empty library and from a search without results, with Retry, Edit search or Show all albums in its place. If only the next part of a long list fails, what is loaded stays.
- **Search shows the answer to what you typed.** A slow answer to an earlier search can't replace a newer one. Old results fade and can't be clicked until the new ones are there, and Enter searches at once.
- The highlight of the Library tabs follows the corners of the bar around it.

### Look and touch

- **Readable over any cover.** A very bright cover is now darkened behind the text in the Normal background and in the fullscreen player. Titles over a near-white sleeve had a contrast of 2.5 to 3.7 to 1 in Glass; most now reach about 4.5 to 1. Ordinary and dark covers look as before, and so does Vivid.
- The background follows the last song you chose, however fast you skip and in whatever order the covers arrive. A missing or very slow cover gives the plain background, not the last song's.
- The background changes from one cover to the next in half a second.
- Icons in the player give way slightly when pressed. The button itself doesn't move.
- Every icon button has a name for screen readers, and the rating stars and the Close button are easier to hit.

### Desktop

- At 125 % screen scale the window no longer adds a few pixels to its size from start to start.
- Signing in as somebody else clears everything loaded for the account before.

### By the numbers

Measured on 0.7.4 and 0.7.5 with the same automated tests, on the same test computer (a cloud machine with 2 CPU cores, no graphics card, software drawing), with a library of 50 000 songs and 5 000 albums. These numbers compare the two versions. They are not what a computer with a graphics card shows.

| What was measured | 0.7.4 | 0.7.5 |
|---|---|---|
| How far the first visible album moves when Lyrics opens deep in Albums | 2 170 px | 1 px at most |
| Seeks per click or drag on the progress bar | 2 | 1 |
| From the press to the panel's first movement, Liquid Glass (Albums and a 10 000-song playlist, Queue and Lyrics, medians of 18 presses each) | 287–303 ms | 116–141 ms |
| The same in Glass | 78–126 ms | 62–116 ms |
| Frames without a cover in the first 3.2 s of the fullscreen player when the big picture takes 1.8 s to arrive | 58 % (Glass), 66 % (Liquid Glass) | 0 |
| Page elements left over after opening and closing the panel | 0 after 100 times | 0 after 500 times |
| Width a window of 1102 px has after ten restarts at 125 % | 1112 px | 1107 px, from the first restart on |

The panel's slide itself drops about as many frames as in 0.7.4 on that machine, which draws the whole window on its processor. How smooth it is on a real screen was judged by eye.

## [0.7.4] - 2026-12-21

Rimelight 0.7.4 is a smoothness and reliability update. It concentrates on the Queue and Lyrics panel on the right, which could stutter while it opened and closed, especially in Liquid Glass, and on the parts of the app that move or resize together with it: the album grid, the page around it, the queue list and synced lyrics. Several long-standing bugs are fixed along the way: drags in the queue that could not be cancelled, the wrong copy of a song continuing after a reorder, a window that shrank on every start at 125 % or 150 % scale, and synced lyrics that showed as plain text.

Nothing looks different: Glass and Liquid Glass keep their blur, refraction, colours, shadows and timing. Screenshots of the settled screens (Albums, an album, Home and a 10 000-song playlist, both themes, panel closed and open) match 0.7.3 pixel for pixel apart from a few anti-aliased edge pixels.

### Queue and Lyrics panel

- **Turns around instantly.** Clicking Queue or Lyrics again while the panel is still sliding closed now reverses it in the same frame as the click. It used to wait two frames first, as if it were opening from nothing, which showed as a small hitch every time you changed your mind. Switching to the other tab during the close still prepares the new content first, so its first frame stays smooth.
- **The page and the panel move together.** While the panel slides, the album cards take the page's new width in the same frame as the page's edge. In 0.7.3 they followed one frame later: at the start of each open and close the cards were up to 355 pixels off for a frame before catching up.
- **Less work in every frame of the slide.** The browser now works out the album cards' width during its own layout. Before, a script measured the page and rewrote the card width in every frame, which made the browser lay the whole page out twice per frame and recalculate the style of every card.
- **Theme switches no longer break the grid.** After switching between Glass and Liquid Glass while on the Albums page, the grid kept watching the wrong part of the page and stopped narrowing with the panel (372 pixels off) until you left the page. It now follows the panel in either theme.
- **Tidier after the slide.** The grid's catch-up after a width change now waits for an idle moment instead of landing in a fixed frame, so it no longer coincides with the Liquid Glass hand-over, a lyric glide or a cover fade.
- **No build-up over time.** After 100 opens and closes in Liquid Glass, 0.7.3 had 216 more page elements and 58 more event listeners than before it started. 0.7.4 returns to where it started.
- Rapid clicking, reversing at any point, switching tabs mid-slide, resizing the window while the panel moves and turning on reduced motion mid-slide all end in the state of your last action.

### Queue

- **Cancelling a drag really cancels it.** Escape, the window losing focus, or the system cancelling the pointer (for example a touchpad gesture) now leave the queue as it was. A cancelled pointer used to drop the song wherever it happened to be.
- **The right song keeps playing.** When the same song is in the queue twice and you move another song past the copy that is playing, playback stays on that copy. It used to jump to the first copy of the song.
- **Lighter dragging.** Pointer movements are applied once per frame, and while you hold a song still in the middle of the list the drag no longer asks for a new frame 60 times a second. Scrolling at the top and bottom edges keeps the same speed on every refresh rate.
- If the queue changes while you drag (a song added or removed elsewhere), the drag is cancelled safely instead of moving the wrong song.
- When the queue wraps from the last song back to the first, the queue list scrolls to the first song again.

### Library

- **Scroll positions.** Going back to the top of Albums (or another grid) and leaving the page now brings you back to the top. It used to restore the older, deeper position. Leaving before a restore has happened no longer scrolls the next page.
- Two artists' album lists no longer share one cache entry, so filtering Albums by one artist and then another can't show the first artist's albums.
- Loading more of a long list stops when you leave the page, instead of fetching for a page that is gone.
- Song rows, album cards, artist cards and playlist cards only update when their own playing state changes. Play and pause no longer re-render every card on the page.
- The Songs page keeps its columns and its loaded list between updates instead of rebuilding them on every scroll step, and the table builds its rows once per update instead of twice.

### Lyrics

- **Smoother browsing.** Scrolling through synced lyrics with the mouse wheel or a touchpad now moves only the lyrics column; the lines themselves are only redrawn when the current line changes. With a 2 000-line lyrics file this takes about a fifth of the script time it did.
- **More files are recognised as synced.** Lyrics that start with ID tags such as `[ar:]`, `[ti:]` or `[offset:]`, or whose first line comes after three minutes, now show as synced lyrics that follow the song. They used to show as plain text.

### Glass

- The floating album title in Glass now fades with the page without re-rendering it and without measuring the page on every scroll event. The fade looks exactly as before at every scroll position.
- The fullscreen player's moving background is no longer cleared and redrawn when its size hasn't actually changed.

### Desktop

- **The window keeps its size.** At 125 % or 150 % screen scale the window no longer shrinks on every start. At 150 % a 1100×700 window used to come back at the minimum 960×600 after a single restart.
- The tray icon menu, the Windows taskbar buttons and the macOS dock menu update only when something they show changes, at most once every 150 ms. Reordering or shuffling the queue no longer rebuilds them.
- Performance info (Settings → About) no longer reads the `ELECTRON_OZONE_PLATFORM_HINT` variable, which Electron has removed, so it can't report Wayland while the window runs on X11 or the other way round. GPU compositing shows as unknown until the GPU process has reported in, and on native Wayland with more than one screen the screen values are marked as estimated.

### By the numbers

Measured with the same automated tests on 0.7.3 and 0.7.4, on the same test computer (a cloud machine with 2 CPU cores, no graphics card, software drawing), with a library of 50 000 songs, 5 000 albums and a 10 000-song playlist. On a normal computer with a graphics card everything is faster; the differences are what matters.

| What was measured | 0.7.3 | 0.7.4 |
|---|---|---|
| Frames before the panel turns around when reopened while closing (both themes, at 25/50/80 % of the close) | 2 | 0 |
| Frames the album cards lag behind the page edge at the start of a slide | 1 (69–355 px off) | 0 (0 px) |
| Grid after a Glass → Liquid Glass switch on Albums, distance from where cards should be | 372 px (stuck) | 0 px |
| Script runs per frame to resize the grid during the slide | 1 per frame | 0 |
| Style recalculation (elements) per panel open on Albums, Glass | 918 | 627 |
| Page elements left over after 100 panel toggles, Liquid Glass | +216 | +0 |
| Event listeners left over after 100 panel toggles, Liquid Glass | +58 | +10 |
| Frame requests per second while holding a dragged song still | 60 | 0 |
| Cancelled drags (pointer cancel, Escape, window blur) that moved the song anyway | 3 of 3 | 0 of 3 |
| Script time for 120 wheel steps in synced lyrics, 400 lines | 144 ms | 64 ms (−56 %) |
| Script time for 120 wheel steps in synced lyrics, 2 000 lines | 372 ms | 68 ms (−82 %) |
| Element height reads while scrolling an album page in Glass (40 scroll steps) | 120 | 0 |
| Tray/taskbar update messages for 10 queue reorders | 10 | 0 |
| Window size after one restart at 150 % scale (set to 1100×700) | 960×600 | 1102×700 |

Lyrics figures are medians of three runs.

**What the numbers don't show yet.** The test computer draws every frame in software, which takes 25–50 ms per frame at 1920×1080 whatever the app does, so it can't show frame rates on a real graphics card. At a smaller 1100×700 window, opening the panel in Glass dropped about 2–4 of 45 frames in both versions, within run-to-run variation. The changes above remove work from every frame of the slide. How much smoother that makes the panel on a particular laptop's integrated graphics has not been measured; `tools/dev-rig/perf/thinkpad-panel-bench.sh` measures it on a real machine.

### For developers

- `tools/dev-rig/perf/panel-trace.mjs` traces each panel open and close: main-thread script, style, layout and paint, raster, compositor drawing, React commits and where they started, the heaviest frames, and Chromium's own frame reporter (presented and dropped frames, presentation-interval P50/P95/P99). It has diagnostic probes such as `PROBE=fixedinset`.
- `tools/dev-rig/perf/thinkpad-panel-bench.sh` runs the panel measurements for two builds on a real Linux desktop, on AC and battery, and writes a summary.
- New checks:
  - Reversals while closing, grid sync measured inside the frame, queue cancel and duplicates, the Glass title fade, lyrics wheel cost, tray messages, Performance info fields, window size across restarts, command-menu filters, a 100-toggle soak and settled screenshots for pixel comparison.
  - `lyrics-sync-unit.mjs` runs in CI.
- Liquid Glass isolation controls in `liquid-perf.mjs` now also turn off the settled panel and rail sample filter (`nosample`, `nolensboth`), and refuse to measure when the intended filter is still on.

## [0.7.3] - 2026-12-19

### Scrolling and Liquid Glass

- Scrolling an album with Queue or Lyrics open takes less rendering work. Once the panel settles, it and the navigation rail reuse the window background under their lenses. Both keep full RGB refraction. The player and header still bend the content as it moves underneath.
- Scrollbars follow scroll events instead of polling the page every frame. Wheel handling stays local to the scrollbar you use.
- Short albums draw their tracks once. Long albums keep virtual scrolling and reuse disc positions. Liquid Glass skips scroll updates for the hidden album title bar.
- With Cover background set to Off or Liquid Glass Dim, the player picks the cover colour without generating an unused blurred image.

### Motion and playback

- The navigation highlight follows rapid direction changes and fades across the divider. Switching on reduced motion stops the fullscreen background and navigation movement immediately.
- Fullscreen keeps the current artwork visible until the next cover decodes. Synced lyrics handle lines sharing a timestamp and recenter when text wraps.
- Hearts and stars animate after a successful save. A delayed favorite response can no longer replace a newer queue.
- Progress ticks skip redundant player settings serialization. Resume checkpoints still run on their own schedule.

## [0.7.2] - 2026-12-19

### Motion and playback

- The selection glides between navigation icons and between Queue and Lyrics. The side panel responds to a change of direction without waiting for a fixed cleanup timer.
- Synced lyrics adjust their movement to the time before the next line. Fast verses settle sooner, and seeking skips the lines between positions.
- New artwork fades over the previous cover in the fullscreen player. Menus open from their anchor, with shorter transitions for tooltips, buttons and theme changes.

### Performance and fixes

- Performance info uses the reported display refresh rate when available. It shows recent frame timing separately from the total number of samples. Late-frame percentages can change because the target no longer follows a slowdown on displays that report their refresh rate.
- Liquid Glass keeps its full RGB refraction. Lens updates avoid redundant filter writes, and the map cache protects new maps while they are being attached.
- Old cover fade records can be collected. The player no longer saves the list of blur options as a user preference.

## [0.7.1] - 2026-12-17

Rimelight 0.7.1 is a speed release. Everything that moves now follows your screen's own refresh rate – 60 Hz, 144 Hz, 200 Hz or more – in both Glass and Liquid Glass, and the app does far less work while you scroll, open panels, change songs and resize the window. Nothing looks different: Glass looks exactly as in 0.7.0, and Liquid Glass keeps its bending, rainbow rim and Cover background looks.

### Faster, by the numbers

Measured with the same automated tests on 0.7.0 and 0.7.1, on the same deliberately slow test computer (2 CPU cores, no graphics card, a library of 5 000 albums and a 10 000-song playlist), at 100 % and 150 % screen scale. "Work" is the time the app's main thread spent drawing and running code during each test – less work means more frames on time and less power. On a normal computer with a graphics card everything is faster; the differences are what matters.

**Work during each test, 0.7.0 → 0.7.1**

| What you do | Glass 100 % | Glass 150 % | Liquid Glass 100 % | Liquid Glass 150 % |
|---|---|---|---|---|
| Scroll a 10 000-song playlist | 4.7 → 2.9 s (−38 %) | 20.4 → 3.2 s (−84 %) | 11.0 → 3.4 s (−69 %) | 24.8 → 2.9 s (−88 %) |
| Scroll the Albums grid | 2.8 → 2.6 s (−8 %) | 6.0 → 3.4 s (−44 %) | 10.4 → 4.1 s (−61 %) | 17.4 → 4.3 s (−76 %) |
| Change songs (5 different covers) | 0.78 → 0.67 s (−14 %) | 0.94 → 0.57 s (−40 %) | 3.7 → 0.6 s (−84 %) | 2.4 → 0.8 s (−66 %) |
| Open and close the Queue/Lyrics panel | 7.0 → 5.7 s (−18 %) | 8.2 → 5.5 s (−32 %) | 6.1 → 5.1 s (−16 %) | 10.7 → 4.9 s (−54 %) |
| Fullscreen player | 1.57 → 1.54 s (−2 %) | 4.7 → 1.4 s (−69 %) | 2.3 → 1.5 s (−32 %) | 1.6 → 1.4 s (−13 %) |
| Point at buttons, open menus | 1.30 → 1.12 s (−14 %) | 3.3 → 1.4 s (−58 %) | 1.9 → 1.5 s (−21 %) | 1.8 → 1.7 s (−9 %) |
| Resize the window | 1.9 → 1.5 s (−22 %) | 2.0 → 1.5 s (−23 %) | 2.2 → 1.5 s (−30 %) | 1.32 → 1.20 s (−9 %) |

**Less redrawing**

| | 0.7.0 | 0.7.1 |
|---|---|---|
| Parts of the screen redrawn while scrolling the 10 000-song playlist | 190 177 – 343 831 | 35 523 – 39 337 (−81 to −89 %) |
| …while scrolling the Albums grid | 5 919 – 9 123 | 2 855 – 4 623 (about −50 %) |
| …while opening and closing the panel 10 times | 20 941 – 27 692 | 7 996 – 9 234 (−60 to −67 %) |
| Page elements re-styled when the song changes in Liquid Glass | 162 504 | 9 598 (−94 %) |
| Moments the app stopped for more than 50 ms while scrolling the playlist (Glass 100 %) | 44 | 7 |

**Less writing to disk**

| | 0.7.0 | 0.7.1 |
|---|---|---|
| Writes in 30 seconds of just playing | 148 | 8 |
| Writes during the other tests | 22 – 310 | 1 – 60 (−78 to −97 %) |

**Timing**

| | 0.7.0 | 0.7.1 |
|---|---|---|
| Synced lyrics: when a line lights up, compared with the music | up to 136 ms early (built-in engine), 113 ms early to 87 ms late (mpv) | 12 ms early to 34 ms late, both engines |
| Progress bar | jumps once a second | moves a screen pixel at a time, as often as it needs to |
| Queue drag edge scrolling on a 60 Hz / 200 Hz screen | 181 / 349 px per second | 179 / 180 px per second |
| Liquid Glass shapes prepared on the main thread while you use the app | up to 14 per test | 0 (prepared in the background) |

Start-up time is the same as 0.7.0 (the player bar is on screen in about 0.9 s on the test computer). In a 40-minute session of constant use the app's own memory grew by 1.4 MB, and the Liquid Glass cache never went above 1 MB.

A few things are not faster on the test computer: Liquid Glass at 150 % has more long frames than 0.7.0 in some tests even though its work went down in all of them (there its cost is mostly drawing the glass, which a real graphics card does much faster), and an idle Home page with its moving carousels does about the same work as in 0.7.0.

### Changed
- **Smooth progress bars.** The bar in the player bar, in fullscreen and in the mini player moves continuously instead of jumping once a second – a screen pixel at a time, so it costs nothing between pixels. The time next to it still changes once a second. Dragging, clicking and the time shown when you point at the bar work as before.
- **Synced lyrics change on time**, with both audio engines, and show the right line as soon as you come back to a window that was minimized or in the tray.
- **One clock for everything that follows the song.** The three progress bars and the lyrics share one playback clock, so they always agree. It never runs backwards, takes small corrections out smoothly, follows pause, seeking, song changes, gapless transitions and 1.5× podcast speed, and stops when the stream stops sending audio (a slow server or network) instead of running ahead.
- **Smoother scrolling** of long song lists (playlists, Songs, Favorites) and album grids: rows and cards already on screen are no longer redrawn while you scroll, right-click menus are built only when you open them, covers decode in the background, and your scroll position is saved once you stop instead of on every step.
- **The Queue/Lyrics panel and the page beside it need much less work to open and close**, in both themes. However fast you click, the panel always ends the way your last click left it – also when you switch tabs, change songs, resize the window or open fullscreen while it slides.
- **Resizing the window and the page narrowing for the panel** recalculate the album grids once the size settles instead of on every step, with the same look.
- **Liquid Glass does its heavy preparation in the background.** The shapes that make the glass bend are prepared off the main thread, shared between pieces of the same size, kept in a cache of at most 48 shapes / 24 MB, and the background worker stops after 30 seconds of not being needed. Opening menus, tooltips and panels no longer waits for them.
- **Liquid Glass colour changes are cheaper.** When the song changes, only the coloured layers fade to the new cover colour, instead of the whole window being re-styled.
- **Next to nothing happens while the window is hidden.** When Rimelight is minimized or in the tray, animations stop and the app uses about 2–3 % CPU on the test computer while playing; playback, gapless, scrobbling, Continue on other devices, media keys, the sleep timer and Discord are not affected.
- **Far fewer writes to disk while playing.** The playing position is saved every 4 seconds and at once when you pause, seek, change song or quit (0.7.0: twice a second, together with all player settings). After a crash Rimelight resumes within a few seconds of where you were, and going back to 0.7.0 still resumes your song. Profiles, queues and settings backups from 0.7.0 work unchanged.

### Added
- **Performance info** at the very bottom of Settings → About:
  - your screen's measured refresh rate (and what the system reports), Wayland or X11 on Linux, graphics acceleration, theme, scale and version;
  - **Show frame-rate overlay** – a small readout in the bottom-left corner: refresh rate, % of frames on time, the slowest frames, and long pauses with what caused the last one. Off by default, and off again after a restart;
  - **Copy report** – everything above plus Rimelight, Electron and Chromium versions, your system, which screen the window is on, Reduce effects, the audio engine and detailed frame times, ready to paste when something feels slow;
  - **Record 10-second trace** – saves a detailed timing file to your Downloads folder (open it at ui.perfetto.dev). Server addresses, sign-in details, your user name, your home folder and your music folders are removed from the file before it is saved, and nothing is ever sent anywhere.
  - For testing: start Rimelight with `RIMELIGHT_FPS=1` to show the overlay from the start, or `RIMELIGHT_TRACE=1` to record a trace of start-up.

### Fixed
- **Liquid Glass bends on every computer.** On some Windows PCs it showed plain frosted glass with a note about graphics acceleration. The check and the note are gone; Liquid Glass shows frosted glass only when Reduce effects is on. The `RIMELIGHT_GPU` start option is gone too.
- **Dragging a song in the queue to the top or bottom edge scrolls at the same speed on every screen.** On fast screens it scrolled about twice as fast at 200 Hz as at 60 Hz.

## [0.7.0] - 2026-12-16

Rimelight 0.7.0 brings a second look, **Liquid Glass**: Apple-style glass that bends what is behind it, with a thin rainbow edge, over sharp content that runs edge to edge under the controls. Glass stays the default theme and looks and works exactly as in 0.6.9. Switch in Settings → Appearance.

### Added
- **Liquid Glass theme.** Pick it at the top of Settings → Appearance; it takes effect at once, without a restart, and you can go back to Glass the same way.
  - **Real bending glass.** The controls float over the page as pieces of glass. Near their edges the glass bends what is behind it, like the rim of a thick, rounded piece of glass, and the middle stays flat and clear. Red, green and blue bend by slightly different amounts, so a thin rainbow fringe shows along the rim and nowhere else. Every piece has a soft bright edge (brightest top left and bottom right), an inner glow and a shadow. Bigger pieces (the Queue/Lyrics panel, the Settings window) are thicker: more blur, a stronger bend and a deeper shadow; small ones are thin and clear.
  - **New layout.** There are no solid bars any more. At the top float three small pieces: back/forward as one capsule, the library tabs (Albums, Artists, Songs, Playlists, Favorites, Genres) as a capsule in the centre, and the account button on the right (it stays on the right on pages without tabs too). The navigation rail on the left is a glass column (Home, Search, Library, Radio, Insights, and Settings at the bottom). The player bar is a full-width glass capsule at the bottom with a round cover. The window buttons on Windows and Linux keep their place.
  - **Content under the glass.** Pages run edge to edge and scroll under the floating pieces. When a page opens, nothing important is covered: it starts below the top pieces, beside the rail and above the player bar, and goes under them only as you scroll. A soft dark fade at the top and bottom of the window keeps the controls readable over what passes beneath.
  - **Songs and Favorites scroll with the page** instead of inside their own box, so the list passes under the player bar like everything else. Their column titles (#, Title, Album, Plays, Last played, Quality…) stay pinned under the top pieces, and the space behind and above them shows the window background itself, so the rows simply disappear under them.
  - **The window's colour comes from the playing song only**, as in Glass. Cover background (Settings → Appearance) works in Liquid Glass too, with its own four looks: **Off** is plain dark; **Dim** is dark with a light tint of the cover's colour over the whole window and a soft glow of it at the top; **Normal** is the blurred cover, darker than in Glass; **Vivid** is the blurred cover as Glass shows it on Normal. The colour changes smoothly when the song changes.
  - **Clear glass** – almost no blur, so what is under it stays sharp, with a light dark tint and a soft shadow around text and icons so they stay readable (at least 4.5:1, also over a white cover) – for:
    - the player bar,
    - every right-click menu, "…" menu, submenu and dropdown list (rounded rows on the glass),
    - every pop-over (volume, the queue button's pop-over, filters and the rest),
    - every tooltip that appears when you point at a button: a small glass capsule (player bar, rail, Queue panel, Settings info icons, album page buttons, full names of cut-off titles, filters and the rest),
    - the pills above the player bar: "Playing on … / Continue here", "Paused on … / Continue", "Saved by … / Continue", "Continued on … / Pause here", the × button, "Added to queue", the messages about songs that can't play, and "Can't reach your server".
  - **Queue/Lyrics panel** on the right is a big piece of thick glass. The Lyrics/Queue switch inside it is a soft segmented control. It slides in and out from the right in one motion, without fading over the page, while the page narrows beside it; the album grids (Albums and a genre's albums) make room for it (smaller cards, nothing hidden behind the panel) and use the full width again when it closes.
  - **Settings window** is a big piece of glass with bending edges and the rainbow rim; the page list, section cards, rows, switches and buttons on it keep their frosted look.
  - **Pages.** Home opens with the featured album as a full-width hero under the top pieces, with small clear-glass arrows (its loading placeholder has the same shape). Album, playlist, artist, genre and Now Playing pages show a big cover and title; the **Play/Pause button is the only coloured button**, in the cover's colour (darkened so its white text stays readable), and shuffle, add, radio, search, like and "…" are plain round buttons. Content cards (track tables, Statistics and Now Playing cards, sort/search/shuffle buttons, info chips) are plain, slightly lighter fills, not glass. The Search field is a glass capsule pinned under the top row while results scroll under it. The login screen shows a glass card over the window background.
  - **Fullscreen player** slides in and out smoothly: the cover is ready before the slide starts, and the page behind is drawn before it closes.
  - **Smooth theme switch.** Switching between Glass and Liquid Glass cross-fades the whole window in about a third of a second, in both directions, instead of jumping. The song keeps playing and Settings stays open where you were.
  - **Without graphics acceleration, or with Reduce effects on**, Liquid Glass shows plain frosted glass instead of bending, and Settings → Appearance says why. You can override the check by starting Rimelight with `RIMELIGHT_GPU=on` or `RIMELIGHT_GPU=off`.
  - Liquid Glass is dark only for now. It asks more of the graphics card than Glass: on computers where it feels slow, Glass is the lighter choice.
  - Not yet in the Liquid Glass style (they keep Glass's frosted look for now): the command menu (Ctrl+K and Add to playlist), the update window, Create/edit playlist, Song info, Keyboard shortcuts, Add radio, the cover lightbox, the "Are you sure?" windows, the pop-ups at the top of the window, and the mini player.
- **Theme picker** at the top of Settings → Appearance, with a small preview of Glass and Liquid Glass. Until now there was no way to change the theme in the app. Its texts are in English in every language for now.
- For testing speed on your own computer: start Rimelight with `RIMELIGHT_FPS=1` to show a small frame-rate readout in the bottom-left corner.

### Removed
- **The 23 older colour themes** (Dracula, One Dark, Light and the rest, inherited from the app Rimelight started from). They couldn't be picked anywhere in the app, only brought back through a settings backup. Rimelight now has two themes, Glass and Liquid Glass. If you were using one of the old ones, Rimelight switches to Glass; a backup that names one restores everything else and skips the theme.

### Fixed
- **Confirmation windows close with Escape and when you go to another page.** Deleting a playlist, logging out, removing a radio and removing a song from a playlist asked "Are you sure?" in a window that ignored Escape and stayed on screen after the app moved to another page.

## [0.6.9] - 2026-12-13

### Changed
- **Pop-ups at the top of the window are frosted pills**, like the "Continue here" pill at the bottom, but shorter. Messages such as "Library rescanned" are plain frosted glass; errors such as "Failed to install the update" have a light red tint.
- **The update window ("New Version Available!") looks like Settings**: the same frosted glass, and the app behind it is no longer darkened so much. When it opens over Settings, the app behind darkens only a little more.
- **Tooltips and pop-overs are see-through frosted glass** instead of dark solid boxes, so the page and the cover's colour show through: the hints that appear when you point at a button, the volume slider next to the volume button, the quality details in the player bar, the filter and settings pop-overs, and the rest. They look the same in every theme. The Glass theme's right-click and "…" menus keep their light cover-coloured tint.
- One Dark theme: menus are see-through frosted glass too, instead of solid boxes.

### Fixed
- With Reduce effects on (or the system's "reduce motion" setting), pop-ups at the top closed the moment they appeared. They now stay for their usual time.

## [0.6.8] - 2026-12-12

### Added
- **Website** button in Settings → About, next to View on GitHub. It opens the Rimelight website in your browser.
- Switching between Lyrics and Queue in the right-hand panel, and between pages in Settings, now fades the new one in, like changing pages in the app.

### Fixed
- **Lyrics added to a song later now show up.** A song that had no lyrics the first time you played it kept saying "No lyrics found" (or kept its old lyrics) until you cleared the caches. Now Rimelight shows the lyrics it has right away and checks the server in the background: lyrics added or corrected on the server replace them on their own. If the server can't be reached, the lyrics you have stay. Every song's lyrics are read again once after the update.
- **Dragging a song in the queue past the top or bottom** no longer makes the rest of the queue disappear or the list jump, and the song you drag no longer vanishes. It stops at the first or last place, and in a long queue the list scrolls under it.
- The icon in Settings → About now looks exactly like the app's icon, in every theme.
- **Right-hand panel stutters less.** While the Lyrics or Queue panel opens or closes, the carousels on Home no longer re-measure every card on every frame (also when the big carousel at the top has moved on from its first song), and the cards on the Albums, Artists and genre pages no longer redraw on every frame. The panel also keeps showing its lyrics or queue while it slides away, instead of going empty first.

## [0.6.7] - 2026-12-08

### Added
- Back up your settings to a file and restore them, on this computer or another one. A backup from Rimelight on your phone restores the settings both apps share (streaming quality, background, similar music, Continue, scrobbling, live covers). Passwords are never saved.
- Settings → About, in the same frosted glass as the rest of Settings: version, your server, the licence, a link to GitHub, and Copy debug info for bug reports, like on the phone.

### Changed
- About in the user menu now opens Settings → About.

## [0.6.6] - 2026-12-07

### Changed
- **Glass theme: menus are frosted glass too.** Right-click menus, "…" menus, their submenus, the menu bar and dropdown lists now let the page and the cover's colour show through, instead of a solid dark blue. Over very bright covers the text is harder to read. With Reduce effects on, they stay solid.

## [0.6.5] - 2026-12-07

### Added
- **Start radio** button at the top of album and artist pages, next to Shuffle. It is greyed out while the server can't be reached.
- **ALAC in Music on this computer** plays with the built-in engine: Rimelight converts it to FLAC once (lossless) and keeps it in a cache (up to 1 GB). Needs mpv on Linux (`sudo dnf install mpv`); without it, Rimelight says so. The bit-perfect engine plays ALAC as before.

### Changed
- Menus are frosted glass now: right-click menus, "…" menus, their submenus, the menu bar and dropdown lists show the page blurred behind them instead of a solid colour, in every theme where their text stays easy to read that way. The Glass and One Dark themes keep their menus as they were. With Reduce effects on, menus stay solid.
- ALAC files show as ALAC, count as lossless and show Hi-Res where it applies, in the player bar and in Stats.

### Fixed
- **AAC .m4a files were re-encoded to Opus** with the built-in engine. They now play as they are; only ALAC is converted, and the player bar says so. Rimelight tells ALAC from AAC by its bitrate; if an .m4a still can't play as it is, it is converted and plays on the second try.
- With the built-in engine, a song that only loaded on the second try stayed paused. It plays now.

## [0.6.4] - 2026-12-02

### Added
- **Gapless playback**: albums play without a pause between songs (Settings → Player & Audio → Queue, on by default). With the bit-perfect engine, songs at the same sample rate follow each other seamlessly; when the rate changes, the device needs a moment to switch.
- With the built-in engine, the next song is loaded ahead of time, so the pause between songs is down to about 10 ms.
- Rimelight keeps your computer from going to sleep while music plays; the screen can still turn off (Settings → Desktop Application, on by default).

### Changed
- Live covers on the album page and player bar now pause while the fullscreen player covers them, and play on in step when it closes.

### Fixed
- The sleep timer's "end of song" now stops right at the end of the song; the next song no longer plays for a moment before it stops.

## [0.6.3] - 2026-11-27

### Changed
- Updated the app engine (Electron 45) for current security fixes. The app now runs its pages in a sandbox.
- The Linux package is about 40 MB smaller.
- Add folder (Music on this computer) opens in your Music folder.

### Added
- Live covers now play in the fullscreen player too, with their own switch (Settings → Privacy & Security → "Big Player" under animated covers).

### Fixed
- Live album covers now show on the album page for albums with more than one album artist.
- Live covers on the album page and player bar now move in step.

### Removed
- Removed the "Queue and Lyrics" switch under animated covers; it had no effect.

## [0.6.2] - 2026-11-26

### Changed
- **ClearPlay is now Rimelight.** Same app, new name: ClearPlay was already the name of another company's media software. Nothing to do on your side: ClearPlay 0.6.1 offers this version as a normal update, and your servers, settings, queue and music on this computer carry over on the first start. On Windows it updates the installed app in place; on Linux the `.deb` and `.rpm` replace the `clearplay` package. Downloads and updates now come from https://github.com/Rimelight-app/Rimelight.
- **Continue on other devices works with the ClearPlay apps too.** Rimelight now shows up on your server as "Rimelight" (in Navidrome's list of players, too) and still recognises the ClearPlay apps, so Continue works with a ClearPlay phone that isn't updated yet: the pill says "ClearPlay Android". The other way round, ClearPlay for Android 1.6.0 still offers Rimelight's queue, from the song and position Rimelight saved instead of the live second, and it doesn't notice when Rimelight takes over ("Continued on…"). Rimelight for Android 1.6.1, coming next, fixes both. The shared handoff rules are now version 4.

## [0.6.1] - 2026-11-26

### Security
- Fixed a security issue: text in music file tags could run code inside ClearPlay. Updating is recommended.

### Added
- **Start radio**: right-click a song (or use the "…" menu of an album or an artist, or Ctrl+K for the song that is playing) and choose Start radio. The queue is replaced with that song and similar music from your server, "Keep playing similar music" is switched on, and it starts playing. If the server finds nothing similar, your queue stays as it was. Not offered for songs from "Music on this computer". Similar music comes from Navidrome's Last.fm (or other) data; without it, Navidrome picks songs by genre.
- **Song progress on the taskbar button (Windows)**: the ClearPlay button fills up as the song plays: green while playing, yellow when paused, red when a song couldn't be played, and empty when nothing plays. Settings → Desktop Application → "Show song progress on the taskbar button" (on by default).

### Fixed
- **Big playlists and albums froze the app**: opening a playlist with thousands of songs could freeze ClearPlay for a minute or more and use gigabytes of memory, and a 500-song album took seconds to open. ClearPlay drew every row once before it switched to drawing only the rows on screen; now it draws only those from the start. Coming back to a playlist also no longer swaps it for the loading placeholder while it refreshes.
- **The fullscreen player was slow on computers without working graphics acceleration**: a full-window blur behind the player, hidden under its own background, was redrawn on every frame. On such machines that dropped the player to around 10 frames per second. The blur is now switched off once the player has slid in; it looks exactly the same.
- **A song that couldn't load stopped the queue**: a song deleted on the server, a transcoding failure or a broken local file left the player stuck on it, playing nothing, with both audio engines. ClearPlay now tries the song once more, then shows "Couldn't play <song>" and goes on to the next one. After three songs in a row it stops and says so.
- **A dropped connection is not a broken song**: when the server can't be reached, ClearPlay pauses on the song and shows "Can't reach <server>" instead of skipping through the queue, and stops showing it once the server answers again. With HTML audio, a dropped connection could also reload the whole window; it doesn't any more.
- **Server errors looked like "404 Not Found"**: a server error, a broken answer or a timeout on an album, artist or playlist now shows "Couldn't load this page" with Retry, and a rejected login shows "The server rejected your login" with Log in again (the address and username stay filled in). Only something that really doesn't exist shows the 404 page.
- **Starting without the server showed the login screen**: if the server is off or the network is down when ClearPlay starts, it now opens normally with "Can't reach <server>. Retrying…", asks again after 5 s, 15 s, 30 s and then every minute (and as soon as the computer is back online), and loads the page once the server answers. Local songs and the saved queue keep working meanwhile. A rejected login still opens the server page.
- **The queue was deleted when it finished**: when the last song ends (repeat off), ClearPlay now stops on it, paused at the start, and keeps the queue.
- **Stats kept downloading after you left it, and could show wrong totals**: Stats reads the whole library; leaving the page now stops that. If part of the library can't be loaded, Stats says so and offers Refresh instead of showing partial numbers as if they were final. It also uses less memory while it loads.
- **Albums reloaded every page on each visit**: coming back to Albums after scrolling no longer asks the server for every page again. Albums added on the server show up within 5 minutes (or after a restart).
- **The media controls fetched the cover again on every play and pause**: the song's details and cover are now sent to the system media controls (Windows, Linux) once per song.
- **Songs without a cover had no picture in the system media controls**, and the default cover image didn't load in the app. Both show the default cover now.
- **Quitting, sleep or locking the screen could overwrite the queue you continued on your phone**: with "Continue on other devices" on, ClearPlay saved its old queue on quit, sleep and lock even when nothing had happened on the PC, so the phone then offered "Paused on ClearPlay desktop" with an old song. ClearPlay now saves then only if something changed here or it is playing, and while playing it first checks whether the phone took over. Same rules as ClearPlay for Android 1.6.0.
- **Continue that failed lost the offer**: if starting the queue failed (for example, the network dropped), the Continue pill disappeared until the server's queue changed again. It now stays, with "Couldn't continue. Try again."
- **Faster start**: the code that shows release notes is loaded only when an update is found, and with the built-in audio engine ClearPlay no longer runs `mpv --version` at every start; Settings → Audio engine checks mpv when you open it ("Checking…").

### Removed
- **Settings → Content → "Enable Image Cache"**: with it on, ClearPlay kept a copy of every cover it showed in memory and never let go of it, so memory use grew until restart. Covers are cached by the app's normal web cache anyway, so the setting is gone; nothing changes if you had it off.

## [0.6.0] - 2026-11-24

### Added
- **Continue on other devices**: pause on your phone, open ClearPlay on the PC, press Continue, and it picks up at the same song and second. It works the other way too, with ClearPlay for Android 1.6.0 (or any app that reads Navidrome's saved queue, such as Symfonium). Settings → Queue → "Continue on other devices" (off by default) is the old "Sync queue with the server", now with these rules:
  - ClearPlay saves the queue and position to Navidrome 4 s after the song changes (five quick skips make one save), 0.5 s after a pause, 4 s after you add, remove or move songs, right after you press Continue, and straight away when the app quits, the computer goes to sleep or the screen locks. It never saves while offline, never saves an empty queue, and clearing the queue here leaves the server's saved queue alone.
  - Only songs Navidrome has are saved: "Music on this computer" songs are left out, and nothing is saved while one of them is playing. At most 1 000 songs are saved, taken around the playing song (up to 100 before it, the rest after), so the playing song is always included, also past song 1 000 in Shuffle library.
  - On servers that list the OpenSubsonic `indexBasedQueue` extension (Navidrome 0.64.2 does), the queue is saved and read by position, so a song that is in the queue twice continues at the right copy. Saves are sent as a form POST.
  - Even with saving off, ClearPlay looks at the saved queue when it starts, when its window gets focus (at most every 30 s) and when the server can be reached again. If another device saved it, a pill above the player offers it:
    - ClearPlay on your phone, still playing: "Playing on ClearPlay Android · song", Continue here. Paused or gone: "Paused on ClearPlay Android · song · 5 min ago", Continue. ClearPlay starts at the song and second the phone is at in Navidrome's Now Playing, playing or paused, so it also lands on the right song when another song in the queue was deleted from the library.
    - Any other app: "Saved by Symfonium · song · 5 min ago", Continue, at the song and second it saved. Other apps' Now Playing can't be read reliably, so it isn't used.
    - The pill always names the song Continue starts. × hides it until the queue is saved again; playing something else here hides it too. Also in Ctrl+K: "Continue from ClearPlay Android".
  - While you play here, if ClearPlay on your phone continued this queue (it saved last and is playing one of its songs), a pill says "Continued on ClearPlay Android" with Pause here. The device that took over never shows it. While it shows, ClearPlay doesn't save, so the phone's queue isn't overwritten. ClearPlay never pauses by itself.
  - Continue starts at the right second with both audio engines (built-in and mpv).
  - Who's listening shows "ClearPlay desktop" and "ClearPlay Android" instead of the raw client names.
  - Known limits:
    - No remote control: one device can't pause another.
    - Shuffle library and similar-music refills don't carry over; only the saved songs do.
    - Two installs of the same app (two PCs, or two phones) send the same client name, so they can't continue from each other.
    - On Linux, locking the screen doesn't save (the system doesn't tell apps); sleep does.

### Fixed
- **Embedded lyrics of local songs lost lines and jumped**: lyrics stored in a "Music on this computer" file (FLAC/Ogg `LYRICS`, M4A `©lyr`, APE `Lyrics`, MP3 `USLT`) went through a stricter LRC reader that dropped lines such as `[00:08]` and `[0:15.00]` and kept only the first time of `[00:10.50][01:20.00]` lines, so the highlight stuck on one line, then jumped. ClearPlay now reads the tag's own text with its own LRC reader, as it already did for `.lrc` files. Lyrics from Navidrome and from `.lrc` files are unchanged.
  - `[offset:+300]` is applied (positive is earlier).
  - Word-by-word markers (`<00:20.60>`) are removed instead of shown as text, also in the fullscreen lyrics. Words aren't highlighted one by one.
  - MP3 synced lyrics (`SYLT`) are used as timed lyrics only when their times are in milliseconds; syllables are joined into lines. Otherwise they show as plain lyrics.
  - Lyrics saved in the lyrics cache are read again once.
- **"Music on this computer": Save queue and Save as playlist saved nothing**: the built-in local server ignored the body of form posts, so Save stored an empty queue (and still said "Queue saved") and Save as playlist made an empty playlist without its name. Both now work.

## [0.5.2] - 2026-11-24

### Fixed
- **Pausing didn't show in Navidrome's Now Playing**: Navidrome kept showing ClearPlay as playing after a pause, until it timed out. ClearPlay only sent "now playing" (`scrobble?submission=false`) once per song, and that call has no paused state. On servers that list the OpenSubsonic `playbackReport` extension (Navidrome 0.64.2 does), ClearPlay now reports what the player is doing with `reportPlayback`: starting when a song loads, playing once audio is really moving, paused on every pause (player bar, space bar, media keys, Windows media controls, MPRIS, or when the audio engine pauses on its own), and stopped when a song ends, the queue is cleared or the app quits. While playing it sends the position every 30 seconds and after every seek. Works with both audio engines.
  - Play counts work exactly as before: a play is counted by `scrobble?submission=true`, and every report is sent with `ignoreScrobble=true`, so a song is never counted twice.
  - Servers without the extension (and "Music on this computer") keep the old "now playing" call. The app asks the server which extensions it has at login and again at every start, so a server updated since you logged in is picked up.
  - These reports are live only: when the server can't be reached they are dropped, not queued. Listens are still queued and retried as before.
  - "Scrobble plays" off still sends nothing.

### Changed
- **Settings: frosted look**, like the Android app: each group of settings is a frosted card with its name above it in small capitals, one setting per row with a thin line between rows, on a translucent sheet that lets the cover's colour show through. The page name is shown large at the top. No setting was added, removed, renamed or moved, and every control works as before.
- Small grey hints in Settings (output details, server addresses, scrobble activity, ReplayGain and equalizer notes) are a little brighter, so they stay readable over a light cover.

## [0.5.1] - 2026-11-23

### Changed
- **Player bar: output info moved next to the artist** ("Don Toliver · Not bit-perfect: system mixer"). The song's format, bit depth and rate stay on the line below with the stars, as before, and no longer get squeezed to "1…" by the status. When the artist line is short the output info gets shorter, never the artist name: the long status becomes a short word ("Mixed", "Bit-perfect", "Re-encoded", "Converted"), then an icon, then it hides. Hover it (or the artist line when it's hidden) for the full status and the output device, in a frosted tooltip. The room is worked out from the line's real width, so it follows window size and display scaling. The "Show output info" setting still switches it on and off right away.
- **Player bar: stars sit closer to the song's quality**, and a value that doesn't fit drops out whole (usually the bitrate) instead of being cut ("1411 k…").
- **Now Playing (fullscreen): stars moved to the right**, under the heart, ending at the cover's right edge. Artist and album get the room they took, so "Travis Scott · ASTROWORLD" fits on a 14" laptop.

### Licence
- **Source code of the bundled mpv (Windows)**: every release now carries `ClearPlay-vX.Y.Z-mpv-source.tar.gz` with the exact source of the mpv build in the installer: mpv v0.41.0, FFmpeg at the commit the build used, and the LGPL libraries FriBidi, libiconv and libplacebo. The build checks the shipped DLLs against these sources. `licenses/mpv/README.md` and `NOTICE.md` say where to find it. This also covers 0.5.0, which shipped the same mpv build.

## [0.5.0] - 2026-11-22

### Added
- **Bit-perfect playback (optional mpv engine)**: Settings → Player & Audio → Audio engine → "mpv (bit-perfect)" (takes effect after a restart; "Built-in" stays the default and works as before). Each song is streamed as the original file and sent to the chosen output unchanged, at its own sample rate and bit depth. ClearPlay takes the device for itself while it plays: on Linux the ALSA device directly, past PipeWire (if PipeWire is only holding an idle device, ClearPlay asks it to let go); on Windows WASAPI exclusive mode. ClearPlay talks to mpv through mpv's own IPC with its own code. Linux uses the mpv you install (`sudo dnf install mpv`; Settings says so if it's missing); the Windows installer includes mpv 0.41.0 (licence in `licenses/mpv/`).
  - Works with any output: ClearPlay reads which sample rates and bit depths the device supports (Linux: from the kernel; Windows: by opening it briefly with silence) and remembers them per device. Rates the device doesn't take are converted to the closest one it does, staying in the same family (88.2/176.4 kHz → a 44.1 kHz multiple, 96/192 kHz → a 48 kHz multiple), and the app says so. Rates can be switched off per device for outputs that claim more than they play.
  - If the device is busy or refuses exclusive mode, playback continues through the system mixer and says "Not bit-perfect: device busy" (or "exclusive mode refused").
  - Volume: with a hardware volume control the slider moves the device's own volume; without one, choose fixed volume (bit-perfect, set the loudness on the device or amp) or the app's volume (marked not bit-perfect). A device used bit-perfect for the first time starts quiet (about −40 dB); after that it keeps its own level.
  - Bluetooth plays but is always marked "Bluetooth · re-encoded".
  - The equalizer, visualizer, mono, ReplayGain and playback speed are off with this engine, and Settings says why.
  - Queue, progress bar, player bar, fullscreen, Now Playing, MPRIS (Linux), Windows media controls, scrobbling and repeat-one counting, sleep timer, queue sync, AutoDJ, radio and podcasts all work with it. ALAC `.m4a` files play with this engine.
  - After a minute of pause the device is given back to other apps; playback picks up where it stopped.
- **Output (DAC) info** under the engine setting, like the Android app's USB DAC details: device, supported rates and depths, hardware volume, exclusive or shared, and the song's path ("Bit-perfect · 96 kHz · 24-bit", "Converted to 48 kHz for this device", "Not bit-perfect: device busy", "Bluetooth · re-encoded"), with a Copy button. A drop-down chooses where it shows: "Only in Settings" or "In Settings and the player bar" (next to the song's format and rate, in the same quiet style).
- **Confirmation pill for Play next / Add to queue**: a small glass pill above the player bar ("Playing next", "Added to queue", "7 songs play next", "16 songs added to queue") from song menus (also the Search right-click menu), album, playlist and artist menus, selected songs, the album/playlist add-to-queue buttons and podcast episodes. It replaces the old "Added to queue" toast.

### Notes
- Not done in this version: gapless playback with the mpv engine (there is a short gap between songs while the next one opens).

## [0.4.4] - 2026-11-22

### Added
- **Rescan library** (Settings → Servers → Library): asks the server to scan for new and changed songs, waits until the scan ends, then refreshes every list and loads the lyrics again for the playing song and for new songs. A message says how many songs were added. On Navidrome this needs an admin account (the app says so if the server refuses). Works for "This computer" too.
- **Song menu in search results**: right-click a song on the Search page for the usual song menu (Play next, Add to queue, add to playlist, rating, info and the rest).

### Fixed
- **Album header flashed a white rectangle** while it loaded. The loading placeholder used a light colour from the theme; it is now transparent and only appears if loading takes longer than a moment. The header's text shows at once, the small cover (usually already cached from the album cards) shows straight away, and the sharp cover fades in over it. Applies to album, artist, playlist and genre pages.
- **Equalizer and Now Playing visualizer did nothing** (seen on Fedora): one failed song load (or a play request interrupted by skipping quickly) switched the app to a fallback without the audio engine, and that was saved for good, so the EQ, mono, ReplayGain and the visualizer stayed off on that computer. The fallback is now used only when the server really refuses cross-origin requests, lasts only until the app is restarted, and an interrupted play request no longer counts as an error. Computers already stuck in the fallback recover on the first start of this version.
- **Queue side panel**: with three or more artists, names wrapped onto two lines and ran into each other and into the song length. Artists now sit on one line, separated by commas, and end with "…" when they don't fit (the full list shows on hover). Same fix in the fullscreen queue.

## [0.4.3] - 2026-11-19

### Added
- **Music on this computer**: no server needed. Choose "Use music on this computer" on the login page (or Settings → Servers → Music on this computer), add folders, and the whole app works with them: albums, artists, songs, genres, search, cover art, synced lyrics from `.lrc` files or tags, likes, ratings, play counts, playlists and queue sync. It appears as "This computer" in the server list, so you can switch between it and Navidrome. Folders are rescanned at start (only new or changed files are read), or with Rescan. ALAC `.m4a` files don't play, and the bitrate cap doesn't apply here.
- **Drag and drop in the queue**: drag a song in the queue panel (or the fullscreen queue) to a new place; the list scrolls at the edges and Escape cancels.
- **Visualizer** on the Now Playing page: Settings → Appearance → Visualizer on Now Playing (off by default). White spectrum bars with a quiet peak dot, drawn only while the page is open and music plays.

### Changed
- The fullscreen player's moving backdrop is drawn on a small canvas instead of five window-sized layers, which cuts GPU work while it is open. In the test rig it went from about 10–13 to 16–19 frames per second.
- Settings: the "Language and region" tab is now just "Language".

### Removed
- The Symfonium style and icon pack (and their release files).

### Fixed
- **Play next** did nothing for a song that was already in the queue (e.g. a later song on the same album). It now moves the song right after the current one; Add to queue moves it to the end. Adding songs no longer starts playback when you were paused.
- **Back/forward** buttons in the header were disabled while the lyrics or queue panel was open. The mouse back/forward buttons now work on Windows and Linux too (not only macOS); Back closes the fullscreen player first.
- **Output device** wasn't remembered after restarting the app (seen on Windows): Chromium gives devices new ids each launch, so the device is now also found by its name. A device plugged in later is picked up without a restart.
- Lyrics from LRCLIB were never tried when the server had no lyrics for a song.

### Notes
- The fullscreen slowdown after about 15 minutes couldn't be reproduced in the test rig (a 7-minute run showed no growth in memory, page elements or listeners). The most likely cause is sustained GPU load, which the canvas backdrop above reduces. If it still happens, "Reduce visual effects" (Settings → Appearance) lowers the load further.

## [0.4.2] - 2026-11-19

### Added
- ClearPlay Glass **full application style** for Symfonium (`themes/symfonium/ClearPlay-Glass-Style.json`), based on TIDAL For Symfonium by Myke: translucent glass colours, rounder player and covers, ClearPlay logo.
- Symfonium style now uses the Apple Music for Symfonium arrangement (by RoyalGuard): Home, Playlists, Library and Search tabs, large home rows, Apple-style album/artist/playlist pages; graphite pages instead of pure black; the ClearPlay logo as the home title.
- **ClearPlay icon pack for Symfonium 16** (`symfonium-iconpack/`): the desktop app's Lucide icons for 375 Symfonium icons, built by GitHub Actions and published on the rolling `symfonium` release with the style files.
- **Star ratings** (1–5, saved to Navidrome): quiet white stars in the player bar, the fullscreen player, and the song menus (right-click or ⋯). Click the same star again to clear it; with several songs selected, the menu rates them all. In small windows the stars leave the player bar and the fullscreen player to make room (the menus always have them).
- **Shuffle library**: plays the whole library in random order (Library → Songs, or `Ctrl+K` → Shuffle library) and keeps adding random songs when it reaches the end.
- **Clear queue keeps the playing song**: clearing the queue (new button in the queue panel, or the player-bar queue menu) removes everything except the current song, which keeps playing. Clearing again stops it.

### Changed
- The play/pause button morphs between its two icons (a quick 180 ms shape change) in the player bar, the fullscreen player and the mini player.
- Smoother, quicker motion: pages fade in when you navigate, player-bar buttons respond when pressed, hearts and stars pop when filled, tooltips appear sooner, and a few slow fades are shorter. The system "reduce motion" setting is now respected everywhere.
- The fullscreen player keeps its content while it slides away, instead of closing as an empty gradient.
- Update notes in the app's update dialog now come from this changelog.

### Fixed
- Hovering the volume or progress bar in the fullscreen player showed an empty white bubble; the value now shows in a small dark pill, and the progress bubble follows the cursor from the first hover.
- The frosted album bar appeared empty while scrolling part-way down an album or playlist.
- Liking or rating the playing song could restart it when the media cache is off.
- The player bar re-rendered on every progress tick.
- Turning shuffle off after playing a single song could leave the queue pointing at a missing song.
- Mini player (web): the play button icon and the hover overlay were invisible on the glass theme.

## [0.4.1] - 2026-11-19

### Added
- **Servers** settings: save several addresses (e.g. home network and Tailscale), see each one's latency, switch with one click, and optionally connect to the fastest one at start.
- **Sound** settings: output device selection, 10-band equalizer with presets and preamp, mono, playback speed, and a readout of the rate ClearPlay mixes at.
- **Sleep timer** in the player bar (15–90 minutes or end of the current song).
- **Queue**: sync the play queue with Navidrome (save/load from the queue panel, or automatically), so other apps such as Symfonium can continue it; save the queue as a playlist; keep playing similar music when the queue runs out.
- New README with screenshots and a feature overview.

### Changed
- Much lower GPU use in the fullscreen player: no live blur filters or blend modes on the moving background, lyrics animate only with transform/opacity and check the time 10 times a second instead of every frame, and the app behind the fullscreen view stops drawing while it is open.
- Audio now runs through the browser's built-in audio engine (needed for output-device selection).

## [0.4.0] - 2026-11-18

### Added
- New ClearPlay logo for the app icon, installers, tray and header.
- **Fedora / RHEL package** (`.rpm`) alongside the AppImage and `.deb`.
- **Now playing page** now shows the current track in detail: cover, title, artists, album, year, when it was added, genre, format, bit depth, sample rate, bitrate, length and BPM, play count, like and lyrics buttons; the rest of the album with the current track marked; about the artist (photo, biography, similar artists, switch between featured artists); the artist's discography; and who is listening on the server.
- **ClearPlay Glass theme for Symfonium** (Android) in `themes/symfonium/`, also attached to each release.
- Fullscreen player: a slow, subtle moving blur made from the cover behind the player.

### Changed
- Synced lyrics: the current line is full size and bright while the others shrink and fade with distance; the list now glides between lines with a single smooth animation instead of scrolling. Lyrics are larger overall. You can scroll to look around; it eases back to the current line after a moment.

## [0.3.0] - 2026-11-18

### Added
- Frosted side panel with synced lyrics or the queue, available on every page (lyrics and queue buttons in the player bar); the page makes room for it.
- Search page (rail → Search): searches as you type and shows up to 60 songs, 18 albums and 12 artists, with Play all. `Ctrl+K` quick search shows more songs and reacts faster.
- Settings → Player & Audio:
  - **Streaming quality**: maximum bitrate (Original, 320–96 kbps) and the format to convert to (Opus, MP3, AAC). Only songs above the cap are converted; the player bar shows the conversion.
  - **Scrobbling**: turn reporting on or off, see recent activity (now playing / listen, sent / queued) and listens waiting to be sent, and send them now.
- Settings → Appearance: page to open on start, cover background strength (Vivid, Normal, Dim, Off), fullscreen lyrics size, show/hide audio quality in the player bar.

### Changed
- Fullscreen player: larger cover (up to 540 px on tall screens), larger title, progress and controls.
- Listens that fail to reach the server (offline, VPN drop, server restart) are kept and retried every minute and when the network returns, with their original time. Repeat-one loops now count as new listens.

### Removed
- Visualiser.

### Fixed
- The current song in the fullscreen queue was a white block that hid its title.
- Switches that are on were hard to see.

## [0.2.0] - 2026-11-18

### Added
- Audio quality in the player bar: format, bit depth, sample rate and bitrate, with a Hi-Res badge for lossless files above 16-bit/48 kHz.
- Click the cover in the player bar to open the fullscreen player.
- Visualiser in the fullscreen player: mirrored, rounded frequency bars coloured from the album art (toggle at the top; off with *Reduce visual effects*).
- **Now playing** page: who is listening on your server right now (user, player, quality), refreshed every 15 s.
- **Statistics** page: hours listened, total plays, share of the library explored, library size, top artists and genres by listening time, most played songs and albums, listening by decade, formats.

### Changed
- Album, playlist and artist pages: the bar that appears when scrolling is now a floating frosted bar instead of a solid colour block.
- Performance: the window background is pre-blurred once on a tiny canvas instead of blurring a window-sized image live; panels no longer use live backdrop blur while scrolling; synced lyrics update on one steady timer instead of re-scheduling on every render.

### Fixed
- The app could reopen in the fullscreen player on start.
- A resumed track was not announced to the server as "now playing".

## [0.1.0] - 2026-11-18

### Added
- Glass theme: colour tokens with per-token transparency, soft-white text levels, 10 px radius.
- Window-wide backdrop from the current cover (blurred, darkened, crossfades on track change).
- Narrow icon rail (Home, Search, Library, Settings) and library tabs in the header.
- Floating, rounded glass player bar.
- Inter variable font (with Cyrillic); original ClearPlay logo mark.
- NOTICE.md with upstream and font attribution.
- Page headers for albums, playlists and artists: large rounded cover, title, artist, frosted info chips, soft-white "Play all" pill and frosted round buttons (shuffle, add to queue, search in album/playlist, like, more).
- Track lists inside frosted panels with rounded rows; frosted "Featured" card on Home; rounded album cards with a hover play button.
- Fullscreen now-playing view: large cover, title, progress, controls and volume over a slowly drifting gradient made from the cover's colours; synced lyrics (current line highlighted) or the queue on the right.
- "Reduce visual effects" setting (turns off live blur and motion).
- Original app icon, tray icons, favicons and placeholder covers.
- Softer corner radii throughout (rounded panels, pills, chips and covers); soft scrollbars.

### Changed
- Forked from Aonsoku 0.15.0 (MIT) and renamed to ClearPlay (`com.tonihk00.clearplay`).
- Builds now target Linux x64 (AppImage, deb) and Windows x64 (NSIS installer).
- Auto-update source points at `tonihk00/ClearPlay` GitHub releases.

### Changed (playback)
- Synced lyrics from your server are used by default; looking up missing lyrics on LRCLIB is now opt-in (Settings → Privacy).
- The app no longer reopens in the fullscreen player on start.

### Removed
- Theme picker (ClearPlay uses one glass theme), colourful command icons, Google Fonts requests.
- Discord Rich Presence (and its git-hosted dependency), the old wide sidebar, the song title in the header, Poppins font.
- Docker, Vercel, nginx, Flatpak, macOS and arm64 packaging, upstream funding and docker-publish workflow, upstream screenshots.
