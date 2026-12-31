// 数値の入力欄。重ねる（フォーカスする）と上に △、そのさらに上に決まった値のボタン、下に ▽ が出る。
// steps を渡すと △▽ がその数だけ並ぶ（レベルは 10 の位と 1 の位）。
// △ から上へマウスを動かすと値のボタンに届くように、隙間を空けずに重ねる。
import { useState } from 'react'

export function StepperInput({
  value,
  min,
  max,
  onChange,
  label,
  presets,
  up = (v) => v + 1,
  down = (v) => v - 1,
  steps,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  label: string
  /** △ の上に並べるボタン（表示, 値） */
  presets: (readonly [string, number])[]
  /** △▽ を押した次の値 */
  up?: (v: number) => number
  down?: (v: number) => number
  /** △▽ 1 つごとの増減の量（左から）。渡さなければ up / down の 1 組 */
  steps?: number[]
}) {
  /** 入力中の文字（打ちかけの値を端に寄せないように持っておく） */
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const set = (v: number) => {
    setDraft(null)
    onChange(clamp(v))
  }
  const arrows = steps
    ? steps.map((n) => ({ key: n, up: value + n, down: value - n, upLabel: `${label}を${n}増やす`, downLabel: `${label}を${n}減らす` }))
    : [{ key: 0, up: up(value), down: down(value), upLabel: `${label}を増やす`, downLabel: `${label}を減らす` }]
  return (
    <span className="stepper" style={{ '--digits': String(max).length } as React.CSSProperties}>
      <span className="stepper-pop">
        <span className="stepper-presets">
          {presets.map(([text, v]) => (
            <button key={text} type="button" className={`mini ${value === v ? 'active' : ''}`} onClick={() => set(v)}>
              {text}
            </button>
          ))}
        </span>
        <span className="stepper-arrows">
          {arrows.map((x) => (
            <button key={x.key} type="button" className="stepper-arrow" tabIndex={-1} aria-label={x.upLabel} onClick={() => set(x.up)}>
              △
            </button>
          ))}
        </span>
      </span>
      <input
        inputMode="numeric"
        aria-label={label}
        value={draft ?? value}
        onFocus={(ev) => ev.target.select()}
        onChange={(ev) => {
          const text = ev.target.value.replace(/\D/g, '').slice(0, String(max).length)
          setDraft(text)
          const v = Number(text)
          if (text && v >= min && v <= max) onChange(v)
        }}
        onBlur={() => {
          if (draft) onChange(clamp(Number(draft)))
          setDraft(null)
        }}
        onKeyDown={(ev) => {
          if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return
          ev.preventDefault()
          set(ev.key === 'ArrowUp' ? up(value) : down(value))
        }}
      />
      <span className="stepper-arrows stepper-down">
        {arrows.map((x) => (
          <button key={x.key} type="button" className="stepper-arrow" tabIndex={-1} aria-label={x.downLabel} onClick={() => set(x.down)}>
            ▽
          </button>
        ))}
      </span>
    </span>
  )
}
