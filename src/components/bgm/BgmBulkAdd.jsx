import { useState } from 'react'
import { HardDrive, Upload, FolderOpen, Loader2, Check } from 'lucide-react'
import { dataApi } from '../../utils/api.js'
import { newTrackId } from '../../utils/bgm.js'
import { formatFileSize } from '../../utils/imageResize.js'

const MAX_AUDIO_BYTES = 15 * 1024 * 1024 // GAS側と揃える
const AUDIO_EXT_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|wma|webm)$/i
const isAudioFile = (f) => (f.type || '').startsWith('audio/') || AUDIO_EXT_RE.test(f.name)
const stripExt = (name) => String(name || '').replace(/\.[^.]+$/, '').slice(0, 100)
const driveAudioUrl = (id, rk) => `https://drive.google.com/uc?export=download&id=${id}${rk ? `&resourcekey=${rk}` : ''}`

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'))
    r.readAsDataURL(file)
  })
}

// v4.9.1: 作曲した曲などをまとめてBGMに登録
// ・Googleドライブのフォルダー（リンク）から一括登録
// ・パソコン／スマホのファイルを複数（PCはフォルダーごと）アップロード
export default function BgmBulkAdd({ session, room, onAdd }) {
  const [mode, setMode] = useState('drive') // 'drive' | 'device'

  // --- Googleドライブ ---
  const [url, setUrl] = useState('')
  const [includeSub, setIncludeSub] = useState(true)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [selected, setSelected] = useState([])

  // --- 端末から ---
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, name: '' })

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadDrive = async () => {
    setError('')
    setNotice('')
    setResult(null)
    setSelected([])
    if (!url.trim()) {
      setError('GoogleドライブのフォルダーのURLを貼り付けてください')
      return
    }
    setLoading(true)
    try {
      const res = await dataApi.listDriveImages(session.sessionToken, url.trim(), includeSub, 'audio')
      if (!res.success) {
        setError((res.error || '読み込みに失敗しました') + (res.detail ? `\n（詳細：${res.detail}）` : ''))
        return
      }
      if (!res.items || res.items.length === 0) {
        setError('このフォルダーには曲（mp3・m4a・wavなど）が見つかりませんでした')
        return
      }
      setResult(res)
      setSelected(res.items.slice(0, room).map(it => it.id))
    } catch (err) {
      setError(err.message || '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }

  const toggle = (id) => setSelected(sel =>
    sel.includes(id) ? sel.filter(x => x !== id) : sel.length >= room ? sel : [...sel, id])

  const addFromDrive = () => {
    const items = result.items.filter(it => selected.includes(it.id))
    if (items.length === 0) return
    const added = onAdd(items.map(it => ({
      id: newTrackId(),
      kind: 'audio',
      title: stripExt(it.name),
      url: driveAudioUrl(it.id, it.resourceKey),
    })))
    setNotice(`${added}曲を登録しました${added < items.length ? `（${items.length - added}曲は登録済みのため省きました）` : ''}`)
    setResult(null)
    setSelected([])
    setUrl('')
  }

  const uploadFiles = async (e) => {
    const all = Array.from(e.target.files || [])
    e.target.value = ''
    setError('')
    setNotice('')
    const audio = all.filter(isAudioFile)
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'ja', { numeric: true }))
    if (audio.length === 0) {
      setError(all.length ? '選んだ中に曲のファイル（mp3・m4a・wavなど）がありませんでした' : '')
      return
    }
    if (room <= 0) {
      setError('登録できる曲数の上限に達しています')
      return
    }
    const errs = []
    const tooBig = audio.filter(f => f.size > MAX_AUDIO_BYTES)
    tooBig.forEach(f => errs.push(`${f.name}：大きすぎます（${formatFileSize(f.size)}。1曲15MBまで）`))
    let targets = audio.filter(f => f.size <= MAX_AUDIO_BYTES)
    if (targets.length > room) {
      errs.push(`登録できるのはあと${room}曲のため、${targets.length - room}曲は登録しませんでした`)
      targets = targets.slice(0, room)
    }

    setUploading(true)
    let okCount = 0
    for (let i = 0; i < targets.length; i++) {
      const f = targets[i]
      setProgress({ done: i, total: targets.length, name: f.name })
      try {
        const base64 = await readFileAsBase64(f)
        const res = await dataApi.uploadAudio(session.sessionToken, f.name, f.type || '', base64)
        if (res.success) {
          // 1曲アップロードできるたびに登録（途中で失敗しても成功分は残る）
          okCount += onAdd([{ id: newTrackId(), kind: 'audio', title: stripExt(f.name), url: res.url }])
        } else {
          errs.push(`${f.name}：${res.error || 'アップロードに失敗しました'}`)
        }
      } catch (err) {
        errs.push(`${f.name}：${err.message || 'アップロードに失敗しました'}`)
      }
    }
    setProgress({ done: targets.length, total: targets.length, name: '' })
    setUploading(false)
    if (okCount > 0) setNotice(`${okCount}曲を登録しました`)
    if (errs.length) setError(errs.join('\n'))
  }

  const tabClass = (m) => `flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md transition-colors
    ${mode === m ? 'bg-white dark:bg-ink-700 text-indigo-700 dark:text-indigo-300 shadow-sm font-medium' : 'text-ink-500 dark:text-ink-400'}`

  return (
    <section className="space-y-2">
      <p className="text-xs font-medium text-ink-700 dark:text-ink-200">作曲した曲などを、まとめて登録する</p>
      <div className="flex gap-1 p-1 rounded-lg bg-ink-100 dark:bg-ink-900">
        <button type="button" className={tabClass('drive')} onClick={() => { setMode('drive'); setError(''); setNotice('') }}>
          <HardDrive size={13} />Googleドライブのフォルダー
        </button>
        <button type="button" className={tabClass('device')} onClick={() => { setMode('device'); setError(''); setNotice('') }}>
          <Upload size={13} />パソコン・スマホのファイル
        </button>
      </div>

      {mode === 'drive' ? (
        <div className="space-y-2">
          <p className="text-[11px] text-ink-500 dark:text-ink-400 leading-relaxed">
            曲の入ったフォルダーを、Googleドライブの「共有」で<strong>「リンクを知っている全員」</strong>にしてから、
            「リンクをコピー」したURLを貼り付けてください。曲ファイル1つのリンクでもOKです。
          </p>
          <div className="flex gap-2">
            <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); loadDrive() } }}
              placeholder="https://drive.google.com/drive/folders/…"
              className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-900
                text-ink-800 dark:text-ink-100 focus:outline-none focus:ring-2 focus:ring-indigo-400" />
            <button type="button" onClick={loadDrive} disabled={loading}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />}読み込む
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300 cursor-pointer">
            <input type="checkbox" checked={includeSub} onChange={(e) => setIncludeSub(e.target.checked)} className="accent-indigo-600" />
            サブフォルダーの曲も含める
          </label>

          {result && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-ink-600 dark:text-ink-300">
                  {result.kind === 'folder' ? `📁 ${result.name}：` : ''}{result.items.length}曲
                  <span className="ml-2 text-indigo-600 dark:text-indigo-400">選択 {selected.length}（あと{room}曲まで）</span>
                </span>
                <span className="flex gap-1.5">
                  <button type="button" onClick={() => setSelected(result.items.slice(0, room).map(it => it.id))}
                    className="px-2 py-0.5 rounded border border-ink-200 dark:border-ink-600">すべて</button>
                  <button type="button" onClick={() => setSelected([])}
                    className="px-2 py-0.5 rounded border border-ink-200 dark:border-ink-600">解除</button>
                </span>
              </div>
              <ul className="max-h-48 overflow-y-auto custom-scroll rounded-lg border border-ink-100 dark:border-ink-700 divide-y divide-ink-100 dark:divide-ink-700">
                {result.items.map(it => {
                  const on = selected.includes(it.id)
                  const disabled = !on && selected.length >= room
                  return (
                    <li key={it.id}>
                      <button type="button" onClick={() => toggle(it.id)} disabled={disabled}
                        className={`w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs ${disabled ? 'opacity-40' : 'hover:bg-ink-50 dark:hover:bg-ink-700'}`}>
                        <span className={`w-4 h-4 shrink-0 flex items-center justify-center rounded border
                          ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-ink-300 dark:border-ink-500 text-transparent'}`}>
                          <Check size={11} />
                        </span>
                        <span className="flex-1 truncate text-ink-700 dark:text-ink-200">{it.folder ? `${it.folder} / ` : ''}{it.name}</span>
                        <span className="text-[10px] text-ink-400 shrink-0">{it.size ? formatFileSize(it.size) : ''}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              <button type="button" onClick={addFromDrive} disabled={selected.length === 0}
                className="w-full px-3 py-2 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
                {selected.length}曲をBGMに登録する
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] text-ink-500 dark:text-ink-400 leading-relaxed">
            曲のファイル（mp3・m4a・wavなど、1曲15MBまで）を選ぶと、Googleドライブに保存してBGMに登録します。
            複数まとめて選べます。パソコンでは「フォルダーごと選ぶ」も使えます。
          </p>
          {uploading ? (
            <div className="flex items-center gap-2 px-3 py-3 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-xs text-indigo-700 dark:text-indigo-300">
              <Loader2 size={14} className="animate-spin shrink-0" />
              <span className="truncate">アップロード中…（{progress.done + 1} / {progress.total}曲）{progress.name}</span>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <label className="flex-1 flex items-center justify-center gap-2 px-3 py-3 text-sm rounded-lg border border-dashed
                border-ink-300 dark:border-ink-600 text-ink-500 dark:text-ink-400 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer">
                <Upload size={14} />曲を選ぶ（複数可）
                <input type="file" multiple accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" className="hidden" onChange={uploadFiles} />
              </label>
              <label className="hidden sm:flex flex-1 items-center justify-center gap-2 px-3 py-3 text-sm rounded-lg border border-dashed
                border-ink-300 dark:border-ink-600 text-ink-500 dark:text-ink-400 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer">
                <FolderOpen size={14} />フォルダーごと選ぶ
                <input type="file" webkitdirectory="" directory="" multiple className="hidden" onChange={uploadFiles} />
              </label>
            </div>
          )}
        </div>
      )}

      {notice && <p className="text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>}
      {error && <p className="text-xs text-red-500 whitespace-pre-line">{error}</p>}
    </section>
  )
}
