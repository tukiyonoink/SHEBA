import { useState, useRef, type PointerEvent, useId } from 'react'

/** sup = サポートの文字 */
export type DragKind = 'svt' | 'ce' | 'sup'
interface Drag {
  kind: DragKind
  from: number
  over: number | null
  image?: string
  x: number
  y: number
}
/** 指・マウスのドラッグで枠を入れ替える。少し動かすまではドラッグにせず、タップはそのまま押せる */
export function useSlotDrag(onDrop: (kind: DragKind, from: number, to: number, copy: boolean) => void) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const start = useRef<{ x: number; y: number; dragging: boolean; over: number | null } | null>(null)
  const dragged = useRef(false)
  const slotAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-slot]')
    return el ? Number(el.getAttribute('data-slot')) : null
  }
  const end = () => {
    start.current = null
    setDrag(null)
  }
  const handlers = (kind: DragKind, from: number, image?: string) => ({
    onPointerDown: (ev: PointerEvent<HTMLElement>) => {
      if (ev.button !== 0) return
      dragged.current = false
      start.current = { x: ev.clientX, y: ev.clientY, dragging: false, over: null }
      ev.stopPropagation()
      ev.currentTarget.setPointerCapture(ev.pointerId)
    },
    onPointerMove: (ev: PointerEvent<HTMLElement>) => {
      const p = start.current
      if (!p) return
      if (!p.dragging && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 8) return
      p.dragging = true
      dragged.current = true
      p.over = slotAt(ev.clientX, ev.clientY)
      setDrag({ kind, from, over: p.over, image, x: ev.clientX, y: ev.clientY })
    },
    onPointerUp: (ev: PointerEvent<HTMLElement>) => {
      const p = start.current
      if (p?.dragging && p.over !== null) onDrop(kind, from, p.over, ev.ctrlKey || ev.altKey || ev.shiftKey)
      end()
    },
    onPointerCancel: end,
  })
  /** 直前の操作がドラッグだったか（ドラッグの後の click は無視する） */
  const moved = () => dragged.current
  return { drag, handlers, moved }
}
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
/** 手順の行をドラッグして並べ替える。ボタンやチェックの上からは始めない */
export function useListDrag(onMove: (from: number, to: number) => void, onOutside?: (from: number, x: number, y: number) => boolean) {
  const [state, setState] = useState<{ from: number; over: number; dx: number; dy: number; shift: number; settle?: boolean } | null>(null)
  const start = useRef<{ from: number; x: number; y: number; over: number; dragging: boolean; rects: DOMRect[] } | null>(null)
  const busy = useRef(false)
  const list = useId()
  const item = (i: number, className: string) => {
    let move: string | undefined
    if (state) {
      const { from, over, shift } = state
      if (i === from) move = `translate(${state.dx}px, ${state.dy}px)`;

      // つかんだ行が入る場所を空けるように、間の行をずらす
      else if (i > from && i <= over) move = `translateY(${-shift}px)`
      else if (i < from && i >= over) move = `translateY(${shift}px)`
      else move = 'translateY(0)'
    }
    return {
      className: `${className} ${state && (i !== state.from || state.settle) ? 'qc-shift' : ''}`,
      style: move ? { transform: move } : undefined,
      'data-list': list,
      'data-held': state?.from === i ? true : undefined,
      onPointerDown: (ev: PointerEvent<HTMLElement>) => {
        if (busy.current || ev.button !== 0 || (ev.target as Element).closest('button, input, label')) return
        const rows = ev.currentTarget.parentElement!.querySelectorAll(`[data-list="${list}"]`)
        start.current = { from: i, x: ev.clientX, y: ev.clientY, over: i, dragging: false, rects: [...rows].map((e) => e.getBoundingClientRect()) }
        ev.currentTarget.setPointerCapture(ev.pointerId)
      },
      onPointerMove: (ev: PointerEvent<HTMLElement>) => {
        const p = start.current
        if (!p || (!p.dragging && Math.abs(ev.clientY - p.y) < 6)) return
        p.dragging = true
        const me = p.rects[p.from]
        const dy = ev.clientY - p.y
        const center = me.top + me.height / 2 + dy
        p.over = p.rects.filter((r, j) => j !== p.from && r.top + r.height / 2 < center).length
        const gap = p.rects.length > 1 ? p.rects[1].top - p.rects[0].bottom : 0
        const z = me.height / ev.currentTarget.offsetHeight || 1
        setState({ from: p.from, over: p.over, dx: (ev.clientX - p.x) / z, dy: dy / z, shift: (me.height + gap) / z })
      },
      onPointerUp: (ev: PointerEvent<HTMLElement>) => {
        const p = start.current
        start.current = null
        if (!p?.dragging) return setState(null)
        // 別のターンの手順の上で離したら、そのターンへ移す
        if (onOutside?.(p.from, ev.clientX, ev.clientY)) return setState(null)
        const z = p.rects[p.from].height / ev.currentTarget.offsetHeight || 1
        // 空けた場所へ滑り込ませてから、並びを入れ替える
        const me = p.rects[p.from]
        const to = p.rects[p.over]
        busy.current = true
        setState((s) => s && { ...s, dx: 0, dy: (p.over > p.from ? to.bottom - me.bottom : to.top - me.top) / z, settle: true })
        window.setTimeout(() => {
          busy.current = false
          if (p.over !== p.from) onMove(p.from, p.over)
          setState(null)
        }, 180)
      },
      onPointerCancel: () => {
        start.current = null
        setState(null)
      },
    }
  }
  return { item }
}
