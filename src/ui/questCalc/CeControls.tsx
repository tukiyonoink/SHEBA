// 編成の礼装の凸数・レベル（仮想礼装は値を直接入れる）。
import type { EquipSummary } from '../../data/slim'
import { ceAtk, ceLevelCaps, ceLimitForLevel, defaultCeLevel } from '../../engine/parse/ce'
import { VIRTUAL_ATK } from '../../search/virtualCe'
import { NumberInput } from '../shared/common'
import { LimitStars } from '../shared/LimitStars'
import { StepperInput } from '../shared/StepperInput'
import type { SavedCe, VirtualCe } from './saved'
import { VIRTUAL_LABEL } from './virtualCe'

type Props = { ce: SavedCe | null; equip: EquipSummary | undefined; onChange: (ce: SavedCe) => void }

/** 「1」と今の凸数の上限 */
const levelPresets = (cap: number) => [['1', 1], [`上限${cap}`, cap]] as const

/** 礼装の画像に重ねると出る「1」「上限」 */
export function CeLevelPop({ ce, equip: e, onChange }: Props) {
  const caps = e && ceLevelCaps(e)
  if (!e || !caps || !ce) return null
  const limit = ce.limit ?? (ce.mlb ? 4 : 0)
  const level = ce.level ?? defaultCeLevel(e, ce.mlb)
  return (
    <span className="ce-pop">
      <span>
        {levelPresets(caps[limit]).map(([l, lv]) => (
          <button key={l} type="button" className={`mini ${level === lv ? 'active' : ''}`} onClick={() => onChange({ ...ce, level: lv })}>
            {l}
          </button>
        ))}
      </span>
    </span>
  )
}

/** 装備中の礼装の凸数とレベル */
export function CeInputs({ ce, equip: e, onChange }: Props) {
  const v = ce?.virtual
  if (ce && v) {
    const set = (p: Partial<VirtualCe>) => onChange({ ...ce, virtual: { ...v, ...p } })
    return (
      <div className="qc-ce-row">
        <span className="muted">仮想礼装（{VIRTUAL_LABEL[v.kind]}）</span>
        {v.kind !== 'np' && (
          <label>
            ATK
            <NumberInput value={v.atk} min={0} max={VIRTUAL_ATK} width={60} title="仮想礼装の ATK" onChange={(n) => set({ atk: n })} />
          </label>
        )}
        {v.kind !== 'atk' && (
          <label>
            開始NP
            <NumberInput value={v.np} min={0} max={100} width={52} title="開始時の NP（%）" onChange={(n) => set({ np: n })} />%
          </label>
        )}
        {v.kind === 'free' &&
          ([['atkUp', '攻撃力'], ['cardUp', 'カード性能'], ['npUp', '宝具威力']] as const).map(([k, l]) => (
            <label key={k}>
              {l}
              <NumberInput value={v[k] ?? 0} min={0} max={400} width={52} title={`${l}アップ（%）`} onChange={(n) => set({ [k]: n })} />%
            </label>
          ))}
      </div>
    )
  }
  if (!ce || !e) return null
  const caps = ceLevelCaps(e)
  const limit = ce.limit ?? (ce.mlb ? 4 : 0)
  const level = ce.level ?? defaultCeLevel(e, ce.mlb)
  const set = (n: number, lv: number) => onChange({ ...ce, limit: n, mlb: n === 4, level: lv })
  const setLevel = (v: number) => set(Math.max(limit, ceLimitForLevel(e, v)), v)
  return (
    <div className="qc-ce-row">
      <span className="muted">礼装</span>
      {caps && (
        <>
          <LimitStars value={limit} onChange={(n) => set(n, Math.min(level, caps[n]))} />
          <span className="ce-level">
            Lv
            <StepperInput value={level} min={1} max={caps[4]} label="概念礼装のレベル" presets={[...levelPresets(caps[limit])]} steps={[10, 1]} onChange={setLevel} />
          </span>
        </>
      )}
      <span className="qc-atk">ATK {ceAtk(e, limit === 4, level).toLocaleString()}</span>
    </div>
  )
}
