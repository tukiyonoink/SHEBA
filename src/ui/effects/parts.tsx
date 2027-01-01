// 検索の絞り込みの部品。検索タブとプレイグラウンドの各レイアウトが並べ方を変えて使う。
import { useId, useState, type ReactNode } from 'react'
import { skillIconUrl } from '../../data/assets'
import { CARD_COLORS, CATEGORY_GROUPS, EFFECT_CATEGORIES, keyIcon, MULTI_COLOR, SUM_ROWS, TARGET_LABEL, VALUELESS_KEYS, type EffectTarget } from '../../data/effectIndex'
import { CT_OPTIONS, isPicked, setPickMode, SUM, togglePick, TURN_OPTIONS, type EffectCondition, type NumPick, type PickMode, type RangeText, type ServantFilter } from '../../data/effectSearch'
import { ClassIcon, FilterChips } from '../servants/ServantGrid'
import { AssetImg, CLASS_ORDER } from '../shared/common'
import { TabBar } from '../shared/TabBar'
import { CARD_MODES, effectText, keyChip, keyLabel, KIND_LABEL, NP_CARD_LABEL, RANGE_LABEL } from './labels'
import type { EffectSearch } from './useEffectSearch'

/** 条件を変える */
export type Patch = (p: Partial<EffectCondition>) => void

/** 条件のタブ（複数の効果を、それぞれの絞り込みで探す） */
export function ConditionTabs({ search }: { search: EffectSearch }) {
  return (
    <TabBar
      labels={search.conditions.map((c, i) => (
        <span key={c.id} className="cond-label">
          条件{i + 1}
          <small>{effectText(c)}</small>
        </span>
      ))}
      idx={search.current}
      onSelect={search.setCurrent}
      onAdd={() => search.add()}
      onDuplicate={() => search.add(search.current)}
      onRemove={search.conditions.length > 1 ? search.remove : undefined}
    />
  )
}

/** 系統の表。「防御・回復系」より下は「その他」で開く（allOpen ではすべて出し、onPick があれば押したときに代わりに呼ぶ） */
export function CategoryGrid({ search, index, allOpen = false, onPick }: { search: EffectSearch; index: number; allOpen?: boolean; onPick?: (label: string) => void }) {
  const pick = onPick ?? ((label: string) => search.choose(index, label))
  const catLabel = search.conditions[index].catLabel
  // 閉じる側の系統を選んでいるときは、初めから開いておく
  const [showMore, setShowMore] = useState(() => CATEGORY_GROUPS.slice(1).some(([, labels]) => labels.includes(catLabel ?? '')))
  const summing = catLabel === SUM
  return (
    <>
      {CATEGORY_GROUPS.map(([group, labels], i) => (
        <div key={group}>
          {i === 1 && !allOpen && (
            <button className="cat-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
              {showMore ? '▼' : '▶'} その他
            </button>
          )}
          {(i === 0 || allOpen || showMore) && (
            <>
              <h4 className="cat-group">{group}</h4>
              <div className="cat-grid">
                {labels.map((label) => {
                  const c = EFFECT_CATEGORIES.find((x) => x.label === label)!
                  return (
                    <button key={label} style={label === 'OC' ? { gridColumnStart: 1 } : undefined} className={`cat-btn ${catLabel === label ? 'on' : ''}`} aria-pressed={catLabel === label} disabled={search.ready && !search.present.has(label)} onClick={() => pick(label)}>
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
                  <button className={`cat-btn ${summing ? 'on' : ''}`} aria-pressed={summing} onClick={() => pick(SUM)}>
                    <span className="cat-sum" aria-hidden="true">
                      Σ
                    </span>
                    {SUM}
                  </button>
                )}
              </div>
            </>
          )}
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
/** 枠で囲んだ選択肢。枠（見出し）を押すと中身をまとめて選ぶ・外す */
export function ChipBox({ title, all, value, onChange, extra, children }: { title: string; all: string[]; value: string[]; onChange: (v: string[]) => void; extra?: ReactNode; children: ReactNode }) {
  const on = all.every((k) => value.includes(k))
  const rest = value.filter((k) => !all.includes(k))
  const toggle = () => onChange(on ? rest : [...rest, ...all])
  return (
    <div
      className={`chip-box ${on ? 'on' : ''}`}
      onClick={(ev) => {
        // 中のボタンや内側の枠を押したときは、それぞれの動きだけにする
        const hit = (ev.target as Element).closest('button, input, label, .chip-box')
        if (hit === ev.currentTarget) toggle()
      }}
    >
      <div className="chip-box-head">
        <button type="button" className="chip-box-title" aria-pressed={on} onClick={toggle}>
          {title}
        </button>
        {extra}
      </div>
      {children}
    </div>
  )
}

/** 見出し付きの 1 項目。見出しを左に置くか上に置くかはレイアウトの CSS で決める */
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

/** 効果の中身（系統の中の効果、累計の足し合わせる効果、数値の範囲） */
export function EffectPicker({ search, cond, patch, hidden = [] }: { search: EffectSearch; cond: EffectCondition; patch: Patch; hidden?: string[] }) {
  const radioName = useId()
  const summing = cond.catLabel === SUM
  const subKeys = search.subKeys(cond).filter((k) => !hidden.includes(k))
  const chips = (keys: string[], value: string[], onChange: (v: string[]) => void) => (
    <EffectChips keys={keys} value={value} onChange={onChange} ranges={cond.numeric ? cond.amounts : null} onRange={(key, v) => patch({ amounts: { ...cond.amounts, [key]: v } })} />
  )
  const sumChips = (keys: string[]) => chips(keys, cond.sumKeys.filter((k) => keys.includes(k)), (next) => patch({ sumKeys: [...cond.sumKeys.filter((k) => !keys.includes(k)), ...next] }))
  if (!cond.catLabel) return null
  const filterStart = SUM_ROWS.indexOf(null)
  return (
    <div className="fx-effects">
      {summing ? (
        <>
          <p className="fx-sub">足し合わせる効果</p>
          {SUM_ROWS.slice(0, filterStart).map(
            (row) =>
              row &&
              (row[0] === '攻撃力' || row[0] === 'カード' ? (
                <ChipBox
                  key={row[0]}
                  title={row[0]}
                  all={row[1]}
                  value={cond.sumKeys}
                  onChange={(sumKeys) => patch({ sumKeys })}
                  extra={
                    <span className="and-or">
                      {([false, true] as const).map((all) => (
                        <button key={String(all)} type="button" className={`chip ${!!cond.allOf[row[0]] === all ? 'on' : ''}`} aria-pressed={!!cond.allOf[row[0]] === all} title={all ? '選んだ効果をすべて持つ' : '選んだ効果のどれかを持つ'} onClick={() => patch({ allOf: { ...cond.allOf, [row[0]]: all } })}>
                          {all ? 'and' : 'or'}
                        </button>
                      ))}
                    </span>
                  }
                >
                  {sumChips(row[1])}
                  {row[0] === 'カード' && (
                    <div className="card-mode">
                      {CARD_MODES.map(([mode, label, formula]) => (
                        <label key={mode}>
                          <input type="radio" name={radioName} checked={cond.cardMode === mode} onChange={() => patch({ cardMode: mode })} />
                          {label}
                          <Formula text={formula} selected={cond.sumKeys} />
                        </label>
                      ))}
                    </div>
                  )}
                </ChipBox>
              ) : (
                <div key={row[0]}>{sumChips(row[1])}</div>
              )),
          )}
          <p className="fx-sub">持っているかで絞る（合計に入れない）</p>
          {SUM_ROWS.slice(filterStart + 1).map(
            (row) =>
              row && (
                <Field key={row[0]} label={row[0]}>
                  {sumChips(row[1])}
                </Field>
              ),
          )}
        </>
      ) : (
        <>
          {subKeys.length > 1 && (
            <Field label="効果">{chips(subKeys, cond.picked, (picked) => patch({ picked }))}</Field>
          )}
          {cond.catLabel === MULTI_COLOR.label && (
            <Field label="複合色">
              <FilterChips options={[[1, '複合色バフだけ']]} value={cond.multiColor ? [1] : []} onChange={(v) => patch({ multiColor: v.length > 0 })} />
            </Field>
          )}
        </>
      )}
      <label className="fx-numeric">
        <input type="checkbox" checked={cond.numeric} onChange={(e) => patch({ numeric: e.target.checked })} />
        数値の範囲で絞る（効果ごとの合計）
      </label>
    </div>
  )
}

export function KindsControl({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  return <FilterChips options={KIND_LABEL.map((l, i) => [i, l])} value={cond.kinds} onChange={(kinds) => patch({ kinds })} />
}

const BUFF_TARGETS: EffectTarget[] = ['party', 'others', 'one']
const DEBUFF_TARGETS: EffectTarget[] = ['enemyAll', 'enemy']

export function TargetsControl({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  const value = cond.targets
  const set = (v: string[]) => patch({ targets: v as EffectTarget[] })
  const chips = (keys: EffectTarget[]) => (
    <FilterChips options={keys.map((k): [EffectTarget, string] => [k, TARGET_LABEL[k]])} value={value.filter((t) => keys.includes(t))} onChange={(next) => set([...value.filter((t) => !keys.includes(t)), ...next])} />
  )
  return (
    <div className="target-boxes">
      <ChipBox title="サポート" all={[...BUFF_TARGETS, ...DEBUFF_TARGETS]} value={value} onChange={set}>
        <div className="target-boxes">
          <ChipBox title="バフ" all={BUFF_TARGETS} value={value} onChange={set}>
            {chips(BUFF_TARGETS)}
          </ChipBox>
          <ChipBox title="デバフ" all={DEBUFF_TARGETS} value={value} onChange={set}>
            {chips(DEBUFF_TARGETS)}
          </ChipBox>
        </div>
      </ChipBox>
      {chips(['self'])}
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
export const TurnsField = ({ cond, patch }: { cond: EffectCondition; patch: Patch }) => <PickField label="持続" pick={cond.turns} modes={['atLeast', 'pick']} options={TURN_OPTIONS} suffix="T" onChange={(turns) => patch({ turns })} />
export const CtsField = ({ cond, patch }: { cond: EffectCondition; patch: Patch }) => <PickField label="最小CT" pick={cond.cts} modes={['atMost', 'atLeast', 'pick']} options={CT_OPTIONS} suffix="" onChange={(cts) => patch({ cts })} />

/** スキル/宝具・対象範囲・持続・最小CT */
export function ConditionFields({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  return (
    <>
      <Field label="スキル/宝具">
        <KindsControl cond={cond} patch={patch} />
      </Field>
      <Field label="対象範囲">
        <TargetsControl cond={cond} patch={patch} />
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

export function ServantFields({ search }: { search: EffectSearch }) {
  const { filter, patchFilter: patch } = search
  return (
    <>
      <Field label="レア度">
        <RarityControl filter={filter} patch={patch} />
      </Field>
      <Field label="クラス">
        <ClassControl filter={filter} patch={patch} />
      </Field>
      <Field label="宝具タイプ">
        <CardTypeControl filter={filter} patch={patch} />
      </Field>
      <Field label="宝具の範囲">
        <NpRangeControl filter={filter} patch={patch} />
      </Field>
      <OwnedControl filter={filter} patch={patch} />
    </>
  )
}
