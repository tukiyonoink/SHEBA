// 案C：効果ごとのカードに条件を札で並べる。押した札の中身だけを開く。
import { useState, type ReactNode } from 'react'
import { pickText } from '../../data/effectSearch'
import { cardText, classText, effectText, kindText, numericText, rangeText, rarityText, targetText } from '../effects/labels'
import { CardTypeControl, CategoryGrid, ClassControl, CtsField, EffectPicker, KindsControl, NpRangeControl, OwnedControl, RarityControl, TargetsControl, TurnsField } from '../effects/parts'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from '../effects/Results'
import type { EffectSearch } from '../effects/useEffectSearch'
import { Section } from '../shared/common'

interface Pill {
  id: string
  label: string
  /** 空なら「指定なし」 */
  value: string
  body: ReactNode
}

/** 札の並びと、開いている札の中身（1 度に 1 つ） */
function Pills({ pills, open, setOpen, group }: { pills: Pill[]; open: string | null; setOpen: (v: string | null) => void; group: string }) {
  const current = pills.find((p) => open === `${group}:${p.id}`)
  return (
    <>
      <div className="pg-pills">
        {pills.map((p) => {
          const key = `${group}:${p.id}`
          return (
            <button key={p.id} type="button" className={`pg-pill ${p.value ? 'set' : ''} ${open === key ? 'open' : ''}`} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
              <small>{p.label}</small>
              <span>{p.value || '指定なし'}</span>
            </button>
          )
        })}
      </div>
      {current && (
        <div className="pg-editor fx-table">
          {current.body}
          <button type="button" className="mini" onClick={() => setOpen(null)}>
            閉じる
          </button>
        </div>
      )}
    </>
  )
}

export function LayoutCards({ search }: { search: EffectSearch }) {
  const [open, setOpen] = useState<string | null>(() => (search.conditions[0].catLabel ? null : `${search.conditions[0].id}:effect`))
  const { filter, patchFilter } = search

  return (
    <div className="pg-cards">
      {search.conditions.map((c, i) => {
        const patch = (p: Partial<typeof c>) => search.patch(i, p)
        const pills: Pill[] = [
          {
            id: 'effect',
            label: '効果',
            value: c.catLabel ? effectText(c) + (numericText(c) ? `：${numericText(c)}` : '') : '',
            body: (
              <>
                <CategoryGrid key={c.id} search={search} index={i} />
                <EffectPicker key={c.id} search={search} cond={c} patch={patch} />
              </>
            ),
          },
          { id: 'kinds', label: 'スキル/宝具', value: c.kinds.length ? kindText(c.kinds) : '', body: <KindsControl cond={c} patch={patch} /> },
          { id: 'targets', label: '対象範囲', value: targetText(c), body: <TargetsControl cond={c} patch={patch} /> },
          { id: 'turns', label: '持続', value: pickText(c.turns, 'T'), body: <TurnsField cond={c} patch={patch} /> },
          { id: 'cts', label: '最小CT', value: pickText(c.cts, ''), body: <CtsField cond={c} patch={patch} /> },
        ]
        return (
          <section key={c.id} className="section pg-card">
            <div className="pg-card-head">
              <strong>条件{i + 1}</strong>
              <span className="pg-card-actions">
                <button className="mini" onClick={() => search.clear(i)}>
                  解除
                </button>
                <button className="mini" onClick={() => search.add(i)}>
                  複製
                </button>
                {search.conditions.length > 1 && (
                  <button className="mini danger" onClick={() => search.remove(i)}>
                    削除
                  </button>
                )}
              </span>
            </div>
            <Pills pills={pills} open={open} setOpen={setOpen} group={String(c.id)} />
          </section>
        )
      })}
      <button type="button" className="pg-add" onClick={() => search.add()}>
        ＋ 効果の条件を追加（すべて満たすものを探す）
      </button>

      <section className="section pg-card">
        <div className="pg-card-head">
          <strong>サーヴァント</strong>
        </div>
        <Pills
          group="servant"
          open={open}
          setOpen={setOpen}
          pills={[
            { id: 'rarity', label: 'レア度', value: rarityText(filter), body: <RarityControl filter={filter} patch={patchFilter} /> },
            { id: 'class', label: 'クラス', value: classText(filter), body: <ClassControl filter={filter} patch={patchFilter} /> },
            { id: 'card', label: '宝具タイプ', value: cardText(filter), body: <CardTypeControl filter={filter} patch={patchFilter} /> },
            { id: 'range', label: '宝具の範囲', value: rangeText(filter), body: <NpRangeControl filter={filter} patch={patchFilter} /> },
            { id: 'owned', label: '所持', value: filter.ownedOnly ? '所持のみ' : '', body: <OwnedControl filter={filter} patch={patchFilter} /> },
          ]}
        />
      </section>

      <Section title={`該当 ${search.results.length} 騎`}>
        <ResultEmpty search={search} />
        <SortSelect search={search} />
        <ResultNote search={search} />
        <ResultList search={search} />
      </Section>
    </div>
  )
}
