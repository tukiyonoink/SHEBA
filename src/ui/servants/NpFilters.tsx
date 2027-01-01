// 宝具の色と範囲（全体・単体・補助）の絞り込み。サーヴァントを選ぶポップアップで使う。
import { FilterChips } from './ServantGrid'
import type { NpFilter } from './npFilter'

export function NpFilters({ value, onChange, single }: { value: NpFilter; onChange: (v: NpFilter) => void; single?: boolean }) {
  return (
    <div className="row wrap np-filters">
      <span className="muted">宝具</span>
      <FilterChips
        single={single}
        options={[
          ['buster', <span key="Buster" className="c-b">Buster</span>],
          ['arts', <span key="Arts" className="c-a">Arts</span>],
          ['quick', <span key="Quick" className="c-q">Quick</span>],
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
