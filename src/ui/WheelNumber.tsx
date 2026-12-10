// 数字を上下にドラッグして回すホイール（宝具・スキル・アペンドのレベル用）。
// タップでピッカーを開くのではなく、数字そのものを指（マウス）で上下に動かすと 1 つずつ回る。
// 下に引くと小さい数、上に押し上げると大きい数になる（上下に前後の数字が少し見えている）。
// PC ではクリックで選んでからマウスホイールや ↑↓ キーでも変えられる。
import { useEffect, useRef, useState } from 'react'

/** 1 目盛りの高さ（px）。これだけ動かすと 1 つ回る */
const ROW = 22

export function WheelNumber({
  value,
  min,
  max,
  onChange,
  title,
  format = String,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  title?: string
  format?: (v: number) => string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ id: number; y: number; start: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))

  // マウスホイールは選んでいるとき（フォーカス中）だけ使う（ページのスクロールを邪魔しないように）
  const latest = useRef({ value, onChange, clamp })
  useEffect(() => {
    latest.current = { value, onChange, clamp }
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      if (document.activeElement !== el || ev.deltaY === 0) return
      ev.preventDefault()
      const { value: v, onChange: set, clamp: c } = latest.current
      const n = c(v + (ev.deltaY > 0 ? 1 : -1))
      if (n !== v) set(n)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const shown = (v: number) => (v < min || v > max ? '' : format(v))

  return (
    <span
      ref={ref}
      className={`wheel ${dragging ? 'dragging' : ''}`}
      role="spinbutton"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={title}
      title={title}
      tabIndex={0}
      onPointerDown={(ev) => {
        if (ev.button !== 0) return
        ev.currentTarget.focus()
        ev.currentTarget.setPointerCapture(ev.pointerId)
        drag.current = { id: ev.pointerId, y: ev.clientY, start: value }
        setDragging(true)
      }}
      onPointerMove={(ev) => {
        const d = drag.current
        if (!d || d.id !== ev.pointerId) return
        const dy = ev.clientY - d.y
        // 下に引く（dy > 0）と小さい数へ
        const want = clamp(d.start - Math.round(dy / ROW))
        if (want !== value) onChange(want)
        // 端では引っ張っても少ししか動かない
        const rest = dy + (want - d.start) * ROW
        setOffset(Math.max(-ROW * 0.6, Math.min(ROW * 0.6, rest)))
      }}
      onPointerUp={() => {
        drag.current = null
        setDragging(false)
        setOffset(0)
      }}
      onPointerCancel={() => {
        drag.current = null
        setDragging(false)
        setOffset(0)
      }}
      onKeyDown={(ev) => {
        const step = ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowDown' ? -1 : 0
        if (!step) return
        ev.preventDefault()
        const n = clamp(value + step)
        if (n !== value) onChange(n)
      }}
    >
      <span className="wheel-drum" style={{ transform: `translateY(${offset}px)` }}>
        <span className="wheel-cell side">{shown(value - 1)}</span>
        <span className="wheel-cell">{format(value)}</span>
        <span className="wheel-cell side">{shown(value + 1)}</span>
      </span>
    </span>
  )
}
