# What Rimelight desktop can do

The checklist: every line has to work after every change. Started for the
rebuild of 0.8.0 from the code of 0.7.5, without podcasts and internet radio
(removed in 0.8.0). "Checked by" names the script that notices when it breaks;
**hand** means nothing does and a person has to look.

Run them all: `node tools/dev-rig/suite.mjs --rig small`, then `--rig big`.

## Pages

| Feature | Checked by |
|---|---|
| Pages, search and Statistics come from the library on this computer, without a request | `e2e-library`, `library-server` (the same as the server, list by list) |
| Home: featured albums, rows, place kept | `e2e-home-carousels`, pictures |
| Home's big carousel (0.8.2): the timer's turn moves like the arrows', a hand, an arrow or a key in the middle of it, the panel, the fullscreen player, reduced motion, its two settings; the work at rest | `e2e-home-turn`, `perf/targets` (home-rest) |
| Albums: grid, filters, sorting, place kept | `e2e-grid-anchor`, `e2e-grid-sync`, `e2e-loading`, pictures |
| Artists: table and grid, pages | `e2e-loading`, pictures |
| Songs: table, sorting, search | `e2e-loading`, `e2e-sticky-title` (pinned titles, Liquid Glass), `perf/tables`, pictures |
| Playlists, playlist page | `e2e-features`, `perf/tables`, pictures |
| Favorites | pictures |
| Genres, genre page | pictures |
| Album page: discs, title fade, comment, other albums | `e2e-sticky-title`, `perf/tables`, pictures |
| Artist page: top songs, albums, biography, similar artists | `e2e-radio-button`, pictures |
| Search: results while typing, none, failed | `e2e-loading`, `e2e`, `library-server` (finds what the server finds) |
| Now playing | `e2e`, pictures |
| Statistics | `stats-unit`, `perf/requests`, pictures |
| Sign-in, sign-out | `e2e-local`, `e2e-address-fields`, `e2e-account-scope` |
| Sign-ins in the system's safe storage (0.8.0): the move from 0.7.5, no keyring, a locked one, switching, signing out | `e2e-safe-storage`, `sign-ins-unit`, `e2e-old-profiles` with `KEYRING=1` (real 0.7.5 profiles, and back to 0.7.5; job `speed`); Windows (DPAPI): `windows/check.mjs` on GitHub |
| No answer: every page says so, Retry, back by itself | `e2e-no-answer` |
| Error pages | `playback-errors-unit`, `perf/break`, pictures |

## Playing

| Feature | Checked by |
|---|---|
| Built-in engine: play, pause, next, previous, seek | `e2e`, `e2e-seek` |
| mpv engine, bit-perfect, device choice, fixed volume, fallback, restarts | `e2e-queue-engine`, `e2e-mpv`, `e2e-engine`, `bitperfect-unit` |
| Bit-perfect on a real device | **hand** (EW200) |
| Gapless, both engines | `e2e-gapless`, `gapless-unit` |
| Equaliser, presets, preamp, mono, speed | `e2e-features` (settings and speed), `e2e-sound` (what comes out, in dB, the same as in 0.7.5) |
| ReplayGain | `e2e-mpv`; built-in engine: `e2e-sound` |
| Output device, found again by name | `e2e` |
| Visualiser | `e2e` |
| Sleep timer | `e2e-features`, `e2e-mpv` |
| Shuffle, repeat | `e2e`, `queue-rules-unit`, `e2e-queue-engine` |
| Auto DJ ("Keep playing similar music") | `e2e-gapless`, `gapless-unit`, `e2e-queue-engine` (a slow answer) |
| Start radio (similar songs) | `radio-unit`, `perf/radio`, `e2e-radio-button` |
| Shuffle the library | `e2e` |
| ALAC and M4A | `e2e-m4a`, `e2e-local-alac`, `m4a-unit` |
| Streaming quality, bitrate cap | `e2e-features`, `m4a-unit` |
| Songs that can't play: message, next song | `perf/break`, `playback-errors-unit` |
| The connection breaks in the middle of a song, goes silent, or never answers: on from there, a message, one more try, both engines (0.8.1) | `e2e-broken-stream`, `ended-early-unit` |
| Nothing goes to an address outside without being asked: no spell check, so no dictionary from Google (0.8.1) | `e2e-no-outside` |
| Numbers and times: 50 543, 30:00:00, 1 min 40 s, < 1% (0.8.1) | `numbers-unit` |
| The mini player comes as fast every time, dark from its first moment; quick clicks on its line all count (0.8.1) | `e2e-mini-open`, `e2e-mini` |

## Queue

| Feature | Checked by |
|---|---|
| Drag to reorder, scroll at the edges, cancel | `e2e-queue-drag`, `e2e-queue-cancel`, `e2e-queue-autoscroll` |
| Follows the song only while somebody looks at it; else it stays and offers "Back to playing" (0.8.3) | `e2e-queue-follow` |
| Remove and undo, the same song twice | `e2e-queue-undo`, `queue-entries-unit` |
| Keyboard in the queue | `e2e-queue-undo`, `e2e-panel-focus` |
| The song menu in the queue (0.8.2): Remove from queue takes out the entry it was opened for and never touches a playlist behind it; menu key, Escape, no menu while dragging, in the fullscreen player | `e2e-song-menu` |
| Clear | `e2e` |
| Save as playlist, save to and load from the server | `e2e-features`, `e2e-handoff` |
| "Next songs" pill | `e2e` |
| Kept over a restart and a crash, with the position | `e2e-queue-engine`, `queue-rules-unit`, `e2e-player-snapshot`, `profile-compat` |
| Goes with its server | `e2e-queue-engine` |
| Song changes with 10 000 songs don't freeze the window | `perf/targets` |

## Lyrics

| Feature | Checked by |
|---|---|
| Synced and plain, from files, the server, LRCLIB; each recording its own | `e2e-lyrics-refresh`, `e2e-local-lyrics`, `lyrics-cache-unit`, `lyrics-sync-unit` |
| Follow the song | `e2e-progress-lyrics` |
| Word by word, where the lyrics have times for words; glides like whole lines | `e2e-lyrics-words`, `e2e-lyrics-light`, `e2e-lyrics-still`, `lyrics-words-unit`, `perf/lyrics-motion`, `e2e-local-lyrics` |
| Read ahead, "Follow lyrics" | `e2e-lyrics-browse` |
| Panel and fullscreen | `e2e-motion`, pictures |

## Panels and fullscreen

| Feature | Checked by |
|---|---|
| Queue and Lyrics panel: open, close, turn round, change | `e2e-panel-interrupt`, `e2e-panel-reversals`, `e2e-panel-close-reversals`, `panel-motion-unit` |
| Nothing in a closed panel can be reached | `e2e-panel-focus` |
| The travelling cover | `e2e-cover-flight`, `e2e-cover-late`, `cover-flight-unit` |
| Moving background at 30 pictures a second | `perf/fullscreen` |
| The background follows the song; bright covers are darkened | `e2e-backdrop-race`, `e2e-bright-cover` |
| Opened with the cover in the bar or Ctrl+Enter; the keyboard goes back to the cover (0.8.1) | `e2e-behind-fullscreen` |
| Queue and lyrics beside the cover | pictures |
| Live covers | `e2e-live-covers`, `artwork-artists-unit` |

## Mini player (0.8.1)

| Feature | Checked by |
|---|---|
| Every size from 200x64 to 700x700, both themes, lyrics and next songs on and off, long titles, no song: nothing cut off, squeezed or covered | `mini-layout`, pictures |
| It and Rimelight always agree: play, skip, seek, like, shuffle, repeat, volume, end of a song, empty queue, server away, sign-out | `e2e-mini` (both engines) |
| Ctrl+M, its button, Back, double-click on the cover, starting Rimelight again | `e2e-mini` |
| Its settings: at once, after a restart, in the backup | `e2e-mini`, `settings-backup-unit` |
| Fast opening and closing, no process and no folder left | `e2e-mini`, `e2e-random-walk` |
| Rules: size and place, snapping, what a message may hold, the wheel's steps | `mini-unit` |
| On top of other windows and of a fullscreen app, drag, resize, snap, all workspaces, minimize and back: GNOME 46, 50 and 51 at 100, 125, 150 and 200 %, Ubuntu's and Fedora's packages | `gnome/e2e-mini-gnome` (job `GNOME`) |
| The same on Windows, installed | `windows/mini.mjs` (called by `windows/check.mjs`) |
| Hyprland: the rule for its window, its place, minimizing Rimelight and back | `hyprland-unit`; `hyprland/e2e-mini-hypr` in a virtual machine, on GitHub at every push (`hyprland/README.md`) |
| Rimelight minimized for ten minutes: songs follow each other, both windows agree, both engines | `e2e-mini-long`, by hand before a release |
| The installed deb, AppImage (Ubuntu) and rpm (Fedora) | job `GNOME`, its last step |
| KDE, two screens, a real screen | **hand** |

## Library

| Feature | Checked by |
|---|---|
| Likes, star ratings | `e2e`; every heart follows a like from a menu, a player or the phone (0.8.2): `e2e-song-menu` |
| The song menu (0.8.2): its entries in every place, Go to album, Go to artist (several, on their own pages), Like for one and for all | `e2e-song-menu`, both themes |
| Playlists: create, edit, delete, add songs | `e2e-features` |
| "Already in this playlist" (0.8.2): none, some or all of the songs, a new playlist, no answer; the message after adding, also over the fullscreen player | `e2e-features`, `e2e-song-menu` |
| Dragging songs into another order in a playlist, and Move to top / Move to end (0.8.2): at once on the page, one after the other on the server, only over the very list that was on screen; a song that is in it twice, 9 900 songs, edges, Escape, a missing file, a change on the phone, no answer, playlists that aren't ours, sorted or searched | `e2e-playlist-order` (both Navidrome versions, both themes), `playlist-order-unit`, `list-rows-unit`, `e2e-random-walk` |
| Songs are removed from a playlist only if the server has the list that is on screen: a missing file, a change on the phone, no answer (0.8.2) | `e2e-playlist-order` (both Navidrome versions), `playlist-order-unit`, `e2e-local` |
| Table columns, selection, right-click menus | `e2e`, `e2e-features`, `perf/tables` |
| Single file downloads | `e2e-features` (the saved files, two at once, a server that is away) |
| Song info, cover in large | pictures |
| Changes from the phone and on the server reach the library on this computer, also a changed cover | `e2e-library`, `library-sync-unit`, `library-server` |
| The library without the server, after a lost connection, damaged | `e2e-library`, `library-sync-unit`, `library-thread-unit` |
| Rescan | `e2e-handoff`, `e2e-local` |
| Music on this computer | `e2e-local`, `e2e-local-lyrics`, `e2e-local-alac` |
| Command menu (Ctrl+K) | `e2e`, `e2e-command-filter`, `e2e-escape-layers` |
| Back to the same place | `e2e-grid-anchor`, `perf/tables` |

## Servers

| Feature | Checked by |
|---|---|
| Several servers and addresses, quick switching, fastest address | `e2e-features`, `e2e-address-fields` |
| Another account sees nothing of the last one | `e2e-account-scope`, `e2e-loading`, `e2e-library` |
| The same server at two addresses has one library | `e2e-library` |
| "Continue here" with Android, both ways | `e2e-handoff`, `handoff-unit`, `queue-handoff-unit` |
| "Continue here" with a real phone | **hand** |
| A song that failed while the server was away plays when it is back, from where it was; started without the server (0.8.0) | `e2e-play-again` |
| Playback reports (Now Playing on the server) | `e2e-playback-report`, `playback-report-unit` |
| Scrobbling with a waiting list, for the right account | `scrobble-unit`, `e2e-no-answer`, `e2e-features` |

## Look

| Feature | Checked by |
|---|---|
| Glass and Liquid Glass, changing between them | `e2e-theme-switch`, `e2e-frost`, `frost-unit`, `menus-unit`, pictures |
| Background Off, Dim, Normal, Vivid | pictures (`BACKDROP=`) |
| Reduce effects, reduced motion | `e2e-panel-focus`, pictures (`REDUCE=1`) |
| Liquid Glass bends what is behind it | `lens-cache-unit`, pictures |

## Desktop

| Feature | Checked by |
|---|---|
| Tray | `e2e-native-state`; look: **hand** |
| Media keys, system media controls | `e2e-mpv` (MPRIS); Windows: **hand** |
| Taskbar progress | `taskbar-unit`; Windows: **hand** |
| Keep the computer awake | `keep-awake-unit`, `e2e-gapless` |
| The window appears, also without a graphics chip on Wayland | `show-window-unit` |
| Window place and size; the very first window: 1440x900, at most 90 % of the screen, in the middle (0.8.2) | `e2e-window-restore` |
| Every colour, curve and time stands in one file; text stays readable on frosted surfaces | `design-unit`, `frost-unit`, `menus-unit` |
| Every list, panel, dialog and long menu scrolls in the compositor; "Add to playlist" in the right-click menu shows | `e2e-scroll-layers` |
| Lists (0.8.0): rows and cards are reused while scrolling, what they show is right after every kind of scroll, the keyboard's order, a table's selecting (Shift and a click in an ordered or searched table, 0.8.2), ordering, search, pages, discs, menus, tooltips and hearts, the scrollbar | `e2e-lists`, `list-rows-unit` |
| The page isn't styled again when the fullscreen player, Settings or a menu opens, or at a new song; a click beside an open menu only closes it (0.8.0) | `e2e-work` |
| Escape with a tooltip open: the tooltip goes and the key is for what is under it; the tooltip shows again afterwards, also in a list after another theme was chosen (0.8.0) | `e2e-escape` |
| The page behind the fullscreen player (0.8.0): it changes there (the mouse's Back, Ctrl+K) without ending the window, the keyboard stays with the player; Tab goes round to every button in it, and Escape closes it also with a tooltip open | `e2e-behind-fullscreen` |
| The app used at random for a long time (0.8.0): no error, nothing left over, still works afterwards | `e2e-random-walk` (`SEED`, `STEPS`, `ENGINE`) |
| The page beside the right-hand panel (0.8.0): on every page covers, texts, columns, frames and carousels go exactly with the panel, laid out once; turning round, fast clicks, Queue to Lyrics, reduced motion, a window that changes; the window idle meanwhile | `e2e-panel-glide`, `e2e-panel-idle`, `e2e-grid-anchor`, `e2e-grid-sync`, `e2e-home-carousels` |
| Covers (0.8.0): five sizes, cards out of view and lists that rush past load none, a page opened again has its covers at once | `e2e-covers` |
| Closing the app, also while music plays: no error, the program ends; Quit in the tray's menu saves the queue, too | `e2e-quit` |
| The page's process ends: the window loads again with the queue and the place (0.8.0) | `e2e-lost-page` |
| Own title bar | pictures |
| Updates | `e2e-frost` (the window); a real one, 0.7.5 → this version through the app's own window: `windows/check.mjs` on GitHub (Windows), by hand before a release (Linux, AppImage) |
| The bar without a song and with one, cards of the pages: names, buttons, links | `e2e-bar-and-cards` |
| The update from a released version: file, settings, queue, place, sign-in | Windows: `windows/check.mjs`; Linux: `linux-update`; both on GitHub, from 0.8.1 and 0.8.2, too (0.8.3) |
| The minimize button on Hyprland (0.8.1) | `hyprland-unit`; `hyprland/e2e-mini-hypr` |
| Keyboard shortcuts | `e2e`, `e2e-features`, `e2e-mini` (Ctrl+M), `e2e-behind-fullscreen` (Ctrl+Enter); one list for the code and the window (0.8.2): `shortcuts-unit` |

## Other

| Feature | Checked by |
|---|---|
| Settings opens: its page a moment after the window, a drop-down's options when somebody comes to it; mouse and keyboard as ever | `e2e-settings-open` |
| Settings backup, shared with Android | `settings-backup-unit`, `e2e-settings-backup` |
| Cache clean-up: lyrics and artwork addresses go, everything else stays | `e2e-lyrics-refresh` |
| Privacy switches | `e2e-address-fields`, `e2e-live-covers` |
| Performance info, overlay, trace | `e2e-perf-info`, `e2e-perf-display`, `frame-stats-unit`, `trace-scrub-unit` |
| Rediscover on Home (0.8.2): albums with a heart, 4 or 5 stars or two listens, not played for 180 days (90 if that gives fewer than 4), the same all day, no request, no row without them | `library-server`, `e2e-library` (group `rediscover`) |
| Version history (0.8.2): every version of the changelog, the installed one marked, the links, no request | `version-history-unit`, `e2e-about` |
| About with debug info | `e2e-about`, `about-unit` |
| Every control has a name for screen readers: pages, panels, fullscreen, menus, pop-overs, dialogs, Settings with everything a switch opens, sign-in; one main area per page | `e2e-names` |
| A file of the profile that lost its content (a power cut) doesn't keep the app from starting (0.8.0) | `e2e-damaged-files` |
| A profile of the last release still works | `profile-compat`, `e2e-packaged` |

## In the code of 0.7.5, but not in the app

- **Fullscreen options**: nothing opens this pop-up any more.
