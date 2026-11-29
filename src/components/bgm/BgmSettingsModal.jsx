import { useState, useRef } from 'react'
import BgmBulkAdd from './BgmBulkAdd.jsx'
import { X, Music, Plus, Trash2, ChevronUp, ChevronDown, Play, Loader2, ExternalLink, Pencil, Check } from 'lucide-react'
import { parseMusicUrl, fetchYouTubeTitle, newTrackId, trackLabel, trackSourceLabel, trackOpenUrl, BGM_MAX_TRACKS } from '../../utils/bgm.js'

// v4.9: BGMにする曲の登録・並べ替え・設定
export default function BgmSettingsModal({ bgm, onChange, onClose, onPlay, session }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editTitle, setEditTitle] = useState('')

  const tracks = bgm.tracks
  const update = (patch) => onChange({ ...bgm, ...patch })

  // まとめて登録（アップロード中に何度も呼ばれるので、最新の状態をrefで持つ）
  const bgmRef = useRef(bgm)
  bgmRef.current = bgm
  const addTracks = (newTracks) => {
    const cur = bgmRef.current
    const existing = new Set(cur.tracks.map(t => t.url || t.videoId || t.listId))
    const fresh = newTracks.filter(t => !existing.has(t.url)).slice(0, Math.max(0, BGM_MAX_TRACKS - cur.tracks.length))
    if (fresh.length === 0) return 0
    const next = { ...cur, tracks: [...cur.tracks, ...fresh] }
    bgmRef.current = next
    onChange(next)
    return fresh.length
  }

  const handleAdd = async () => {
    setError('')
    if (tracks.length >= BGM_MAX_TRACKS) {
      setError(`登録できる曲は${BGM_MAX_TRACKS}曲までです`)
      return
    }
    const parsed = parseMusicUrl(url)
    if (parsed.error) {
      setError(parsed.error)
      return
    }
    const dup = tracks.find(t =>
      (parsed.videoId && t.videoId === parsed.videoId) ||
      (parsed.listId && t.listId === parsed.listId) ||
      (parsed.url && t.url === parsed.url))
    if (dup) {
      setError(`この曲はすでに登録されています（${trackLabel(dup)}）`)
      return
    }
    setAdding(true)
    let name = title.trim()
    if (!name && parsed.kind !== 'audio') name = await fetchYouTubeTitle(parsed)
    const track = { id: newTrackId(), title: name.slice(0, 100), ...parsed }
    update({ tracks: [...tracks, track] })
    setUrl('')
    setTitle('')
    setAdding(false)
  }

  const remove = (id) => update({ tracks: tracks.filter(t => t.id !== id) })

  const move = (i, d) => {
    const to = i + d
    if (to < 0 || to >= tracks.length) return
    const next = [...tracks]
    ;[next[i], next[to]] = [next[to], next[i]]
    update({ tracks: next })
  }

  const saveTitle = (id) => {
    update({ tracks: tracks.map(t => t.id === id ? { ...t, title: editTitle.trim().slice(0, 100) } : t) })
    setEditingId(null)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-xl max-h-[92vh] flex flex-col bg-white dark:bg-ink-800 rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-ink-100 dark:border-ink-700">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <Music size={16} className="text-indigo-600 dark:text-indigo-400" />
            BGM（バックミュージック）の設定
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700" title="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* 曲の追加 */}
          <section className="space-y-2">
            <p className="text-xs font-medium text-ink-700 dark:text-ink-200">曲を登録する</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-ink-200 dark:border-ink-600 text-ink-600 dark:text-ink-300 hover:bg-ink-50 dark:hover:bg-ink-700">
                <ExternalLink size={12} />YouTubeで探す
              </a>
              <a href="https://music.youtube.com/" target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-ink-200 dark:border-ink-600 text-ink-600 dark:text-ink-300 hover:bg-ink-50 dark:hover:bg-ink-700">
                <ExternalLink size={12} />YouTube Musicで探す
              </a>
            </div>
            <p className="text-[11px] text-ink-500 dark:text-ink-400 leading-relaxed">
              曲を開いて「共有」→「コピー（リンクをコピー）」したURLを貼り付けてください。
              YouTube・YouTube Musicの<strong>曲（動画）</strong>と<strong>再生リスト</strong>、
              音声ファイル（mp3など）のURL、Googleドライブの音声ファイルの共有リンクに対応しています。
              作曲した曲をまとめて登録するときは、下の「まとめて登録する」をお使いください。
            </p>
            <input
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAdd() } }}
              placeholder="https://music.youtube.com/watch?v=…  または  https://youtu.be/…"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900
                text-ink-800 dark:text-ink-100 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={title}
                maxLength={100}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAdd() } }}
                placeholder="曲名（空欄ならYouTubeのタイトルを自動で入れます）"
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900
                  text-ink-800 dark:text-ink-100 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
              <button type="button" onClick={handleAdd} disabled={adding || !url.trim()}
                className="shrink-0 flex items-center gap-1 px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
                {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                登録
              </button>
            </div>
            {error && <p className="text-xs text-red-500">{error}</p>}
          </section>

          <BgmBulkAdd session={session} room={BGM_MAX_TRACKS - tracks.length} onAdd={addTracks} />

          {/* 登録済みの曲 */}
          <section className="space-y-1.5">
            <p className="text-xs font-medium text-ink-700 dark:text-ink-200">
              登録した曲（{tracks.length} / {BGM_MAX_TRACKS}）<span className="font-normal text-ink-400 ml-1">上から順に流れます</span>
            </p>
            {tracks.length === 0 ? (
              <p className="text-xs text-ink-400 py-3 text-center">まだ曲が登録されていません</p>
            ) : (
              <ul className="space-y-1">
                {tracks.map((t, i) => (
                  <li key={t.id} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-ink-50 dark:bg-ink-900/60">
                    <span className="w-5 text-center text-[10px] text-ink-400">{i + 1}</span>
                    {t.kind !== 'audio' && (
                      t.kind === 'youtube'
                        ? <img src={`https://i.ytimg.com/vi/${t.videoId}/default.jpg`} alt="" className="w-12 h-9 object-cover rounded shrink-0" loading="lazy" />
                        : <span className="w-12 h-9 flex items-center justify-center rounded bg-ink-200 dark:bg-ink-700 text-[9px] text-ink-500 shrink-0">リスト</span>
                    )}
                    <div className="flex-1 min-w-0">
                      {editingId === t.id ? (
                        <div className="flex gap-1">
                          <input autoFocus value={editTitle} maxLength={100} onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveTitle(t.id) }}
                            className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900" />
                          <button type="button" onClick={() => saveTitle(t.id)} className="p-1 rounded text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950" title="保存">
                            <Check size={14} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-xs text-ink-800 dark:text-ink-100 truncate">{trackLabel(t)}</p>
                          <a href={trackOpenUrl(t)} target="_blank" rel="noopener noreferrer" className="text-[10px] text-ink-400 hover:text-indigo-600">
                            {trackSourceLabel(t)}
                          </a>
                        </>
                      )}
                    </div>
                    <button type="button" onClick={() => onPlay(t.id)} title="この曲を再生" className="p-1 rounded text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950">
                      <Play size={14} />
                    </button>
                    <button type="button" onClick={() => { setEditingId(t.id); setEditTitle(t.title || '') }} title="曲名を変更" className="p-1 rounded text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700">
                      <Pencil size={13} />
                    </button>
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title="上へ" className="p-1 rounded text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700 disabled:opacity-30">
                      <ChevronUp size={14} />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === tracks.length - 1} title="下へ" className="p-1 rounded text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700 disabled:opacity-30">
                      <ChevronDown size={14} />
                    </button>
                    <button type="button" onClick={() => remove(t.id)} title="削除" className="p-1 rounded text-ink-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 再生の設定 */}
          <section className="space-y-2">
            <p className="text-xs font-medium text-ink-700 dark:text-ink-200">再生の設定</p>
            <label className="flex items-start gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
              <input type="checkbox" checked={bgm.shuffle} onChange={(e) => update({ shuffle: e.target.checked })} className="mt-0.5 accent-indigo-600" />
              <span>シャッフル再生（順番をばらばらにする）</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
              <input type="checkbox" checked={bgm.autoStart} onChange={(e) => update({ autoStart: e.target.checked })} className="mt-0.5 accent-indigo-600" />
              <span>年表を開いたら自動で流す<br />
                <span className="text-[10px] text-ink-400">※ ブラウザの決まりで、最初に画面をタップ（クリック）したときに流れ始めます</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
              <input type="checkbox" checked={bgm.share} onChange={(e) => update({ share: e.target.checked })} className="mt-0.5 accent-indigo-600" />
              <span>年表を共有している人が見るときにも、このBGMを流せるようにする</span>
            </label>
          </section>

          <p className="text-[10px] text-ink-400 leading-relaxed">
            ※ YouTubeの曲は、再生中は画面の右下に小さな動画が表示されます（YouTubeの規約のため）。
            一部の公式音楽ビデオなど、YouTube側で「埋め込み再生」が禁止されている曲は再生できず、自動で次の曲に進みます。
          </p>
        </div>

        <div className="flex justify-end px-4 py-3 border-t border-ink-100 dark:border-ink-700">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">
            閉じる（自動で保存されます）
          </button>
        </div>
      </div>
    </div>
  )
}
