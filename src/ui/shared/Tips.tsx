import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** data-tip を持つ要素にマウスを当てると説明を出す（指の操作では出さない）。delay はミリ秒 */
export function Tips({ delay }: { delay: number }) {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // 幅は中の一番長い行に合わせるので、出してから大きさを測って画面内に置く
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !tip) return
    const { rect } = tip
    const below = rect.bottom + 4
    el.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${below + el.offsetHeight <= window.innerHeight - 8 ? below : Math.max(8, rect.top - 4 - el.offsetHeight)}px`
  }, [tip])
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
      const show = () => setTip({ text: el.getAttribute('data-tip')!, rect: el.getBoundingClientRect() })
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
    <div ref={box} className="qc-tip" role="tooltip">
      {tip.text}
    </div>,
    document.body,
  )
}
