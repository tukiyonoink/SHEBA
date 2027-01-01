// 検索タブ：系統を選ぶと、詳細絞り込みと、その効果を持つサーヴァント（数値つき）が下に出る。
// 「累計」を選ぶと、詳細絞り込みで選んだ効果の値を足し合わせた順に出る。条件は複数持てる。
import { SUM } from '../../data/effectSearch'
import type { AppState } from '../../state/store'
import { Section } from '../shared/common'
import { CategoryGrid, ConditionFields, ConditionTabs, EffectPicker, ServantFields } from './parts'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from './Results'
import { useEffectSearch } from './useEffectSearch'

export function EffectTab({ state }: { state: AppState }) {
  const search = useEffectSearch(state)
  const i = search.current
  const cond = search.conditions[i]
  const patch = (p: Partial<typeof cond>) => search.patch(i, p)
  const single = search.conditions.length === 1

  return (
    <div className="effect-tab">
      <Section title="効果で探す">
        {search.loading && <p className="muted">読み込み中…</p>}
        {search.error && <p className="error">読み込み失敗: {search.error}</p>}
        <ConditionTabs search={search} />
        <CategoryGrid key={cond.id} search={search} index={i} />
      </Section>

      {(cond.catLabel || !single) && (
        <>
          <Section
            title={single ? '詳細絞り込み' : `詳細絞り込み（条件${i + 1}）`}
            actions={
              <button className="mini" onClick={() => search.clear(i)}>
                絞り込みを解除
              </button>
            }
          >
            <div className="fx-table">
              <EffectPicker key={cond.id} search={search} cond={cond} patch={patch} />
              <ConditionFields cond={cond} patch={patch} />
              {!single && <h3 className="fx-sub">サーヴァント（全条件に共通）</h3>}
              <ServantFields search={search} />
            </div>
          </Section>

          <Section title={`${single ? (cond.catLabel ?? SUM) : '検索結果'}：サーヴァント（${search.results.length}）`}>
            <ResultEmpty search={search} />
            <SortSelect search={search} />
            <ResultNote search={search} />
            <ResultList search={search} />
          </Section>
        </>
      )}
    </div>
  )
}
