// 累計の選択肢。攻撃力とカードは見出しの右に or / and の切り替え、カードは合計のしかたの右に、色ごとの列（上の B・Q・A・EX でバフとデバフをまとめて選ぶ）のアイコンだけのボタン。
// OC・NP・星・CT・貫通は絞り込み用のボタンにまとめ、押すと中の効果と効果量を画面に重ねて選ぶ。
import { useId, useState } from 'react'
import { skillIconUrl } from '../../data/assets'
import { CARD_COLORS, EFFECT_CATEGORIES, SPECIAL_ALL, SPECIAL_BUFF, SUM_ROWS } from '../../data/effectIndex'
import type { EffectCondition } from '../../data/effectSearch'
import { CARD_MODES, HIDDEN_KEYS } from './labels'
import { EffectChips, Formula, TargetsControl, type Patch } from './parts'
import { frameClick } from './frameClick'
import { Popup } from './Popup'
import { FilterChips } from '../servants/ServantGrid'
import { AssetImg } from '../shared/common'

const traitOf = (key: string) => key.slice(SPECIAL_BUFF.length)
const rowKeys = (label: string) => SUM_ROWS.find((r) => r?.[0] === label)![1]
const FILTER_START = SUM_ROWS.indexOf(null)
const FILTER_GROUPS = SUM_ROWS.slice(FILTER_START + 1).flatMap((row) => (row ? [row] : []))
/** ボタンの呼び名（系統の名前と違うもの） */
const GROUP_LABEL: Record<string, string> = { スター: '星' }
const groupLabel = (name: string) => GROUP_LABEL[name] ?? name
const groupIcon = (name: string) => EFFECT_CATEGORIES.find((c) => c.label === name)!.icon

export function SumPanel({ cond, patch, specials }: { cond: EffectCondition; patch: Patch; specials: string[] }) {
  const radioName = useId()
  /** 効果を選んでいる絞り込みのまとまり */
  const [group, setGroup] = useState<string | null>(null)
  const [pickingSpecial, setPickingSpecial] = useState(false)
  const opened = FILTER_GROUPS.find((row) => row[0] === group)
  const chips = (keys: string[], iconOnly = false) => (
    <EffectChips
      iconOnly={iconOnly}
      keys={keys.filter((k) => !HIDDEN_KEYS.includes(k))}
      value={cond.sumKeys.filter((k) => keys.includes(k))}
      onChange={(next) => patch({ sumKeys: [...cond.sumKeys.filter((k) => !keys.includes(k)), ...next] })}
      ranges={cond.numeric ? cond.amounts : null}
      onRange={(key, v) => patch({ amounts: { ...cond.amounts, [key]: v } })}
    />
  )
  /** 見出し。押すと中の効果をまとめて選ぶ・外す */
  const title = (label: string) => {
    const keys = rowKeys(label)
    const on = keys.every((k) => cond.sumKeys.includes(k))
    const rest = cond.sumKeys.filter((k) => !keys.includes(k))
    return (
      <button type="button" className={`fx-sum-title ${on ? 'on' : ''}`} aria-pressed={on} title="まとめて選ぶ・外す" onClick={() => patch({ sumKeys: on ? rest : [...rest, ...keys] })}>
        {label}
      </button>
    )
  }
  /** or / and の切り替え（どこを押しても入れ替わる） */
  const andOr = (label: string) => {
    const all = !!cond.allOf[label]
    return (
      <button type="button" role="switch" aria-checked={all} aria-label={`${label}：選んだ効果をすべて持つ（and）`} title={all ? 'and：選んだ効果をすべて持つ' : 'or：選んだ効果のどれかを持つ'} className="fx-toggle" onClick={() => patch({ allOf: { ...cond.allOf, [label]: !all } })}>
        <span className={all ? '' : 'on'}>or</span>
        <span className={all ? 'on' : ''}>and</span>
      </button>
    )
  }
  /** 色の列。上の B・Q・A・EX を押すと、その色のバフとデバフをまとめて選ぶ・外す */
  const colorColumn = ({ label, keys }: (typeof CARD_COLORS)[number]) => {
    const on = keys.every((k) => cond.sumKeys.includes(k))
    const rest = cond.sumKeys.filter((k) => !keys.includes(k))
    const toggle = () => patch({ sumKeys: on ? rest : [...rest, ...keys] })
    return (
      <div key={label} className={`fx-sum-color fx-frame ${on ? 'on' : ''}`} onClick={frameClick(toggle)}>
        <button type="button" className={`fx-frame-label formula-${label}`} aria-pressed={on} title={`${label} をまとめて選ぶ・外す`} onClick={toggle}>
          {label}
        </button>
        {chips(keys, true)}
      </div>
    )
  }

  return (
    <div className="fx-effects fx-sum">
      <div className="fx-sum-attack">
        {title('攻撃力')}
        {andOr('攻撃力')}
        {chips(rowKeys('攻撃力'))}
      </div>
      <div className="fx-sum-card">
        <div className="fx-sum-head">
          {title('カード')}
          {andOr('カード')}
        </div>
        {/* 数値の欄を出すときは横に収まらないので、ボタンを下に回す */}
        <div className={`fx-card-grid ${cond.numeric ? 'numeric' : ''}`}>
          <div className="card-mode">
            {CARD_MODES.map(([mode, label, formula]) => (
              <label key={mode}>
                <input type="radio" name={radioName} checked={cond.cardMode === mode} onChange={() => patch({ cardMode: mode })} />
                {label}
                <Formula text={formula} selected={cond.sumKeys} />
              </label>
            ))}
          </div>
          <div className="fx-card-icons" role="group" aria-label="カードの効果">
            {CARD_COLORS.map(colorColumn)}
          </div>
        </div>
      </div>
      {SUM_ROWS.slice(0, FILTER_START).map((row) => row && !row[0] && <div key="rest" className="fx-sum-rest">{chips(row[1])}</div>)}
      {cond.sumKeys.includes(SPECIAL_ALL) && (
          <button type="button" className={`chip fx-special ${cond.specials.length ? 'on' : ''}`} aria-haspopup="dialog" onClick={() => setPickingSpecial(true)}>
            特攻の特性：{cond.specials.length ? cond.specials.map(traitOf).join('・') : 'すべて'} ▾
          </button>
        )}
      <TargetsControl cond={cond} patch={patch} />
      <div className="fx-groups">
        {FILTER_GROUPS.map(([name, keys]) => {
          const count = keys.filter((k) => cond.sumKeys.includes(k)).length
          return (
            <button key={name} type="button" className={`chip ${count ? 'on' : ''}`} aria-haspopup="dialog" onClick={() => setGroup(name)}>
              <span className="key-chip">
                <AssetImg src={skillIconUrl(groupIcon(name))} alt="" width={22} height={22} />
                {groupLabel(name)}
              </span>
              {count > 0 && <span className="badge">{count}</span>}
            </button>
          )
        })}
      </div>
      <label className="fx-numeric">
        <input type="checkbox" checked={cond.numeric} onChange={(e) => patch({ numeric: e.target.checked })} />
        攻撃力〜クリ耐性ダウンを数値の範囲で絞る
      </label>
      {pickingSpecial && (
        <Popup title="特攻の特性" onClose={() => setPickingSpecial(false)}>
          <FilterChips options={specials.map((k): [string, string] => [k, traitOf(k)])} value={cond.specials} onChange={(next) => patch({ specials: next })} />
          <p className="muted">
            <small>選んだ特性の特攻だけを「特攻アップ」に数えます（何も選ばなければすべて）。複数の特性に当てはまる騎は、いちばん大きい値を数えます。</small>
          </p>
          <button type="button" className="mini" disabled={!cond.specials.length} onClick={() => patch({ specials: [] })}>
            すべてに戻す
          </button>
        </Popup>
      )}
      {opened && (
        <Popup title={`${groupLabel(opened[0])} の効果`} onClose={() => setGroup(null)}>
          <div className="fx-group-detail">
            <EffectChips
              keys={opened[1].filter((k) => !HIDDEN_KEYS.includes(k))}
              value={cond.sumKeys.filter((k) => opened[1].includes(k))}
              onChange={(next) => patch({ sumKeys: [...cond.sumKeys.filter((k) => !opened[1].includes(k)), ...next] })}
              ranges={cond.amounts}
              onRange={(key, v) => patch({ amounts: { ...cond.amounts, [key]: v } })}
            />
            <p className="muted">
              <small>選んだ効果のどれかを持つサーヴァントに絞ります。数値は効果ごとの合計で比べます。</small>
            </p>
          </div>
        </Popup>
      )}
    </div>
  )
}
