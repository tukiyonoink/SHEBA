// 検索タブの絞り込みの部品
import { useId, type ReactNode } from 'react'
import { skillIconUrl } from '../../data/assets'
import { CARD_COLORS, CATEGORY_GROUPS, EFFECT_CATEGORIES, keyIcon, MULTI_COLOR, VALUELESS_KEYS, type EffectTarget } from '../../data/effectIndex'
import { CT_OPTIONS, isPicked, setPickMode, SUM, togglePick, TURN_OPTIONS, type EffectCondition, type NumPick, type PickMode, type RangeText, type ServantFilter } from '../../data/effectSearch'
import { ClassIcon, FilterChips } from '../servants/ServantGrid'
import { AssetImg, CLASS_ORDER } from '../shared/common'
import { keyChip, keyLabel, KIND_LABEL, NP_CARD_LABEL, RANGE_LABEL } from './labels'
import { frameClick } from './frameClick'
import type { EffectSearch } from './useEffectSearch'

/** 条件を変える */
export type Patch = (p: Partial<EffectCondition>) => void

/** 系統の表（すべて出す） */
export function CategoryGrid({ search, index, onPick }: { search: EffectSearch; index: number; onPick: (label: string) => void }) {
  const catLabel = search.conditions[index].catLabel
  const summing = catLabel === SUM
  return (
    <>
      {CATEGORY_GROUPS.map(([group, labels], i) => (
        <div key={group}>
          <h4 className="cat-group">{group}</h4>
          <div className="cat-grid">
            {labels.map((label) => {
              const c = EFFECT_CATEGORIES.find((x) => x.label === label)!
              return (
                <button key={label} style={label === 'OC' ? { gridColumnStart: 1 } : undefined} className={`cat-btn ${catLabel === label ? 'on' : ''}`} aria-pressed={catLabel === label} disabled={search.ready && !search.present.has(label)} onClick={() => onPick(label)}>
                  {c.icons ? (
                    <span className="cat-icons">
                      {c.icons.map((n) => (
                        <AssetImg key={n} src={skillIconUrl(n)} alt="" loading="lazy" />
                      ))}
                    </span>
                  ) : (
                    <AssetImg src={skillIconUrl(c.icon)} alt="" loading="lazy" />
                  )}
                  {label}
                </button>
              )
            })}
            {i === 0 && (
              <button className={`cat-btn ${summing ? 'on' : ''}`} aria-pressed={summing} onClick={() => onPick(SUM)}>
                <span className="cat-sum" aria-hidden="true">
                  Σ
                </span>
                {SUM}
              </button>
            )}
          </div>
        </div>
      ))}
    </>
  )
}

/** 効果の選択肢。数値入力をするときは、右に以上・以下の欄を出す */
export function EffectChips({ keys, value, onChange, ranges, onRange, iconOnly = false }: { keys: string[]; value: string[]; onChange: (v: string[]) => void; ranges: RangeText | null; onRange: (key: string, v: [string, string]) => void; iconOnly?: boolean }) {
  return (
    <div className="chips">
      {keys.map((key) => {
        const on = value.includes(key)
        const range = ranges?.[key] ?? ['', '']
        return (
          <span key={key} className="effect-chip">
            <button type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} aria-label={iconOnly ? keyLabel(key) : undefined} title={iconOnly ? keyLabel(key) : undefined} onClick={() => onChange(on ? value.filter((x) => x !== key) : [...value, key])}>
              {iconOnly ? <AssetImg src={skillIconUrl(keyIcon(key)!)} alt="" width={24} height={24} loading="lazy" /> : keyChip(key)}
            </button>
            {ranges && !VALUELESS_KEYS.includes(key) && (
              <span className="effect-range">
                {(['以上', '以下'] as const).map((side, i) => (
                  <label key={side}>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      aria-label={`${keyLabel(key)} ${side}`}
                      value={range[i]}
                      onChange={(ev) => {
                        onRange(key, i ? [range[0], ev.target.value] : [ev.target.value, range[1]])
                        // 数値を入れた効果は、選んだことにする
                        if (ev.target.value !== '' && !on) onChange([...value, key])
                      }}
                    />
                    {side}
                  </label>
                ))}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}

/** 計算式の B・Q・A・EX に色を付ける。その色の効果を選んでいれば明るく、いなければ薄くする */
export function Formula({ text, selected }: { text: string; selected: string[] }) {
  return (
    <small className="card-formula">
      {text.split(/(EX|B|Q|A)/).map((part, i) => {
        const color = CARD_COLORS.find((c) => c.label === part)
        if (!color) return part
        return (
          <span key={i} className={`formula-${part} ${color.keys.some((k) => selected.includes(k)) ? 'on' : ''}`}>
            {part}
          </span>
        )
      })}
    </small>
  )
}
/** 見出し付きの 1 項目 */
export function Field({ label, children, extra }: { label: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="fx-field">
      <div className="fx-label">
        {label}
        {extra}
      </div>
      <div className="fx-control">{children}</div>
    </div>
  )
}

/** 系統を選んでいるときの、系統の中の効果と数値の範囲（累計は SumPanel） */
export function EffectPicker({ search, cond, patch, hidden = [] }: { search: EffectSearch; cond: EffectCondition; patch: Patch; hidden?: string[] }) {
  const subKeys = search.subKeys(cond).filter((k) => !hidden.includes(k))
  if (!cond.catLabel) return null
  return (
    <div className="fx-effects">
      {subKeys.length > 1 && (
        <Field label="効果">
          <EffectChips keys={subKeys} value={cond.picked} onChange={(picked) => patch({ picked })} ranges={cond.numeric ? cond.amounts : null} onRange={(key, v) => patch({ amounts: { ...cond.amounts, [key]: v } })} />
        </Field>
      )}
      {cond.catLabel === MULTI_COLOR.label && (
        <Field label="複合色">
          <FilterChips options={[[1, '複合色バフだけ']]} value={cond.multiColor ? [1] : []} onChange={(v) => patch({ multiColor: v.length > 0 })} />
        </Field>
      )}
      <label className="fx-numeric">
        <input type="checkbox" checked={cond.numeric} onChange={(e) => patch({ numeric: e.target.checked })} />
        数値の範囲で絞る（効果ごとの合計）
      </label>
    </div>
  )
}

function KindsControl({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  return <FilterChips options={KIND_LABEL.map((l, i) => [i, l])} value={cond.kinds} onChange={(kinds) => patch({ kinds })} />
}

const BUFF_TARGETS: [EffectTarget, string][] = [
  ['party', '全体'],
  ['others', '自身除く全体'],
  ['one', '単体'],
]
const DEBUFF_TARGETS: [EffectTarget, string][] = [
  ['enemyAll', '全体'],
  ['enemy', '単体'],
]

/** 対象範囲：サポート（味方バフ・敵デバフ）と自身。見出しを押すと中をまとめて選ぶ・外す */
export function TargetsControl({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  const value = cond.targets
  /** まとまりの状態と切り替え */
  const group = (targets: EffectTarget[]) => {
    const on = targets.every((t) => value.includes(t))
    const rest = value.filter((t) => !targets.includes(t))
    return { on, toggle: () => patch({ targets: on ? rest : [...rest, ...targets] }) }
  }
  const button = (label: string, targets: EffectTarget[], extra = 'chip') => {
    const { on, toggle } = group(targets)
    return (
      <button key={label} type="button" className={`${extra} ${on ? 'on' : ''}`} aria-pressed={on} onClick={toggle}>
        {label}
      </button>
    )
  }
  const row = (label: string, list: [EffectTarget, string][]) => {
    const { on, toggle } = group(list.map(([t]) => t))
    return (
      <div className={`fx-target-row fx-frame ${on ? 'on' : ''}`} onClick={frameClick(toggle)}>
        {button(
          label,
          list.map(([t]) => t),
          'fx-frame-label fx-target-group',
        )}
        {list.map(([t, name]) => button(name, [t]))}
      </div>
    )
  }
  const support = [...BUFF_TARGETS, ...DEBUFF_TARGETS].map(([t]) => t)
  return (
    <div className="fx-targets" role="group" aria-label="対象範囲">
      <div className={`fx-target-support fx-frame ${group(support).on ? 'on' : ''}`} onClick={frameClick(group(support).toggle)}>
        {button('サポート', support, 'fx-frame-label')}
        <div className="fx-target-rows">
          {row('味方バフ', BUFF_TARGETS)}
          {row('敵デバフ', DEBUFF_TARGETS)}
        </div>
      </div>
      <div className="fx-target-row">{button('自身', ['self'])}</div>
    </div>
  )
}

const PICK_LABEL: Record<PickMode, string> = { atMost: '以下', atLeast: '以上', pick: '選択' }

/** 以上・以下・選択の切り替え */
function PickModes({ pick, modes, options, onChange }: { pick: NumPick; modes: PickMode[]; options: number[]; onChange: (p: NumPick) => void }) {
  const name = useId()
  return (
    <span className="pick-mode" role="radiogroup">
      {modes.map((mode) => (
        <label key={mode}>
          <input type="radio" name={name} checked={pick.mode === mode} onChange={() => onChange(setPickMode(pick, mode, options))} />
          {PICK_LABEL[mode]}
        </label>
      ))}
    </span>
  )
}

/** 持続・最小CT：選び方のラジオボタンと、値の選択肢 */
function PickField({ label, pick, modes, options, suffix, onChange }: { label: string; pick: NumPick; modes: PickMode[]; options: number[]; suffix: string; onChange: (p: NumPick) => void }) {
  return (
    <Field label={label} extra={<PickModes pick={pick} modes={modes} options={options} onChange={onChange} />}>
      <div className="chips">
        {options.map((n) => (
          <button key={n} type="button" className={`chip ${isPicked(pick, n) ? 'on' : ''}`} aria-pressed={isPicked(pick, n)} onClick={() => onChange(togglePick(pick, n, options))}>
            {n}
            {suffix}
          </button>
        ))}
      </div>
    </Field>
  )
}
const TurnsField = ({ cond, patch }: { cond: EffectCondition; patch: Patch }) => <PickField label="持続" pick={cond.turns} modes={['atLeast', 'pick']} options={TURN_OPTIONS} suffix="T" onChange={(turns) => patch({ turns })} />
const CtsField = ({ cond, patch }: { cond: EffectCondition; patch: Patch }) => <PickField label="最小CT" pick={cond.cts} modes={['atMost', 'atLeast', 'pick']} options={CT_OPTIONS} suffix="" onChange={(cts) => patch({ cts })} />

/** スキル/宝具・持続・最小CT（対象範囲は効果の下に置く） */
export function ConditionFields({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  return (
    <>
      <Field label="スキル/宝具">
        <KindsControl cond={cond} patch={patch} />
      </Field>
      <TurnsField cond={cond} patch={patch} />
      <CtsField cond={cond} patch={patch} />
    </>
  )
}

type FilterPatch = (p: Partial<ServantFilter>) => void
export const RarityControl = ({ filter, patch }: { filter: ServantFilter; patch: FilterPatch }) => (
  <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={filter.rarities} onChange={(rarities) => patch({ rarities })} />
)
export const ClassControl = ({ filter, patch }: { filter: ServantFilter; patch: FilterPatch }) => (
  <div className="class-grid">
    <FilterChips options={CLASS_ORDER.map((c): [string, ReactNode] => [c, <ClassIcon key={c} className={c} />])} value={filter.classes} onChange={(classes) => patch({ classes })} />
  </div>
)
export const CardTypeControl = ({ filter, patch }: { filter: ServantFilter; patch: FilterPatch }) => (
  <FilterChips options={(['buster', 'quick', 'arts'] as const).map((c) => [c, <span key={c} className={`c-${c[0]}`}>{NP_CARD_LABEL[c]}</span>])} value={filter.cards} onChange={(cards) => patch({ cards })} />
)
export const NpRangeControl = ({ filter, patch }: { filter: ServantFilter; patch: FilterPatch }) => (
  <FilterChips options={(['all', 'one', 'support'] as const).map((c) => [c, RANGE_LABEL[c]])} value={filter.ranges} onChange={(ranges) => patch({ ranges })} />
)
export const OwnedControl = ({ filter, patch }: { filter: ServantFilter; patch: FilterPatch }) => (
  <label>
    <input type="checkbox" checked={filter.ownedOnly} onChange={(e) => patch({ ownedOnly: e.target.checked })} />
    所持サーヴァントだけ
  </label>
)
