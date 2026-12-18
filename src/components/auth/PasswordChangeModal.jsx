import { useState } from 'react'
import { createPortal } from 'react-dom'
import { KeyRound, X, CheckCircle2 } from 'lucide-react'
import PasswordInput from './PasswordInput.jsx'
import { authApi } from '../../utils/api.js'

// v4.12: ログイン中にパスワードを変更するダイアログ（アカウントメニューから開く）
export default function PasswordChangeModal({ session, onClose, onSessionExpired }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (!currentPassword) {
      setError('現在のパスワードを入力してください')
      return
    }
    if (newPassword.length < 8) {
      setError('新しいパスワードは8文字以上で設定してください')
      return
    }
    if (newPassword.length > 100) {
      setError('パスワードが長すぎます')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('新しいパスワード（確認）が一致しません')
      return
    }
    if (newPassword === currentPassword) {
      setError('現在のパスワードとは異なるパスワードを設定してください')
      return
    }

    setLoading(true)
    try {
      const res = await authApi.updatePassword(session.sessionToken, currentPassword, newPassword)
      if (!res.success) {
        if (res.error && res.error.includes('セッションが無効')) {
          onSessionExpired?.()
          return
        }
        // 古いGAS（v4.11以前）のままの場合
        if (res.error === '不明な操作です') {
          setError('サーバー（GAS）が古いバージョンのままです。Code.gs を v4.12 に更新して再デプロイしてください。')
          return
        }
        setError(res.error || 'パスワードの変更に失敗しました')
        return
      }
      setDone(true)
    } catch {
      setError('通信に失敗しました。時間をおいて再度お試しください。')
    } finally {
      setLoading(false)
    }
  }

  // ヘッダーの backdrop-blur の中だと fixed が画面全体に広がらないため、body 直下に表示する
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-white dark:bg-ink-800 rounded-t-2xl sm:rounded-2xl shadow-xl p-5"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink-800 dark:text-ink-100">
            <KeyRound size={16} className="text-indigo-600 dark:text-indigo-400" />
            パスワードの変更
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700 transition-colors"
            title="閉じる"
          >
            <X size={16} />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 px-3 py-3">
              <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <p className="text-sm text-emerald-800 dark:text-emerald-300 leading-relaxed">
                パスワードを変更しました。<br />
                ほかの端末でログインしていた場合は、ログアウトされます。
                登録メールアドレスにお知らせを送りました。
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-full py-2.5 rounded-lg text-sm font-medium bg-indigo-700 hover:bg-indigo-800 text-white transition-colors"
            >
              閉じる
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-ink-400 dark:text-ink-500">{session.email}</p>

            <div>
              <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">現在のパスワード</label>
              <PasswordInput
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="現在のパスワード"
                autoComplete="current-password"
              />
            </div>

            <div>
              <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">新しいパスワード（8文字以上）</label>
              <PasswordInput
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="新しいパスワード"
                autoComplete="new-password"
              />
            </div>

            <div>
              <label className="block text-xs text-ink-500 dark:text-ink-400 mb-1">新しいパスワード（確認）</label>
              <PasswordInput
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="もう一度入力"
                autoComplete="new-password"
              />
            </div>

            {error && <p className="text-xs text-red-500 leading-relaxed">{error}</p>}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg text-sm text-ink-600 dark:text-ink-300
                  border border-ink-200 dark:border-ink-600 hover:bg-ink-50 dark:hover:bg-ink-700 transition-colors"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium
                  bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white transition-colors"
              >
                <KeyRound size={14} />
                {loading ? '変更中…' : '変更する'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  )
}
