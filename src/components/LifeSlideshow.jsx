import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, Play, Pause, ChevronLeft, ChevronRight, Images, Gauge, Shuffle, ArrowDownWideNarrow, ArrowUpWideNarrow, Maximize, Minimize } from 'lucide-react'
import { getEntryPhotos, thumbImageUrl } from './MediaViewer.jsx'

// ============================================================
// v4.10: 年表全体の写真スライドショー
// 枚数・期間（年）・並び順（古い順／新しい順／ランダム）・切り替え速度（3段階）を指定して再生。
// 表示が重くならないよう、画面サイズに合った大きさの画像だけを読み込み、
// 次の2枚を先読みし、読み込みが終わってから切り替える。
// ============================================================

const SPEEDS = [
  { key: 'slow', label: 'ゆっくり', ms: 8000 },
  { key: 'normal', label: 'ふつう', ms: 5000 },
  { key: 'fast', label: 'はやい', ms: 3000 },
]
const COUNTS = [10, 30, 50, 100, 0] // 0 = すべて
const PER_ENTRY = [0, 1, 2, 3, 5]    // v4.10.3: 1つの出来事あたりの上限（0 = 制限なし）
const ORDERS = [
  { key: 'asc', label: '古い順', icon: ArrowUpWideNarrow },
  { key: 'desc', label: '新しい順', icon: ArrowDownWideNarrow },
  { key: 'random', label: 'ランダム', icon: Shuffle },
]
const PREFS_KEY = 'jibun-nenpyo-life-slideshow'
const PRELOAD_AHEAD = 2

// v4.10.2: 全画面（ブラウザのフルスクリーン）。iPhoneのSafariなど未対応の環境ではボタンを出さない
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null
const fsSupported = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled)
function enterFullscreen(el) {
  const fn = el.requestFullscreen || el.webkitRequestFullscreen
  if (!fn) return Promise.resolve()
  try { return Promise.resolve(fn.call(el)).catch(() => {}) } catch { return Promise.resolve() }
}
function exitFullscreen() {
  if (!fsElement()) return
  const fn = document.exitFullscreen || document.webkitExitFullscreen
  try { if (fn) Promise.resolve(fn.call(document)).catch(() => {}) } catch { /* noop */ }
}

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {} } catch { return {} }
}
function savePrefs(p) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)) } catch { /* noop */ }
}

// 画面の大きさに合わせた画像サイズ（400px刻み、最大2000px）
function screenImageSize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const px = Math.max(window.innerWidth, window.innerHeight) * dpr
  return Math.min(2000, Math.max(800, Math.ceil(px / 400) * 400))
}

function shuffleArray(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// 読み込み済みの画像URL（同じ画像を何度も読み込まない）
const loadedSet = new Set()
function preloadImage(src) {
  if (!src || loadedSet.has(src)) return Promise.resolve(src)
  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      loadedSet.add(src)
      if (img.decode) img.decode().catch(() => {}).finally(() => resolve(src))
      else resolve(src)
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

// ---- 年表の写真を1列に並べる ----
export function collectTimelinePhotos(entries) {
  const list = []
  entries.forEach((e, entryIdx) => {
    getEntryPhotos(e).forEach((p, i) => {
      list.push({
        key: `${e.id || entryIdx}-${i}`,
        url: p.url,
        year: Number(e.year),
        month: e.month ? Number(e.month) : 0,
        title: e.title,
        category: e.category,
        entryIdx,
        photoIdx: i,
        photoCount: getEntryPhotos(e).length,
      })
    })
  })
  return list.sort((a, b) => a.year - b.year || a.month - b.month || a.entryIdx - b.entryIdx || a.photoIdx - b.photoIdx)
}

// ============================================================
// 設定ダイアログ
// ============================================================
function SetupDialog({ photos, onStart, onClose }) {
  const years = useMemo(() => [...new Set(photos.map(p => p.year))].sort((a, b) => a - b), [photos])
  const prefs = useMemo(loadPrefs, [])
  const [count, setCount] = useState(COUNTS.includes(prefs.count) ? prefs.count : 30)
  const [perEntry, setPerEntry] = useState(PER_ENTRY.includes(prefs.perEntry) ? prefs.perEntry : 0)
  const [order, setOrder] = useState(ORDERS.some(o => o.key === prefs.order) ? prefs.order : 'asc')
  const [speed, setSpeed] = useState(SPEEDS.some(s => s.key === prefs.speed) ? prefs.speed : 'normal')
  const [fromYear, setFromYear] = useState(years[0])
  const [toYear, setToYear] = useState(years[years.length - 1])
  const canFs = useMemo(fsSupported, [])
  const [fullscreen, setFullscreen] = useState(canFs && !!prefs.fullscreen)

  const lo = Math.min(fromYear, toYear)
  const hi = Math.max(fromYear, toYear)
  const inPeriod = photos.filter(p => p.year >= lo && p.year <= hi)
  // 1つの出来事あたりの上限。古い順・新しい順は表紙から順に、ランダムは出来事の中からランダムに選ぶ
  const inRange = useMemo(() => {
    if (!perEntry) return inPeriod
    const byEntry = new Map()
    inPeriod.forEach(p => {
      if (!byEntry.has(p.entryIdx)) byEntry.set(p.entryIdx, [])
      byEntry.get(p.entryIdx).push(p)
    })
    const picked = new Set()
    byEntry.forEach(list => {
      const chosen = order === 'random' ? shuffleArray(list).slice(0, perEntry) : list.slice(0, perEntry)
      chosen.forEach(p => picked.add(p.key))
    })
    return inPeriod.filter(p => picked.has(p.key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, lo, hi, perEntry, order])
  const willShow = count === 0 ? inRange.length : Math.min(count, inRange.length)

  const start = () => {
    savePrefs({ count, perEntry, order, speed, fullscreen })
    let list = inRange
    if (order === 'desc') list = [...list].reverse()
    if (order === 'random') list = shuffleArray(list)
    if (count > 0) list = list.slice(0, count)
    if (list.length === 0) return
    onStart(list, speed, fullscreen)
  }

  const chip = (active) => `px-3 py-1.5 text-xs rounded-full border transition-colors
    ${active ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-ink-200 dark:border-ink-600 text-ink-600 dark:text-ink-300 hover:bg-ink-50 dark:hover:bg-ink-700'}`
  const selectCls = 'px-2 py-1.5 text-sm rounded-lg border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900 text-ink-800 dark:text-ink-100'

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-md text-left bg-white dark:bg-ink-800 rounded-t-2xl sm:rounded-2xl shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100 dark:border-ink-700">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <Images size={16} className="text-indigo-600 dark:text-indigo-400" />写真スライドショー
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700" title="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="px-4 py-4 space-y-4">
          <div>
            <p className="text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">期間</p>
            <div className="flex items-center gap-2 text-sm text-ink-600 dark:text-ink-300">
              <select value={fromYear} onChange={(e) => setFromYear(Number(e.target.value))} className={selectCls}>
                {years.map(y => <option key={y} value={y}>{y}年</option>)}
              </select>
              〜
              <select value={toYear} onChange={(e) => setToYear(Number(e.target.value))} className={selectCls}>
                {years.map(y => <option key={y} value={y}>{y}年</option>)}
              </select>
              {(fromYear !== years[0] || toYear !== years[years.length - 1]) && (
                <button type="button" onClick={() => { setFromYear(years[0]); setToYear(years[years.length - 1]) }}
                  className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline">全期間</button>
              )}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">全体の枚数</p>
            <div className="flex flex-wrap gap-1.5">
              {COUNTS.map(c => (
                <button key={c} type="button" onClick={() => setCount(c)} className={chip(count === c)}>
                  {c === 0 ? 'すべて' : `${c}枚`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">1つの出来事あたりの枚数</p>
            <div className="flex flex-wrap gap-1.5">
              {PER_ENTRY.map(n => (
                <button key={n} type="button" onClick={() => setPerEntry(n)} className={chip(perEntry === n)}>
                  {n === 0 ? '制限なし' : `${n}枚まで`}
                </button>
              ))}
            </div>
            {perEntry > 0 && (
              <p className="text-[11px] text-ink-400 mt-1">
                {order === 'random' ? '各出来事の写真からランダムに選びます' : '各出来事の表紙（1枚目）から順に選びます'}
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">並び順</p>
            <div className="flex flex-wrap gap-1.5">
              {ORDERS.map(o => {
                const Icon = o.icon
                return (
                  <button key={o.key} type="button" onClick={() => setOrder(o.key)} className={`${chip(order === o.key)} flex items-center gap-1`}>
                    <Icon size={13} />{o.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-ink-600 dark:text-ink-300 mb-1.5">切り替え速度</p>
            <div className="flex flex-wrap gap-1.5">
              {SPEEDS.map(s => (
                <button key={s.key} type="button" onClick={() => setSpeed(s.key)} className={chip(speed === s.key)}>
                  {s.label}（{s.ms / 1000}秒）
                </button>
              ))}
            </div>
          </div>

          {canFs && (
            <label className="flex items-center gap-2 text-sm text-ink-700 dark:text-ink-200 cursor-pointer">
              <input type="checkbox" checked={fullscreen} onChange={(e) => setFullscreen(e.target.checked)} className="accent-indigo-600 w-4 h-4" />
              全画面モードで始める
            </label>
          )}

          <p className="text-xs text-ink-500 dark:text-ink-400">
            {lo}年〜{hi}年の写真 {inPeriod.length}枚{perEntry ? `（1出来事${perEntry}枚までで${inRange.length}枚）` : ''}のうち、<strong className="text-ink-800 dark:text-ink-100">{willShow}枚</strong>を表示します
          </p>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 border-t border-ink-100 dark:border-ink-700">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm rounded-lg text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-700">
            キャンセル
          </button>
          <button type="button" onClick={start} disabled={willShow === 0}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
            <Play size={14} />スタート
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// 全画面プレーヤー
// ============================================================
function Player({ slides, initialSpeed, startFullscreen, profile, categories, onClose }) {
  const [index, setIndex] = useState(0)
  const [shown, setShown] = useState(null)   // 表示中の画像URL（読み込み完了したものだけ）
  const [prevShown, setPrevShown] = useState(null) // フェードアウト中の前の画像
  const [playing, setPlaying] = useState(true)
  const [speedKey, setSpeedKey] = useState(initialSpeed)
  const [loading, setLoading] = useState(true)
  const [uiVisible, setUiVisible] = useState(true)
  const size = useMemo(screenImageSize, [])
  const touchX = useRef(null)
  const shownRef = useRef(null)
  const rootRef = useRef(null)
  const canFs = useMemo(fsSupported, [])
  const [isFs, setIsFs] = useState(false)
  const hideTimer = useRef(null)

  const speed = SPEEDS.find(s => s.key === speedKey) || SPEEDS[1]
  const srcOf = useCallback((i) => (slides[i] ? thumbImageUrl(slides[i].url, size) : null), [slides, size])
  const slide = slides[index]

  // 現在の写真を読み込んでから表示し、次の写真を先読み
  useEffect(() => {
    let cancelled = false
    const src = srcOf(index)
    setLoading(!loadedSet.has(src))
    preloadImage(src).then((ok) => {
      if (cancelled) return
      setPrevShown(shownRef.current)
      shownRef.current = ok || src
      setShown(shownRef.current)
      setLoading(false)
      for (let k = 1; k <= PRELOAD_AHEAD; k++) preloadImage(srcOf((index + k) % slides.length))
    })
    return () => { cancelled = true }
  }, [index, srcOf, slides.length])

  // 自動送り（表示が終わってからカウント開始）
  useEffect(() => {
    if (!playing || loading || slides.length <= 1) return
    const t = setTimeout(() => setIndex(i => (i + 1) % slides.length), speed.ms)
    return () => clearTimeout(t)
  }, [playing, loading, index, speed.ms, slides.length])

  const go = useCallback((d) => setIndex(i => (i + d + slides.length) % slides.length), [slides.length])

  const cycleSpeed = () => {
    const i = SPEEDS.findIndex(s => s.key === speedKey)
    const next = SPEEDS[(i + 1) % SPEEDS.length].key
    setSpeedKey(next)
    savePrefs({ ...loadPrefs(), speed: next })
  }

  // 全画面の切り替え（Escや端末の操作で解除された場合も表示を合わせる）
  const toggleFullscreen = useCallback(() => {
    if (fsElement()) exitFullscreen()
    else if (rootRef.current) enterFullscreen(rootRef.current)
  }, [])
  useEffect(() => {
    const onChange = () => setIsFs(!!fsElement())
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    if (startFullscreen && canFs && rootRef.current) enterFullscreen(rootRef.current)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
      exitFullscreen() // スライドショーを閉じたら全画面も解除
    }
  }, [startFullscreen, canFs])

  // 操作がしばらく無いとボタン類を隠す
  const pokeUi = useCallback(() => {
    setUiVisible(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setUiVisible(false), 3500)
  }, [])
  useEffect(() => { pokeUi(); return () => clearTimeout(hideTimer.current) }, [pokeUi])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { if (!fsElement()) onClose() } // 全画面中のEscは全画面の解除だけ
      else if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); pokeUi() }
      else if (e.key === 'ArrowRight') { go(1); pokeUi() }
      else if (e.key === 'ArrowLeft') { go(-1); pokeUi() }
      else if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); pokeUi() }
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [go, onClose, pokeUi, toggleFullscreen])

  const birthYear = parseInt(profile?.birthYear)
  const age = birthYear && slide ? slide.year - birthYear : null
  const cat = slide && categories ? categories[slide.category] : null
  const btn = 'w-10 h-10 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/25 text-white transition-colors'

  return createPortal(
    <div
      ref={rootRef}
      className={`fixed inset-0 z-[60] bg-black select-none ${isFs && !uiVisible ? 'cursor-none' : ''}`}
      onMouseMove={pokeUi}
      onClick={pokeUi}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; pokeUi() }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1)
        touchX.current = null
      }}
    >
      {/* 前の画像（フェードアウト）と現在の画像（フェードイン） */}
      {prevShown && prevShown !== shown && (
        <img key={`p-${prevShown}`} src={prevShown} alt="" draggable={false}
          className="absolute inset-0 w-full h-full object-contain animate-[lifeslide-out_0.7s_ease_forwards]" />
      )}
      {shown && (
        <img key={`c-${shown}`} src={shown} alt={slide?.title || ''} draggable={false}
          className="absolute inset-0 w-full h-full object-contain animate-[lifeslide-in_0.7s_ease]" />
      )}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        </div>
      )}

      {/* 進捗バー */}
      <div className="absolute top-0 inset-x-0 h-1 bg-white/10">
        {playing && !loading && slides.length > 1 ? (
          <div key={`${index}-${speedKey}`} className="h-full bg-white/70"
            style={{ animation: `lifeslide-progress ${speed.ms}ms linear forwards` }} />
        ) : (
          <div className="h-full bg-white/40" style={{ width: `${((index + 1) / slides.length) * 100}%` }} />
        )}
      </div>

      {/* キャプション */}
      {slide && (
        <div className="absolute bottom-0 inset-x-0 px-5 pb-20 sm:pb-6 pt-16 bg-gradient-to-t from-black/75 to-transparent pointer-events-none">
          <div className="max-w-3xl">
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-1 font-display">
              <span className="text-white text-2xl sm:text-4xl font-semibold tracking-wide">
                {slide.year}年{slide.month ? `${slide.month}月` : ''}
              </span>
              {age !== null && age >= 0 && (
                <span className="text-white text-xl sm:text-3xl font-semibold">（{age}歳）</span>
              )}
              {cat && <span className="text-white/75 text-sm sm:text-base">{cat.icon} {cat.label}</span>}
            </p>
            <p className="text-white text-lg sm:text-2xl font-display font-semibold leading-snug">{slide.title}</p>
            {slide.photoCount > 1 && <p className="text-white/50 text-xs mt-0.5">この出来事の写真 {slide.photoIdx + 1} / {slide.photoCount}</p>}
          </div>
        </div>
      )}

      {/* 操作ボタン */}
      <div className={`absolute top-3 right-3 flex items-center gap-2 transition-opacity duration-300 ${uiVisible ? 'opacity-100' : 'opacity-0'}`}>
        <span className="px-2.5 py-1 rounded-full bg-white/10 text-white/80 text-xs">{index + 1} / {slides.length}</span>
        {canFs && (
          <button type="button" onClick={(e) => { e.stopPropagation(); toggleFullscreen(); pokeUi() }} className={btn}
            title={isFs ? '全画面を終了（F）' : '全画面モード（F）'}>
            {isFs ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
        )}
        <button type="button" onClick={(e) => { e.stopPropagation(); onClose() }} className={btn} title="閉じる（Esc）">
          <X size={20} />
        </button>
      </div>

      <div className={`absolute bottom-4 sm:bottom-6 right-1/2 translate-x-1/2 sm:right-6 sm:translate-x-0 flex items-center gap-2
        transition-opacity duration-300 ${uiVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
        <button type="button" onClick={(e) => { e.stopPropagation(); go(-1); pokeUi() }} className={btn} title="前の写真（←）">
          <ChevronLeft size={22} />
        </button>
        <button type="button" onClick={(e) => { e.stopPropagation(); setPlaying(p => !p); pokeUi() }}
          className="w-12 h-12 flex items-center justify-center rounded-full bg-white text-ink-900 hover:bg-white/90" title={playing ? '一時停止（スペース）' : '再生（スペース）'}>
          {playing ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
        </button>
        <button type="button" onClick={(e) => { e.stopPropagation(); go(1); pokeUi() }} className={btn} title="次の写真（→）">
          <ChevronRight size={22} />
        </button>
        <button type="button" onClick={(e) => { e.stopPropagation(); cycleSpeed(); pokeUi() }}
          className="h-10 px-3 flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/25 text-white text-xs" title="切り替え速度">
          <Gauge size={15} />{speed.label}
        </button>
      </div>

      <style>{`
        @keyframes lifeslide-in { from { opacity: 0; transform: scale(1.02) } to { opacity: 1; transform: scale(1) } }
        @keyframes lifeslide-out { from { opacity: 1 } to { opacity: 0 } }
        @keyframes lifeslide-progress { from { width: 0% } to { width: 100% } }
      `}</style>
    </div>,
    document.body
  )
}

// ============================================================
// 年表に置くボタン＋ダイアログ＋プレーヤー
// ============================================================
export default function LifeSlideshow({ entries, profile, categories }) {
  const photos = useMemo(() => collectTimelinePhotos(entries), [entries])
  const [setupOpen, setSetupOpen] = useState(false)
  const [run, setRun] = useState(null) // { slides, speed }

  if (photos.length === 0) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setSetupOpen(true)}
        className="no-print inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium
          bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
      >
        <Images size={15} />写真スライドショー（{photos.length}枚）
      </button>
      {setupOpen && (
        <SetupDialog
          photos={photos}
          onClose={() => setSetupOpen(false)}
          onStart={(slides, speed, fullscreen) => { setSetupOpen(false); setRun({ slides, speed, fullscreen }) }}
        />
      )}
      {run && (
        <Player
          slides={run.slides}
          initialSpeed={run.speed}
          startFullscreen={run.fullscreen}
          profile={profile}
          categories={categories}
          onClose={() => setRun(null)}
        />
      )}
    </>
  )
}
