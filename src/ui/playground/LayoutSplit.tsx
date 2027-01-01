// 案B：PC は左に絞り込み・右に結果。スマホは結果を先に出し、下のボタンで絞り込みをシートで開く。
import { useState, useSyncExternalStore } from 'react'
import { conditionTags, effectText, servantTags } from '../effects/labels'
import { CategoryGrid, ConditionFields, ConditionTabs, EffectPicker, ServantFields } from '../effects/parts'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from '../effects/Results'
import type { EffectSearch } from '../effects/useEffectSearch'
import { Modal } from '../shared/Modal'
import { Tags } from './Tags'

const WIDE = '(min-width: 900px)'
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', onChange)
  return () => m.removeEventListener('change', onChange)
}

type Tab = 'effect' | 'detail' | 'servant'

/** 絞り込みの中身。3 つの見出しで切り替えて、1 度に見る量を減らす */
function Panel({ search }: { search: EffectSearch }) {
  const [tab, setTab] = useState<Tab>('effect')
  const i = search.current
  const cond = search.conditions[i]
  const patch = (p: Partial<typeof cond>) => search.patch(i, p)
  const count = { effect: 0, detail: conditionTags(cond, patch).length, servant: servantTags(search.filter, search.patchFilter).length }
  return (
    <div className="pg-panel">
      <ConditionTabs search={search} />
      <div className="pg-seg" role="tablist">
        {(
          [
            ['effect', '効果'],
            ['detail', '効き方'],
            ['servant', 'サーヴァント'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
            {count[id] > 0 && <span className="badge">{count[id]}</span>}
          </button>
        ))}
      </div>
      <div className="fx-table">
        {tab === 'effect' && (
          <>
            <CategoryGrid key={cond.id} search={search} index={i} />
            <EffectPicker key={cond.id} search={search} cond={cond} patch={patch} />
          </>
        )}
        {tab === 'detail' && <ConditionFields cond={cond} patch={patch} />}
        {tab === 'servant' && <ServantFields search={search} />}
      </div>
      <button className="mini" onClick={() => search.clear(i)}>
        絞り込みを解除
      </button>
    </div>
  )
}

export function LayoutSplit({ search }: { search: EffectSearch }) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches)
  const [sheet, setSheet] = useState(false)
  const i = search.current
  const cond = search.conditions[i]
  const tags = [...conditionTags(cond, (p) => search.patch(i, p)), ...servantTags(search.filter, search.patchFilter)]

  return (
    <div className="pg-split">
      {wide && (
        <aside className="section pg-side">
          <Panel search={search} />
        </aside>
      )}
      <div className="section pg-main">
        <div className="pg-bar">
          <strong>該当 {search.results.length} 騎</strong>
          <SortSelect search={search} />
        </div>
        <p className="pg-current">
          {search.conditions.map((c, n) => (
            <span key={c.id}>
              {search.conditions.length > 1 ? `条件${n + 1}：` : ''}
              {effectText(c)}
            </span>
          ))}
        </p>
        <Tags tags={tags} />
        <ResultNote search={search} />
        <ResultEmpty search={search} />
        <ResultList search={search} />
      </div>
      {!wide && (
        <button type="button" className="primary pg-fab" onClick={() => setSheet(true)}>
          絞り込み{tags.length ? `（${tags.length}）` : ''}
        </button>
      )}
      {!wide && sheet && (
        <Modal title="絞り込み" className="pg-sheet effect-tab" onClose={() => setSheet(false)}>
          <Panel search={search} />
          <button type="button" className="primary pg-apply" onClick={() => setSheet(false)}>
            {search.results.length} 騎を表示
          </button>
        </Modal>
      )}
    </div>
  )
}
