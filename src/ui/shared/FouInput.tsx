// ATK フォウの入力。重ねる（フォーカスする）と、0・1000・2000 と △▽ が下に出る。

/** 1 枚で上がる量：1000 までは 10、2000 までは 20（金フォウ）、3000 までは 100（反理のフォウくん） */
const up = (v: number) => (v < 1000 ? 10 : v < 2000 ? 20 : 100)
const down = (v: number) => (v > 2000 ? 100 : v > 1000 ? 20 : 10)
const clamp = (v: number) => Math.min(3000, Math.max(0, v))

export function FouInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const inc = () => onChange(clamp(value + up(value)))
  const dec = () => onChange(clamp(value - down(value)))
  return (
    <span className="fou-input">
      <input
        type="text"
        inputMode="numeric"
        aria-label="ATKフォウ"
        value={value}
        onChange={(ev) => onChange(clamp(Number(ev.target.value.replace(/\D/g, ''))))}
        onKeyDown={(ev) => {
          if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return
          ev.preventDefault()
          if (ev.key === 'ArrowUp') inc()
          else dec()
        }}
      />
      <span className="fou-pop">
        <span>
          {[0, 1000, 2000].map((v) => (
            <button key={v} type="button" className={`mini ${value === v ? 'active' : ''}`} onClick={() => onChange(v)}>
              {v}
            </button>
          ))}
          <button type="button" className="mini" aria-label="フォウを増やす" onClick={inc}>
            △
          </button>
          <button type="button" className="mini" aria-label="フォウを減らす" onClick={dec}>
            ▽
          </button>
        </span>
      </span>
    </span>
  )
}
