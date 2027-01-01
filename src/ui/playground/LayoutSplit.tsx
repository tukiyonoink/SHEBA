// 案B：PC は左に絞り込み・右に結果。スマホは結果を先に出し、下のボタンで絞り込みをシートで開く。
import { useState, useSyncExternalStore } from 'react'
import { skillIconUrl } from '../../data/assets'
import { categoryOf, SUM } from '../../data/effectSearch'
import { conditionTags, effectText, servantTags } from '../effects/labels'
import { CategoryGrid, ConditionFields, ConditionTabs, EffectPicker, ServantFields } from '../effects/parts'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from '../effects/Results'
import type { EffectSearch } from '../effects/useEffectSearch'
import { AssetImg } from '../shared/common'
import { Modal } from '../shared/Modal'
import { SumPanel } from './SumPanel'
import { Tags } from './Tags'

const WIDE = '(min-width: 900px)'
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', onChange)
  return () => m.removeEventListener('change', onChange)
}

/** 絞り込みの中身。効果・効き方・サーヴァントを上から並べる */
function Panel({ search }: { search: EffectSearch }) {
  const [picking, setPicking] = useState(false)
  const i = search.current
  const cond = search.conditions[i]
  const patch = (p: Partial<typeof cond>) => search.patch(i, p)
  const category = categoryOf(cond)
  return (
    <div className="pg-panel">
      <ConditionTabs search={search} />
      <button type="button" className="pg-effect-button" aria-haspopup="dialog" onClick={() => setPicking(true)}>
        {category ? <AssetImg src={skillIconUrl(category.icon)} alt="" width={26} height={26} /> : <span className="cat-sum" aria-hidden="true">Σ</span>}
        <strong>{cond.catLabel ?? '効果を選ぶ'}</strong>
        <span className="muted">変更 ▾</span>
      </button>
      {picking && (
        <Modal title="効果を選ぶ" className="effect-tab" onClose={() => setPicking(false)}>
          <CategoryGrid
            search={search}
            index={i}
            allOpen
            onPick={(label) => {
              if (label !== cond.catLabel) search.choose(i, label)
              setPicking(false)
            }}
          />
        </Modal>
      )}
      <div className="fx-table">
        {cond.catLabel === SUM ? <SumPanel key={cond.id} cond={cond} patch={patch} /> : <EffectPicker key={cond.id} search={search} cond={cond} patch={patch} />}
        <ConditionFields cond={cond} patch={patch} />
        <ServantFields search={search} />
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
