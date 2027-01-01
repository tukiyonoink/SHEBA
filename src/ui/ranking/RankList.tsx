// ランキングの結果（1 騎 1 行：ダメージ・宝具の色と範囲・キャラ・スキル・宝具の詳細）。行を押すと、敵の HP にそのダメージを反映する。
import { useState } from 'react'
import type { EnemySpec } from '../../engine/types'
import { NP_CARD_LABEL, RANGE_LABEL } from '../effects/labels'
import { CARD_NAME } from '../questCalc/saved'
import { ClassIcon } from '../servants/ServantGrid'
import { Face } from '../shared/common'
import type { RankTab } from './saved'
import { SkillToggles } from './SkillToggles'
import type { RankRow } from './useRanking'

const PAGE = 60

export function RankList({
  rows,
  enemies,
  target,
  saved,
  setSaved,
  selected,
  onSelect,
}: {
  rows: RankRow[]
  enemies: EnemySpec[]
  target: number
  saved: RankTab
  setSaved: (fn: (s: RankTab) => RankTab) => void
  /** 敵の HP に反映している騎 */
  selected: number | null
  onSelect: (id: number | null) => void
}) {
  const [limit, setLimit] = useState(PAGE)
  return (
    <>
      <ul className="rank-list">
        {rows.slice(0, limit).map((r, n) => {
          const detail = r.np.tip?.split('\n').slice(1) ?? []
          const each = r.hits.map((h) => `${enemies[h.index].name} ${h.damage.toLocaleString()}${h.damage >= enemies[h.index].hp ? '（撃破）' : ''}`)
          const on = selected === r.b.id
          const toggle = () => onSelect(on ? null : r.b.id)
          return (
            <li
              key={r.b.id}
              className={`rank-row ${on ? 'on' : ''}`}
              tabIndex={0}
              aria-current={on || undefined}
              onClick={(ev) => !(ev.target as Element).closest('button, select, input') && toggle()}
              onKeyDown={(ev) => ev.target === ev.currentTarget && ev.key === 'Enter' && toggle()}
            >
              <div className="rank-dmg" data-tip={each.join('\n')}>
                <div className="rank-sum">
                  <div>
                  <span className="rank-no">{n + 1}</span>
                  <strong className="rank-damage">{r.main.toLocaleString()}</strong>
                  {r.main >= enemies[target].hp && <span className="rank-kill">撃破</span>}
                </div>
                  {r.hits.length > 1 && <small className="muted">合計 {r.total.toLocaleString()}</small>}
                </div>
                {/* カードを複数出したときは、1 枚ずつのダメージ */}
                {r.parts.length > 1 && (
                  <ol className="rank-parts">
                    {r.parts.map((p, i) => (
                      <li key={i}>
                        <b className={p.card === 'np' ? `c-${r.card[0]}` : p.card === 'extra' ? '' : `c-${p.card[0]}`}>{p.card === 'extra' ? 'EX' : CARD_NAME[p.card]}</b>
                        {p.damage.toLocaleString()}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              <div className={`rank-type ${r.card}`}>
                <b className={`c-${r.card[0]}`}>{NP_CARD_LABEL[r.card]}</b>
                <small>{RANGE_LABEL[r.np.aoe ? 'all' : 'one']}</small>
              </div>
              <div className="rank-svt" data-tip={r.b.name}>
                <Face src={r.b.face} size={40} />
                <div>
                  <div className="rank-name">
                    <ClassIcon className={r.b.className} size={16} />
                    <span>{r.b.name}</span>
                  </div>
                  <small className="muted">
                    ★{r.b.rarity}
                    {r.owned ? '・所持' : ''}
                  </small>
                </div>
              </div>
              <SkillToggles skills={r.spec.skills} sel={saved.self[r.b.id] ?? { off: saved.selfOff }} onChange={(sel) => setSaved((s) => ({ ...s, self: { ...s.self, [r.b.id]: sel } }))} />
              <div className="rank-np" data-tip={r.np.tip}>
                <strong>{r.np.name}</strong>
                <small className="rank-np-text">{detail.join(' ')}</small>
              </div>
            </li>
          )
        })}
      </ul>
      {rows.length > limit && <button onClick={() => setLimit((l) => l + PAGE)}>さらに表示（残り {rows.length - limit}）</button>}
    </>
  )
}
