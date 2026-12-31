// ATK フォウの入力。重ねる（フォーカスする）と、△▽ と 0・1000・2000・3000 が出る。
import { StepperInput } from './StepperInput'

/** 1 枚で上がる量：1000 までは 10、2000 までは 20（金フォウ）、3000 までは 100（反理のフォウくん） */
const up = (v: number) => v + (v < 1000 ? 10 : v < 2000 ? 20 : 100)
const down = (v: number) => v - (v > 2000 ? 100 : v > 1000 ? 20 : 10)
const PRESETS = [0, 1000, 2000, 3000].map((v) => [String(v), v] as const)

export function FouInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return <StepperInput value={value} min={0} max={3000} label="ATKフォウ" presets={PRESETS} up={up} down={down} onChange={onChange} />
}
