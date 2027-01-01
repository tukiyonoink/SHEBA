// 案A：効果 → 効き方 → サーヴァントの 3 段。閉じた段の見出しには選んだ内容が出る。
import { useState, type ReactNode } from 'react'
import { conditionTags, effectText, servantTags } from '../effects/labels'
import { CategoryGrid, ConditionFields, ConditionTabs, EffectPicker, ServantFields } from '../effects/parts'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from '../effects/Results'
import type { EffectSearch } from '../effects/useEffectSearch'
import { Section } from '../shared/common'
import { Tags } from './Tags'

function Step({ no, title, summary, open, onToggle, children }: { no: number; title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={`section pg-step ${open ? 'open' : ''}`}>
      <button type="button" className="pg-step-head" aria-expanded={open} onClick={onToggle}>
        <span className="pg-step-no">{no}</span>
        <strong>{title}</strong>
        <span className="muted pg-step-summary">{summary}</span>
        <span aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="pg-step-body">{children}</div>}
    </section>
  )
}

export function LayoutSteps({ search }: { search: EffectSearch }) {
  const [open, setOpen] = useState([true, false, false])
  const toggle = (n: number) => setOpen((o) => o.map((v, i) => (i === n ? !v : v)))
  const i = search.current
  const cond = search.conditions[i]
  const patch = (p: Partial<typeof cond>) => search.patch(i, p)
  const detail = conditionTags(cond, patch)
  const servant = servantTags(search.filter, search.patchFilter)

  return (
    <div className="pg-steps">
      <ConditionTabs search={search} />
      <div className="pg-bar">
        <Tags tags={[...detail, ...servant]} />
        <button className="mini" onClick={() => search.clear(i)}>
          絞り込みを解除
        </button>
      </div>
      <Step no={1} title="効果を選ぶ" summary={effectText(cond)} open={open[0]} onToggle={() => toggle(0)}>
        <CategoryGrid key={cond.id} search={search} index={i} />
        <div className="fx-table">
          <EffectPicker key={cond.id} search={search} cond={cond} patch={patch} />
        </div>
      </Step>
      <Step no={2} title="効き方で絞る" summary={detail.map(([t]) => t).join(' / ') || 'スキルのみ'} open={open[1]} onToggle={() => toggle(1)}>
        <div className="fx-table">
          <ConditionFields cond={cond} patch={patch} />
        </div>
      </Step>
      <Step no={3} title="サーヴァントで絞る" summary={servant.map(([t]) => t).join(' / ') || '指定なし'} open={open[2]} onToggle={() => toggle(2)}>
        <div className="fx-table">
          <ServantFields search={search} />
        </div>
      </Step>
      <Section title={`該当 ${search.results.length} 騎`}>
        <ResultEmpty search={search} />
        <SortSelect search={search} />
        <ResultNote search={search} />
        <ResultList search={search} />
      </Section>
    </div>
  )
}
