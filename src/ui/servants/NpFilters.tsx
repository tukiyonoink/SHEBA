// 宝具の色と範囲（全体・単体・補助）の絞り込み。サーヴァントを選ぶポップアップで使う。
import type { BasicServant } from '../../data/atlasTypes'
import { FilterChips } from './ServantGrid'

export interface NpFilter {
  cards: string[]
  targets: string[]
}
export const NO_NP_FILTER: NpFilter = { cards: [], targets: [] }

export const matchesNp = (s: BasicServant, f: NpFilter) =>
  (!f.cards.length || (!!s.npCard && f.cards.includes(s.npCard))) && (!f.targets.length || (!!s.npTarget && f.targets.includes(s.npTarget)))

export function NpFilters({ value, onChange, single }: { value: NpFilter; onChange: (v: NpFilter) => void; single?: boolean }) {
  return (
    <div className="row wrap np-filters">
      <span className="muted">宝具</span>
      <FilterChips
        single={single}
        options={[
          ['buster', <span className="c-b">Buster</span>],
          ['arts', <span className="c-a">Arts</span>],
          ['quick', <span className="c-q">Quick</span>],
        ]}
        value={value.cards}
        onChange={(cards) => onChange({ ...value, cards })}
      />
      <FilterChips
        single={single}
        options={[
          ['all', '全体'],
          ['one', '単体'],
          ['support', '補助'],
        ]}
        value={value.targets}
        onChange={(targets) => onChange({ ...value, targets })}
      />
    </div>
  )
}
