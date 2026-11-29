// ============================================================
// BGM（バックミュージック）用ユーティリティ（v4.9）
// YouTube / YouTube Music の動画・再生リスト、音声ファイルのURLに対応
// ============================================================

export const BGM_MAX_TRACKS = 50 // GAS側の上限と揃える

export const defaultBgm = {
  tracks: [],      // [{ id, kind: 'youtube'|'ytplaylist'|'audio', title, videoId?, listId?, url?, music? }]
  shuffle: false,
  autoStart: false, // ページを開いて最初に画面に触れたら流す
  share: false,     // 共有相手が年表を見るときにも流す
  volume: 50,
}

export function normalizeBgm(bgm) {
  const b = bgm && typeof bgm === 'object' ? bgm : {}
  return {
    ...defaultBgm,
    ...b,
    tracks: Array.isArray(b.tracks) ? b.tracks.filter(t => t && t.kind) : [],
    volume: Number.isFinite(Number(b.volume)) ? Math.max(0, Math.min(100, Number(b.volume))) : 50,
  }
}

export const newTrackId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

const YT_ID = /^[A-Za-z0-9_-]{11}$/
const YT_LIST = /^[A-Za-z0-9_-]{10,64}$/

// 貼り付けられたURLを曲データに変換
// 戻り値: { kind, videoId?, listId?, url?, music } または { error }
export function parseMusicUrl(input) {
  const raw = String(input || '').trim()
  if (!raw) return { error: 'URLを貼り付けてください' }
  if (YT_ID.test(raw)) return { kind: 'youtube', videoId: raw, music: false }

  let u
  try {
    u = new URL(raw)
  } catch {
    return { error: 'URLの形式が正しくありません（https:// から貼り付けてください）' }
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'URLの形式が正しくありません' }

  const host = u.hostname.replace(/^www\.|^m\./, '')
  const isMusic = host === 'music.youtube.com'

  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0]
    if (YT_ID.test(id)) return { kind: 'youtube', videoId: id, music: false }
    return { error: 'YouTubeのURLから動画を読み取れませんでした' }
  }

  if (host === 'youtube.com' || isMusic || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v')
    const list = u.searchParams.get('list')
    if (v && YT_ID.test(v)) return { kind: 'youtube', videoId: v, music: isMusic }
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/)
    if (m) return { kind: 'youtube', videoId: m[1], music: isMusic }
    if (list && YT_LIST.test(list)) {
      if (/^RD/.test(list)) return { error: '「ミックス（自動生成の再生リスト）」は登録できません。曲そのもののURLか、作成した再生リストのURLを貼り付けてください' }
      return { kind: 'ytplaylist', listId: list, music: isMusic }
    }
    if (isMusic && /^\/browse\//.test(u.pathname)) {
      return { error: 'YouTube Musicのアルバム・アーティストのページは登録できません。曲を再生して「共有」→「リンクをコピー」したURLを貼り付けてください' }
    }
    return { error: 'YouTubeのURLから曲を読み取れませんでした（曲を再生して「共有」→「コピー」したURLを貼り付けてください）' }
  }

  // Googleドライブの音声ファイル（共有設定「リンクを知っている全員」）
  if (host === 'drive.google.com') {
    const m = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,100})/) || [null, u.searchParams.get('id')]
    if (m[1] && /^[A-Za-z0-9_-]{10,100}$/.test(m[1])) {
      return { kind: 'audio', url: `https://drive.google.com/uc?export=download&id=${m[1]}`, music: false }
    }
    if (/\/folders\//.test(u.pathname)) return { error: 'フォルダーではなく、音声ファイル1つ1つのリンクを貼り付けてください' }
  }

  if (/^https:/.test(raw)) return { kind: 'audio', url: raw, music: false }
  return { error: '音声ファイルは https:// で始まるURLのみ登録できます' }
}

// YouTubeのタイトルを取得（取れなければ空文字）
export async function fetchYouTubeTitle(track) {
  const pageUrl = track.kind === 'ytplaylist'
    ? `https://www.youtube.com/playlist?list=${track.listId}`
    : `https://www.youtube.com/watch?v=${track.videoId}`
  const endpoints = [
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(pageUrl)}`,
    `https://noembed.com/embed?url=${encodeURIComponent(pageUrl)}`,
  ]
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep)
      if (!res.ok) continue
      const data = await res.json()
      if (data && data.title) return String(data.title).slice(0, 100)
    } catch {
      // 次の方法を試す
    }
  }
  return ''
}

export function trackLabel(track) {
  if (track.title) return track.title
  if (track.kind === 'ytplaylist') return 'YouTube再生リスト'
  if (track.kind === 'youtube') return track.music ? 'YouTube Musicの曲' : 'YouTubeの動画'
  try {
    return decodeURIComponent(new URL(track.url).pathname.split('/').pop()) || '音声ファイル'
  } catch {
    return '音声ファイル'
  }
}

export function trackSourceLabel(track) {
  if (track.kind === 'audio') return '音声ファイル'
  if (track.kind === 'ytplaylist') return track.music ? 'YouTube Music 再生リスト' : 'YouTube 再生リスト'
  return track.music ? 'YouTube Music' : 'YouTube'
}

export function trackOpenUrl(track) {
  const base = track.music ? 'https://music.youtube.com' : 'https://www.youtube.com'
  if (track.kind === 'youtube') return `${base}/watch?v=${track.videoId}`
  if (track.kind === 'ytplaylist') return `${base}/playlist?list=${track.listId}`
  return track.url
}

// YouTube IFrame Player API の読み込み（1回だけ）
let ytApiPromise = null
export function loadYouTubeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT)
  if (ytApiPromise) return ytApiPromise
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev()
      resolve(window.YT)
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      ytApiPromise = null
      reject(new Error('YouTubeプレーヤーを読み込めませんでした'))
    }
    document.head.appendChild(s)
  })
  return ytApiPromise
}

// ============================================================
// v4.9.2: Googleドライブの曲の再生
// ブラウザはドライブのダウンロード用リンク（uc?export=download）を直接再生できないことがあるため、
// GAS経由で曲データを受け取り、ブラウザ内のURL（blob:）にして再生する。
// ============================================================

// ドライブの曲なら { id, resourceKey } を返す
export function driveAudioRef(url) {
  try {
    const u = new URL(url)
    if (!/(^|\.)drive\.google\.com$|(^|\.)drive\.usercontent\.google\.com$|(^|\.)docs\.google\.com$/.test(u.hostname)) return null
    const id = u.searchParams.get('id') || (u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,100})/) || [])[1]
    if (!id || !/^[A-Za-z0-9_-]{10,100}$/.test(id)) return null
    return { id, resourceKey: u.searchParams.get('resourcekey') || '' }
  } catch {
    return null
  }
}

const AUDIO_CACHE_MAX = 5
const audioCache = new Map() // url -> Promise<blobUrl>

function base64ToBlobUrl(base64, mimeType) {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mimeType || 'audio/mpeg' }))
}

// 再生に使うURLを返す（ドライブの曲はGAS経由で取得してキャッシュ。それ以外はそのまま）
export function resolveAudioSrc(track, getAudio) {
  const ref = driveAudioRef(track.url)
  if (!ref) return Promise.resolve(track.url)
  if (audioCache.has(track.url)) {
    const p = audioCache.get(track.url)
    audioCache.delete(track.url) // 最近使ったものを後ろへ
    audioCache.set(track.url, p)
    return p
  }
  const p = getAudio(ref.id, ref.resourceKey).then(res => {
    if (!res || !res.success) throw new Error(res && res.error ? res.error : '曲を読み込めませんでした')
    return base64ToBlobUrl(res.base64Data, res.mimeType)
  })
  p.catch(() => audioCache.delete(track.url))
  audioCache.set(track.url, p)
  // 古いものから解放
  while (audioCache.size > AUDIO_CACHE_MAX) {
    const [oldKey, oldP] = audioCache.entries().next().value
    audioCache.delete(oldKey)
    oldP.then(u => { if (u.startsWith('blob:')) URL.revokeObjectURL(u) }).catch(() => {})
  }
  return p
}

// iPhone等で、タップした瞬間に音声プレーヤーを「再生許可済み」にしておくための無音データ
export const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='
