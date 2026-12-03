import { useState, useEffect } from 'react'
import { Plus, Pencil, Trash2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, User, Calendar, Video, Image as ImageIcon, X, Loader2, Globe, FileText, HardDrive, Star, Monitor } from 'lucide-react'
import { parseVideoUrl } from '../utils/video.js'
import VideoEmbed from './VideoEmbed.jsx'
import { resizeImageFile, formatFileSize } from '../utils/imageResize.js'
import { dataApi } from '../utils/api.js'
import { linkHost, formatBytes } from './EntryAttachments.jsx'
import { getEntryPhotos, thumbImageUrl } from './MediaViewer.jsx'
import DrivePhotoImport from './DrivePhotoImport.jsx'
import LocalFolderPhotoImport from './LocalFolderPhotoImport.jsx'

const MAX_LINKS = 5
const MAX_FILES = 5
const MAX_PHOTOS = 20 // 1つの出来事に登録できる写真の枚数（GAS側と揃える）
const MAX_PDF_BYTES = 10 * 1024 * 1024 // 10MB
const DRIVE_IMPORT_BATCH = 3 // Googleドライブ取り込みで1回に送る枚数（GAS側の上限は5）

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'))
    r.readAsDataURL(file)
  })
}

const isValidHttpUrl = (url) => /^https?:\/\/[^\s]+$/i.test(url)

const MONTHS = ['', '1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']

const emptyForm = {
  year: new Date().getFullYear(),
  month: '',
  title: '',
  category: 'general',
  memo: '',
  videoUrl: '',
  photos: [], // [{ fileId, url }] 先頭が表紙
  links: [],
  files: [],
}

export default function Editor({ profile, entries, editingEntry, onProfileChange, onAdd, onUpdate, onDelete, onEdit, categories, session }) {
  const [form, setForm] = useState(emptyForm)
  const [profileOpen, setProfileOpen] = useState(!profile.birthYear)
  const [errors, setErrors] = useState({})
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoProgress, setPhotoProgress] = useState({ done: 0, total: 0 })
  const [photoError, setPhotoError] = useState('')
  const [driveOpen, setDriveOpen] = useState(false)
  const [localOpen, setLocalOpen] = useState(false) // v4.11.0: パソコンのフォルダーから
  const [linkUrl, setLinkUrl] = useState('')
  const [linkTitle, setLinkTitle] = useState('')
  const [linkError, setLinkError] = useState('')
  const [fileUploading, setFileUploading] = useState(false)
  const [fileError, setFileError] = useState('')

  useEffect(() => {
    if (editingEntry) {
      setForm({
        year: editingEntry.year,
        month: editingEntry.month || '',
        title: editingEntry.title,
        category: editingEntry.category,
        memo: editingEntry.memo || '',
        videoUrl: editingEntry.videoUrl || '',
        photos: getEntryPhotos(editingEntry),
        links: Array.isArray(editingEntry.links) ? editingEntry.links : [],
        files: Array.isArray(editingEntry.files) ? editingEntry.files : [],
      })
      setLinkUrl('')
      setLinkTitle('')
      setLinkError('')
      setFileError('')
    }
  }, [editingEntry])

  const validate = () => {
    const e = {}
    if (!form.year || isNaN(form.year) || form.year < 1900 || form.year > 2100) {
      e.year = '有効な年を入力してください'
    }
    if (!form.title.trim()) e.title = '出来事を入力してください'
    if (form.videoUrl.trim() && !parseVideoUrl(form.videoUrl.trim())) {
      e.videoUrl = '有効なURLを入力してください'
    }
    return e
  }

  const handleSubmit = () => {
    const e = validate()
    // 入力欄に残ったままのURLも登録する
    let links = form.links
    const pendingUrl = linkUrl.trim()
    if (pendingUrl) {
      if (!isValidHttpUrl(pendingUrl)) {
        e.links = 'ホームページURLは http:// または https:// で始まる形で入力してください'
      } else if (links.length >= MAX_LINKS) {
        e.links = `ホームページURLは${MAX_LINKS}件までです`
      } else {
        links = [...links, { url: pendingUrl, title: linkTitle.trim() }]
      }
    }
    if (fileUploading) e.files = 'PDFのアップロード完了をお待ちください'
    if (photoUploading) e.photos = '写真のアップロード完了をお待ちください'
    setErrors(e)
    if (Object.keys(e).length > 0) return

    const entryData = {
      year: parseInt(form.year),
      month: form.month ? parseInt(form.month) : null,
      title: form.title.trim(),
      category: form.category,
      memo: form.memo.trim(),
      videoUrl: form.videoUrl.trim(),
      photos: form.photos,
      photoUrl: form.photos[0]?.url || '',
      links,
      files: form.files,
    }

    if (editingEntry) {
      onUpdate(editingEntry.id, entryData)
    } else {
      onAdd(entryData)
    }
    setForm(emptyForm)
    setErrors({})
    setLinkUrl('')
    setLinkTitle('')
    setLinkError('')
    setFileError('')
  }

  const handleCancel = () => {
    onEdit(null)
    setForm(emptyForm)
    setErrors({})
    setPhotoError('')
    setLinkUrl('')
    setLinkTitle('')
    setLinkError('')
    setFileError('')
  }

  const handleAddLink = () => {
    const url = linkUrl.trim()
    setLinkError('')
    if (!url) return
    if (!isValidHttpUrl(url)) {
      setLinkError('http:// または https:// で始まるURLを入力してください')
      return
    }
    if (form.links.length >= MAX_LINKS) {
      setLinkError(`ホームページURLは${MAX_LINKS}件までです`)
      return
    }
    setForm(f => ({ ...f, links: [...f.links, { url, title: linkTitle.trim() }] }))
    setLinkUrl('')
    setLinkTitle('')
  }

  const handleRemoveLink = (idx) => {
    setForm(f => ({ ...f, links: f.links.filter((_, i) => i !== idx) }))
  }

  const handlePdfSelect = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return

    setFileError('')
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf) {
      setFileError('PDFファイルを選択してください')
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      setFileError(`ファイルが大きすぎます（${formatBytes(file.size)}）。10MBまでのPDFを選択してください`)
      return
    }
    if (form.files.length >= MAX_FILES) {
      setFileError(`PDFファイルは${MAX_FILES}件までです`)
      return
    }

    setFileUploading(true)
    try {
      const base64 = await readFileAsBase64(file)
      const res = await dataApi.uploadFile(session.sessionToken, file.name, 'application/pdf', base64)
      if (!res.success) {
        setFileError(res.error || 'アップロードに失敗しました')
        return
      }
      setForm(f => ({ ...f, files: [...f.files, res.file] }))
    } catch (err) {
      setFileError(err.message || 'アップロードに失敗しました')
    } finally {
      setFileUploading(false)
    }
  }

  const handleRemoveFile = (idx) => {
    setForm(f => ({ ...f, files: f.files.filter((_, i) => i !== idx) }))
  }

  // 写真の追加（複数枚まとめて選択可。1枚ずつ縮小してGoogleドライブへ保存）
  const handlePhotoSelect = async (e) => {
    const selected = Array.from(e.target.files || [])
    e.target.value = ''
    await uploadLocalFiles(selected)
  }

  // 端末のファイル（File配列）を1枚ずつ縮小してアップロード
  const uploadLocalFiles = async (selected) => {
    if (selected.length === 0) return

    setPhotoError('')
    const room = MAX_PHOTOS - form.photos.length
    if (room <= 0) {
      setPhotoError(`写真は${MAX_PHOTOS}枚までです`)
      return
    }
    const targets = selected.slice(0, room)
    const errorsList = []
    if (selected.length > room) {
      errorsList.push(`写真は${MAX_PHOTOS}枚までのため、${selected.length - room}枚は追加しませんでした`)
    }

    setPhotoUploading(true)
    setPhotoProgress({ done: 0, total: targets.length })
    for (let i = 0; i < targets.length; i++) {
      const file = targets[i]
      try {
        const resized = await resizeImageFile(file)
        const res = await dataApi.uploadPhoto(
          session.sessionToken,
          file.name.replace(/\.[^.]+$/, '') + '.jpg',
          resized.mimeType,
          resized.base64Data
        )
        if (res.success) {
          // 1枚アップロードできるたびに一覧へ追加（途中で失敗しても成功分は残る）
          setForm(f => ({ ...f, photos: [...f.photos, { fileId: res.fileId || '', url: res.photoUrl }] }))
        } else {
          errorsList.push(`${file.name}：${res.error || 'アップロードに失敗しました'}`)
        }
      } catch (err) {
        errorsList.push(`${file.name}：${err.message || '画像の処理に失敗しました'}`)
      }
      setPhotoProgress({ done: i + 1, total: targets.length })
    }
    setPhotoUploading(false)
    if (errorsList.length > 0) setPhotoError(errorsList.join('\n'))
  }

  // v4.11.0: パソコンのフォルダーから選んだ写真を取り込み
  // parsed があれば（フォルダー名「1995年5月東北」など）年・月・出来事も入力する
  const handleLocalFolderImport = async (files, parsed) => {
    setLocalOpen(false)
    if (parsed) {
      setForm(f => ({
        ...f,
        year: parsed.year,
        month: parsed.month ? String(parsed.month) : f.month,
        title: parsed.title || f.title,
      }))
      setErrors(er => ({ ...er, year: undefined, title: parsed.title ? undefined : er.title }))
    }
    await uploadLocalFiles(files)
  }

  // v4.8: Googleドライブから選んだ写真を取り込み（数枚ずつGASへ送り、縮小コピーを保存）
  const handleDriveImport = async (items) => {
    setDriveOpen(false)
    setPhotoError('')
    const room = MAX_PHOTOS - form.photos.length
    if (room <= 0) {
      setPhotoError(`写真は${MAX_PHOTOS}枚までです`)
      return
    }
    const targets = items.slice(0, room)
    const errorsList = []
    if (items.length > room) {
      errorsList.push(`写真は${MAX_PHOTOS}枚までのため、${items.length - room}枚は追加しませんでした`)
    }
    const nameOf = (id) => (targets.find(t => t.id === id) || {}).name || '写真'

    setPhotoUploading(true)
    setPhotoProgress({ done: 0, total: targets.length })
    for (let i = 0; i < targets.length; i += DRIVE_IMPORT_BATCH) {
      const batch = targets.slice(i, i + DRIVE_IMPORT_BATCH)
      try {
        const res = await dataApi.importDrivePhotos(session.sessionToken, batch.map(t => ({ id: t.id, resourceKey: t.resourceKey || '' })))
        if (res.success) {
          const added = (res.photos || []).map(p => ({ fileId: p.fileId || '', url: p.url }))
          if (added.length > 0) setForm(f => ({ ...f, photos: [...f.photos, ...added].slice(0, MAX_PHOTOS) }))
          ;(res.errors || []).forEach(er => errorsList.push(`${er.name || nameOf(er.id)}：${er.error}`))
        } else {
          batch.forEach(t => errorsList.push(`${t.name}：${res.error || '取り込みに失敗しました'}`))
        }
      } catch (err) {
        batch.forEach(t => errorsList.push(`${t.name}：${err.message || '取り込みに失敗しました'}`))
      }
      setPhotoProgress({ done: Math.min(i + DRIVE_IMPORT_BATCH, targets.length), total: targets.length })
    }
    setPhotoUploading(false)
    if (errorsList.length > 0) setPhotoError(errorsList.join('\n'))
  }

  const handleRemovePhoto = (idx) => {
    setForm(f => ({ ...f, photos: f.photos.filter((_, i) => i !== idx) }))
  }

  // v4.8.1: 指定した写真を表紙にする（先頭へ移動。他の写真の順番はそのまま）
  const handleSetCover = (idx) => {
    if (idx <= 0) return
    setForm(f => {
      if (idx >= f.photos.length) return f
      const photos = [...f.photos]
      const [cover] = photos.splice(idx, 1)
      return { ...f, photos: [cover, ...photos] }
    })
  }

  // 写真の並べ替え（先頭＝表紙）
  const handleMovePhoto = (idx, delta) => {
    setForm(f => {
      const to = idx + delta
      if (to < 0 || to >= f.photos.length) return f
      const photos = [...f.photos]
      ;[photos[idx], photos[to]] = [photos[to], photos[idx]]
      return { ...f, photos }
    })
  }

  const calcAge = (year) => {
    if (!profile.birthYear || !year) return null
    const age = parseInt(year) - parseInt(profile.birthYear)
    return age >= 0 ? age : null
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-ink-900">
      <div className="border-b border-ink-100 dark:border-ink-700">
        <button
          onClick={() => setProfileOpen(o => !o)}
          className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium
            text-ink-700 dark:text-ink-200 hover:bg-ink-50 dark:hover:bg-ink-800 transition-colors"
        >
          <div className="flex items-center gap-2">
            <User size={15} className="text-ink-400" />
            <span>プロフィール設定</span>
            {profile.name && (
              <span className="text-xs text-ink-400 font-normal">— {profile.name}</span>
            )}
          </div>
          {profileOpen ? <ChevronUp size={15} className="text-ink-400" /> : <ChevronDown size={15} className="text-ink-400" />}
        </button>

        {profileOpen && (
          <div className="px-4 pb-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-ink-500 dark:text-ink-400 mb-1">お名前（任意）</label>
              <input
                type="text"
                value={profile.name}
                onChange={e => onProfileChange({ ...profile, name: e.target.value })}
                placeholder="山田 太郎"
                className="w-full px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600
                  bg-washi dark:bg-ink-800 text-ink-900 dark:text-ink-100
                  focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:focus:ring-indigo-400
                  placeholder:text-ink-300 dark:placeholder:text-ink-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-500 dark:text-ink-400 mb-1">
                <Calendar size={12} className="inline mr-1" />生年月日（年齢自動計算に使用）
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={profile.birthYear}
                  onChange={e => onProfileChange({ ...profile, birthYear: e.target.value })}
                  placeholder="1980"
                  className="w-24 px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600
                    bg-washi dark:bg-ink-800 text-ink-900 dark:text-ink-100
                    focus:outline-none focus:ring-2 focus:ring-indigo-500
                    placeholder:text-ink-300 dark:placeholder:text-ink-600"
                />
                <span className="self-center text-sm text-ink-500">年</span>
                <select
                  value={profile.birthMonth}
                  onChange={e => onProfileChange({ ...profile, birthMonth: e.target.value })}
                  className="px-2 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600
                    bg-washi dark:bg-ink-800 text-ink-900 dark:text-ink-100
                    focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">月</option>
                  {MONTHS.slice(1).map((m, i) => (
                    <option key={i + 1} value={i + 1}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-4 border-b border-ink-100 dark:border-ink-700 bg-ink-50/50 dark:bg-ink-800/40">
        <h2 className="text-xs font-semibold text-ink-500 dark:text-ink-400 uppercase tracking-wider mb-3">
          {editingEntry ? '📝 出来事を編集' : '＋ 出来事を追加'}
        </h2>

        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">年 *</label>
              <input
                type="number"
                value={form.year}
                onChange={e => setForm(f => ({ ...f, year: e.target.value }))}
                placeholder="2000"
                className={`w-full px-3 py-2 text-sm rounded-lg border
                  bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                  focus:outline-none focus:ring-2 focus:ring-indigo-500
                  placeholder:text-ink-300 dark:placeholder:text-ink-600
                  ${errors.year ? 'border-red-400' : 'border-ink-200 dark:border-ink-600'}`}
              />
              {errors.year && <p className="text-xs text-red-500 mt-0.5">{errors.year}</p>}
            </div>
            <div>
              <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">月（任意）</label>
              <select
                value={form.month}
                onChange={e => setForm(f => ({ ...f, month: e.target.value }))}
                className="px-2 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600
                  bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                  focus:outline-none focus:ring-2 focus:ring-indigo-500 h-[38px]"
              >
                <option value="">—</option>
                {MONTHS.slice(1).map((m, i) => (
                  <option key={i + 1} value={i + 1}>{m}</option>
                ))}
              </select>
            </div>
            {profile.birthYear && form.year && calcAge(form.year) !== null && (
              <div className="self-end pb-1.5">
                <span className="text-xs px-2 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-medium whitespace-nowrap">
                  {calcAge(form.year)}歳
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">カテゴリ</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(categories).map(([key, cat]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, category: key }))}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                    form.category === key
                      ? `${cat.color} text-white border-transparent`
                      : 'bg-white dark:bg-ink-800 text-ink-600 dark:text-ink-300 border-ink-200 dark:border-ink-600 hover:border-ink-400'
                  }`}
                >
                  <span>{cat.icon}</span>
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">出来事 *</label>
            <input
              type="text"
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="例：大学入学、結婚、転職…"
              className={`w-full px-3 py-2 text-sm rounded-lg border
                bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                focus:outline-none focus:ring-2 focus:ring-indigo-500
                placeholder:text-ink-300 dark:placeholder:text-ink-600
                ${errors.title ? 'border-red-400' : 'border-ink-200 dark:border-ink-600'}`}
              onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleSubmit()}
            />
            {errors.title && <p className="text-xs text-red-500 mt-0.5">{errors.title}</p>}
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">
              <Video size={12} className="inline mr-1" />動画URL（任意）
            </label>
            <input
              type="url"
              value={form.videoUrl}
              onChange={e => setForm(f => ({ ...f, videoUrl: e.target.value }))}
              placeholder="https://www.youtube.com/watch?v=..."
              className={`w-full px-3 py-2 text-sm rounded-lg border
                bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                focus:outline-none focus:ring-2 focus:ring-indigo-500
                placeholder:text-ink-300 dark:placeholder:text-ink-600
                ${errors.videoUrl ? 'border-red-400' : 'border-ink-200 dark:border-ink-600'}`}
            />
            {errors.videoUrl && <p className="text-xs text-red-500 mt-0.5">{errors.videoUrl}</p>}
            <p className="text-[11px] text-ink-400 dark:text-ink-500 mt-1 leading-relaxed">
              YouTube・X・Instagram・TikTokなどの動画リンクを貼ると、年表からその時の映像を振り返れます
            </p>
            {form.videoUrl.trim() && parseVideoUrl(form.videoUrl.trim()) && (
              <div className="mt-2 max-w-[220px]">
                <VideoEmbed videoUrl={form.videoUrl.trim()} compact />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">
              <ImageIcon size={12} className="inline mr-1" />写真（任意）
            </label>

            {form.photos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-2">
                {form.photos.map((p, i) => (
                  <div key={`${i}-${p.url}`} className="relative group">
                    <img
                      src={thumbImageUrl(p.url, 300)}
                      alt={`写真${i + 1}`}
                      className={`w-full aspect-square object-cover rounded-lg border-2 ${
                        i === 0 ? 'border-indigo-500' : 'border-ink-200 dark:border-ink-600'
                      }`}
                    />
                    {i === 0 ? (
                      <span className="absolute top-1 left-1 flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                        <Star size={9} fill="currentColor" />表紙
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetCover(i)}
                        title="この写真を表紙にする"
                        className="absolute top-1 left-1 flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded
                          bg-black/55 text-white hover:bg-indigo-600 transition-colors"
                      >
                        <Star size={9} />表紙にする
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(i)}
                      title="この写真を外す"
                      className="absolute -top-1.5 -right-1.5 w-6 h-6 flex items-center justify-center rounded-full
                        bg-ink-800 text-white shadow hover:bg-red-600 transition-colors"
                    >
                      <X size={13} />
                    </button>
                    {form.photos.length > 1 && (
                      <div className="absolute bottom-1 inset-x-1 flex justify-between">
                        <button
                          type="button"
                          onClick={() => handleMovePhoto(i, -1)}
                          disabled={i === 0}
                          title="前へ移動"
                          className="w-6 h-6 flex items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-0 hover:bg-black/75"
                        >
                          <ChevronLeft size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMovePhoto(i, 1)}
                          disabled={i === form.photos.length - 1}
                          title="後ろへ移動"
                          className="w-6 h-6 flex items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-0 hover:bg-black/75"
                        >
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {form.photos.length < MAX_PHOTOS && (
              <label className={`flex items-center justify-center gap-2 w-full px-3 py-3 text-sm rounded-lg border border-dashed
                border-ink-300 dark:border-ink-600 text-ink-400 dark:text-ink-500 transition-colors
                ${photoUploading ? 'cursor-wait' : 'hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer'}`}>
                {photoUploading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    アップロード中…（{photoProgress.done} / {photoProgress.total}枚）
                  </>
                ) : (
                  <>
                    <ImageIcon size={14} />
                    {form.photos.length === 0 ? '写真を選択（複数枚まとめて選べます）' : `写真を追加（あと${MAX_PHOTOS - form.photos.length}枚）`}
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  disabled={photoUploading}
                  onChange={handlePhotoSelect}
                />
              </label>
            )}
            {form.photos.length < MAX_PHOTOS && !photoUploading && (
              <button
                type="button"
                onClick={() => setDriveOpen(true)}
                className="mt-2 flex items-center justify-center gap-2 w-full px-3 py-2.5 text-sm rounded-lg border border-dashed
                  border-ink-300 dark:border-ink-600 text-ink-400 dark:text-ink-500 transition-colors
                  hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <HardDrive size={14} />
                Googleドライブから追加（フォルダーごとOK）
              </button>
            )}
            {form.photos.length < MAX_PHOTOS && !photoUploading && (
              <button
                type="button"
                onClick={() => setLocalOpen(true)}
                className="mt-2 hidden sm:flex items-center justify-center gap-2 w-full px-3 py-2.5 text-sm rounded-lg border border-dashed
                  border-ink-300 dark:border-ink-600 text-ink-400 dark:text-ink-500 transition-colors
                  hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <Monitor size={14} />
                パソコンのフォルダーから追加（年・月・出来事も自動入力）
              </button>
            )}
            <LocalFolderPhotoImport
              open={localOpen}
              onClose={() => setLocalOpen(false)}
              onImport={handleLocalFolderImport}
              room={MAX_PHOTOS - form.photos.length}
              allowAutofill={!editingEntry}
            />
            <DrivePhotoImport
              open={driveOpen}
              onClose={() => setDriveOpen(false)}
              onImport={handleDriveImport}
              room={MAX_PHOTOS - form.photos.length}
              session={session}
            />
            {photoError && <p className="text-xs text-red-500 mt-1 whitespace-pre-line">{photoError}</p>}
            {errors.photos && <p className="text-xs text-red-500 mt-1">{errors.photos}</p>}
            <p className="text-[11px] text-ink-400 dark:text-ink-500 mt-1 leading-relaxed">
              最大{MAX_PHOTOS}枚。自動で縮小してGoogleドライブに保存されます。「表紙にする」を押した写真が年表の表紙になり、クリックするとスライドショーで見られます
            </p>
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">
              <Globe size={12} className="inline mr-1" />ホームページURL（任意・{MAX_LINKS}件まで）
            </label>
            {form.links.length > 0 && (
              <ul className="space-y-1 mb-2">
                {form.links.map((link, idx) => (
                  <li key={idx} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-800">
                    <Globe size={12} className="text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
                    <span className="flex-1 min-w-0 truncate text-ink-700 dark:text-ink-200" title={link.url}>
                      {link.title || linkHost(link.url)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveLink(idx)}
                      title="このURLを外す"
                      className="p-0.5 rounded text-ink-400 hover:text-red-600"
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {form.links.length < MAX_LINKS && (
              <div className="space-y-1.5">
                <input
                  type="url"
                  inputMode="url"
                  value={linkUrl}
                  onChange={e => { setLinkUrl(e.target.value); setLinkError('') }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddLink() } }}
                  placeholder="https://example.com/..."
                  className={`w-full px-3 py-2 text-sm rounded-lg border
                    bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                    focus:outline-none focus:ring-2 focus:ring-indigo-500
                    placeholder:text-ink-300 dark:placeholder:text-ink-600
                    ${linkError || errors.links ? 'border-red-400' : 'border-ink-200 dark:border-ink-600'}`}
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={linkTitle}
                    maxLength={100}
                    onChange={e => setLinkTitle(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddLink() } }}
                    placeholder="表示名（任意）例：母校のホームページ"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg border border-ink-200 dark:border-ink-600
                      bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                      focus:outline-none focus:ring-2 focus:ring-indigo-500
                      placeholder:text-ink-300 dark:placeholder:text-ink-600"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    disabled={!linkUrl.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-indigo-300 dark:border-indigo-700
                      text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 disabled:opacity-40 transition-colors"
                  >
                    <Plus size={12} />
                    追加
                  </button>
                </div>
              </div>
            )}
            {(linkError || errors.links) && <p className="text-xs text-red-500 mt-1">{linkError || errors.links}</p>}
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">
              <FileText size={12} className="inline mr-1" />PDFファイル（任意・{MAX_FILES}件まで・各10MBまで）
            </label>
            {form.files.length > 0 && (
              <ul className="space-y-1 mb-2">
                {form.files.map((file, idx) => (
                  <li key={file.fileId || idx} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs border border-ink-200 dark:border-ink-600 bg-white dark:bg-ink-800">
                    <FileText size={12} className="text-vermillion flex-shrink-0" />
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-0 truncate text-ink-700 dark:text-ink-200 hover:underline"
                    >
                      {file.name}
                    </a>
                    {file.size > 0 && <span className="text-[10px] text-ink-400">{formatBytes(file.size)}</span>}
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(idx)}
                      title="このPDFを外す"
                      className="p-0.5 rounded text-ink-400 hover:text-red-600"
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {form.files.length < MAX_FILES && (
              <label className={`flex items-center justify-center gap-2 w-full px-3 py-3 text-sm rounded-lg border border-dashed
                border-ink-300 dark:border-ink-600 text-ink-400 dark:text-ink-500 transition-colors
                ${fileUploading ? 'cursor-wait' : 'hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer'}`}>
                {fileUploading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    アップロード中…
                  </>
                ) : (
                  <>
                    <FileText size={14} />
                    PDFを選択（卒業証書・記念誌・旅行のしおりなど）
                  </>
                )}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  disabled={fileUploading}
                  onChange={handlePdfSelect}
                />
              </label>
            )}
            {(fileError || errors.files) && <p className="text-xs text-red-500 mt-1">{fileError || errors.files}</p>}
          </div>

          <div>
            <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">詳細メモ（任意）</label>
            <textarea
              value={form.memo}
              onChange={e => setForm(f => ({ ...f, memo: e.target.value }))}
              placeholder="その時の気持ちや状況を記録…"
              rows={2}
              className="w-full px-3 py-2 text-sm rounded-lg border border-ink-200 dark:border-ink-600
                bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-100
                focus:outline-none focus:ring-2 focus:ring-indigo-500
                placeholder:text-ink-300 dark:placeholder:text-ink-600 resize-none"
            />
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleSubmit}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium
                bg-indigo-700 hover:bg-indigo-800 text-white transition-colors"
            >
              {editingEntry ? (
                <>
                  <Pencil size={14} />
                  更新
                </>
              ) : (
                <>
                  <Plus size={14} />
                  追加
                </>
              )}
            </button>
            {editingEntry && (
              <button
                onClick={handleCancel}
                className="px-4 py-2.5 rounded-lg text-sm text-ink-600 dark:text-ink-300
                  border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-800 transition-colors"
              >
                キャンセル
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scroll">
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-center px-4">
            <div className="text-4xl mb-3 opacity-30">📖</div>
            <p className="text-sm text-ink-400 dark:text-ink-500">
              出来事を追加すると、ここにリストが表示されます
            </p>
          </div>
        ) : (
          <div className="divide-y divide-ink-100 dark:divide-ink-700/50">
            {entries.map(entry => {
              const cat = categories[entry.category] || categories.general
              const age = calcAge(entry.year)
              return (
                <div
                  key={entry.id}
                  className={`group flex items-start gap-3 px-4 py-3 hover:bg-ink-50 dark:hover:bg-ink-800/40 transition-colors ${
                    editingEntry?.id === entry.id ? 'bg-indigo-50 dark:bg-indigo-950/30' : ''
                  }`}
                >
                  <div
                    className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${cat.color} ring-2 ${cat.color.replace('bg-', 'ring-')}/20`}
                    style={{ marginTop: '6px' }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-ink-400 dark:text-ink-500 font-display">
                        {entry.year}{entry.month ? `年${entry.month}月` : '年'}
                      </span>
                      {age !== null && (
                        <span className="text-[10px] text-ink-300 dark:text-ink-600">({age}歳)</span>
                      )}
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${cat.lightBg} ${cat.darkBg} ${cat.textColor}`}>
                        {cat.icon} {cat.label}
                      </span>
                      {entry.videoUrl && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-100 dark:bg-ink-700 text-ink-500 dark:text-ink-300 flex items-center gap-0.5">
                          <Video size={9} /> 動画
                        </span>
                      )}
                      {getEntryPhotos(entry).length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-100 dark:bg-ink-700 text-ink-500 dark:text-ink-300 flex items-center gap-0.5">
                          <ImageIcon size={9} /> 写真{getEntryPhotos(entry).length > 1 ? `×${getEntryPhotos(entry).length}` : ''}
                        </span>
                      )}
                      {entry.links?.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-100 dark:bg-ink-700 text-ink-500 dark:text-ink-300 flex items-center gap-0.5">
                          <Globe size={9} /> URL{entry.links.length > 1 ? `×${entry.links.length}` : ''}
                        </span>
                      )}
                      {entry.files?.length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-100 dark:bg-ink-700 text-ink-500 dark:text-ink-300 flex items-center gap-0.5">
                          <FileText size={9} /> PDF{entry.files.length > 1 ? `×${entry.files.length}` : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-ink-800 dark:text-ink-200 font-medium leading-snug mt-0.5">
                      {entry.title}
                    </p>
                    {entry.memo && (
                      <p className="text-xs text-ink-400 dark:text-ink-500 mt-0.5 leading-relaxed line-clamp-2">
                        {entry.memo}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                    <button
                      onClick={() => onEdit(entry)}
                      className="p-1.5 rounded-md text-ink-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 transition-colors"
                      title="編集"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => confirm('この出来事を削除しますか？') && onDelete(entry.id)}
                      className="p-1.5 rounded-md text-ink-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950 transition-colors"
                      title="削除"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
