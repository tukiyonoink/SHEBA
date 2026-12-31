// クエスト計算で、手で足すバフ・デバフの入力欄。
import type { ManualItem, ManualValues } from '../../calc/questCalc'

export function ManualBuffs({ items, values, onChange }: { items: ManualItem[]; values: ManualValues | undefined; onChange: (v: ManualValues | undefined) => void }) {
  const set = (key: string, v: number) => {
    const next = { ...values }
    if (v) next[key] = v
    else delete next[key]
    onChange(Object.keys(next).length ? next : undefined)
  }
  return (
    <div className="manual-buffs">
      {items.map((it) => (
        <label key={it.key}>
          <span>{it.label}</span>
          {/* 打っている途中（「-」「0.」）を消さないように、値は最初にだけ入れる */}
          <input type="number" defaultValue={values?.[it.key] ?? ''} placeholder="0" onChange={(ev) => set(it.key, Number(ev.target.value) || 0)} />
          <small className="muted">{it.unit}</small>
        </label>
      ))}
    </div>
  )
}
