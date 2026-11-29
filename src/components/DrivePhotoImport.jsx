import { useState, useEffect } from 'react'
import { X, Loader2, FolderOpen, Check, ChevronDown, ChevronUp, HardDrive } from 'lucide-react'
import { dataApi } from '../utils/api.js'
import { formatFileSize } from '../utils/imageResize.js'

// Googleドライブの写真のサムネイル（共有設定「リンクを知っている全員」なら表示できる）
const driveThumb = (id, size = 200) => `https://drive.google.com/thumbnail?id=${id}&sz=w${size}`

// v4.8: Googleドライブから写真を取り込むダイアログ
// 写真1枚のリンク、またはフォルダーのリンク（フォルダーごと）に対応
export default function DrivePhotoImport({ open, onClose, onImport, room, session }) {
  const [url, setUrl] = useState('')
  const [includeSub, setIncludeSub] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null) // { kind, name, items, truncated }
  const [selected, setSelected] = useState([]) // 選択したIDの配列（選んだ順ではなく一覧順で取り込む）
  const [helpOpen, setHelpOpen] = useState(false)

  useEffect(() => {
    if (open) {
      setError('')
      setResult(null)
      setSelected([])
    }
  }, [open])

  if (!open) return null

  const handleLoad = async () => {
    const u = url.trim()
    setError('')
    setResult(null)
    setSelected([])
    if (!u) {
      setError('GoogleドライブのURLを貼り付けてください')
      return
    }
    setLoading(true)
    try {
      const res = await dataApi.listDriveImages(session.sessionToken, u, includeSub)
      if (!res.success) {
        setError((res.error || '読み込みに失敗しました') + (res.detail ? `\n（詳細：${res.detail}）` : ''))
        return
      }
      if (!res.items || res.items.length === 0) {
        setError('このフォルダーには取り込める写真がありませんでした' + (includeSub ? '' : '（「サブフォルダーも含める」をオンにすると見つかるかもしれません）'))
        return
      }
      setResult(res)
      // 空き枠のぶんだけ先頭から選んでおく
      setSelected(res.items.slice(0, room).map(it => it.id))
    } catch (err) {
      setError(err.message || '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }

  const toggle = (id) => {
    setSelected(sel => {
      if (sel.includes(id)) return sel.filter(x => x !== id)
      if (sel.length >= room) return sel
      return [...sel, id]
    })
  }

  const selectFirst = () => setSelected(result.items.slice(0, room).map(it => it.id))
  const clearAll = () => setSelected([])

  const handleImport = () => {
    const items = result.items.filter(it => selected.includes(it.id))
    if (items.length === 0) return
    onImport(items)
    setUrl('')
  }

  const full = selected.length >= room

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-white dark:bg-ink-800 rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100 dark:border-ink-700">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <HardDrive size={16} className="text-indigo-600 dark:text-indigo-400" />
            Googleドライブから写真を追加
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
              onClick={() => setHelpOpen(v => !v)}
              className="w-full flex items-center justify-between px-3 py-2 font-medium text-indigo-700 dark:text-indigo-300"
            >
              <span>使い方（写真1枚でも、フォルダーごとでもOK）</span>
              {helpOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {helpOpen && (
              <ol className="list-decimal pl-7 pr-3 pb-3 space-y-1 leading-relaxed">
                <li>Googleドライブで、写真の入った<strong>フォルダー</strong>（または写真1枚）の「︙」→「共有」→「共有」を開きます</li>
                <li>「一般的なアクセス」を<strong>「リンクを知っている全員」</strong>（閲覧者）に変更します</li>
                <li>「リンクをコピー」を押して、下の欄に貼り付け、「読み込む」を押します</li>
                <li>取り込みたい写真を選んで「追加する」を押すと、縮小したコピーが年表に保存されます</li>
              </ol>
            )}
            {helpOpen && (
              <p className="px-3 pb-3 text-[11px] text-ink-500 dark:text-ink-400">
                ※ コピーして保存するので、取り込みが終わったら共有設定を「制限付き」に戻しても大丈夫です。
                Googleフォトのリンクには対応していません（ドライブのフォルダーに入れてからお使いください）。
              </p>
            )}
          </div>

          {/* URL入力 */}
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleLoad() } }}
                placeholder="https://drive.google.com/drive/folders/…"
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900
                  text-ink-800 dark:text-ink-100 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
              <button
                type="button"
                onClick={handleLoad}
                disabled={loading}
                className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />}
                読み込む
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
              <input type="checkbox" checked={includeSub} onChange={(e) => setIncludeSub(e.target.checked)} className="accent-indigo-600" />
              フォルダーの中のサブフォルダーも含める
            </label>
            {loading && <p className="text-xs text-ink-400">フォルダーを読み込んでいます…（枚数が多いと少し時間がかかります）</p>}
            {error && <p className="text-xs text-red-500 whitespace-pre-line">{error}</p>}
          </div>

          {/* 画像一覧 */}
          {result && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-600 dark:text-ink-300">
                  {result.kind === 'folder' ? <>📁 <strong>{result.name}</strong>：</> : null}
                  {result.items.length}枚{result.truncated ? '以上（先頭の分を表示）' : ''}
                  <span className="ml-2 text-indigo-600 dark:text-indigo-400 font-medium">選択 {selected.length} / あと{room}枚まで</span>
                </p>
                {result.items.length > 1 && (
                  <div className="flex gap-2 text-xs">
                    <button type="button" onClick={selectFirst} className="px-2 py-1 rounded border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-700">
                      {result.items.length > room ? `先頭から${room}枚選ぶ` : 'すべて選ぶ'}
                    </button>
                    <button type="button" onClick={clearAll} className="px-2 py-1 rounded border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-700">
                      選択解除
                    </button>
                  </div>
                )}
              </div>
              {full && result.items.length > room && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">1つの出来事に登録できる写真の上限に達しました。別の写真を選ぶときは、先に選択を外してください。</p>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {result.items.map((it) => {
                  const on = selected.includes(it.id)
                  const disabled = !on && full
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => toggle(it.id)}
                      disabled={disabled}
                      title={(it.folder ? it.folder + ' / ' : '') + it.name}
                      className={`relative rounded-lg overflow-hidden border-2 text-left transition
                        ${on ? 'border-indigo-500 ring-2 ring-indigo-300' : 'border-transparent'}
                        ${disabled ? 'opacity-40 cursor-not-allowed' : 'hover:opacity-90'}`}
                    >
                      <img
                        src={driveThumb(it.id)}
                        alt={it.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full aspect-square object-cover bg-ink-100 dark:bg-ink-700"
                      />
                      <span className={`absolute top-1 right-1 w-5 h-5 flex items-center justify-center rounded-full border
                        ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white/80 border-ink-300 text-transparent'}`}>
                        <Check size={12} />
                      </span>
                      <span className="absolute bottom-0 inset-x-0 px-1 py-0.5 text-[9px] leading-tight text-white bg-black/50 truncate">
                        {it.folder ? `${it.folder} / ` : ''}{it.name}{it.size ? `（${formatFileSize(it.size)}）` : ''}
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
            disabled={!result || selected.length === 0}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {selected.length > 0 ? `${selected.length}枚を追加する` : '追加する'}
          </button>
        </div>
      </div>
    </div>
  )
}
