import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/** data-tip を持つ要素にマウスを当てると説明を出す（指の操作では出さない）。delay はミリ秒 */
export function Tips({ delay }: { delay: number }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean } | null>(null)
  useEffect(() => {
    let current: Element | null = null
    let timer = 0
    const hide = () => {
      window.clearTimeout(timer)
      current = null
      setTip(null)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerType !== 'mouse' || ev.buttons) return
      // 押せないボタンはイベントを出さないことがあるので、座標から要素を引く
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-tip]') ?? null
      if (el === current) return
      hide()
      if (!el) return
      current = el
      const show = () => {
        const r = el.getBoundingClientRect()
        const above = r.bottom > window.innerHeight * 0.6
        setTip({ text: el.getAttribute('data-tip')!, x: Math.max(8, Math.min(r.left, window.innerWidth - 288)), y: above ? r.top - 4 : r.bottom + 4, above })
      }
      if (delay) timer = window.setTimeout(show, delay)
      else show()
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('scroll', hide, true)
    return () => {
      hide()
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('scroll', hide, true)
    }
  }, [delay])
  if (!tip) return null
  return createPortal(
    <div className="qc-tip" role="tooltip" style={{ left: tip.x, top: tip.y, transform: tip.above ? 'translateY(-100%)' : undefined }}>
      {tip.text}
    </div>,
    document.body,
  )
}
