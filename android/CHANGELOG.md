# Rimelight for Android — changelog

Called ClearPlay for Android up to 1.6.0.

## [1.8.2] - Unreleased

### Lyrics
- **Words light up as they are sung,** in Glass and Liquid Glass. Songs need lyrics with a time for each word: from your server (checked with enhanced LRC in tags on Navidrome 0.64), saved with a download, or from a file you import. The app never guesses times, so other songs look as before: synced lines, or plain text.
- **They work without your server.** New downloads save the times of the words, too; for older downloads they come the next time you play the song with your server.
- A downloaded song shows its saved lyrics at once, without waiting for the server's answer.
- Settings → Playback → Lyrics: Auto, or Lines for whole lines as before.
- **Lyrics options,** the three dots on the lyrics page: how the lyrics are timed and where they come from, and
  - Adjust timing: earlier or later in steps of 50 ms, for this song on this phone.
  - Import lyrics: an .lrc or .elrc file (UTF-8, up to 1 MB) for one song. It is only on this phone and is shown until you remove it. Signing out removes it.
  - Retry.
- If the lyrics couldn't be loaded, the page says so instead of "No lyrics".
- Lyrics keep time better: they ran up to a quarter of a second late, by another amount every few seconds.

### Library
- **Adding a song that is in the playlist already asks first:** add only the new songs, all of them, or none.
- **Rediscover,** under "Sort albums": up to 12 albums that you played at least twice, but not in the last 60 days. Every day has others. It only opens when there are such albums.

### Statistics
- **Statistics work without a server, too.** Used with the music on your phone, the app counts what you listen to: listening time, plays, and your top artists, albums, songs and genres, and the decades of songs whose year Android knows (for FLAC and some MP3 files it doesn't). A song counts once half of it or four minutes were played, as with a server. The counts begin with this version, stay on this phone and don't depend on "Scrobble plays".

### Player
- **Tap the small cover or the title above the queue or the lyrics** to go back to the big cover. The cover grows into its place, the title comes along under it, and the seek bar and the buttons glide to theirs. Opening the queue or the lyrics is the same the other way round.

### Glass
- "Removed … Undo" in the queue and in a playlist, and Done while you edit a playlist, are made of the theme's glass now: frosted in Glass, liquid in Liquid Glass. They were solid grey. With Live glass blur off they stay solid.

### Faster
- Opening an album and going back begin sooner: the page, and the covers behind it, are built over a few frames instead of all in one.
- Live covers move evenly, every picture at its own time, and showing one in the now playing bar as well costs far less.
- Songs, albums, artists and playlists do less work while they scroll: the page around the rows is no longer built again with every row that passes.
- Searching this phone's own music without the server no longer goes through every name again at each letter.

## [1.8.1] - 2026-12-30

### Settings
- **Settings is short now:** seven places on the first screen, each with what is set at the moment, instead of one long page. Every setting is still there and keeps its value.
- Long explanations stand under their group instead of inside a row, and quality limits are chosen in a sheet instead of from rows of small buttons.
- The two themes are shown as small pictures.

### Menus
- **Every menu is made of the same glass,** frosted in Glass and liquid in Liquid Glass: the song menu, the sleep timer, the quality sheet, the playlist sheets, the queue's menu and every question. The sleep timer used to be nearly solid.
- The song menu has four buttons on top: Play next, Queue, Playlist and Favourite. The sleep timer has buttons, too.
- With the phone on its side, a menu no longer stretches from edge to edge.

### New
- **Sort albums** by name, recently added, recently played, most played or year. The button is at the top of the Albums tab. Albums you never played follow by name, and no album moves while you look at the page.
- **Save the queue as a playlist,** in the queue's menu.
- **Version history** in Settings, under About Rimelight: every version with what changed most, newest first. It works offline. Idea by @dimovvv1. Thank you!

### Faster
- The mini player and the tab bar in Glass no longer redraw their buttons, cover and text with every scrolled frame.
- Widgets do less: one without a time is no longer redrawn every 15 seconds, and the cover and its colour are kept instead of being made again for each change.
- Library tabs bring their first rows over a few frames instead of all in one.
- Signing in sets things up once instead of twice, and the saved queue is read in the background.

### Fixed
- A name you are typing for a playlist is still there after you turn the phone.
- A text field no longer grows a little with the first letter.
- Adding albums without songs to a playlist says "Nothing to add" instead of "Nothing to play".
- Going back to Settings shows every line at once.
- Android 8 to 11 can't blur what is behind glass. With "Live glass blur" on, menus were hard to read there and Liquid Glass's bars were white on white. These phones now always get the solid glass.
- "Favorites" is written "Favourites", as everywhere else in the app.

## [1.8.0] - 2026-12-27

### Your library is on the phone
- **Without your server you now see your whole library, not only what is downloaded:** every album, artist, genre and playlist and every song. What isn't downloaded is grey and says why when you tap it; Play and Shuffle take what plays. Only the lists are saved, the music itself stays on your server.
- **Music on this phone has moved to Downloads,** as its own group "On this phone". Offline it is no longer mixed into your library; search shows it as its own group, too.
- Albums, artists, playlists and genres open complete. Albums and Songs have their full length at once, and nothing loads while you scroll.
- Search answers from the first letter, without asking your server: with 50,000 songs, results are on screen about 25 to 55 ms after a letter (the first one takes about 80). Measured on a Motorola edge 30 neo.
- When the connection goes or comes back, you stay where you are and nothing loads again.
- Likes and ratings work without your server. They are shown at once and sent when it answers.
- Genres list all their songs instead of the first 300, and Statistics opens at once.
- The app looks for changes by itself. Settings → Servers → Reload library reads everything again.
- Android Auto reads the library from the phone, too. Without your server it lists only what plays.

### Playlists
- **Make and change playlists in the app:** reorder songs by holding and dragging them, remove them (with Undo), rename or delete the playlist. Open a playlist and tap the pencil.
- "Add to playlist" in a song's menu, on album pages and for several albums at once; "New playlist" at the top of the Playlists tab.
- If a playlist was changed on another device meanwhile, the app says so and shows the new one instead of saving over it.
- Playlists of other users and smart playlists can't be changed.

### New animation
- **Albums:** the cover travels from the grid to the album's page and back, also under your finger with the back gesture and when you pull the page down.

### Changed
- Covers of downloads are kept with them: "Clear cache" and a full cache no longer take them away. On Wi-Fi the covers of your albums are loaded ahead (up to 1,000 albums).
- Without your server a cover shows in the size that is on the phone, and a song shows its album's cover. Covers that couldn't load come as soon as the server is back.
- The next song starts with less work in a long queue: with 10,000 songs the app was held up for 39 ms instead of 161 (median of 20 song changes).
- The app says it is offline only after two failed checks, so a short gap in the connection changes nothing.

### Fixed
- In Liquid Glass the search field shows the page's colour instead of black.
- Undo in the queue goes away when the queue has changed in another way.
- On narrow phones and with large text the last button under an album's title is no longer squeezed.
- In Liquid Glass the tab names fit at the largest text size, too.
- When you type on in Search, you see the new results from the first one on, also when you had scrolled down.
- Back pressed in the same moment as an album or artist opens no longer closes the app.
- Statistics can be read at the largest text size, and rounded corners no longer cut the bars and the first digit of an album's plays.
- The large widget shows the song's length while it plays, too, and in a narrower one no button is cut off at the edge any more. Its time goes on when a cover loads late, and the preview in Settings shows where the song really is. Before Android 12 its line is white instead of purple.
- Settings → App icon: the tick can be seen on the white icon, too.
- With the phone on its side, menus and questions stay below the clock and clear of the camera, and every row and button in them can be reached.

## [1.7.3] - 2026-12-23

### Changed
- **Scrolling Albums in Liquid Glass with live glass blur is much smoother:** about nineteen in twenty fewer dropped frames (159 → 7 per 1,000; 5 in normal Glass). What lies under the glass is drawn once and moved, instead of drawn again for every piece of glass, and the phone gets ready while your finger rests on the page. The Library tabs' glass now works at the same quality as the tab bar and the mini player. The covers still move, blur and bend live under the glass. Measured on a Motorola edge 30 neo at 120 Hz.
- The full player opens and closes in Liquid Glass with far fewer dropped frames (161 → 2 per 1,000 opening, 177 → 3 closing).
- The media card on the lock screen and in the notification gets the playing song's full cover on phones that load it by address, too.
- Songs you remove from the queue can be brought back with Undo.
- Pages show the shapes of their content while the first answer is on its way.
- Each Library tab comes back where you left it.
- Failed downloads are listed with the reason and can be tried again.
- When the server no longer accepts your login, the Library says so and offers to log in again.
- Changing songs quickly no longer makes the background colours jump: a fade goes on from what you see.
- The seek bar is easier to hit, works with TalkBack and arrow keys, and lets go when the song changes under your finger.
- The seek bar and buttons in the player stay in place from song to song.
- Dragging a queue song or an album selection to the edge scrolls at the same speed on 60, 90 and 120 Hz screens.
- Playback controls keep their left-to-right order in right-to-left languages.

### Fixed
- Held sideways, the player shows its seek bar and buttons, and nothing lies under the camera or the navigation bar.
- A download the server refuses, or answers with a login page, is no longer saved as a finished song.
- Songs and Albums can be tried again when their first page fails to load.
- Search results always belong to what you typed last.
- When you pause while a lost connection is being retried, playback stays paused.
- The moving cover can't show the previous song's picture any more.
- Tab labels are no longer cut at the largest text size.

## [1.7.2] - 2026-12-21

### New animations
- **Moving cover:** the cover travels between the mini player and the full player when you open, close or pull it down, and turns round with your finger. Songs with a live cover playing there keep the old animation.
- **Heart and stars:** a small bounce when you add a like or raise a rating.
- **Playing song:** the highlight fades from the old song to the new one.
- **Queue:** a song you add or remove fades in or out while the others move to make room.
- **Lyrics and queue:** they open with a short fade and a slight slide from their own side, in 150 ms instead of 300. The big cover no longer jumps up.
- **Search and lyrics:** results you had to wait for fade in. What is there at once just shows.
- **Player buttons:** shuffle, previous, next and repeat react in 80 ms instead of 150 and dip by 5% instead of 12%.
- **Tab bar:** the selected tab changes colour smoothly in Glass.
- **Live covers:** the video fades in over the still picture.
- All of them follow Android's Remove animations setting, and nothing waits for an animation to end.

### Changed
- Opening and closing the player is smoother: in Glass about three quarters fewer dropped frames (91 → 22 per 1,000), in Liquid Glass a few fewer (260 → 244). Measured on a Motorola edge 30 neo at 120 Hz.
- Synced lyrics move and light up with the same timing as Rimelight on the computer: a line glides for at most 0.68 seconds, less when the next line comes soon.
- The lock screen and notification use the song's original cover instead of a 300-pixel copy. On mobile data it stays smaller.
- The mini player and Continue bar in Liquid Glass lose the dark outline around their text.
- Less work in the background: the player blurs each cover once instead of twice, pausing no longer reads the whole queue again, and downloads read each song once.
- Saved library lists and live covers load without holding up the screen.

### Fixed
- Albums and Songs keep loading when you turn round near the end of the list. Before, they could stop and report a lost connection.
- The first start no longer sometimes stays on the loading circle.
- Quick taps on Lyrics and Queue no longer get lost in Liquid Glass (in our test 9 of 30 before, 0 of 60 now).
- A song you remove from the queue no longer looks like the playing one for a moment.
- Lyrics no longer show time codes inside a line.
- Lists asked for before you clear the cache or sign out no longer come back afterwards.
- Turning Android's animations off takes effect while Rimelight is open.

## [1.7.1] - 2026-12-20

### Changed
- In Liquid Glass, the Library bar and mini player are almost transparent. Continue Playing uses clear glass and keeps its white action button.
- The bottom selection slides between tabs without stretching as you drag.

### Fixed
- The Liquid Glass Library bar shows the page colour through gaps between rows as you scroll.

## [1.7.0] - 2026-12-19

### Added
- Liquid Glass, a new theme in Settings → Appearance → Theme: glass that bends the light behind it, a tab bar you can drag from tab to tab with a lens that follows your finger, floating sheets and menus, a clear mini player, round page buttons and a play button in the album's colour. Glass stays the default and looks as before.
- Phones that can't bend glass show Liquid Glass as frosted glass.
- Settings backups include the theme.

## [1.6.7] - 2026-12-16

### Added
- About has a Website button, like the desktop app.

### Changed
- The mini player and the tab bar lose their faint blue tint.
- A song you hold in the queue is frosted glass instead of a solid block.
- The song menu is lighter and shows more of the album's colour.

### Fixed
- Pages scroll far enough that the Continue bar no longer covers their last row.
- Playing a song again picks up lyrics that changed on the server since it started.
- Dragging a song in the queue now scrolls all the way to the top or bottom (also with the phone sideways), and the song stays under your finger.
- Switching the app icon could, rarely, leave the shortcuts pointing at the old icon.

## [1.6.6] - 2026-12-13

### Added
- Choose your app icon: 25 colour versions in Settings → Appearance → App icon.
- Customize each home-screen widget: background, what it shows, a shuffle button, text size and button colours, in Settings → Appearance → Widget or when you place it.

### Fixed
- The home-screen widget keeps up with what's playing: the time counts on the large widget, and it follows seeks.
- The widget no longer sometimes keeps showing the wrong play or pause button, and it shows paused after Android closes Rimelight in the background.
- Downloaded songs now get lyrics that were added or fixed on the server after you downloaded them.
- Back from the queue now closes the queue, not the whole player.
- Settings files from Rimelight 0.6.7 on your computer restore correctly.

## [1.6.5] - 2026-12-08

### Added
- Back up your settings to a file and restore them, on this phone or a new one. A backup from Rimelight on your computer restores the settings both apps share. Passwords are never saved.
- Android Auto: Start radio from any album or artist.

### Changed
- Widget buttons now show a round highlight when you press them.

### Fixed
- Fixed the home-screen widget showing the old song when you started a song in the app and then skipped from the widget.

## [1.6.4] - 2026-12-05

### Added
- Home-screen widget in three sizes: see what's playing and control it from your home screen, even after a restart. With nothing queued, play starts what you played recently.
- Live album covers: albums with an animated cover play it on the album page, the now-playing bar and the full player, like Rimelight on the computer, and, if you turn it on, in the Albums grid. Settings → Live covers has a switch for each place and how many play at once in the grid. Covers only play while you can see them, on Wi-Fi unless you allow mobile data, and a place that's switched off uses no data or battery.

### Changed
- The About window has the same frosted glass as the rest of Settings.

### Fixed
- A bright bar no longer flashes at the edge of the page when opening an album or going back.

## [1.6.3] - 2026-12-04

### Added
- **Keep playing similar music:** when your queue runs out, Rimelight adds songs like the ones you were listening to. Turn it on in Settings, next to Continue on other devices.
- **Start radio** from any song, album or artist: in the song menu, and with the radio button at the top of album and artist pages.
- Both need similar-song data on your Navidrome server (Last.fm or Deezer); without it, Navidrome answers with random songs of the same genre.

### Changed
- The back gesture finishes faster, matching the back arrow.

### Fixed
- Android Auto's queue now has a title.
- Android Auto's Home updates when your server goes offline or comes back.
- Voice requests that reach Rimelight now play the album, artist or song you ask for.

## [1.6.2] - 2026-11-30

### Added
- **Android Auto:** browse Home, Library (every album and artist, A–Z), Playlists and Downloads in the car, and search. Big libraries are grouped by letter. Tapping a song plays its album or playlist from there; a song from search plays its album from that song. Resume and Shuffle library work in the car too. Because Rimelight isn't on Google Play, turn on Unknown sources in Android Auto's developer settings first (see the README).
- Rimelight's colours in Android Auto.

### Changed
- Apps you haven't given notification access can no longer browse your library through Rimelight's media session.
- The lyrics screen uses less battery.
- Rimelight no longer wakes the phone while paused in the background.
- The full player uses a little less battery while playing.

### Fixed
- With **Live glass blur off**, the page no longer shows through the player bar and the tab bar (its text ran over the artist's name).
- **The song menu over the full player** no longer shows the white Play button through its glass as a bright spot.
- **Search** lists the artists that match best first (the exact name, then names that start with what you typed), those with the most albums first; artists with no albums and no songs come last. Searching "don" now shows Don Toliver before Don C.
- **Back from the lyrics** goes back to the player; Back again closes it (it used to close the player at once).
- Apps that start a song by its id now play phone music and downloads correctly and use your bitrate setting.

### Known limits
- **A playlist in the car shows its first 500 songs** (fewer when Android Auto can't take that many; the last row then says how many are shown). Tapping any song still plays the whole playlist.

## [1.6.1] - 2026-11-27

### Changed
- **ClearPlay for Android is now Rimelight for Android.** Same app, new name, to match Rimelight on the computer. It updates over 1.6.0 and keeps your login, queue, downloads and settings (and your statistics and home-screen shortcuts).
- **Continue on other devices** works with Rimelight on the computer (0.6.2) at the live second again, and still works with a computer on ClearPlay 0.6.1: the pill then says "ClearPlay desktop". A queue this phone saved before the update is still recognised as its own, so it isn't offered back to you.
- Navidrome's list of players shows the phone as "Rimelight-Android".
- **The song menu** (hold down a song, or tap ⋯) **and the sleep timer are now frosted glass**, like the player bar: the page behind shows through, blurred. Text stays readable over a white cover. With Settings → Appearance → Live glass blur off, they are solid dark glass like the player bar.

### Fixed
- **Continue on other devices:** a phone that was left behind no longer overwrites the newer queue when you lock it or switch apps, also right after *Pause here* and before the phone noticed that the computer took over.
- **Continue that couldn't start** keeps the offer on the pill and says "Couldn't continue. Try again.", so you can press it again.
- **A song that can't be played** is tried once more, then skipped with "Couldn't play <song>", instead of stopping the queue. After three in a row, playback stops with a message. This also covers a damaged download or a damaged file on the phone.
- **With no connection, Rimelight pauses on the song** (and says it can't reach your server) instead of skipping through the queue; Play works again once the server answers.
- **The queue stays when the last song ends.** Rimelight stops on that song, ready to play it again from the start; Resume, the notification and the headset button do that too, also after Android closed the app.
- **A page that couldn't load** (album, playlist, artist, genre) now has *Retry*. A server error no longer says the address isn't a Navidrome server, and when the server no longer accepts your login, the page offers *Log in again*.
- **A page could get stuck after Back:** pressing Back on a page (an album, for example) could leave it half-closed, and then Back and the back swipe did nothing anywhere in the app until it was restarted. Seen most with the Back button.
- **Search** no longer keeps saying "Search failed" for something it already found (it happened after typing quickly), and a search that really failed has *Retry*.
- **Statistics stop loading in the background** once you leave the app while they load.
- At the **largest font sizes** the tab bar's labels stay on one line, and an album with one song says "1 song".
- **Bit-perfect / no-resampling output to a USB DAC:** Rimelight now declares the audio-settings permission Android lists for setting the DAC's format. It was missing, which can make that request fail quietly on some phones. (No prompt: Android grants it by itself.)
- **Covers of the phone's own music** show on Android 8 and 9 again.
- **Your login doesn't move to a new phone** with Android's device-to-device transfer (it was already kept out of cloud backups); sign in once on the new phone.

### Faster
Measured on an **emulator** (Android 17, software rendering, a 50 000-song test library), before and after:
- **Starting the app no longer downloads your whole library again for Statistics.** Once you had opened Statistics, every cold start read every song from the server again (104 requests for 50 000 songs; on the slow emulator profile, a quarter of a CPU core for a whole minute). Now: 0.
- **No more "is the server there?" every few seconds:** 20 requests a minute with the app idle, and 17 while playing in the background → 0.
- **With the screen off, lyrics are no longer loaded for every song** nobody looks at: 2 requests a song → 0 (they load when you open the app).

### Known limits
- With the phone set to a right-to-left language such as Arabic, some English text is shown in the wrong order (for example "songs 500"); the layout itself is mirrored correctly.
- When the phone's storage is completely full, a download waits and tries again without saying why.

## [1.6.0] - 2026-11-25

### Added
- **Continue on other devices** (Settings → Player, off by default): ClearPlay saves your queue and position to Navidrome when the song changes or you pause, so ClearPlay on your computer (desktop 0.6.0) or another app such as Symfonium can carry on where you left off, and the other way round. When another device saved a queue more recently, a pill above the player offers it: "Playing on ClearPlay desktop · Way Bigger" (*Continue here*), "Paused on ClearPlay desktop · Way Bigger · 5 min ago" or "Saved by Symfonium · Way Bigger · 2 h ago" (*Continue*). Continue starts the same song at the same second, also when that song is in the queue twice. If the computer takes over while the phone is playing, the phone shows "Continued on ClearPlay desktop" with *Pause here*; it never pauses by itself. The queue menu (⋮ next to *Clear*) has *Load queue from server* and *Save queue to server*. Both apps follow the same written rules, checked by the same 91 shared test cases.
- **Your queue survives**: the queue, the position, shuffle, repeat and shuffle library are kept on the phone. When Android closes ClearPlay in the background, a headset or Bluetooth play button, the system's media controls (also the resume card after a restart) or the new Resume shortcut pick up at the same song and second. Stream links are always made fresh (never with an old login or bitrate), a queue saved for another server or account isn't restored, and songs the server no longer has (Navidrome 0.64 gave every song a new id) are skipped instead of stopping playback.
- **App shortcuts**: long-press the ClearPlay icon for *Shuffle library*, *Resume · <song>* and *Downloads*. They work when the app is closed, too.
- **Refresh button on Statistics**, where Shuffle library sits on Library: reloads the numbers from Navidrome right away, even if they were loaded a minute ago. It turns while loading, is greyed out offline, and if the server can't be reached the old numbers stay and a message says so. Without a server it recounts your downloads and phone music.

### Changed
- **Library opens instantly**: the first page of Albums, Artists, Playlists, Favorites and Genres is kept on the phone (about 2 MB at most, per server account) and shown at once on a cold start, then refreshed in the background; the list only changes if the server's answer did, and keeps its scroll position. Cleared on sign-out, server switch and Settings → Clear cache, and dropped when Navidrome is updated.
- **Faster start-up**: the app ships a Baseline Profile and a startup profile, so Android compiles the code used at start-up and while scrolling when the APK is installed.
- **Less work loading Statistics and long lists**: songs, albums, playlists, favorites and search results are decoded in one pass from the server's answer. Reading Statistics allocates about a third of the memory (a page of 500 songs: 3.8 MB instead of 10.7 MB, 13.7 ms instead of 15.1 ms, measured on the JVM).
- **Live glass blur on new installs** starts on only on phones Android rates as media performance class 13 or newer (never on low-RAM phones), because it costs more than the frame budget while scrolling on mid-range phones (measured below). If you update from an earlier version, your setting stays as it is, and the switch in Settings → Appearance works as before.

### Fixed
- **Playback ended, but the notification kept ClearPlay in the foreground for 10 minutes.** When the queue plays to its end, ClearPlay now leaves the foreground at once, as Android 17 expects; playing again from the notification, a media button or the app starts it again.
- Shuffle library keeps adding songs with the screen off or the app closed (the refill now runs in the player service, not in the app's screen).
- **Back and the tabs could stop working** when you pressed Back on a page just as something changed under the player bar (a song starting, a confirmation appearing): the page stayed half-way through sliding away. The pages no longer rebuild the navigation when that happens.

### Known limits of Continue on other devices
- No remote control: one device can't pause another.
- Shuffle library and similar-music refills don't carry over; only the saved songs do.
- Two installs of the same app (two PCs, or two phones) send the same client name, so they can't continue from each other.
- From other apps, Continue uses their saved position, never their live one.
- Desktop on Fedora: Electron doesn't report a screen lock on Linux, so locking doesn't save (sleep does).

### Measured
On an **emulator** (Android 17, x86_64, software rendering; no phone was connected), before (1.5.3) and after (1.6.0), same emulator. An emulator's frame times aren't a phone's: without a GPU every frame misses the 120 Hz budget, so the jank counts only say "all frames"; compare the percentiles.

| Emulator | 1.5.3 | 1.6.0 |
|---|---|---|
| Cold start to Albums, first frame (median) | 1 832 ms | 1 393 ms |
| Cold start to Albums with covers drawn (median) | 3 047 ms | 2 336 ms |
| Albums fling, frame time p50 / p90 / p99 | 139 / 149 / 155 ms | 97 / 108 / 130 ms |
| Full player → lyrics → back, p50 / p90 / p99 | 112 / 168 / 223 ms | 114 / 163 / 215 ms |
| Frames over budget (fling / player) | 58 of 58 / 229 of 229 | 699 of 699 / 214 of 214 |

Live glass blur on vs off (Albums fling with the mini player showing, emulator): p90 167 ms vs 138 ms, about 29 ms per frame; a lower blur input scale didn't change it (168 vs 144 ms), so the look is unchanged and the first-run default depends on the phone instead. (1.5.3's fling ran with blur on, 1.6.0's with the new default, which is off on this emulator.)


## [1.5.3] - 2026-11-23

### Fixed
- **Statistics offline showed old numbers** (e.g. 133 h instead of 142 h). Offline, the page added up the play counts saved with your downloads, which never update. Now every time Statistics loads from Navidrome, the whole result is saved, and offline you see exactly that, with "Last synced 2 hours ago" under the tiles. Plays made offline aren't added; when the server answers again, Statistics reload by themselves.
- **Statistics differed from the desktop app.** Android kept the first result until the app was closed, cut hours and percentages down instead of rounding them, and counted artists differently. It now uses the desktop's calculation, so both apps show the same Hours listened, Plays, Discovered and Library. Data older than 10 minutes is reloaded when you open the page, like on the desktop. The Library tile now shows hours of music, with albums, artists and size underneath.
- **Pause now shows on Navidrome's Now Playing.** On servers with the OpenSubsonic playback report (Navidrome 0.62 and newer), ClearPlay sends playing, paused (also from the notification, lock screen, headset buttons, or when another app takes the audio) and stopped, plus the position every 30 s and after each seek. Plays are counted exactly as before. Older servers get the old now-playing message.

### Changed
- **About** in Settings is now a row that opens a window: version and build number, the connected Navidrome version, the licence, a link to GitHub, and *Copy debug info* (app, Android and server versions and the phone model, with no names or addresses).

## [1.5.2] - 2026-11-22

### Added
- **No resampling on phones without bit-perfect** (e.g. Galaxy S24, whose USB DAC details say "Bit-perfect modes: none"): with Bit-perfect USB output on, ClearPlay now sets Android's mixer to each song's own rate and bit depth on the USB DAC, so 44.1 kHz albums stay 44.1 kHz instead of being resampled to 48 kHz. The player shows "No resampling · 44.1 kHz · 24-bit". It is not bit-perfect: the sound still goes through Android's mixer (volume, other apps' sounds).
- USB DAC details also list these mixer modes.

## [1.5.1] - 2026-11-22

### Fixed
- **16-bit albums played as loud noise** (e.g. *Love Sick*, *$OME $EXY $ONGS 4 U*) on every output, bit-perfect on or off. 1.5.0 asked the phone's FLAC decoder for float output on every song, and on the Galaxy S24 that broke 16-bit files. Now only songs above 16 bits decode to float; 16-bit songs decode as they did in 1.4. Checked sample by sample against a reference decode: 16- and 24-bit songs come out exact, streamed and downloaded.
- **"Resampled" with a USB DAC that wasn't resampling**: the rate came from the phone speaker, not the DAC. With USB through the Android mixer the line now just says "Android mixer", and it only says "Resampled" when Android really reports a different rate. The reason bit-perfect isn't on (e.g. "phone offers no bit-perfect mode for this DAC") now gets its own line instead of being cut off.

### Added
- **USB DAC details** in Settings → Player (shown while bit-perfect is on): the rates, formats and bit-perfect modes Android reports for the connected DAC, with a Copy button.
- **Bit-perfect for downloads**: songs downloaded at Original play bit-perfect like streams. Songs downloaded at a lower quality now show their real format in the player ("→ OPUS 192") instead of looking like the original.
- Bit-perfect also works with DACs whose only bit-perfect format is float.

### Changed
- **Shorter output line** on Now Playing, without the device name: "Bit-perfect · 96 kHz · 24-bit", "Resampled to 48 kHz", "Bluetooth · re-encoded".

## [1.5.0] - 2026-11-22

### Added
- **Bit-perfect USB output** (Settings → Player, Android 14 or newer): with a USB DAC plugged in, each song goes to the DAC at its own sample rate and full bit depth, past the Android mixer. No resampling, no volume scaling, no effects. 44.1, 88.2 and 192 kHz albums reach the DAC at those rates. Set the volume on the DAC. While it plays, other apps' sounds are muted on the DAC. Turning it on or plugging the DAC in takes effect at once. Bitrate caps are skipped while a DAC is attached.
- **Where the sound goes**, under the song quality in the player: "Bit-perfect · FiiO KA3 · 96 kHz · 32-bit", "Speaker · resampled to 48 kHz" or "Bluetooth · re-encoded", so you can see whether what you hear is untouched.

### Changed
- **24-bit songs keep all 24 bits** on every output. Before, they were cut to 16 bits before Android got them.
- **"Original" quality now always gets the original file**: streams and downloads ask Navidrome for the raw file, so a transcoding rule on the server can't convert it.

## [1.4.0] - 2026-11-21

### Added
- **Offline listens are scrobbled later.** Songs you listen to without a connection are kept (also if the app is closed) and sent to Navidrome as soon as the server answers again, with the time you played them, so they reach ListenBrainz / Last.fm too. Works across your saved addresses for the same server (home, Tailscale…).
- **Playback source** in Settings → Player: *Auto* (server when connected, downloads when offline; the new default), *Always server*, or *Always downloads*. Decided per song when it starts, so a song never switches files halfway.
- **Pause on the album page**: while a song from the album is playing, the big Play button turns into Pause; tap again to resume. Not playing, it looks and works as before.
- **Reorder the queue**: hold a song and drag it to a new place; the list makes room and scrolls by itself near the edges. Holding a song still and letting go opens its menu (Play next, Go to album…).

### Fixed
- **Back gesture right after opening a page** no longer glitches (the page jumped left and snapped away). Going back while a page is still sliding in now lets it settle and then slides it off to the right, whether you swipe, tap the back arrow or pull the page down.
- **Lyrics scroll smoothly every time on phones with adaptive refresh rate** (e.g. Samsung Galaxy S24): while lyrics are on screen and playing, the app asks the screen to stay at its top refresh rate, and it starts drawing a moment before each line change, so the glide no longer starts at a low refresh rate. Released when you pause or leave the lyrics.

## [1.3.0] - 2026-11-20

### Added
- **Scan library** in Settings → Servers: starts a Navidrome scan and shows its progress ("Scanning… 1 204 items found"). Needs an admin account; others get a clear message.
- **Drag to select albums**: long-press an album, keep the finger down and slide across others to select (or deselect) them all; scrolls by itself near the edges. Tapping single albums still works.
- **Decades open their albums**: tap a decade in Statistics to see that decade's albums.

### Changed
- **New back animation**: pages are solid sheets that slide. Going back, the page slides off to the right (following your finger with the back swipe) and the previous page slides in beneath it. No more shrinking. Bottom tabs simply cross-fade.
- **Lyrics scroll smoothly**: one animated value drives the whole view and nothing is re-laid out per frame; the expensive full-screen fade mask is gone. The page behind the full player is no longer redrawn while the player covers it, which also makes the cover view lighter.
- **Going back keeps your place**: lists, search results and statistics are kept while you're on another page, so you return to the same scroll position.
- Pull-down on pages and the player only moves the screen (no shrinking).

### Fixed
- Opening the Genres tab after Artists could crash the app.
- Tapping the tab you're already on now goes back to its first page (it did nothing on album and decade pages). An album opened from Search keeps the Search tab highlighted.
- Previous went back to the start of the song even in its first seconds; it now goes to the previous song within the first 3 seconds, like other players.
- Lyrics opened in the middle of a song now start at the right line.

## [1.2.0] - 2026-11-19

### Added
- **Works offline by itself.** When the server can't be reached, the library switches to your downloads (and the music on your phone) and looks exactly the same: albums, artists, songs, genres, search, covers and synced lyrics all work. A small "Offline" tag shows in the Library header, and the app switches back on its own when the server answers again.
- **Use music on this phone.** A new button on the sign-in screen skips the server and plays the phone's own music, with covers read from the files, together with any ClearPlay downloads. Connect a server any time from Settings. With a server, Settings → Library → "Music on this phone" adds it to the offline library.
- **Statistics** tab, like the desktop: hours listened, plays, songs discovered, library size, top artists, albums, songs, genres and decades, and formats.
- **Select several albums**: long-press an album, tap more, then play, shuffle, play next, add to queue, download or remove the downloads in one go. "Select all" picks every album in the tab.
- **Song quality** in the player, like the desktop: format, bit depth, sample rate and bitrate, a Hi-Res tag, and "→ OPUS 192" when a song is being converted for the bitrate cap.
- **Pull down an album, artist, playlist or genre page** to go back, like the player.
- Confirmations ("Added to queue", "7 songs play next", "Downloading 16 songs") in a small glass pill above the player.
- Lyrics are saved with downloads.

### Changed
- **Downloads tab shows albums**, not single songs.
- **Buttons respond when pressed**: a soft glow, a slightly deeper press and a light vibration.
- The player screen sits higher: cover, title, seek bar and controls stay together a little above the middle; lyrics sit higher too.
- **The player's cover appears instantly**: a smaller copy that is already loaded shows at once while the big one loads, and the big one is fetched as soon as a song starts.
- **Smoother navigation and back gesture**: pages slide in, and going back (also with the Android back swipe) shrinks the page away; the back swipe pulls the player down as you drag.
- Lock-screen and notification artwork also work offline and for phone music.
- Likes and ratings say "need your server" when offline instead of failing silently.

## [1.1.0] - 2026-11-19

### Added
- **Offline downloads.** Download a whole album, playlist, artist or genre from its page, or single songs from the song menu. Downloaded songs show a small check and play with no connection. A new **Downloads** tab in the Library lists them; without a connection the Library opens there.
- **Settings**, grouped like the desktop app:
  - **Servers:** several saved addresses (home, Tailscale…) with their response time; tap to switch, add or remove one.
  - **Streaming:** separate bitrate caps for Wi-Fi and mobile data, and the format to convert to (Opus, MP3, AAC).
  - **Downloads:** download quality, download on Wi-Fi only, storage used, remove all.
  - **Player:** sleep timer, scrobbling on or off.
  - **Appearance:** background strength (Vivid, Balanced, Dim, Off) and live glass blur on or off.
  - **Storage:** cover cache size and clear.
- **Sleep timer** (15–90 minutes or end of song), also from the moon button in the full player.
- **Pull down to minimise** the full player, like other music apps: drag down from the cover, the title, the top bar, or the top of the queue.

### Changed
- The bottom tab bar is frosted glass like the now-playing card, floating over the page, instead of a dark band. The current tab sits on a soft glass chip.

## [0.1.0] - 2026-11-19

First release: library, search, playback with notification and lock-screen controls, queue, likes and ratings, scrobbling, full player with synced lyrics.
