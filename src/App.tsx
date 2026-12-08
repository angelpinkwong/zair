import { Fragment, useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { Dispatch, ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import './App.css'

/* ───────────────────────── types & constants ───────────────────────── */
type Theme = 'dark' | 'light'
type Tool = 'music' | 'calculator' | 'timer' | 'notes'
type View = 'dormant' | 'compact' | Tool
type MediaInfo = {
  sessionId: string
  hasSession: boolean
  title: string
  artist: string
  sourceApp: string
  isPlaying: boolean
  canSkip: boolean
  positionSecs: number
  durationSecs: number
  volume: number
  thumbnail: string | null
}
type Anchor = { pos: number; at: number }

/** Transparent margin inside the window so the outer glow isn't clipped by the window edge. */
const GUTTER = 6
const SIZES: Record<View, { width: number; height: number }> = {
  dormant: { width: 76, height: 16 },
  compact: { width: 190, height: 42 },
  music: { width: 430, height: 145 },
  calculator: { width: 480, height: 175 },
  timer: { width: 430, height: 145 },
  notes: { width: 430, height: 145 },
}

const LYRICS_SIZE = { width: 430, height: 220 }
const IN_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
const call = <T,>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> =>
  IN_TAURI ? invoke<T>(cmd, args).catch(() => undefined) : Promise.resolve(undefined)

const EMPTY_MEDIA: MediaInfo = {
  sessionId: '',
  hasSession: false,
  title: '',
  artist: '',
  sourceApp: '',
  isPlaying: false,
  canSkip: false,
  positionSecs: 0,
  durationSecs: 0,
  volume: 1,
  thumbnail: null,
}

/* ───────────────────────────── icons ───────────────────────────── */
function Icon({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 24 24" width={size}>
      {children}
    </svg>
  )
}
type IconProps = { size?: number }
const MusicIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M4 14v-4m4 7V7m4 12V5m4 12V7m4 7v-4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
  </Icon>
)
const CalculatorIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <rect height="17" rx="3" stroke="currentColor" strokeWidth="1.6" width="15" x="4.5" y="3.5" />
    <path d="M8 8h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
  </Icon>
)
const TimerIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M9 3h6M12 3v3M18.4 7.6l1-1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
    <circle cx="12" cy="14" r="7" stroke="currentColor" strokeWidth="1.6" />
    <path d="M12 10v4l2.5 1.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
  </Icon>
)
const MoonIcon = () => (
  <Icon size={15}>
    <path d="M19 15.6A7.5 7.5 0 0 1 8.4 5a7.5 7.5 0 1 0 10.6 10.6Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" />
  </Icon>
)
const SunIcon = () => (
  <Icon size={15}>
    <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
    <path d="M12 2.5v2M12 19.5v2M21.5 12h-2M4.5 12h-2M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4M18.7 18.7l-1.4-1.4M6.7 6.7 5.3 5.3" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
  </Icon>
)
const PlayIcon = () => (
  <Icon size={16}>
    <path d="m9 7 8 5-8 5V7Z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.2" />
  </Icon>
)
const PauseIcon = () => (
  <Icon size={16}>
    <path d="M9 7v10M15 7v10" stroke="currentColor" strokeLinecap="round" strokeWidth="2.4" />
  </Icon>
)
const NextIcon = () => (
  <Icon size={15}>
    <path d="M17 7v10M7 8l7 4-7 4V8Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" />
  </Icon>
)
const PrevIcon = () => (
  <Icon size={15}>
    <path d="M7 7v10M17 8l-7 4 7 4V8Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" />
  </Icon>
)
const BackspaceIcon = () => (
  <Icon size={16}>
    <path d="M9.5 6.5h9a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-9L4 12l5.5-5.5Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" />
    <path d="m12.5 10 4 4m0-4-4 4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
  </Icon>
)
const Forward10Icon = () => (
  <Icon size={16}>
    <path d="M19 13a7 7 0 1 1-2.05-4.95L19 10" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
    <path d="M19 6v4h-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
    <text fill="currentColor" fontSize="6.5" fontWeight="700" textAnchor="middle" x="12" y="14.5">10</text>
  </Icon>
)
const Rewind10Icon = () => (
  <Icon size={16}>
    <path d="M5 13a7 7 0 1 0 2.05-4.95L5 10" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
    <path d="M5 6v4h4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
    <text fill="currentColor" fontSize="6.5" fontWeight="700" textAnchor="middle" x="12" y="14.5">10</text>
  </Icon>
)
const VolumeIcon = ({ muted }: { muted: boolean }) => (
  <Icon size={13}>
    <path d="M11 5 6 9H3v6h3l5 4V5Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.7" />
    {muted ? (
      <path d="m16 9 5 6m0-6-5 6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
    ) : (
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
    )}
  </Icon>
)
const NotesIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M6 4h9l4 4v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" />
    <path d="M9 11h6M9 15h4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
  </Icon>
)


const TABS: { id: Tool; label: string; Icon: (p: IconProps) => ReactNode }[] = [
  { id: 'music', label: 'Music', Icon: MusicIcon },
  { id: 'calculator', label: 'Calculator', Icon: CalculatorIcon },
  { id: 'timer', label: 'Focus timer', Icon: TimerIcon },
  { id: 'notes', label: 'Quick notes', Icon: NotesIcon },
]

/* ───────────────────── media: event-driven, no polling ───────────────────── */
function useMedia() {
  const [sessions, setSessions] = useState<MediaInfo[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const anchor = useRef<Anchor>({ pos: 0, at: 0 })

  useEffect(() => {
    if (!IN_TAURI) return
    let disposed = false
    let gotEvent = false
    let unlisten: (() => void) | undefined
    const apply = (list: MediaInfo[]) => {
      setSessions(list)
      setActiveIdx((prev) => {
        const nextIdx = list.length === 0 ? 0 : Math.min(prev, list.length - 1)
        const cur = list[nextIdx]
        if (cur) anchor.current = { pos: cur.positionSecs, at: performance.now() }
        return nextIdx
      })
    }
    listen<MediaInfo[]>('media-changed', (e) => {
      gotEvent = true
      apply(e.payload)
    }).then((un) => (disposed ? un() : (unlisten = un)))
    invoke<MediaInfo[]>('get_media_sessions')
      .then((list) => !gotEvent && apply(list))
      .catch(() => { })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  const current = sessions[activeIdx] ?? EMPTY_MEDIA
  useEffect(() => {
    anchor.current = { pos: current.positionSecs, at: performance.now() }
  }, [activeIdx, current.sessionId, current.positionSecs])

  return { sessions, activeIdx, setActiveIdx, info: current, anchor }
}

type ShowMeta = { poster: string | null; subtitle: string }
const metaCache = new Map<string, ShowMeta>()

function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*\|\s*(Disney\+|Netflix|Prime Video|Hulu|Max|Apple TV\+?)$/i, '')
    .replace(/\s*-\s*(Watch|Stream).*$/i, '')
    .trim()
}

type LyricLine = { time: number; text: string }
type LyricSearchResult = { syncedLyrics?: string | null; plainLyrics?: string | null }
const lyricsCache = new Map<string, LyricLine[]>()

function cleanLyricsTrackName(title: string): string {
  return title
    .replace(/\s*\(feat\.[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s*-\s*remastered(?:\s+\d{4})?\s*$/i, '')
    .trim()
}

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of lrc.split('\n')) {
    const m = raw.match(/\[(\d+):(\d+(?:\.\d+)?)\](.*)/)
    if (!m) continue
    const time = Number(m[1]) * 60 + Number(m[2])
    const text = m[3].trim()
    if (text) lines.push({ time, text })
  }
  return lines
}

function useSyncedLyrics(info: MediaInfo, enabled: boolean): { lines: LyricLine[]; loading: boolean } {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!enabled || !info.hasSession || !info.title) {
      setLines([])
      setLoading(false)
      return
    }
    const key = `${info.title.toLowerCase()}::${info.artist.toLowerCase()}`
    const cached = lyricsCache.get(key)
    if (cached) {
      setLines(cached)
      setLoading(false)
      return
    }

    let cancelled = false
    setLines([])
    setLoading(true)

    const base = 'https://' + 'lrclib.net/api'
    const cleanTrack = cleanLyricsTrackName(info.title)
    const primaryArtist = info.artist.split(/[,&]/)[0].trim()

    const fetchExact = (): Promise<LyricSearchResult | null> => {
      const p = new URLSearchParams({ track_name: cleanTrack, artist_name: primaryArtist })
      if (info.durationSecs > 0) p.set('duration', String(Math.round(info.durationSecs)))
      return fetch(`${base}/get?${p.toString()}`).then((r) => (r.ok ? r.json() : null))
    }

    const fetchSearch = (): Promise<LyricSearchResult[]> => {
      const p = new URLSearchParams({ track_name: cleanTrack, artist_name: primaryArtist })
      return fetch(`${base}/search?${p.toString()}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((list) => (Array.isArray(list) ? list : []))
    }

    const fetchPlainFallback = (): Promise<string | null> => {
      const ovh = 'https://' + 'api.lyrics.ovh/v1/'
      return fetch(`${ovh}${encodeURIComponent(primaryArtist)}/${encodeURIComponent(cleanTrack)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (typeof d?.lyrics === 'string' && d.lyrics.trim() ? d.lyrics : null))
        .catch(() => null)
    }

    fetchExact()
      .then(async (exact) => {
        if (cancelled) return
        let hit: LyricSearchResult | null = exact
        if (!hit || (!hit.syncedLyrics && !hit.plainLyrics)) {
          const list = await fetchSearch()
          if (cancelled) return
          const artistLower = primaryArtist.toLowerCase()
          const matched = list.filter((x: any) =>
            typeof x?.artistName === 'string' && x.artistName.toLowerCase().includes(artistLower)
          )
          const pool = matched.length > 0 ? matched : list
          hit = pool.find((x) => x.syncedLyrics) ?? pool.find((x) => x.plainLyrics) ?? null
        }

        let plainFallback: string | null = null
        if (!hit || (!hit.syncedLyrics && !hit.plainLyrics)) {
          plainFallback = await fetchPlainFallback()
          if (cancelled) return
        }

        const rawPlain = hit?.plainLyrics ?? plainFallback
        const parsed = hit?.syncedLyrics
          ? parseLrc(hit.syncedLyrics)
          : rawPlain
            ? rawPlain
              .replace(/^Paroles de la chanson.*\n?/i, '')
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
              .map((text) => ({ time: -1, text }))
            : []
        lyricsCache.set(key, parsed)
        setLines(parsed)
      })
      .catch(() => {
        if (!cancelled) setLines([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, info.hasSession, info.title, info.artist, info.durationSecs])

  return { lines, loading }
}

function useShowMeta(info: MediaInfo): ShowMeta {
  const [meta, setMeta] = useState<ShowMeta>({ poster: null, subtitle: '' })

  useEffect(() => {
    const platform = detectPlatform(info)
    const isDrm = platform === 'netflix' || platform === 'disney'
    if (!info.hasSession || !isDrm || !info.title) {
      setMeta({ poster: null, subtitle: '' })
      return
    }
    const query = cleanTitle(info.title)
    if (!query) return

    const cached = metaCache.get(query.toLowerCase())
    if (cached) {
      setMeta(cached)
      return
    }

    let cancelled = false
    fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (cancelled) return
        const data = Array.isArray(list) ? list[0]?.show : null
        const poster: string | null = data?.image?.medium ?? data?.image?.original ?? null
        const genres: string[] = Array.isArray(data?.genres) ? data.genres.slice(0, 2) : []
        const year = typeof data?.premiered === 'string' ? data.premiered.slice(0, 4) : ''
        const subtitle = [year, ...genres].filter(Boolean).join(' · ')
        const res = { poster, subtitle }
        metaCache.set(query.toLowerCase(), res)
        setMeta(res)
      })
      .catch(() => { })

    return () => {
      cancelled = true
    }
  }, [info.hasSession, info.title, info.artist, info.sourceApp])

  return meta
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/* ───────────────────────── focus timer ───────────────────────── */
const PRESETS = [15, 25, 45, 60]
const MIN_MINS = 5
const MAX_MINS = 180
const STEP_MINS = 5
const RING_C = 2 * Math.PI * 40

const loadMins = () => {
  try {
    const v = Number(localStorage.getItem('zair-focus-mins'))
    if (Number.isFinite(v) && v >= MIN_MINS && v <= MAX_MINS) return Math.round(v)
  } catch { /* storage unavailable */ }
  return 25
}

const fmtClock = (s: number) => {
  const sec = Math.floor(Math.max(0, s))
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h > 0 ? `${h}:${pad(m)}:${pad(sec % 60)}` : `${pad(m)}:${pad(sec % 60)}`
}

function useFocusTimer() {
  const [total, setTotal] = useState(() => loadMins() * 60)
  const [remaining, setRemaining] = useState(total)
  const [running, setRunning] = useState(false)
  const [session, setSession] = useState(1)
  const endAt = useRef(0)

  // One wake-up per second, aligned to the second boundary; zero wake-ups while paused.
  useEffect(() => {
    if (!running) return
    let id = 0
    const schedule = () => {
      id = window.setTimeout(tick, ((endAt.current - Date.now()) % 1000) + 10)
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0) {
        setRunning(false)
        setSession((s) => s + 1)
        return
      }
      schedule()
    }
    schedule()
    return () => window.clearTimeout(id)
  }, [running])

  const setMins = (m: number) => {
    if (running) return
    const mins = Math.min(MAX_MINS, Math.max(MIN_MINS, Math.round(m)))
    setTotal(mins * 60)
    setRemaining(mins * 60)
    try { localStorage.setItem('zair-focus-mins', String(mins)) } catch { /* ignore */ }
  }
  const toggle = () => {
    if (running) return setRunning(false)
    const base = remaining === 0 ? total : remaining
    setRemaining(base)
    endAt.current = Date.now() + base * 1000
    setRunning(true)
  }
  const reset = () => {
    setRunning(false)
    setRemaining(total)
  }
  return { remaining, total, running, session, toggle, reset, setMins }
}

/* ───────────────── calculator: pure state machine, no eval() ───────────────── */
type Op = '+' | '−' | '×' | '÷'
const OPS: Op[] = ['+', '−', '×', '÷']
type Calc = { lhs: string; op: Op | null; rhs: string; done: boolean; lastExpr: string }
type CalcAct =
  | { t: 'digit'; v: string }
  | { t: 'dot' }
  | { t: 'op'; v: Op }
  | { t: 'eq' }
  | { t: 'clear' }
  | { t: 'back' }

const CALC0: Calc = { lhs: '0', op: null, rhs: '', done: false, lastExpr: '' }
const fmtNum = (n: number) => (Number.isFinite(n) ? String(Number(n.toPrecision(12))) : 'Error')

function compute(a: number, op: Op, b: number) {
  switch (op) {
    case '+': return a + b
    case '−': return a - b
    case '×': return a * b
    case '÷': return b === 0 ? NaN : a / b
  }
}

function calcReducer(s: Calc, a: CalcAct): Calc {
  if (a.t === 'clear') return CALC0
  const st = s.lhs === 'Error' ? CALC0 : s

  switch (a.t) {
    case 'digit': {
      if (st.done && !st.op) return { lhs: a.v, op: null, rhs: '', done: false, lastExpr: '' }
      if (!st.op) {
        if (st.lhs.replace(/[-.]/g, '').length >= 12) return st
        return { ...st, lhs: st.lhs === '0' ? a.v : st.lhs + a.v }
      }
      if (st.rhs.replace(/[-.]/g, '').length >= 12) return st
      return { ...st, rhs: st.rhs === '0' ? a.v : st.rhs + a.v }
    }
    case 'dot': {
      if (st.done && !st.op) return { lhs: '0.', op: null, rhs: '', done: false, lastExpr: '' }
      if (!st.op) return st.lhs.includes('.') ? st : { ...st, lhs: st.lhs + '.' }
      if (st.rhs === '') return { ...st, rhs: '0.' }
      return st.rhs.includes('.') ? st : { ...st, rhs: st.rhs + '.' }
    }
    case 'back': {
      if (st.done && !st.op) return CALC0
      if (st.op) {
        if (st.rhs.length > 0) return { ...st, rhs: st.rhs.slice(0, -1) }
        return { ...st, op: null }
      }
      const next = st.lhs.slice(0, -1)
      return { ...st, lhs: next === '' || next === '-' ? '0' : next }
    }
    case 'op': {
      if (st.op && st.rhs !== '') {
        const res = compute(Number(st.lhs), st.op, Number(st.rhs))
        if (!Number.isFinite(res)) return { ...CALC0, lhs: 'Error' }
        return { lhs: fmtNum(res), op: a.v, rhs: '', done: false, lastExpr: '' }
      }
      return { ...st, op: a.v, done: false, lastExpr: '' }
    }
    case 'eq': {
      if (!st.op || st.rhs === '') return st
      const res = compute(Number(st.lhs), st.op, Number(st.rhs))
      if (!Number.isFinite(res)) return { ...CALC0, lhs: 'Error' }
      return {
        lhs: fmtNum(res),
        op: null,
        rhs: '',
        done: true,
        lastExpr: `${group(st.lhs)} ${st.op} ${group(st.rhs)} =`,
      }
    }
  }
}

const group = (s: string) => {
  if (!s || s === 'Error' || s.includes('e')) return s
  const neg = s.startsWith('-')
  const [i, f] = s.replace('-', '').split('.')
  return `${neg ? '-' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f !== undefined ? '.' + f : ''}`
}

const KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '+', '=']
const KEY_OPS: Record<string, Op> = { '+': '+', '-': '−', '*': '×', x: '×', '/': '÷' }

/* ─────────────────────────────── views ─────────────────────────────── */
function DormantNotch({ hasMedia, onWake }: { hasMedia: boolean; onWake: () => void }) {
  return (
    <div
      aria-label="Expand ZAIR"
      className="notch"
      onClick={onWake}
      onMouseEnter={onWake}
      title="Hover or click to open ZAIR"
    >
      <span className={`dot ${hasMedia ? 'live' : ''}`} />
      <span className="dot" />
      <span className="dot" />
      <span className="dot" />
    </div>
  )
}

function Pill({ onGo }: { onGo: (v: Tool) => void }) {
  return (
    <div className="pill" data-tauri-drag-region>
      {TABS.map((t, i) => (
        <Fragment key={t.id}>
          {i > 0 && <i data-tauri-drag-region />}
          <button aria-label={t.label} className="ico" onClick={() => onGo(t.id)}>
            <t.Icon size={16} />
          </button>
        </Fragment>
      ))}
    </div>
  )
}

function Nav({ active, theme, onGo, onTheme }: { active: Tool; theme: Theme; onGo: (v: Tool) => void; onTheme: () => void }) {
  return (
    <div className="nav" data-tauri-drag-region>
      <div className="tabs">
        {TABS.map((t) => (
          <button
            aria-label={t.label}
            className={`ico ${active === t.id ? 'on' : ''}`}
            key={t.id}
            onClick={() => onGo(t.id)}
          >
            <t.Icon size={15} />
          </button>
        ))}
      </div>
      <button aria-label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'} className="ico" onClick={onTheme}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
    </div>
  )
}

function detectPlatform(info: MediaInfo): 'netflix' | 'disney' | 'spotify' | 'youtube' | null {
  const hay = `${info.title} ${info.artist} ${info.sourceApp}`.toLowerCase()
  if (hay.includes('netflix')) return 'netflix'
  if (hay.includes('disney')) return 'disney'
  if (hay.includes('spotify')) return 'spotify'
  if (hay.includes('youtube')) return 'youtube'
  return null
}

/** Real artwork when available; platform badge (Netflix/Disney+/Spotify/YT) or yellow glyph otherwise. */
function Art({ info, posterOverride }: { info: MediaInfo; posterOverride?: string | null }) {
  const platform = detectPlatform(info)
  const isDrmPlatform = platform === 'netflix' || platform === 'disney'
  const src = posterOverride ?? (isDrmPlatform ? null : info.thumbnail)
  const [okSrc, setOkSrc] = useState<string | null>(null)
  const [badSrc, setBadSrc] = useState<string | null>(null)
  const usable = src !== null && badSrc !== src
  const ready = usable && okSrc === src

  return (
    <div
      className="art"
      aria-hidden="true"
      style={
        platform === 'netflix'
          ? { background: '#141414', boxShadow: '0 4px 10px rgba(229, 9, 20, 0.25)' }
          : platform === 'disney'
            ? { background: 'linear-gradient(135deg, #0b1e48 0%, #113ccf 100%)', boxShadow: '0 4px 10px rgba(17, 60, 207, 0.3)' }
            : platform === 'spotify'
              ? { background: '#121212', boxShadow: '0 4px 10px rgba(29, 185, 84, 0.25)' }
              : platform === 'youtube'
                ? { background: '#18181b', boxShadow: '0 4px 10px rgba(255, 0, 0, 0.25)' }
                : undefined
      }
    >
      {!ready && platform === 'netflix' && (
        <span style={{ color: '#E50914', fontSize: 30, fontWeight: 900, letterSpacing: '-0.05em' }}>N</span>
      )}
      {!ready && platform === 'disney' && (
        <span style={{ color: '#ffffff', fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>D+</span>
      )}
      {!ready && platform === 'spotify' && (
        <svg height="32" viewBox="0 0 24 24" width="32">
          <circle cx="12" cy="12" fill="#1DB954" r="10" />
          <path d="M7.5 9.8c3.2-.9 6.8-.6 9.6 1.1M8.2 12.7c2.6-.7 5.5-.5 7.8.9M8.9 15.4c2-.5 4.2-.4 6 .7" fill="none" stroke="#121212" strokeLinecap="round" strokeWidth="1.7" />
        </svg>
      )}
      {!ready && platform === 'youtube' && (
        <svg height="30" viewBox="0 0 24 24" width="30">
          <rect fill="#FF0000" height="14" rx="3.5" width="20" x="2" y="5" />
          <path d="m10 9 5.5 3-5.5 3V9Z" fill="#ffffff" />
        </svg>
      )}
      {!ready && !platform && (
        <svg height="62" viewBox="0 0 62 62" width="62">
          <path d="M14 14 40 46M22 10 48 42" stroke="#3b2a05" strokeLinecap="round" strokeOpacity=".8" strokeWidth="3" />
          <circle cx="45" cy="17" fill="#fff8d6" r="2.5" />
        </svg>
      )}
      {usable && (
        <img
          alt=""
          className={ready ? 'ready' : ''}
          decoding="async"
          draggable={false}
          key={src}
          onError={() => setBadSrc(src)}
          onLoad={() => setOkSrc(src)}
          src={src}
        />
      )}
    </div>
  )
}

function MusicView({
  sessions,
  activeIdx,
  setActiveIdx,
  info,
  anchor,
  onLyricsVisibilityChange,
}: {
  sessions: MediaInfo[]
  activeIdx: number
  setActiveIdx: Dispatch<React.SetStateAction<number>>
  info: MediaInfo
  anchor: { current: Anchor }
  onLyricsVisibilityChange: (open: boolean, expanded: boolean) => void
}) {
  const off = !info.hasSession
  const platform = detectPlatform(info)
  const isDrmStream = platform === 'netflix' || platform === 'disney'
  const isVideoPlatform = isDrmStream || platform === 'youtube' || info.durationSecs > 900
  const useSeekControls = !off && (isVideoPlatform || !info.canSkip)

  const showMeta = useShowMeta(info)
  const displayTitle = isDrmStream ? cleanTitle(info.title) : info.title
  const displaySub = isDrmStream ? showMeta.subtitle || info.artist : info.artist
  const fill = useRef<HTMLSpanElement>(null)
  const clock = useRef<HTMLSpanElement>(null)

  const [vol, setVol] = useState(Math.round((info.volume ?? 1) * 100))
  const volTimer = useRef(0)
  const dragStartX = useRef<number | null>(null)
  const wheelLock = useRef(0)

  const [showLyrics, setShowLyrics] = useState(false)
  const [activeLine, setActiveLine] = useState(0)
  const lyricsBoxRef = useRef<HTMLDivElement>(null)
  const canHaveLyrics = !off && !isVideoPlatform
  const { lines: lyricLines, loading: lyricsLoading } = useSyncedLyrics(info, showLyrics && canHaveLyrics)
  const hasTimedLyrics = lyricLines.length > 0 && lyricLines[0].time >= 0
  const lyricsExpanded = showLyrics && canHaveLyrics && (lyricsLoading || lyricLines.length > 0)

  useEffect(() => {
    onLyricsVisibilityChange(showLyrics && canHaveLyrics, lyricsExpanded)
  }, [showLyrics, canHaveLyrics, lyricsExpanded, onLyricsVisibilityChange])

  useEffect(() => {
    setVol(Math.round((info.volume ?? 1) * 100))
  }, [info.sessionId, info.volume])

  useEffect(() => {
    if (isDrmStream) {
      if (clock.current) clock.current.textContent = ''
      return
    }
    const { isPlaying, hasSession, durationSecs } = info
    let raf = 0
    let lastStep = -1
    let lastSec = -1
    const paint = () => {
      const a = anchor.current
      const elapsed = isPlaying ? (performance.now() - a.at) / 1000 : 0
      const pos = Math.min(durationSecs, a.pos + elapsed)
      if (hasTimedLyrics) {
        let idx = 0
        for (let i = 0; i < lyricLines.length; i++) {
          if (pos + 0.25 >= lyricLines[i].time) idx = i
          else break
        }
        setActiveLine((prev) => {
          if (prev !== idx) {
            const el = lyricsBoxRef.current?.children[idx] as HTMLElement | undefined
            el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
          }
          return idx
        })
      }
      const p = durationSecs > 0 ? pos / durationSecs : 0
      const step = Math.round(p * 1000)
      if (fill.current && step !== lastStep) {
        fill.current.style.transform = `scaleX(${p})`
        lastStep = step
      }
      const sec = Math.floor(pos)
      if (clock.current && sec !== lastSec) {
        clock.current.textContent = fmtTime(pos)
        lastSec = sec
      }
      if (isPlaying && hasSession && pos < durationSecs) raf = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(raf)
  }, [info, anchor, isDrmStream, lyricLines])

  const stepSession = (dir: 1 | -1) => {
    if (sessions.length <= 1) return
    setActiveIdx((i) => (i + dir + sessions.length) % sessions.length)
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (sessions.length <= 1) return
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0
    if (Math.abs(delta) < 15) return
    const now = performance.now()
    if (now - wheelLock.current < 260) return
    wheelLock.current = now
    stepSession(delta > 0 ? 1 : -1)
  }

  const handleVolume = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct))
    setVol(clamped)
    if (off) return
    window.clearTimeout(volTimer.current)
    volTimer.current = window.setTimeout(() => {
      void call('set_app_volume', { sessionId: info.sessionId, volume: clamped / 100 })
    }, 45)
  }

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!info.hasSession || info.durationSecs <= 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    void call('seek_to', { sessionId: info.sessionId, position: ratio * info.durationSecs })
  }

  return (
    <div
      className={`music-wrap ${sessions.length > 1 ? 'has-sessions' : ''}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button, input, .track')) return
        dragStartX.current = e.clientX
      }}
      onPointerUp={(e) => {
        if (dragStartX.current === null) return
        const dx = e.clientX - dragStartX.current
        dragStartX.current = null
        if (Math.abs(dx) > 36) stepSession(dx < 0 ? 1 : -1)
      }}
      onWheel={handleWheel}
    >
      <div className={`body ${lyricsExpanded ? 'lyrics-mode' : ''}`}>
        <Art info={info} posterOverride={isDrmStream ? showMeta.poster : undefined} />
        <div className="info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <p className="title" style={{ flex: 1 }}>
              {off ? 'Nothing playing' : displayTitle || 'Unknown track'}
            </p>
            {canHaveLyrics && (
              <button
                className={`lyrics-toggle ${showLyrics ? 'on' : ''}`}
                onClick={() => setShowLyrics((v) => !v)}
                title="Toggle synced lyrics"
              >
                LYRICS
              </button>
            )}
          </div>
          <p className="artist">{off ? 'Start a player to see it here' : displaySub}</p>

          {showLyrics && canHaveLyrics ? (
            lyricsLoading ? (
              <div className="lyrics-box">
                <span className="lyric-empty">Fetching lyrics...</span>
              </div>
            ) : lyricLines.length === 0 ? (
              <span className="lyric-empty no-lyrics">No lyrics found</span>
            ) : (
              <div className="lyrics-box" ref={lyricsBoxRef}>
                {lyricLines.map((l, i) => (
                  <p className={`lyric-line ${hasTimedLyrics && i === activeLine ? 'active' : ''}`} key={`${l.time}-${i}`}>
                    {l.text}
                  </p>
                ))}
              </div>
            )
          ) : (
            <>
              {isDrmStream ? (
                <div className="progress">
                  <span style={{ color: 'var(--accent-ink)', letterSpacing: '0.1em', fontSize: 8.5, fontWeight: 700 }}>
                    ● STREAMING · {platform?.toUpperCase()}
                  </span>
                </div>
              ) : (
                <div className="progress">
                  <span className="t-l" ref={clock} />
                  <div
                    className="track"
                    onClick={handleSeek}
                    style={{ cursor: off ? 'default' : 'pointer', height: 5 }}
                    title="Click to seek"
                  >
                    <span className="fill" ref={fill} />
                  </div>
                  <span className="t-r">{fmtClock(info.durationSecs)}</span>
                </div>
              )}
              {!off && (
                <div className="vol-row">
                  <button
                    aria-label={vol === 0 ? 'Unmute app' : 'Mute app'}
                    className="vol-btn"
                    onClick={() => handleVolume(vol === 0 ? 80 : 0)}
                  >
                    <VolumeIcon muted={vol === 0} />
                  </button>
                  <input
                    aria-label="App volume"
                    className="vol-slider"
                    max={100}
                    min={0}
                    onChange={(e) => handleVolume(Number(e.target.value))}
                    type="range"
                    value={vol}
                  />
                  <span className="vol-pct">{vol}%</span>
                </div>
              )}
            </>
          )}
        </div>
        <div className="controls">
          {!isDrmStream && (
            <button
              aria-label={useSeekControls ? 'Rewind 10 seconds' : 'Previous track'}
              className="skip"
              disabled={off}
              onClick={() =>
                useSeekControls
                  ? call('seek_by', { sessionId: info.sessionId, delta: -10 })
                  : call('prev_track', { sessionId: info.sessionId })
              }
            >
              {useSeekControls ? <Rewind10Icon /> : <PrevIcon />}
            </button>
          )}
          <button
            aria-label={info.isPlaying ? 'Pause' : 'Play'}
            className="play"
            disabled={off}
            onClick={() => call('toggle_play_pause', { sessionId: info.sessionId })}
          >
            {info.isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          {!isDrmStream && (
            <button
              aria-label={useSeekControls ? 'Forward 10 seconds' : 'Next track'}
              className="skip"
              disabled={off}
              onClick={() =>
                useSeekControls
                  ? call('seek_by', { sessionId: info.sessionId, delta: 10 })
                  : call('next_track', { sessionId: info.sessionId })
              }
            >
              {useSeekControls ? <Forward10Icon /> : <NextIcon />}
            </button>
          )}
        </div>
      </div>
      {sessions.length > 1 && (
        <div className="session-dots">
          {sessions.map((s, idx) => (
            <button
              aria-label={`Switch to ${s.title || s.sourceApp}`}
              className={`s-dot ${idx === activeIdx ? 'on' : ''}`}
              key={s.sessionId}
              onClick={() => setActiveIdx(idx)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function CalculatorView({ calc, dispatch }: { calc: Calc; dispatch: Dispatch<CalcAct> }) {
  const press = (k: string) => {
    if (/^\d$/.test(k)) dispatch({ t: 'digit', v: k })
    else if (k === '.') dispatch({ t: 'dot' })
    else if (k === '=') dispatch({ t: 'eq' })
    else dispatch({ t: 'op', v: k as Op })
  }

  const display = calc.op
    ? `${group(calc.lhs)} ${calc.op}${calc.rhs ? ` ${group(calc.rhs)}` : ''}`
    : group(calc.lhs)
  const size = display.length > 11 ? 'sm' : display.length > 7 ? 'md' : ''

  return (
    <div className="body calc">
      <div className="readout">
        <div className="screen">
          <span className="expr">{calc.lastExpr}</span>
          <strong className={`result ${size}`}>{display}</strong>
        </div>
        <div className="fnrow">
          <button aria-label="Clear" className="key fn clear" onClick={() => dispatch({ t: 'clear' })}>
            C
          </button>
          <button aria-label="Backspace" className="key fn" onClick={() => dispatch({ t: 'back' })}>
            <BackspaceIcon />
          </button>
        </div>
      </div>
      <div className="pad">
        {KEYS.map((k) => (
          <button
            aria-label={k === '=' ? 'Equals' : k}
            className={`key ${k === '=' ? 'eq' : OPS.includes(k as Op) ? 'op' : ''}`}
            key={k}
            onClick={() => press(k)}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  )
}

function TimerView({ t }: { t: ReturnType<typeof useFocusTimer> }) {
  const [picking, setPicking] = useState(false)
  const open = picking && !t.running
  const mins = t.total / 60
  const time = fmtClock(t.remaining)
  const label = t.running ? 'PAUSE' : t.remaining < t.total && t.remaining > 0 ? 'RESUME' : 'START'

  return (
    <div className="body">
      <div className="ring">
        <svg viewBox="0 0 92 92">
          <circle className="base" cx="46" cy="46" r="40" />
          <circle
            className="prog"
            cx="46"
            cy="46"
            r="40"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - t.remaining / t.total)}
          />
        </svg>
        <button
          aria-expanded={open}
          aria-label="Set focus duration"
          className={`ring-time ${open ? 'on' : ''}`}
          disabled={t.running}
          onClick={() => setPicking((p) => !p)}
        >
          <strong className={time.length > 5 ? 'long' : ''}>{time}</strong>
          <span>{open ? 'DONE' : 'FOCUS'}</span>
        </button>
      </div>

      {open ? (
        <div className="picker">
          <div className="presets">
            {PRESETS.map((m) => (
              <button className={`chip ${mins === m ? 'on' : ''}`} key={m} onClick={() => t.setMins(m)}>
                {m}m
              </button>
            ))}
          </div>
          <div className="stepper">
            <button
              aria-label="Minus 5 minutes"
              className="chip"
              disabled={mins <= MIN_MINS}
              onClick={() => t.setMins(mins - STEP_MINS)}
            >
              −5m
            </button>
            <span className="mins">
              <strong>{mins}</strong> min
            </span>
            <button
              aria-label="Plus 5 minutes"
              className="chip"
              disabled={mins >= MAX_MINS}
              onClick={() => t.setMins(mins + STEP_MINS)}
            >
              +5m
            </button>
          </div>
        </div>
      ) : (
        <div className="tcopy">
          <span className="session">SESSION {String(t.session).padStart(2, '0')}</span>
          <h3>Make it count.</h3>
          <p>Silence the noise. One task at a time.</p>
        </div>
      )}

      <div className="tactions">
        <button
          className="tbtn start"
          onClick={() => {
            setPicking(false)
            t.toggle()
          }}
        >
          {label}
        </button>
        <button className="tbtn" onClick={t.reset}>RESET</button>
      </div>
    </div>
  )
}

/* ──────────────────────────────── app ──────────────────────────────── */
function initialTheme(): Theme {
  try {
    const t = localStorage.getItem('zair-theme')
    if (t === 'dark' || t === 'light') return t
  } catch { /* storage unavailable */ }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function NotesView({ html, onChange }: { html: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== html) {
      ref.current.innerHTML = html
    }
  }, [])

  const sync = () => {
    if (ref.current) onChange(ref.current.innerHTML)
  }

  const toggleQuote = () => {
    const sel = window.getSelection()
    let node: Node | null = sel?.anchorNode ?? null
    let insideQuote = false
    while (node && node !== ref.current) {
      if ((node as HTMLElement).tagName === 'BLOCKQUOTE') {
        insideQuote = true
        break
      }
      node = node.parentNode
    }
    document.execCommand('formatBlock', false, insideQuote ? 'DIV' : 'BLOCKQUOTE')
    sync()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase()
      if (k === 'b' || k === 'i' || k === 'u') {
        e.preventDefault()
        const cmd = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline'
        document.execCommand(cmd, false)
        sync()
      } else if (k === 'q') {
        e.preventDefault()
        toggleQuote()
      }
    }
  }

  const copyAll = async () => {
    const text = ref.current?.innerText.trim() ?? ''
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch { /* ignore */ }
  }

  const pasteText = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text || !ref.current) return
      ref.current.focus()
      document.execCommand('insertText', false, text)
      sync()
    } catch { /* ignore */ }
  }

  const clearNote = () => {
    if (ref.current) ref.current.innerHTML = ''
    onChange('')
  }

  return (
    <div className="body notes">
      <div className="note-box">
        <div
          aria-label="Quick notes"
          className="note-editor"
          contentEditable
          data-placeholder="Type quick notes... (Ctrl+B, I, U, Q)"
          onInput={sync}
          onKeyDown={onKeyDown}
          ref={ref}
          role="textbox"
          spellCheck={false}
        />
        <div className="note-hint">
          <span>Ctrl+B · I · U · Q Quote</span>
          <div className="note-actions">
            {html && (
              <button className="note-act" onClick={copyAll} type="button">
                {copied ? 'COPIED!' : 'COPY'}
              </button>
            )}
            <button className="note-act" onClick={pasteText} type="button">
              PASTE
            </button>
            {html && (
              <button className="note-act" onClick={clearNote} type="button">
                CLEAR
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [view, setView] = useState<View>('compact') // requested view
  const [shown, setShown] = useState<View>('compact') // content actually rendered
  const [sucking, setSucking] = useState(false)
  const collapseTimer = useRef(0)
  const [lyricsOpen, setLyricsOpen] = useState(false)
  const [lyricsExpanded, setLyricsExpanded] = useState(false)
  const [noteHtml, setNoteHtml] = useState('') 
  const { sessions, activeIdx, setActiveIdx, info, anchor } = useMedia()
  const timer = useFocusTimer()
  const [calc, dispatch] = useReducer(calcReducer, CALC0)
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    try { localStorage.setItem('zair-theme', theme) } catch { /* ignore */ }
  }, [theme])

  const show = useCallback((v: View) => {
    window.clearTimeout(collapseTimer.current)
    if (v !== 'music') {
      setLyricsOpen(false)
      setLyricsExpanded(false)
    }
    setView(v)
    if (v === 'compact' || v === 'dormant') {
      setSucking(true)
      void call('resize_island', SIZES[v])
      collapseTimer.current = window.setTimeout(() => {
        setShown(v)
        setSucking(false)
      }, 165)
    } else {
      setSucking(false)
      setShown(v)
      void call('resize_island', SIZES[v])
    }
  }, [])

  const onLyricsVisibilityChange = useCallback((open: boolean, expanded: boolean) => {
    setLyricsOpen(open)
    setLyricsExpanded(expanded)
    void call('resize_island', expanded ? LYRICS_SIZE : SIZES.music)
  }, [])

  // Begitu mouse keluar dari area ZAIR (baik dari mode terbuka maupun 3 tombol),
  // beri jeda 350ms agar tidak kaget, lalu sedot kembali ke 3 titik di atas layar!
  useEffect(() => {
    if (view === 'dormant' || hovered || (view === 'music' && lyricsOpen)) return
    const delay = view === 'compact' ? 1200 : 350
    const id = window.setTimeout(() => show('dormant'), delay)
    return () => window.clearTimeout(id)
  }, [view, hovered, lyricsOpen, show])

  const go = (v: Tool) => show(view === v ? 'compact' : v)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        show('compact')
        return
      }
      if (view !== 'calculator' || e.ctrlKey || e.metaKey || e.altKey) return
      const op = KEY_OPS[e.key]
      if (/^\d$/.test(e.key)) dispatch({ t: 'digit', v: e.key })
      else if (e.key === '.' || e.key === ',') dispatch({ t: 'dot' })
      else if (op) {
        e.preventDefault() // '/' would trigger quick-find
        dispatch({ t: 'op', v: op })
      } else if (e.key === 'Enter' || e.key === '=') dispatch({ t: 'eq' })
      else if (e.key === 'Backspace') dispatch({ t: 'back' })
      else if (e.key === 'Delete' || e.key.toLowerCase() === 'c') dispatch({ t: 'clear' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, show])

  const dim = shown === 'music' && lyricsExpanded ? LYRICS_SIZE : SIZES[shown]
  return (
    <div
      className={`card ${theme} ${shown === 'dormant' ? 'is-notch' : ''} ${sucking ? 'is-sucking' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        className="stage"
        key={shown}
        style={{ width: dim.width - GUTTER * 2, height: dim.height - GUTTER * 2 }}
      >
        {shown === 'dormant' ? (
          <DormantNotch hasMedia={info.isPlaying} onWake={() => show('compact')} />
        ) : shown === 'compact' ? (
          <Pill onGo={go} />
        ) : (
          <>
            <Nav active={shown} onGo={go} onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} theme={theme} />
            {shown === 'music' && <MusicView activeIdx={activeIdx} anchor={anchor} info={info} onLyricsVisibilityChange={onLyricsVisibilityChange} sessions={sessions} setActiveIdx={setActiveIdx} />}
            {shown === 'calculator' && <CalculatorView calc={calc} dispatch={dispatch} />}
            {shown === 'timer' && <TimerView t={timer} />}
            {shown === 'notes' && <NotesView html={noteHtml} onChange={setNoteHtml} />}
          </>
        )}
      </div>
    </div>
  )
}