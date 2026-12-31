// 0.8.2 (F2): the words of a lyrics line and when each is sung, from the file
// and the server to the line on the screen (src/service/lyrics-words.ts,
// lrc.ts, service/lyrics.ts by its parts, "Music on this computer").
// The server's answers below are real ones of Navidrome 0.64.2 and 0.66.0.
// Usage: node tools/dev-rig/lyrics-words-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const load = (f) => import(pathToFileURL(path.join(root, f)).href)
const { cueLinesOf, readWords, stamp, wordCues, wordFadeMs, wordsToLrc } =
  await load('src/service/lyrics-words.ts')
const { isSyncedLrc, parseLrc } = await load(
  'src/app/components/fullscreen/lrc.ts',
)
const { parseLyrics } = await load('electron/main/core/local-library/lyrics.ts')

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`)
    process.exitCode = 1
  }
}
/** "First |words" and [1000, 1500]: a line's words as short as can be. */
const seen = (line) => [
  line.words?.map((w) => w.text).join('|') ?? null,
  line.words?.map((w) => w.time) ?? null,
]
/** One line as service/lyrics.ts keeps it, read as the screen reads it. */
const through = (start, value, cues, rest = '') => {
  const lrc = wordsToLrc(value, cues)
  assert.ok(lrc, 'no words')
  return parseLrc(`[${stamp(start)}] ${lrc}\n${rest}`)[0]
}

// ---------------------------------------------------------------- the server
t('an .lrc with word times', () => {
  const cue = [
    { start: 1000, end: 1500, byteStart: 0, byteEnd: 5, value: 'First ' },
    { start: 1500, end: 2200, byteStart: 6, byteEnd: 10, value: 'words' },
  ]
  assert.equal(
    wordsToLrc('First words', [{ index: 0, value: 'First words', cue }]),
    '<00:01.00>First <00:01.50>words<00:02.20>',
  )
  const line = through(1000, 'First words', [
    { index: 0, value: 'First words', cue },
  ])
  assert.equal(line.text, 'First words')
  assert.deepEqual(seen(line), ['First |words', [1000, 1500]])
  assert.equal(line.words[1].end, 2200)
})
t('syllables stay together, two spaces become one', () => {
  const value = 'Wonderful  day'
  const line = through(1000, value, [
    {
      index: 0,
      value,
      cue: [
        { start: 1000, byteStart: 0, byteEnd: 2, value: 'Won' },
        { start: 1200, byteStart: 3, byteEnd: 5, value: 'der' },
        { start: 1400, byteStart: 6, byteEnd: 9, value: 'ful ' },
        { start: 1900, byteStart: 10, byteEnd: 13, value: ' day' },
      ],
    },
  ])
  assert.equal(line.text, 'Wonderful day')
  assert.deepEqual(seen(line), ['Won|der|ful |day', [1000, 1200, 1400, 1900]])
})
t(
  'TTML: the spaces come from the line; a second voice may begin earlier',
  () => {
    const line = through(1000, 'First words (ooh yeah)', [
      {
        index: 0,
        value: 'First words',
        agentId: 'v1',
        cue: [
          { start: 1000, end: 1400, byteStart: 0, byteEnd: 4, value: 'First' },
          { start: 1500, end: 2000, byteStart: 6, byteEnd: 10, value: 'words' },
        ],
      },
      {
        index: 0,
        value: '(ooh yeah)',
        agentId: '__nd_bg__|v1',
        cue: [
          { start: 1200, end: 1450, byteStart: 0, byteEnd: 3, value: '(ooh' },
          { start: 2300, end: 2600, byteStart: 5, byteEnd: 9, value: 'yeah)' },
        ],
      },
    ])
    assert.equal(line.text, 'First words (ooh yeah)')
    assert.deepEqual(seen(line), [
      'First |words |(ooh |yeah)',
      [1000, 1500, 1200, 2300],
    ])
  },
)
t('Cyrillic: places are counted in bytes', () => {
  const line = through(1000, 'Нощна смяна тук', [
    {
      index: 0,
      value: 'Нощна смяна тук',
      cue: [
        { start: 1000, byteStart: 0, byteEnd: 9, value: 'Нощна' },
        { start: 1500, byteStart: 11, byteEnd: 20, value: 'смяна' },
        { start: 2200, byteStart: 22, byteEnd: 27, value: 'тук' },
      ],
    },
  ])
  assert.deepEqual(seen(line), ['Нощна |смяна |тук', [1000, 1500, 2200]])
})
t('Japanese and an emoji: no spaces, four bytes', () => {
  const value = '夜の🌙街'
  const line = through(1000, value, [
    {
      index: 0,
      value,
      cue: [
        { start: 1000, byteStart: 0, byteEnd: 5, value: '夜の' },
        { start: 1300, byteStart: 6, byteEnd: 9, value: '🌙' },
        { start: 1800, byteStart: 10, byteEnd: 12, value: '街' },
      ],
    },
  ])
  assert.deepEqual(seen(line), ['夜の|🌙|街', [1000, 1300, 1800]])
})
t('words that are not the line: the line stays whole', () => {
  const cue = [{ start: 1000, byteStart: 0, byteEnd: 4, value: 'Other' }]
  assert.equal(
    wordsToLrc('First words', [{ index: 0, value: 'Other', cue }]),
    null,
  )
  assert.equal(wordsToLrc('First words', []), null)
  assert.equal(
    wordsToLrc('First words', [{ index: 0, value: 'First words', cue: [] }]),
    null,
  )
})

// ---------------------------------------------------------------- the line
t('text without marks is as it was, also with < and double spaces', () => {
  for (const x of [
    'a <3 b  > c',
    '♪',
    'Verse  one',
    '<b>x</b>',
    '1:20 <later>',
  ])
    assert.deepEqual(readWords(` ${x} `), { text: x })
})
t("text before the first mark is sung from the line's start", () =>
  assert.deepEqual(seen(parseLrc('[00:07.00]Oh <00:07.50>yes<00:08.00>')[0]), [
    'Oh |yes',
    [7000, 7500],
  ]),
)
t('an end behind every word (another way to write them)', () => {
  const l = parseLrc(
    '[00:01.00]<00:01.00>One<00:01.40> <00:01.50>two<00:01.90> <00:02.00>three<00:02.40>',
  )[0]
  assert.equal(l.text, 'One two three')
  assert.deepEqual(seen(l), ['One |two |three', [1000, 1500, 2000]])
})
t('a line sung twice: its words move with it', () => {
  const both = parseLrc('[00:03.00][00:09.00]<00:03.00>Again <00:03.50>and')
  assert.deepEqual(both.map(seen), [
    ['Again |and', [3000, 3500]],
    ['Again |and', [9000, 9500]],
  ])
  const other = parseLrc('[00:09.00][00:03.00]<00:03.00>Again <00:03.50>and')
  assert.deepEqual(other, both)
})
t('hundredths, thousandths, none, a colon', () =>
  assert.deepEqual(
    seen(
      parseLrc('[00:01.000]<00:01.000>a <00:01.5>b <0:02>c <00:02:75>d')[0],
    )[1],
    [1000, 1500, 2000, 2750],
  ),
)

// ---------------------------------------------------------------- damaged times
const whole = (lrc, name) => {
  const [line] = parseLrc(lrc)
  assert.equal(line.words, undefined, name)
  assert.ok(!/[<>\d]/.test(line.text), line.text)
}
t('damaged: back in time', () =>
  whole('[00:10.00]<00:10.00>one <00:12.00>two <00:11.00>three', 'back'),
)
t('damaged: before its line', () =>
  whole('[00:10.00]<00:01.00>one <00:01.50>two', 'before'),
)
t('damaged: after its line', () =>
  whole('[00:10.00]<00:10.00>one <00:50.00>two\n[00:13.00]next', 'after'),
)
t('damaged: all at zero', () =>
  whole('[00:10.00]<00:00.00>one <00:00.00>two', 'zero'),
)
t('one word, or all at once: nothing to show', () => {
  whole('[00:10.00]<00:10.00>one', 'one')
  whole('[00:10.00]<00:10.00>one <00:10.00>two', 'at once')
})
t(
  'two singers: a last word that starts after the next line keeps the others',
  () => {
    const [line] = parseLrc(
      '[00:01.00]<00:01.00>one <00:02.00>two <00:03.00>three\n[00:02.80]next',
    )
    assert.deepEqual(seen(line), ['one |two |three', [1000, 2000, 3000]])
  },
)
t('a word a moment before its line (rounded times) is fine', () =>
  assert.deepEqual(seen(parseLrc('[00:01.00]<00:00.96>one <00:02.00>two')[0]), [
    'one |two',
    [960, 2000],
  ]),
)
t('one damaged line leaves the others alone', () => {
  const lines = parseLrc(
    '[00:01.00]<00:01.00>a <00:01.50>b\n[00:03.00]<00:09.00>c <00:01.00>d\n[00:05.00]<00:05.00>e <00:05.50>f',
  )
  assert.deepEqual(
    lines.map((l) => Boolean(l.words)),
    [true, false, true],
  )
  assert.deepEqual(
    lines.map((l) => l.text),
    ['a b', 'c d', 'e f'],
  )
})

// ---------------------------------------------------------------- as before
/** 0.8.1's parseLrc, to the letter. */
function before(lrc) {
  const TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  const strip = (line) => {
    if (!line.includes('<')) return line
    const out = line.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '')
    return out === line ? line : out.replace(/\s{2,}/g, ' ')
  }
  const out = []
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TIME)]
    if (!stamps.length) continue
    const text = strip(raw.replace(TIME, '')).trim()
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0
      out.push({
        time: Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac,
        text,
      })
    }
  }
  return out.sort((a, b) => a.time - b.time)
}
t(
  '20 000 random lines: the same text and time as in 0.8.1, and the words are the text',
  () => {
    let seed = 7
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n
    const bits = [
      'One',
      'der',
      'Нощна',
      '夜',
      '🌙',
      ' ',
      '  ',
      '   ',
      '\u3000',
      '\u00a0',
      '\t',
      '<',
      '>',
      '<3',
      '[x]',
      'a-b',
      "don't",
      '',
    ]
    const mark = () => `<0${rnd(3)}:${10 + rnd(49)}.${10 + rnd(89)}>`
    let withWords = 0
    for (let i = 0; i < 20_000; i++) {
      let line = `[0${rnd(3)}:${10 + rnd(49)}.${10 + rnd(89)}]`
      if (!rnd(9)) line += '[00:30.50]'
      for (let k = rnd(9); k >= 0; k--)
        line += (rnd(2) ? mark() : '') + bits[rnd(bits.length)]
      const now = parseLrc(line)
      assert.deepEqual(
        now.map(({ time, text }) => ({ time, text })),
        before(line),
        JSON.stringify(line),
      )
      const read = readWords(line.replace(/\[[\d:.]+\]/g, ''), 0)
      if (read.words) {
        withWords++
        assert.equal(
          read.words.map((w) => w.text).join(''),
          read.text,
          JSON.stringify(line),
        )
        assert.ok(
          read.words.every((w) => w.text),
          JSON.stringify(line),
        )
      }
    }
    assert.ok(withWords > 10_000, String(withWords))
  },
)
t('it still counts as synced', () =>
  assert.equal(
    isSyncedLrc(
      '[00:01.00] <00:01.00>First <00:01.50>words<00:02.20>\n[00:03.00] No words',
    ),
    true,
  ),
)

// ---------------------------------------------------------------- lighting up
t('words light up in the order they are sung, each knows the next (0.8.3)', () => {
  const words = [1000, 1500, 1200, 1200, 2300].map((time) => ({ time, text: 'x ' }))
  assert.deepEqual(wordCues(words, 2350), [
    { time: 1000, index: 0, gap: 200 },
    // Two voices that begin together both have until the next word.
    { time: 1200, index: 2, gap: 300 },
    { time: 1200, index: 3, gap: 300 },
    { time: 1500, index: 1, gap: 800 },
    { time: 2300, index: 4, gap: 50 },
  ])
  // Nothing behind it; the next line has begun already.
  assert.equal(wordCues([{ time: 5, text: 'x' }], Infinity)[0].gap, Infinity)
  assert.equal(wordCues([{ time: 50, text: 'x' }], 20)[0].gap, 0)
  assert.deepEqual(wordCues([], 100), [])
})
t('140 ms for a word; before a quick one until then, 60 to 85 ms (0.8.3)', () =>
  assert.deepEqual(
    [Infinity, 400, 160, 159, 85, 70, 60, 20, 0].map(wordFadeMs),
    [140, 140, 140, 85, 85, 70, 60, 60, 60],
  ))

// ---------------------------------------------------------------- local files
t('"Music on this computer": the same words, by the same way', () => {
  const file =
    '[offset:+200]\n[00:01.20]<00:01.20>Нощна <00:01.70>смяна<00:02.40>\n[00:03.20]No words\n[00:05.20][00:09.20]<00:05.20>Won<00:05.40>der'
  const { lines, synced } = parseLyrics(file)
  assert.equal(synced, true)
  const cueLine = lines.flatMap((l, i) =>
    l.words ? cueLinesOf(l.words, i) : [],
  )
  assert.deepEqual(cueLine[0], {
    index: 0,
    start: 1000,
    value: 'Нощна смяна',
    cue: [
      { start: 1000, end: 1500, byteStart: 0, byteEnd: 10, value: 'Нощна ' },
      { start: 1500, end: 2200, byteStart: 11, byteEnd: 20, value: 'смяна' },
    ],
  })
  const lrc = lines
    .map(
      (l, i) =>
        `[${stamp(l.start)}] ${
          wordsToLrc(
            l.value,
            cueLine.filter((c) => c.index === i),
          ) ?? l.value
        }`,
    )
    .join('\n')
  assert.deepEqual(parseLrc(lrc).map(seen), [
    ['Нощна |смяна', [1000, 1500]],
    [null, null],
    ['Won|der', [5000, 5200]],
    ['Won|der', [9000, 9200]],
  ])
})

console.log(`\n${passed} passed, ${failed} failed`)
