// 探索の結果：解の一覧・惜しい編成・項目ごとの最良・強化の提案と、右に出す立ち回り。
import { useMemo, useState } from 'react'
import { bestPerCriterion, paretoFront } from '../../search/metrics'
import { CRITERION_LABEL, type Criterion, type NearMiss, type SearchProgress, type Solution, type Suggestion } from '../../search/types'
import { Section } from '../shared/common'
import { PlanView } from './PlanView'
import { ResultTable, SolutionCard } from './ResultTable'
import { type Grouped, type Sort, type SortKey } from './columns'

const NEAR_FAIL: Record<string, string> = { gauge: 'NP が足りず', damage: '火力が足りず', cooldown: 'スキルの CT が足りず', invalid: '行動できず' }

export function SearchResults({
  solutions: sorted,
  suggestions,
  nears,
  cuts,
  criteria,
  sort,
  onSort,
  shown,
  onMore,
  showAll,
  onShowAll,
}: {
  /** 同じ編成をまとめて並べたもの */
  solutions: Grouped[]
  suggestions: Suggestion[]
  nears: NearMiss['near'][]
  cuts: SearchProgress['cuts']
  criteria: Criterion[]
  sort: Sort
  onSort: (key: SortKey) => void
  /** 一覧に出す件数 */
  shown: number
  onMore: () => void
  /** パレート以外の解も出す */
  showAll: boolean
  onShowAll: (on: boolean) => void
}) {
  const [plan, setPlan] = useState<{ sol: Solution; note?: string } | null>(null)
  // 基本はパレート解（他のどの解にも勝たれていない解）。別枠で、項目ごとの最良を出す
  const front = useMemo(() => paretoFront(sorted, criteria), [sorted, criteria])
  const listed = showAll ? sorted : front
  const bests = useMemo(() => bestPerCriterion(sorted, criteria), [sorted, criteria])
  return (
    <div className="svt-split">
      <div className="svt-split-main">
        {sorted.length > 0 && (
          <Section title={showAll ? `結果（${sorted.length} 件）` : `結果（パレート ${front.length} 件／全 ${sorted.length} 件）`}>
            {sorted.length > front.length && (
              <label className="muted">
                <input type="checkbox" checked={showAll} onChange={(e) => onShowAll(e.target.checked)} /> パレート以外の解も表示
              </label>
            )}
            <ResultTable sort={sort} onSort={onSort}>
              {listed.slice(0, shown).map((s, i) => (
                <SolutionCard
                  key={s.signature}
                  sol={s}
                  rank={i + 1}
                  active={plan?.sol.signature === s.signature}
                  onPlan={() => setPlan((cur) => (cur?.sol.signature === s.signature ? null : { sol: s }))}
                />
              ))}
            </ResultTable>
            {shown < listed.length && <button onClick={onMore}>さらに表示</button>}
          </Section>
        )}
        {sorted.length === 0 && nears.length > 0 && (
          <Section title="惜しい編成（解なし）">
            <p className="muted">
              今の育成では解が見つかりませんでした。全スキルを使った最良の形で、どこまで届いたかの上位です。
            </p>
            {nears.every((n) => n.progress < 0.001) && (
              <p className="muted">
                どの編成も、全スキルを使っても 1 ターン目から届きませんでした
                {cuts ? `（足切り：火力不足 ${cuts.damage.toLocaleString()}・NP 不足 ${cuts.supply.toLocaleString()}）` : ''}
                。サーヴァント・礼装を増やすか、「追加探索」で育成を足した場合を試してください。
              </p>
            )}
            <ul className="muted">
              {nears.filter((n) => n.progress >= 0.001).map((n, i) => (
                <li key={n.signature}>
                  #{i + 1}：{n.failTurn ? `T${n.failTurn} で` : ''}
                  {n.failKind ? (NEAR_FAIL[n.failKind] ?? n.failKind) : '届かず'}（進み {Math.round(n.progress * 100)}%）
                </li>
              ))}
            </ul>
            <ResultTable>
              {nears.filter((n) => n.progress >= 0.001).map((n, i) => (
                <SolutionCard
                  key={`near:${n.signature}`}
                  sol={{ ...n, altMcs: [] }}
                  rank={i + 1}
                  active={plan?.sol.signature === n.signature}
                  onPlan={() => setPlan((cur) => (cur?.sol.signature === n.signature ? null : { sol: n }))}
                />
              ))}
            </ResultTable>
          </Section>
        )}
        {sorted.length > 0 && (
          <Section title="項目ごとの最良（別枠）">
            <p className="muted">{bests.length === 1 ? 'どの項目でも、この解が最良です。' : bests.map((b, i) => `#${i + 1}：${b.criteria.map((c) => CRITERION_LABEL[c]).join('・')}`).join(' ／ ')}</p>
            <ResultTable>
              {bests.map((b, i) => (
                <SolutionCard
                  key={`best:${b.sol.signature}`}
                  sol={b.sol}
                  rank={i + 1}
                  active={plan?.sol.signature === b.sol.signature}
                  onPlan={() => setPlan((cur) => (cur?.sol.signature === b.sol.signature ? null : { sol: b.sol }))}
                />
              ))}
            </ResultTable>
          </Section>
        )}
        {suggestions.length > 0 && (
          <Section title={`少しの強化の提案（${suggestions.length} 件）`}>
            <p className="muted">
              {sorted.length === 0
                ? '今の設定では見つかりませんでしたが、次の変更で倒せる編成があります。'
                : '次の変更で、見つかった編成より良い編成になります。'}
            </p>
            <ResultTable>
              {suggestions.map((g, i) => {
                const note = `${g.kind === 'found' ? '強化すると成功' : '強化するとより良く'}：${g.changes.join('、')}`
                return (
                  <SolutionCard
                    key={g.signature}
                    sol={{ ...g.solution, altMcs: [] }}
                    rank={i + 1}
                    active={plan?.note === note && plan.sol.signature === g.solution.signature}
                    onPlan={() =>
                      setPlan((cur) => (cur?.sol.signature === g.solution.signature && cur.note === note ? null : { sol: g.solution, note }))
                    }
                  />
                )
              })}
            </ResultTable>
          </Section>
        )}
      </div>
      <aside className={`svt-detail plan-detail ${plan ? '' : 'folded'}`} aria-label="立ち回り">
        {plan && (
          <>
            <div className="row">
              <b>立ち回り</b>
              <button style={{ marginLeft: 'auto' }} onClick={() => setPlan(null)}>
                閉じる
              </button>
            </div>
            <PlanView sol={plan.sol} note={plan.note} />
          </>
        )}
      </aside>
    </div>
  )
}
