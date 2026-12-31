// 画面下に数秒だけ出す通知（解除直後の「元に戻す」）
import { useEffect, useRef, useState } from 'react'

export type ToastData = { key: number; text: string; action: string; run: () => void }
const TOAST_MS = 5000

export function useToast() {
  const [toast, setToast] = useState<ToastData | null>(null)
  const key = useRef(0)
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [toast])
  const show = (t: Omit<ToastData, 'key'>) => setToast({ ...t, key: ++key.current })
  const view = toast && (
    // ポップアップの中に出しても、外側のクリック扱いにしない
    <div key={toast.key} className="toast" role="status" onClick={(e) => e.stopPropagation()}>
      <span>{toast.text}</span>
      <button
        onClick={() => {
          toast.run()
          setToast(null)
        }}
      >
        {toast.action}
      </button>
    </div>
  )
  return { show, view }
}
