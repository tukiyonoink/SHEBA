// 案B の累計の選択肢。攻撃力とカードは見出しの右に or / and の切り替え、カードは合計のしかたの右にアイコンだけのボタン。
// 下の区切りは項目名を出さずに並べる。
import { useId } from 'react'
import { CARD_COLORS, SUM_ROWS } from '../../data/effectIndex'
import type { EffectCondition } from '../../data/effectSearch'
import { CARD_MODES, HIDDEN_KEYS } from '../effects/labels'
import { EffectChips, Formula, type Patch } from '../effects/parts'

const rowKeys = (label: string) => SUM_ROWS.find((r) => r?.[0] === label)![1]
const FILTER_START = SUM_ROWS.indexOf(null)

export function SumPanel({ cond, patch }: { cond: EffectCondition; patch: Patch }) {
  const radioName = useId()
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
      <button type="button" className={`pg-sum-title ${on ? 'on' : ''}`} aria-pressed={on} title="まとめて選ぶ・外す" onClick={() => patch({ sumKeys: on ? rest : [...rest, ...keys] })}>
        {label}
      </button>
    )
  }
  /** or / and の切り替え（どこを押しても入れ替わる） */
  const andOr = (label: string) => {
    const all = !!cond.allOf[label]
    return (
      <button type="button" role="switch" aria-checked={all} aria-label={`${label}：選んだ効果をすべて持つ（and）`} title={all ? 'and：選んだ効果をすべて持つ' : 'or：選んだ効果のどれかを持つ'} className="pg-toggle" onClick={() => patch({ allOf: { ...cond.allOf, [label]: !all } })}>
        <span className={all ? '' : 'on'}>or</span>
        <span className={all ? 'on' : ''}>and</span>
      </button>
    )
  }
  const card = rowKeys('カード')
  // 性能アップ（と EX）の段と、耐性ダウンの段。色の順（B・Q・A・EX）に並べる
  const cardRows = [0, 1].map((n) => CARD_COLORS.flatMap((c) => c.keys.slice(n, n + 1)).filter((k) => card.includes(k)))

  return (
    <div className="fx-effects pg-sum">
      <div className="pg-sum-attack">
        {title('攻撃力')}
        {andOr('攻撃力')}
        {chips(rowKeys('攻撃力'))}
      </div>
      <div className="pg-sum-card">
        <div className="pg-sum-head">
          {title('カード')}
          {andOr('カード')}
        </div>
        {/* 数値の欄を出すときは横に収まらないので、ボタンを下に回す */}
        <div className={`pg-card-grid ${cond.numeric ? 'numeric' : ''}`}>
          <div className="card-mode">
            {CARD_MODES.map(([mode, label, formula]) => (
              <label key={mode}>
                <input type="radio" name={radioName} checked={cond.cardMode === mode} onChange={() => patch({ cardMode: mode })} />
                {label}
                <Formula text={formula} selected={cond.sumKeys} />
              </label>
            ))}
          </div>
          <div className="pg-card-icons">
            {cardRows.map((keys) => (
              <div key={keys[0]} className="pg-sum-colors">
                {chips(keys, true)}
              </div>
            ))}
          </div>
        </div>
      </div>
      {SUM_ROWS.slice(0, FILTER_START).map((row) => row && !row[0] && <div key="rest">{chips(row[1])}</div>)}
      <hr />
      {SUM_ROWS.slice(FILTER_START + 1).map((row) => row && <div key={row[0]}>{chips(row[1])}</div>)}
      <label className="fx-numeric">
        <input type="checkbox" checked={cond.numeric} onChange={(e) => patch({ numeric: e.target.checked })} />
        数値の範囲で絞る（効果ごとの合計）
      </label>
    </div>
  )
}
