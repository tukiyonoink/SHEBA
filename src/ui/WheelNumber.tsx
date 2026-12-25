// 数字を上下にドラッグして回すホイール（宝具・スキル・アペンドのレベル用）。
// タップでピッカーを開くのではなく、数字そのものを指（マウス）で上下に動かすと 1 つずつ回る。
// 下に引くと大きい数、上に押し上げると小さい数になる（上に次の数、下に前の数が少し見えている）。
// 端はループする（最大の次は loopFrom。スキルは 10 の次が 1、「-」(0) へは 1 から上に戻す）。
// 前後の数字はドラッグ中だけ見せる。
// PC（マウス操作）では普通の数値入力欄（△▽ で増減）にする。△▽ でも端はループする。
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

const FINE = '(hover: hover) and (pointer: fine)'
const subscribeFine = (cb: () => void) => {
  const m = window.matchMedia(FINE)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
/** マウスで操作する画面か */
const useFinePointer = () => useSyncExternalStore(subscribeFine, () => window.matchMedia(FINE).matches)

/** これだけ指を動かすと 1 つ回る（px） */
const ROW = 18
/** 見た目の 1 目盛りの高さ（px。CSS の .wheel-cell と合わせる） */
const CELL = 14

export function WheelNumber({
  value,
  min,
  max,
  onChange,
  title,
  format = String,
  loopFrom = min,
  stepper,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  title?: string
  format?: (v: number) => string
  /** 最大の次に来る値（既定は min） */
  loopFrom?: number
  /** 枠の中で使う形：マウスを重ねると数字の上に△、下に▽が出る。説明のチップは出さない */
  stepper?: boolean
}) {
  const fine = useFinePointer()
  const ref = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ id: number; y: number; start: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const next = (v: number) => (v >= max ? loopFrom : v + 1)
  const prev = (v: number) => (v <= min ? max : v - 1)
  /** v から k 目盛り回した値（正なら大きい方へ） */
  const turn = (v: number, k: number) => {
    for (; k > 0; k--) v = next(v)
    for (; k < 0; k++) v = prev(v)
    return v
  }

  // マウスホイールは選んでいるとき（フォーカス中）だけ使う（ページのスクロールを邪魔しないように）
  const latest = useRef({ value, onChange, turn })
  useEffect(() => {
    latest.current = { value, onChange, turn }
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      if (document.activeElement !== el || ev.deltaY === 0) return
      ev.preventDefault()
      const { value: v, onChange: set, turn: t } = latest.current
      const n = t(v, ev.deltaY > 0 ? 1 : -1)
      if (n !== v) set(n)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  if (fine && stepper) {
    const step = (k: number) => onChange(turn(value, k))
    return (
      <span className="num-step">
        <button type="button" className="num-up" tabIndex={-1} aria-label={`${title ?? ''} を増やす`} onClick={() => step(1)}>
          △
        </button>
        <input
          className="num-input"
          inputMode="numeric"
          aria-label={title}
          value={format(value)}
          onFocus={(ev) => ev.target.select()}
          onChange={(ev) => {
            // 打った数字の後ろ 2 桁までを読む（範囲外は端に寄せる）
            const text = ev.target.value.replace(/\D/g, '').slice(-2)
            if (!text) return
            const v = Number(text) > max ? Number(text.slice(-1)) : Number(text)
            onChange(Math.min(max, Math.max(min, v)))
          }}
          onKeyDown={(ev) => {
            if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return
            ev.preventDefault()
            step(ev.key === 'ArrowUp' ? 1 : -1)
          }}
        />
        <button type="button" className="num-down" tabIndex={-1} aria-label={`${title ?? ''} を減らす`} onClick={() => step(-1)}>
          ▽
        </button>
      </span>
    )
  }

  if (fine)
    return (
      <input
        type="number"
        className="wheel-input"
        value={value}
        step={1}
        title={title}
        aria-label={title}
        onChange={(ev) => {
          const v = Math.round(Number(ev.target.value))
          if (ev.target.value === '' || !Number.isFinite(v)) return
          // △▽ で端を越えたらループ。手入力の範囲外は端に寄せる
          const n = v === max + 1 ? loopFrom : v === min - 1 ? max : Math.min(max, Math.max(min, v))
          if (n !== value) onChange(n)
        }}
      />
    )

  return (
    <span
      ref={ref}
      className={`wheel ${dragging ? 'dragging' : ''}`}
      role="spinbutton"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={title}
      title={stepper ? undefined : title}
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
        // 下に引く（dy > 0）と大きい数へ
        const k = Math.round(dy / ROW)
        const want = turn(d.start, k)
        if (want !== value) onChange(want)
        setOffset(((dy - k * ROW) * CELL) / ROW)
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
        const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0
        if (!step) return
        ev.preventDefault()
        const n = turn(value, step)
        if (n !== value) onChange(n)
      }}
    >
      <span className="wheel-drum" style={{ transform: `translateY(${offset}px)` }}>
        <span className="wheel-cell side">{format(next(value))}</span>
        <span className="wheel-cell">{format(value)}</span>
        <span className="wheel-cell side">{format(prev(value))}</span>
      </span>
    </span>
  )
}

/** レベルを 10 の位と 1 の位に分けて変える（1 の位は 0〜9 で一周する） */
export function DigitLevel({ value, min, max, title, onChange }: { value: number; min: number; max: number; title: string; onChange: (v: number) => void }) {
  const tens = Math.floor(value / 10)
  const ones = value % 10
  const set = (t: number, o: number) => onChange(Math.min(max, Math.max(min, t * 10 + o)))
  return (
    <span className="digit-level">
      <span className="icon-field">
        <WheelNumber value={tens} min={0} max={Math.floor(max / 10)} title={`${title}の10の位`} stepper onChange={(t) => set(t, ones)} />
      </span>
      <span className="icon-field">
        <WheelNumber value={ones} min={0} max={9} title={`${title}の1の位`} stepper onChange={(o) => set(tens, o)} />
      </span>
    </span>
  )
}
