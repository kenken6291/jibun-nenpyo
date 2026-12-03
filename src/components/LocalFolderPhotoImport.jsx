import { useState, useEffect, useRef } from 'react'
import { X, FolderOpen, Check, ChevronDown, ChevronUp, Monitor, Wand2 } from 'lucide-react'
import { formatFileSize } from '../utils/imageResize.js'

// v4.11.0: パソコンのフォルダーから写真を取り込むダイアログ
// 例：G:\マイドライブ\家族写真整理版\1995年5月東北 を選ぶと、
//     中の写真を一覧表示し、選んだ写真を縮小してアップロードする。
//     フォルダー名「1995年5月東北」から 年=1995 / 月=5 / 出来事=東北 を自動入力できる。

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i
const HEIC_RE = /\.(heic|heif)$/i
const isImageFile = (f) => (f.type || '').startsWith('image/') || IMAGE_EXT_RE.test(f.name)
// ブラウザで縮小できない形式（iPhoneのHEICなど）
const isUnsupported = (f) => HEIC_RE.test(f.name) || /image\/hei[cf]/i.test(f.type || '')

// 全角数字→半角
const toHalfWidth = (s) => String(s || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

/**
 * フォルダー名から 年・月・出来事 を読み取る
 *  「1995年5月東北」「1995年 東北旅行」「1995-05 東北」「1995.5_東北」「199505東北」「1995_東北」など
 *  和暦（昭和60年・平成7年・令和2年）にも対応
 * 読み取れなければ null
 */
export function parseFolderName(rawName) {
  const name = toHalfWidth(rawName).trim()
  if (!name) return null
  let year = null
  let month = null
  let rest = name

  // 和暦
  const era = name.match(/^(昭和|平成|令和|S|H|R)\s*(元|\d{1,2})\s*年?\s*(?:(\d{1,2})\s*月)?/i)
  if (era) {
    const base = { 昭和: 1925, S: 1925, s: 1925, 平成: 1988, H: 1988, h: 1988, 令和: 2018, R: 2018, r: 2018 }[era[1]]
    const n = era[2] === '元' ? 1 : parseInt(era[2], 10)
    if (base && n >= 1 && n <= 64) {
      year = base + n
      if (era[3]) month = parseInt(era[3], 10)
      rest = name.slice(era[0].length)
    }
  }

  if (year === null) {
    // 1995年5月 / 1995年 / 1995-05 / 1995.5 / 1995/5 / 1995_05 / 199505
    const m =
      name.match(/^((?:19|20)\d{2})\s*年\s*(?:(\d{1,2})\s*月)?/) ||
      name.match(/^((?:19|20)\d{2})[-_./\s](\d{1,2})(?!\d)/) ||
      name.match(/^((?:19|20)\d{2})(0[1-9]|1[0-2])(?!\d)/) ||
      name.match(/^((?:19|20)\d{2})(?!\d)/)
    if (!m) return null
    year = parseInt(m[1], 10)
    if (m[2]) month = parseInt(m[2], 10)
    rest = name.slice(m[0].length)
  }

  if (month !== null && (month < 1 || month > 12)) month = null
  // 日付（〜日）が続いていれば読み飛ばす：1995年5月3日東北 / 1995-05-03 東北
  rest = rest.replace(/^\s*[-_./]?\s*\d{1,2}\s*日?/, (s) => (/日|[-_./]/.test(s) ? '' : s))
  const title = rest.replace(/^[\s\-_.・、,~〜]+/, '').replace(/[\s\-_.]+$/, '').trim()
  return { year, month, title }
}

export default function LocalFolderPhotoImport({ open, onClose, onImport, room, allowAutofill }) {
  const [folderName, setFolderName] = useState('')
  const [items, setItems] = useState([]) // [{ key, file, url, sub }]
  const [skipped, setSkipped] = useState({ heic: 0, other: 0 })
  const [selected, setSelected] = useState([]) // key の配列
  const [autofill, setAutofill] = useState(true)
  const [helpOpen, setHelpOpen] = useState(false)
  const [error, setError] = useState('')
  const urlsRef = useRef([])

  const revokeAll = () => {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u))
    urlsRef.current = []
  }

  useEffect(() => {
    if (open) {
      setFolderName('')
      setItems([])
      setSelected([])
      setSkipped({ heic: 0, other: 0 })
      setError('')
      setAutofill(!!allowAutofill)
    } else {
      revokeAll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => () => revokeAll(), [])

  if (!open) return null

  const parsed = parseFolderName(folderName)

  const handleFolder = (e) => {
    const all = Array.from(e.target.files || [])
    e.target.value = ''
    setError('')
    revokeAll()
    setItems([])
    setSelected([])
    if (all.length === 0) return

    // 選んだフォルダー名（webkitRelativePath の先頭）
    const first = all[0].webkitRelativePath || ''
    const top = first.split('/')[0] || ''
    setFolderName(top)

    const images = all.filter(isImageFile)
    const heic = images.filter(isUnsupported)
    const usable = images
      .filter((f) => !isUnsupported(f))
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'ja', { numeric: true }))
    setSkipped({ heic: heic.length, other: all.length - images.length })

    if (usable.length === 0) {
      setError(
        heic.length
          ? `このフォルダーの写真（${heic.length}枚）はHEIC形式のため、ブラウザで取り込めませんでした。JPEGに変換してからお試しください。`
          : 'このフォルダーには取り込める写真（JPEG・PNGなど）がありませんでした'
      )
      return
    }

    const list = usable.map((file, i) => {
      const url = URL.createObjectURL(file)
      urlsRef.current.push(url)
      const parts = (file.webkitRelativePath || file.name).split('/')
      const sub = parts.length > 2 ? parts.slice(1, -1).join(' / ') : ''
      return { key: `${i}:${file.webkitRelativePath || file.name}`, file, url, sub }
    })
    setItems(list)
    setSelected(list.slice(0, room).map((it) => it.key))
  }

  const toggle = (key) => {
    setSelected((sel) => {
      if (sel.includes(key)) return sel.filter((x) => x !== key)
      if (sel.length >= room) return sel
      return [...sel, key]
    })
  }
  const selectFirst = () => setSelected(items.slice(0, room).map((it) => it.key))
  const clearAll = () => setSelected([])

  const handleImport = () => {
    const files = items.filter((it) => selected.includes(it.key)).map((it) => it.file)
    if (files.length === 0) return
    onImport(files, autofill && parsed ? parsed : null)
  }

  const full = selected.length >= room
  const totalSize = items.filter((it) => selected.includes(it.key)).reduce((s, it) => s + it.file.size, 0)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-white dark:bg-ink-800 rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100 dark:border-ink-700">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <Monitor size={16} className="text-indigo-600 dark:text-indigo-400" />
            パソコンのフォルダーから写真を追加
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700" title="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* 使い方 */}
          <div className="rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-xs text-ink-600 dark:text-ink-300">
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 font-medium text-indigo-700 dark:text-indigo-300"
            >
              <span>使い方（例：G:\マイドライブ\家族写真整理版\1995年5月東北）</span>
              {helpOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {helpOpen && (
              <ol className="list-decimal pl-7 pr-3 pb-3 space-y-1 leading-relaxed">
                <li>「フォルダーを選ぶ」を押し、写真の入ったフォルダー（例：<strong>1995年5月東北</strong>）を開いて「アップロード」（または「フォルダーの選択」）を押します</li>
                <li>ブラウザに「○個のファイルをアップロードしますか？」と聞かれたら「アップロード」を押します（この時点ではまだ送信されません）</li>
                <li>取り込みたい写真を選んで「追加する」を押すと、縮小したコピーが年表に保存されます</li>
                <li>フォルダー名が「1995年5月東北」のような形なら、<strong>年・月・出来事</strong>も自動で入力できます</li>
              </ol>
            )}
            {helpOpen && (
              <p className="px-3 pb-3 text-[11px] text-ink-500 dark:text-ink-400">
                ※ Googleドライブ パソコン版（G:ドライブ）のフォルダーもそのまま選べます。共有設定の変更は不要です。
                iPhoneのHEIC形式の写真は取り込めないため、JPEGに変換してからお使いください。
              </p>
            )}
          </div>

          {/* フォルダー選択 */}
          <label
            className="flex items-center justify-center gap-2 w-full px-3 py-4 text-sm rounded-lg border-2 border-dashed
              border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300
              hover:bg-indigo-50 dark:hover:bg-indigo-950 cursor-pointer"
          >
            <FolderOpen size={16} />
            {folderName ? '別のフォルダーを選ぶ' : 'フォルダーを選ぶ'}
            <input type="file" webkitdirectory="" directory="" multiple className="hidden" onChange={handleFolder} />
          </label>

          {error && <p className="text-xs text-red-500 whitespace-pre-line">{error}</p>}

          {/* フォルダー名からの自動入力 */}
          {folderName && items.length > 0 && (
            <div className="rounded-lg border border-ink-100 dark:border-ink-700 px-3 py-2 space-y-1.5">
              <p className="text-xs text-ink-600 dark:text-ink-300">
                📁 <strong>{folderName}</strong>
              </p>
              {parsed ? (
                <label className="flex items-start gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
                  <input type="checkbox" checked={autofill} onChange={(e) => setAutofill(e.target.checked)} className="mt-0.5 accent-indigo-600" />
                  <span>
                    <Wand2 size={12} className="inline mr-1 text-indigo-500" />
                    フォルダー名から入力する：
                    <span className="ml-1 font-medium text-ink-800 dark:text-ink-100">
                      {parsed.year}年{parsed.month ? `${parsed.month}月` : ''}
                      {parsed.title ? `「${parsed.title}」` : ''}
                    </span>
                    {!allowAutofill && <span className="block text-[11px] text-ink-400">（編集中の出来事の年・月・出来事が書き換わります）</span>}
                  </span>
                </label>
              ) : (
                <p className="text-[11px] text-ink-400">
                  フォルダー名に年が含まれていないため、年・月・出来事の自動入力はできません（「1995年5月東北」のような名前なら自動入力できます）
                </p>
              )}
            </div>
          )}

          {/* 画像一覧 */}
          {items.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-600 dark:text-ink-300">
                  {items.length}枚
                  <span className="ml-2 text-indigo-600 dark:text-indigo-400 font-medium">選択 {selected.length} / あと{room}枚まで</span>
                  {totalSize > 0 && <span className="ml-2 text-ink-400">（元の合計 {formatFileSize(totalSize)}）</span>}
                </p>
                {items.length > 1 && (
                  <div className="flex gap-2 text-xs">
                    <button type="button" onClick={selectFirst} className="px-2 py-1 rounded border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-700">
                      {items.length > room ? `先頭から${room}枚選ぶ` : 'すべて選ぶ'}
                    </button>
                    <button type="button" onClick={clearAll} className="px-2 py-1 rounded border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-700">
                      選択解除
                    </button>
                  </div>
                )}
              </div>
              {(skipped.heic > 0 || skipped.other > 0) && (
                <p className="text-[11px] text-ink-400">
                  {skipped.heic > 0 && `HEIC形式の${skipped.heic}枚は取り込めないため表示していません。`}
                  {skipped.other > 0 && `写真以外のファイル${skipped.other}件は除きました。`}
                </p>
              )}
              {full && items.length > room && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">1つの出来事に登録できる写真の上限に達しました。別の写真を選ぶときは、先に選択を外してください。</p>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {items.map((it) => {
                  const on = selected.includes(it.key)
                  const disabled = !on && full
                  return (
                    <button
                      key={it.key}
                      type="button"
                      onClick={() => toggle(it.key)}
                      disabled={disabled}
                      title={(it.sub ? it.sub + ' / ' : '') + it.file.name}
                      className={`relative rounded-lg overflow-hidden border-2 text-left transition
                        ${on ? 'border-indigo-500 ring-2 ring-indigo-300' : 'border-transparent'}
                        ${disabled ? 'opacity-40 cursor-not-allowed' : 'hover:opacity-90'}`}
                    >
                      <img src={it.url} alt={it.file.name} loading="lazy" className="w-full aspect-square object-cover bg-ink-100 dark:bg-ink-700" />
                      <span
                        className={`absolute top-1 right-1 w-5 h-5 flex items-center justify-center rounded-full border
                        ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white/80 border-ink-300 text-transparent'}`}
                      >
                        <Check size={12} />
                      </span>
                      <span className="absolute bottom-0 inset-x-0 px-1 py-0.5 text-[9px] leading-tight text-white bg-black/50 truncate">
                        {it.sub ? `${it.sub} / ` : ''}
                        {it.file.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* フッター */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-ink-100 dark:border-ink-700">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm rounded-lg text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-700">
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={selected.length === 0}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {selected.length > 0 ? `${selected.length}枚を追加する` : '追加する'}
          </button>
        </div>
      </div>
    </div>
  )
}
