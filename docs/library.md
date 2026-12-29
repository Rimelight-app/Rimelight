# The library on this computer (0.8.0)

For developers. One small SQLite database per account keeps a copy of what the
server knows: songs, albums, artists, genres, playlists, likes, ratings and
play counts. Pages, search and Statistics read it first, so they open without
waiting for the server. This file says when it is refreshed, so that old data
is never shown as new.

The copy is only a copy. Nothing in it is the only one of its kind: deleting it
costs one read and nothing else. The queue, listens that wait, settings and
sign-ins are kept elsewhere.

"Music on this computer" has no copy: its server is in the app itself.

## The rules

The decisions are pure functions in `src/library/sync-rules.ts`. They are
shared with Rimelight for Android 1.8.0: both run every case of
`tools/dev-rig/library-sync-cases.json` (here: `library-sync-unit.mjs`).
**Change that file first, in both apps, when a rule changes.**

Navidrome has no list of changes. What it has: the time of its last scan
(`getScanStatus`), a `changed` time per playlist, the list of likes, and the
albums by the time they were last played. So there are three ways to look:

| Look | Requests | Finds |
|---|---|---|
| **Check** | `getScanStatus`, `getStarred2`, `getPlaylists`, `getAlbumList2` (recent), then only the playlists and albums that differ | likes, playlists, listens; and whether a full read is needed |
| **Full read** | everything, 500 at a time, 4 at once | everything |
| **Page look** | one, for what the page shows | everything about that album, artist or playlist |
| **Cover look** | `getAlbumList2`, 500 albums at a time | covers that have another name by now |

### When

| Moment | What happens |
|---|---|
| Sign-in, another account or server | check |
| The app starts; the window comes back; every 5 minutes while it can be seen | check, at most every 5 minutes |
| The server answers again | check |
| A scan started in the app has finished | check, after a running one |
| "Read again" in Settings → Servers | full read |
| Favorites, Playlists, a playlist, an album, Artists, an artist or Home is opened | the page shows the copy at once; a page look follows, at most every 10 seconds for the same thing |
| Songs, Albums, Genres, Statistics, search are opened | nothing: 0 requests |
| 30 seconds after a full read | cover look |
| A check, while cover looks are left (see "Covers") | cover look, too |

A check becomes a full read when nothing is stored yet, the last scan or the
server's version is another one, or (without a last scan) once a day. A library
of more than 5 000 songs whose number of songs stayed the same is read in full
at most once a day.

### Covers

The name of a cover (`coverArt`) contains a code of the picture, and the window
keeps a picture with such a name for good. Navidrome works these codes out in
the background: seconds after a scan for one changed picture, minutes after the
first scan of a big library. Until then it still sends the old name, or one
without a code, and nothing says when it has finished. A library read right
after a scan would therefore show the old picture until the next full read.

So the covers are looked at twice more: 30 seconds after the full read and with
the next check; and then with every check until one finds nothing new. The same
two looks follow a scan after which a big library is not read again, at most
once an hour (a server may scan every minute). Only the names are taken, for
the album and those of its songs that show the album's cover. Pictures of songs
(`mf-`) need no such look: the scan itself takes their code away. Playlists are
read with every check, and artists when their page is opened.

### What a read may replace

- A full read goes into a file of its own. It replaces the copy in one step,
  and only when the counts prove it complete: as many albums as the server says,
  as many songs as its albums hold, and the same last scan before and after.
  Until then pages show the old copy.
- Only rows that differ are written, and only then are open pages told.
- **A request that fails never deletes anything.** A half-finished read is never
  shown.
- A like or rating made here while a read is running stays on top of that read.

### Case by case

| What happened | What you see, and when |
|---|---|
| Songs or albums added, changed or deleted on the server | after the server's scan: with the next check |
| A playlist added, changed or deleted elsewhere | with the next check; at once when Playlists or that playlist is opened. A smart playlist is read again when its time is up |
| A like changed on the phone | with the next check; at once when Favorites, that album or that playlist is opened |
| A rating changed on the phone | when the album or playlist is opened, or with the next full read (liked songs: with the next check). Navidrome has no list of ratings |
| The cover of an album is changed on the server | about half a minute after the read that follows the scan, or with the next check; at once when the album is opened |
| The server finds a picture of an artist (it does that without a scan) | when Artists or that artist is opened |
| Listens on the phone (play counts, last played) | with the next check; Home looks when it is opened |
| The connection is lost during a read | each request is tried twice more; then the read ends and the old copy stays. It starts again when the server answers, or after 30 s, 2 min and 10 min |
| The app starts without the server | pages show the copy, and the pill says that the server doesn't answer. The check follows when it does |
| The server is scanning | nothing is read until it has finished |
| Another account or server | another database. Nothing of one account is ever shown for another; a late answer is dropped |
| The same server at another address (home, Tailscale) | the same database, once it is proven to be the same server: the same last scan to the nanosecond, or a playlist with the same id and creation time. Without proof: another database |
| The database is damaged, of another version, or can't be opened | it is deleted, pages ask the server as in 0.7.5, and a full read follows |
| The disk is full | the app works as without a copy |
| A server is removed in Settings, or the last sign-in of an account is gone | its database is deleted |
| Something was changed here (like, rating, playlist) | first on the server, as always; then in the copy. If the copy can't follow, pages ask the server until it can |
| Songs were taken out of a playlist or dragged into another order here | the server is asked first what it has; if that isn't what is on screen, nothing is written (`playlist-order.ts`). The answer to a new order goes straight into the copy |

### Rediscover on Home

Albums with a heart, with 4 or 5 stars, or heard at least twice, and not played
for 180 days; if that gives fewer than 4, for 90 days; still fewer: no row. The
server has no such list, so it is chosen here (`rediscover` in `db.ts`), with
an order that looks like chance and stays the same all day. No request, and no
row before the first read.

### Until the first read is done

Pages work as in 0.7.5: they ask the server. Settings → Servers says how far
the read is. When it is done, open pages change over without moving.

### What it costs in memory

- Answers go through the program as bytes, not as objects. Every station (the
  database's thread, the main process, the bridge to the window) hands the
  memory of a text on or gives it back at once (`bytes.ts`); left to the
  garbage collector it stayed for minutes.
- The thread that writes ends 10 seconds after its last work. Reading has a
  thread of its own that stays.
