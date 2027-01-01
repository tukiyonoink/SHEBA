// ランキングの結果（検索タブの結果と同じ形：左に顔とダメージ、右に宝具とスキル）
import { useState } from 'react'
import { NP_CARD_LABEL, RANGE_LABEL } from '../effects/labels'
import { ClassIcon } from '../servants/ServantGrid'
import { Face } from '../shared/common'
import type { EnemySpec } from '../../engine/types'
import type { RankTab } from './saved'
import { SkillToggles } from './SkillToggles'
import type { RankRow } from './useRanking'

const PAGE = 60

export function RankList({ rows, enemies, target, saved, setSaved, front }: { rows: RankRow[]; enemies: EnemySpec[]; target: number; saved: RankTab; setSaved: (fn: (s: RankTab) => RankTab) => void; front: { uid: string; name: string }[] }) {
  const [limit, setLimit] = useState(PAGE)
  return (
    <>
      <table className="effect-result">
        <thead>
          <tr>
            <th>サーヴァント</th>
            <th>宝具</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((r, n) => (
            <tr key={r.b.id}>
              <td className="effect-svt">
                <Face src={r.b.face} size={52} />
                <div className="effect-name">
                  <span className="rank-no">{n + 1}</span>
                  <ClassIcon className={r.b.className} size={18} />
                  {r.b.name}
                </div>
                <small className="muted">
                  ★{r.b.rarity}
                  {r.owned ? '・所持' : ''}
                </small>
                <div className="effect-total">
                  <div>
                    <small className="muted">ダメージ</small> <strong className="rank-damage">{r.main.toLocaleString()}</strong>
                    {r.main >= enemies[target].hp && <span className="rank-kill">撃破</span>}
                  </div>
                  {r.hits.length > 1 && (
                    <>
                      <small className="muted">合計 {r.total.toLocaleString()}</small>
                      <ul>
                        {r.hits.map((h) => (
                          <li key={h.index}>
                            <small className="muted">
                              {enemies[h.index].name} {h.damage.toLocaleString()}
                              {h.damage >= enemies[h.index].hp ? '（撃破）' : ''}
                            </small>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </td>
              <td className="effect-cell">
                <div className="effect-skill">
                  <strong>
                    【<span className={`c-${r.card[0]}`}>{NP_CARD_LABEL[r.card]} </span>
                    {r.np.name}】
                  </strong>
                  <small className="muted">{RANGE_LABEL[r.np.aoe ? 'all' : 'one']}</small>
                  <SkillToggles
                    skills={r.spec.skills}
                    sel={saved.self[r.b.id] ?? { off: saved.selfOff }}
                    targets={front}
                    onChange={(sel) => setSaved((s) => ({ ...s, self: { ...s.self, [r.b.id]: sel } }))}
                  />
                  {r.np.tip && <div className="effect-text">{r.np.tip.split('\n').slice(1).map((line, j) => <div key={j}>{line}</div>)}</div>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && <button onClick={() => setLimit((l) => l + PAGE)}>さらに表示（残り {rows.length - limit}）</button>}
    </>
  )
}
