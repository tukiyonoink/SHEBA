// 画面に重ねるポップアップ。外側のタップ・「閉じる」・Esc で閉じる（重なっているときは一番上だけ）。
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export function Modal({ title, onClose, children, className = '' }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('.modal-back')
      if (e.key === 'Escape' && all[all.length - 1] === ref.current) onClose()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div ref={ref} className="modal-back" onClick={onClose}>
      <div className={`modal ${className}`} role="dialog" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head sticky">
          <strong>{title}</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        {children}
      </div>
    </div>
  )
}
