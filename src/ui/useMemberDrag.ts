// 編成のメンバーを枠へドラッグする操作。マウスは動かすとすぐ、指は長押ししてから（それまではスクロールできる）。
import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const LONG_PRESS_MS = 250

export interface MemberDrag {
  svtId: number
  /** 枠からのドラッグなら、その番号 */
  from: number | null
  image?: string
  x: number
  y: number
  /** 指している枠 */
  over: number | null
}

const slotAt = (x: number, y: number) => {
  const el = document.elementFromPoint(x, y)?.closest('[data-party-slot]')
  return el ? Number(el.getAttribute('data-party-slot')) : null
}

export function useMemberDrag(onDrop: (svtId: number, from: number | null, to: number) => void) {
  const [drag, setDrag] = useState<MemberDrag | null>(null)
  /** ドラッグした直後の click は無視する */
  const moved = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })
  useEffect(() => () => stop.current?.(), [])

  const start = (ev: ReactPointerEvent, svtId: number, from: number | null, image?: string) => {
    if (ev.button !== 0) return
    stop.current?.()
    moved.current = false
    const touch = ev.pointerType === 'touch'
    const sx = ev.clientX
    const sy = ev.clientY
    let active = false
    const begin = (x: number, y: number) => {
      active = true
      moved.current = true
      setDrag({ svtId, from, image, x, y, over: slotAt(x, y) })
    }
    const timer = touch ? window.setTimeout(() => begin(sx, sy), LONG_PRESS_MS) : undefined
    const move = (e: PointerEvent) => {
      const far = Math.hypot(e.clientX - sx, e.clientY - sy) > 8
      if (active || (!touch && far)) begin(e.clientX, e.clientY)
      else if (touch && far) end() // スクロール
    }
    const up = (e: PointerEvent) => {
      const to = active ? slotAt(e.clientX, e.clientY) : null
      end()
      if (to !== null) drop.current(svtId, from, to)
    }
    // ドラッグ中は画面をスクロールさせない
    const block = (e: TouchEvent) => active && e.preventDefault()
    const menu = (e: Event) => e.preventDefault()
    function end() {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('touchmove', block)
      window.removeEventListener('contextmenu', menu)
      stop.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', end)
    window.addEventListener('touchmove', block, { passive: false })
    window.addEventListener('contextmenu', menu)
    stop.current = end
  }

  return { drag, start, moved: () => moved.current }
}
