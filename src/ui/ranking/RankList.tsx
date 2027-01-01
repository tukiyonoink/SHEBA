// ランキングの結果（1 騎 1 行：ダメージ・キャラ・スキル・宝具の詳細）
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

export function RankList({ rows, enemies, target, saved, setSaved }: { rows: RankRow[]; enemies: EnemySpec[]; target: number; saved: RankTab; setSaved: (fn: (s: RankTab) => RankTab) => void }) {
  const [limit, setLimit] = useState(PAGE)
  return (
    <>
      <ul className="rank-list">
        {rows.slice(0, limit).map((r, n) => {
          const detail = r.np.tip?.split('\n').slice(1) ?? []
          const each = r.hits.map((h) => `${enemies[h.index].name} ${h.damage.toLocaleString()}${h.damage >= enemies[h.index].hp ? '（撃破）' : ''}`)
          return (
            <li key={r.b.id} className="rank-row">
              <div className="rank-dmg" data-tip={each.join('\n')}>
                <div>
                  <span className="rank-no">{n + 1}</span>
                  <strong className="rank-damage">{r.main.toLocaleString()}</strong>
                  {r.main >= enemies[target].hp && <span className="rank-kill">撃破</span>}
                </div>
                {r.hits.length > 1 && <small className="muted">合計 {r.total.toLocaleString()}</small>}
                {r.order.length > 1 && (
                  <small className="rank-order">
                    {r.order.map((c) => CARD_NAME[c]).join('→')}
                    {r.extra && '→EX'}
                  </small>
                )}
              </div>
              <div className="rank-svt">
                <Face src={r.b.face} size={40} />
                <div>
                  <div className="rank-name">
                    <ClassIcon className={r.b.className} size={16} />
                    {r.b.name}
                  </div>
                  <small className="muted">
                    ★{r.b.rarity}
                    {r.owned ? '・所持' : ''}
                  </small>
                </div>
              </div>
              <SkillToggles skills={r.spec.skills} sel={saved.self[r.b.id] ?? { off: saved.selfOff }} onChange={(sel) => setSaved((s) => ({ ...s, self: { ...s.self, [r.b.id]: sel } }))} />
              <div className="rank-np" data-tip={r.np.tip}>
                <div>
                  <strong>
                    <span className={`c-${r.card[0]}`}>{NP_CARD_LABEL[r.card]} </span>
                    {r.np.name}
                  </strong>{' '}
                  <small className="muted">{RANGE_LABEL[r.np.aoe ? 'all' : 'one']}</small>
                </div>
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
