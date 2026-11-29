import { useState, useEffect, useRef, useCallback } from 'react'
import { Music, Play, Pause, SkipForward, SkipBack, Shuffle, Volume2, VolumeX, Settings, ChevronDown, ChevronUp, X, ExternalLink } from 'lucide-react'
import { loadYouTubeApi, trackLabel, trackSourceLabel, trackOpenUrl, resolveAudioSrc, driveAudioRef, SILENT_WAV } from '../../utils/bgm.js'

// v4.9: 画面の右下に常駐するBGMプレーヤー
// YouTube / YouTube Music は IFrame Player、音声ファイルは <audio> で再生する。
// YouTubeの規約上、再生中は小さな動画画面を表示したままにしています。
export default function BgmPlayer({ bgm, editable, ownerLabel, onChangeBgm, onOpenSettings, playRequest, getAudio }) {
  const tracks = bgm.tracks
  const [open, setOpen] = useState(false)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [idx, setIdx] = useState(0)
  const [nowTitle, setNowTitle] = useState('')
  const [message, setMessage] = useState('')
  const [loadingAudio, setLoadingAudio] = useState(false)
  const playSeqRef = useRef(0) // 曲を素早く切り替えたとき、古い読み込み結果を捨てるための番号
  const [volume, setVolume] = useState(bgm.volume)
  const [muted, setMuted] = useState(false)
  const [shuffle, setShuffle] = useState(bgm.shuffle)

  const wrapRef = useRef(null)
  const ytRef = useRef(null)
  const ytReadyRef = useRef(false)
  const audioRef = useRef(null)
  const errorCountRef = useRef(0)
  const msgTimer = useRef(null)
  // イベントハンドラから最新の状態を参照するためのref
  const stateRef = useRef({})
  stateRef.current = { tracks, idx, shuffle, volume, muted }

  const current = tracks[idx] || null
  const isYouTube = current && current.kind !== 'audio'

  const flash = useCallback((text) => {
    setMessage(text)
    if (msgTimer.current) clearTimeout(msgTimer.current)
    msgTimer.current = setTimeout(() => setMessage(''), 6000)
  }, [])

  // 曲を削除して範囲外になったら先頭へ
  useEffect(() => {
    if (idx >= tracks.length && tracks.length > 0) setIdx(0)
  }, [tracks.length, idx])

  useEffect(() => { setShuffle(bgm.shuffle) }, [bgm.shuffle])

  const effectiveVolume = muted ? 0 : volume

  useEffect(() => {
    try { if (ytRef.current && ytReadyRef.current) ytRef.current.setVolume(effectiveVolume) } catch { /* noop */ }
    if (audioRef.current) audioRef.current.volume = effectiveVolume / 100
  }, [effectiveVolume])

  const stopYouTube = () => {
    try { if (ytRef.current && ytReadyRef.current) ytRef.current.stopVideo() } catch { /* noop */ }
  }
  const stopAudio = () => {
    if (audioRef.current) audioRef.current.pause()
  }

  const nextIndex = useCallback((from) => {
    const { tracks: t, shuffle: sh } = stateRef.current
    if (t.length <= 1) return 0
    if (sh) {
      let n = from
      while (n === from) n = Math.floor(Math.random() * t.length)
      return n
    }
    return (from + 1) % t.length
  }, [])

  // ---- 再生の本体 ----
  const playTrack = useCallback(async (i) => {
    const { tracks: t } = stateRef.current
    const track = t[i]
    if (!track) return
    setIdx(i)
    setStarted(true)
    setNowTitle('')
    const vol = stateRef.current.muted ? 0 : stateRef.current.volume

    const seq = ++playSeqRef.current
    if (track.kind === 'audio') {
      stopYouTube()
      if (!audioRef.current) audioRef.current = new Audio()
      const a = audioRef.current
      a.onended = null
      a.onerror = null
      a.onplay = null
      a.onpause = null
      const isDrive = !!driveAudioRef(track.url)
      if (isDrive) {
        // タップした瞬間に無音を再生して「再生許可」を得ておく（iPhone対策）。曲の読み込みはそのあと
        try { a.src = SILENT_WAV; a.play().catch(() => {}) } catch { /* noop */ }
        setLoadingAudio(true)
        setPlaying(false)
      }
      let src
      try {
        src = await resolveAudioSrc(track, getAudio)
      } catch (err) {
        if (seq !== playSeqRef.current) return
        setLoadingAudio(false)
        flash(`「${trackLabel(track)}」：${err.message}`)
        handleTrackError(i, true)
        return
      }
      if (seq !== playSeqRef.current) return // 読み込み中に別の曲が選ばれた
      setLoadingAudio(false)
      a.src = src
      a.volume = vol / 100
      a.onended = () => {
        const cur = stateRef.current
        if (cur.tracks.length <= 1) { a.currentTime = 0; a.play().catch(() => {}) } else playTrack(nextIndex(cur.idx))
      }
      a.onerror = () => handleTrackError(i)
      a.onplay = () => { setPlaying(true); errorCountRef.current = 0 }
      a.onpause = () => setPlaying(false)
      try {
        await a.play()
        prefetchNext(i)
      } catch (err) {
        if (err && err.name === 'NotAllowedError') flash('ブラウザが自動再生を止めました。▶ をもう一度押してください')
        else handleTrackError(i)
      }
      return
    }

    stopAudio()
    let YT
    try {
      YT = await loadYouTubeApi()
    } catch (err) {
      flash(err.message)
      return
    }
    const listArgs = track.kind === 'ytplaylist' ? { list: track.listId, listType: 'playlist', index: 0 } : null

    if (ytRef.current && ytReadyRef.current) {
      if (listArgs) ytRef.current.loadPlaylist(listArgs)
      else ytRef.current.loadVideoById(track.videoId)
      ytRef.current.setVolume(vol)
      return
    }
    if (ytRef.current) return // 作成中

    const el = document.createElement('div')
    wrapRef.current.innerHTML = ''
    wrapRef.current.appendChild(el)
    ytRef.current = new YT.Player(el, {
      width: '100%',
      height: '100%',
      videoId: listArgs ? undefined : track.videoId,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        ...(listArgs ? { listType: 'playlist', list: track.listId } : {}),
      },
      events: {
        onReady: (e) => {
          ytReadyRef.current = true
          e.target.setVolume(stateRef.current.muted ? 0 : stateRef.current.volume)
          e.target.playVideo()
        },
        onStateChange: (e) => {
          const p = e.target
          if (e.data === 1) {
            setPlaying(true)
            errorCountRef.current = 0
            try { const d = p.getVideoData(); if (d && d.title) setNowTitle(d.title) } catch { /* noop */ }
          } else if (e.data === 2) {
            setPlaying(false)
          } else if (e.data === 0) {
            const cur = stateRef.current
            const tr = cur.tracks[cur.idx]
            if (tr && tr.kind === 'ytplaylist') {
              try {
                const list = p.getPlaylist() || []
                if (p.getPlaylistIndex() < list.length - 1) return // 再生リストの途中は自動で次へ進む
              } catch { /* noop */ }
            }
            if (cur.tracks.length <= 1) {
              if (tr && tr.kind === 'ytplaylist') p.playVideoAt(0)
              else { p.seekTo(0); p.playVideo() }
            } else {
              playTrack(nextIndex(cur.idx))
            }
          }
        },
        onError: () => handleTrackError(stateRef.current.idx),
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash, nextIndex])

  // 次の曲がドライブの曲なら、先に読み込んでおく（曲間の待ち時間を減らす）
  const prefetchNext = (i) => {
    const t = stateRef.current.tracks
    if (t.length <= 1 || stateRef.current.shuffle) return
    const next = t[(i + 1) % t.length]
    if (next && next.kind === 'audio' && driveAudioRef(next.url)) {
      setTimeout(() => { resolveAudioSrc(next, getAudio).catch(() => {}) }, 3000)
    }
  }

  // 再生できない曲（埋め込み禁止など）は飛ばす。全部ダメなら止める
  const handleTrackError = (i, quiet) => {
    const t = stateRef.current.tracks
    const tr = t[i]
    errorCountRef.current += 1
    setPlaying(false)
    if (errorCountRef.current >= Math.max(1, t.length)) {
      if (quiet) { errorCountRef.current = 0; return }
      flash(`「${tr ? trackLabel(tr) : '曲'}」を再生できませんでした。YouTube側で埋め込み再生が許可されていない曲の可能性があります`)
      errorCountRef.current = 0
      return
    }
    if (!quiet) {
      flash(tr && tr.kind === 'audio'
        ? `「${trackLabel(tr)}」は再生できない形式のため、次の曲にしました`
        : `「${tr ? trackLabel(tr) : '曲'}」は再生できないため、次の曲にしました（埋め込み再生が許可されていない曲など）`)
    }
    setTimeout(() => playTrack(nextIndex(i)), 800)
  }

  const togglePlay = () => {
    if (loadingAudio) return
    if (tracks.length === 0) {
      if (editable) onOpenSettings()
      return
    }
    if (!started) {
      playTrack(shuffle ? Math.floor(Math.random() * tracks.length) : Math.min(idx, tracks.length - 1))
      return
    }
    if (isYouTube) {
      const p = ytRef.current
      if (!p || !ytReadyRef.current) return
      if (playing) p.pauseVideo()
      else p.playVideo()
    } else if (audioRef.current) {
      if (playing) audioRef.current.pause()
      else audioRef.current.play().catch(() => flash('再生できませんでした'))
    }
  }

  const goNext = () => {
    if (tracks.length === 0) return
    if (isYouTube && current.kind === 'ytplaylist' && started) {
      try {
        const p = ytRef.current
        const list = p.getPlaylist() || []
        if (p.getPlaylistIndex() < list.length - 1) { p.nextVideo(); return }
      } catch { /* noop */ }
    }
    playTrack(nextIndex(idx))
  }

  const goPrev = () => {
    if (tracks.length === 0) return
    if (isYouTube && current.kind === 'ytplaylist' && started) {
      try {
        const p = ytRef.current
        if (p.getPlaylistIndex() > 0) { p.previousVideo(); return }
      } catch { /* noop */ }
    }
    playTrack((idx - 1 + tracks.length) % tracks.length)
  }

  const changeVolume = (v) => {
    setVolume(v)
    setMuted(false)
    if (editable) onChangeBgm({ ...bgm, volume: v })
  }

  const toggleShuffle = () => {
    const v = !shuffle
    setShuffle(v)
    if (editable) onChangeBgm({ ...bgm, shuffle: v })
  }

  // 設定画面の「この曲を再生」
  useEffect(() => {
    if (!playRequest) return
    const i = stateRef.current.tracks.findIndex(t => t.id === playRequest.trackId)
    if (i !== -1) { playTrack(i); setOpen(true) }
  }, [playRequest, playTrack])

  // 自動再生：ブラウザの制限で、最初に画面に触れたタイミングで流し始める
  const autoStartedRef = useRef(false)
  useEffect(() => {
    if (!bgm.autoStart || tracks.length === 0 || autoStartedRef.current) return
    const onFirst = (e) => {
      // プレーヤー自身のボタンを押した場合はそちらに任せる
      if (e.target.closest && e.target.closest('[data-bgm-player]')) return
      if (autoStartedRef.current) return
      autoStartedRef.current = true
      if (!started) playTrack(shuffle ? Math.floor(Math.random() * tracks.length) : 0)
      document.removeEventListener('pointerdown', onFirst, true)
    }
    document.addEventListener('pointerdown', onFirst, true)
    return () => document.removeEventListener('pointerdown', onFirst, true)
  }, [bgm.autoStart, tracks.length, started, shuffle, playTrack])

  // 後片付け
  useEffect(() => () => {
    try { if (ytRef.current) ytRef.current.destroy() } catch { /* noop */ }
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.src = '' }
    if (msgTimer.current) clearTimeout(msgTimer.current)
  }, [])

  if (!editable && tracks.length === 0) return null

  const title = nowTitle || (current ? trackLabel(current) : '')
  const showVideo = started && isYouTube

  return (
    <div data-bgm-player className="no-print fixed bottom-3 right-3 z-40 flex flex-col items-end gap-2 max-w-[calc(100vw-1.5rem)]">
      {message && (
        <div className="max-w-xs px-3 py-2 rounded-lg text-[11px] leading-relaxed bg-ink-800 text-white shadow-lg">{message}</div>
      )}

      <div className={`bg-white dark:bg-ink-800 border border-ink-200 dark:border-ink-700 shadow-xl rounded-2xl overflow-hidden transition-all
        ${open ? 'w-72' : 'w-auto'}`}>
        {/* 動画画面（YouTube再生中のみ表示。閉じても消さない） */}
        <div
          className={`${showVideo ? '' : 'hidden'} bg-black ${open ? 'w-72 h-[162px]' : 'w-[200px] h-[113px]'} [&_iframe]:w-full [&_iframe]:h-full`}
          ref={wrapRef}
        />

        {open ? (
          <div className="p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] text-ink-400 dark:text-ink-500">
                  {ownerLabel ? `${ownerLabel}のBGM` : 'BGM'}{current ? `・${trackSourceLabel(current)}` : ''}
                </p>
                <p className="text-sm font-medium text-ink-800 dark:text-ink-100 truncate" title={title}>
                  {loadingAudio ? '曲を読み込み中…' : (title || (tracks.length ? '▶ を押すと再生します' : '曲が登録されていません'))}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} title="小さくする" className="p-1 rounded text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700">
                <ChevronDown size={16} />
              </button>
            </div>

            <div className="flex items-center justify-center gap-2">
              <button type="button" onClick={toggleShuffle} title="シャッフル"
                className={`p-1.5 rounded-full ${shuffle ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950' : 'text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700'}`}>
                <Shuffle size={15} />
              </button>
              <button type="button" onClick={goPrev} disabled={!tracks.length} title="前の曲" className="p-1.5 rounded-full text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-700 disabled:opacity-40">
                <SkipBack size={18} />
              </button>
              <button type="button" onClick={togglePlay} title={playing ? '一時停止' : '再生'}
                className="w-11 h-11 flex items-center justify-center rounded-full bg-indigo-600 text-white hover:bg-indigo-700 shadow">
                {loadingAudio ? <span className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
              </button>
              <button type="button" onClick={goNext} disabled={!tracks.length} title="次の曲" className="p-1.5 rounded-full text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-700 disabled:opacity-40">
                <SkipForward size={18} />
              </button>
              {editable && (
                <button type="button" onClick={onOpenSettings} title="BGMの曲を登録・設定" className="p-1.5 rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700">
                  <Settings size={15} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setMuted(m => !m)} title={muted ? '音を出す' : '消音'} className="text-ink-500 dark:text-ink-400">
                {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <input type="range" min="0" max="100" value={effectiveVolume}
                onChange={(e) => changeVolume(Number(e.target.value))}
                className="flex-1 accent-indigo-600" aria-label="音量" />
              <span className="w-7 text-right text-[10px] text-ink-400">{effectiveVolume}</span>
            </div>

            {tracks.length > 0 ? (
              <ul className="max-h-44 overflow-y-auto custom-scroll -mx-1">
                {tracks.map((t, i) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => playTrack(i)}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs
                        ${i === idx && started ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-medium' : 'text-ink-600 dark:text-ink-300 hover:bg-ink-50 dark:hover:bg-ink-700'}`}>
                      <span className="w-4 text-center text-[10px] text-ink-400">{i === idx && started && playing ? '♪' : i + 1}</span>
                      <span className="flex-1 truncate">{trackLabel(t)}</span>
                      <span className="text-[9px] text-ink-400 shrink-0">{trackSourceLabel(t)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <button type="button" onClick={onOpenSettings}
                className="w-full px-3 py-2 text-xs rounded-lg border border-dashed border-ink-300 dark:border-ink-600 text-ink-500 hover:border-indigo-400 hover:text-indigo-600">
                ＋ BGMにする曲を登録する
              </button>
            )}

            {current && current.kind !== 'audio' && (
              <a href={trackOpenUrl(current)} target="_blank" rel="noopener noreferrer"
                className="flex items-center justify-end gap-1 text-[10px] text-ink-400 hover:text-indigo-600">
                <ExternalLink size={10} />{current.music ? 'YouTube Music' : 'YouTube'}で開く
              </a>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1 p-1.5">
            <button type="button" onClick={() => setOpen(true)} title="BGMプレーヤーを開く"
              className="flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-full text-xs text-ink-600 dark:text-ink-300 hover:bg-ink-100 dark:hover:bg-ink-700 max-w-[11rem]">
              <Music size={15} className={playing ? 'text-indigo-600 dark:text-indigo-400 animate-pulse' : ''} />
              <span className="truncate">{started && title ? title : 'BGM'}</span>
              <ChevronUp size={13} className="shrink-0" />
            </button>
            <button type="button" onClick={togglePlay} title={playing ? '一時停止' : '再生'}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-indigo-600 text-white hover:bg-indigo-700">
              {loadingAudio ? <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
            </button>
            {started && tracks.length > 1 && (
              <button type="button" onClick={goNext} title="次の曲" className="p-1.5 rounded-full text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-700">
                <SkipForward size={14} />
              </button>
            )}
            {started && (
              <button type="button" title="BGMを止める"
                onClick={() => { stopYouTube(); stopAudio(); setPlaying(false); setStarted(false) }}
                className="p-1.5 rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700">
                <X size={13} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
