import type { ReactNode } from 'react'
import { planCost } from '../../search/plan'
import type { Solution } from '../../search/types'
import { Face } from '../shared/common'

export type Grouped = Solution & { altMcs: { name: string; icon?: string }[]} 
export type SortKey = 'seconds' | 'cost' | 'orderChange' | 'skills' | 'turns' | 'npCount' | 'freeCe'
export const COLUMNS: { key: SortKey; label: string; value: (s: Solution) => number; desc?: boolean }[] = [
  { key: 'seconds', label: '秒数', value: (s) => s.metrics.seconds },
  { key: 'cost', label: 'コスト', value: (s) => planCost(s.plan) },
  { key: 'orderChange', label: 'オダチェン回数', value: (s) => s.metrics.orderChange },
  { key: 'skills', label: 'スキル回数', value: (s) => s.metrics.skills },
  { key: 'turns', label: '必要ターン数', value: (s) => s.metrics.turns },
  { key: 'npCount', label: '宝具回数', value: (s) => s.metrics.npCount },
  { key: 'freeCe', label: '礼装自由枠数', value: (s) => s.metrics.freeCe, desc: true },
]
export const FACE = 52
export type Sort = { key: SortKey; reverse: boolean } | null
export function ResultTable({ children, sort, onSort }: { children: ReactNode; sort?: Sort; onSort?: (k: SortKey) => void }) {
  return (
    <div className="result-scroll">
      <table className="result-table">
        <thead>
          <tr>
            <th>#</th>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <th key={n}>キャラ{n}</th>
            ))}
            <th>マスター礼装</th>
            {COLUMNS.map((c) => (
              <th key={c.key} className={onSort ? 'sortable' : ''} onClick={() => onSort?.(c.key)} title={onSort ? 'タップでこの順に並べ替え（もう一度で逆順）' : undefined}>
                {c.label}
                {sort?.key === c.key && (sort.reverse ? ' ▼' : ' ▲')}
              </th>
            ))}
          </tr>
        </thead>
        {children}
      </table>
    </div>
  )
}
/** 秒数などの表示用。浮動小数の誤差（57.900000000000006）を丸める */
export const fmt = (n: number) => String(Math.round(n * 100) / 100)
export function SolutionCard({ sol, rank, active, onPlan }: { sol: Grouped; rank: number; active: boolean; onPlan: () => void }) {
  const m = sol.metrics
  const p = sol.plan
  const slots = Array.from({ length: 6 }, (_, i) => p.units[i])
  const vals = [fmt(m.seconds), planCost(p), m.orderChange, m.skills, m.turns, m.npCount, m.freeCe]
  return (
    <tbody className={`solution ${active ? 'active' : ''}`} onClick={onPlan}>
      <tr>
        <td className="rank-cell">
          <span className="rank">#{rank}</span>
        </td>
        {slots.map((u, i) => (
          <td key={i} className="slot-cell">
            {u && (
              <div className="slot-face" title={`${u.name} / ${p.ces[i]?.name ?? '礼装自由'}`}>
                <Face src={u.face} size={FACE} />
                {u.isSupport && <span className="tag">サポ</span>}
                <div className="ce-wrap">
                  {p.ces[i]?.face ? (
                    <img className="ce-img" src={p.ces[i]!.face} alt="" loading="lazy" />
                  ) : (
                    <span className="ce-img ce-none" title={p.ces[i]?.name}>
                      {p.ces[i]?.virtual ? '仮想' : p.ces[i] ? '' : '自由'}
                    </span>
                  )}
                  {p.ces[i]?.mlb && <span className="ce-star">★</span>}
                </div>
              </div>
            )}
          </td>
        ))}
        <td className="mc-cell">
          <div className="mc-icons">
            {[p.mc, ...sol.altMcs].map((m, i) => m ? (
              <span key={m.name} title={i > 0 ? `${m.name}（でも可）` : m.name} className={i > 0 ? 'alt' : ''}>
                {m.icon ? <img className="mc-icon" src={m.icon} alt={m.name} width={36} height={36} loading="lazy" /> : <small>{m.name}</small>}
              </span>
            ) : (
              <small key="free">自由</small>
            )
            )}
          </div>
        </td>
        {vals.map((v, i) => (
          <td key={i} className="num-cell">
            {v}
          </td>
        ))}
      </tr>
    </tbody>
  )
}
