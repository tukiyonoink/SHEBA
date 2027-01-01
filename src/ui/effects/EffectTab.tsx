// 検索タブ：PC は左に絞り込み・右に結果。スマホは結果を先に出し、下のボタンで絞り込みをシートで開く。
// 系統（累計を含む）を選び、その効果を持つサーヴァントを出す。タブごとに別の検索で、条件は複数足せる。
import { useState, useSyncExternalStore } from 'react'
import { skillIconUrl } from '../../data/assets'
import { categoryOf, SUM, type EffectCondition } from '../../data/effectSearch'
import { conditionTags, effectText, HIDDEN_KEYS } from './labels'
import { CardTypeControl, CategoryGrid, ClassControl, ConditionFields, EffectPicker, NpRangeControl, OwnedControl, RarityControl, TargetsControl } from './parts'
import { Popup } from './Popup'
import { ResultEmpty, ResultList, ResultNote, SortSelect } from './Results'
import { useEffectSearch, type EffectSearch } from './useEffectSearch'
import type { AppState } from '../../state/store'
import { AssetImg } from '../shared/common'
import { Modal } from '../shared/Modal'
import { TabBar } from '../shared/TabBar'
import { SumPanel } from './SumPanel'
import { Tags } from './Tags'

const WIDE = '(min-width: 900px)'
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', onChange)
  return () => m.removeEventListener('change', onChange)
}

/** 系統のアイコン（累計は Σ） */
function CategoryMark({ cond, size }: { cond: EffectCondition; size: number }) {
  const category = categoryOf(cond)
  return category ? (
    <AssetImg src={skillIconUrl(category.icon)} alt="" width={size} height={size} />
  ) : (
    <span className="cat-sum" style={{ width: size, height: size }} aria-hidden="true">
      Σ
    </span>
  )
}

/** タブ（タブごとに別の検索）。左のアイコンは 1 つ目の条件の系統で、押すと変えられる */
function SearchTabs({ search, onPickEffect }: { search: EffectSearch; onPickEffect: () => void }) {
  return (
    <div className="fx-tabs">
      <TabBar
        labels={search.tabs.map((_, i) => `タブ${i + 1}`)}
        idx={search.tab}
        onSelect={search.selectTab}
        onAdd={() => search.addTab()}
        onDuplicate={() => search.addTab(search.tab)}
        onRemove={search.tabs.length > 1 ? search.removeTab : undefined}
        leading={(i) => {
          const first = search.tabs[i].conditions[0]
          const label = `タブ${i + 1}の効果（${first.catLabel ?? '未選択'}）を変える`
          return (
            <button
              type="button"
              className="fx-tab-icon"
              aria-label={label}
              title={label}
              aria-haspopup="dialog"
              onClick={() => {
                search.selectTab(i)
                onPickEffect()
              }}
            >
              <CategoryMark cond={first} size={20} />
            </button>
          )
        }}
      />
    </div>
  )
}

/** 絞り込みの中身。条件を上から並べる。2 つ目からの条件は、見出しで効果を変える */
function Panel({ search, onPickEffect }: { search: EffectSearch; onPickEffect: (i: number) => void }) {
  const multi = search.conditions.length > 1
  return (
    <div className="fx-panel">
      {search.conditions.map((cond, i) => {
        const patch = (p: Partial<EffectCondition>) => search.patch(i, p)
        return (
          <div key={`${search.tabs[search.tab].id}:${cond.id}`} className="fx-cond">
            {multi && (
              <div className="fx-cond-head">
                <strong>条件{i + 1}</strong>
                {i > 0 && (
                  <>
                    <button type="button" className="fx-effect-button" aria-haspopup="dialog" onClick={() => onPickEffect(i)}>
                      <CategoryMark cond={cond} size={22} />
                      <strong>{cond.catLabel ?? '効果を選ぶ'}</strong>
                      <span className="muted">変更 ▾</span>
                    </button>
                    <button type="button" className="mini danger" aria-label={`条件${i + 1}を削除`} title="この条件を削除" onClick={() => search.remove(i)}>
                      ×
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="fx-table">
              {cond.catLabel === SUM ? (
                <SumPanel cond={cond} patch={patch} />
              ) : (
                <>
                  <EffectPicker search={search} cond={cond} patch={patch} hidden={HIDDEN_KEYS} />
                  <TargetsControl cond={cond} patch={patch} />
                </>
              )}
              <ConditionFields cond={cond} patch={patch} />
            </div>
          </div>
        )
      })}
      <button className="mini" onClick={search.clearAll}>
        絞り込みを解除
      </button>
    </div>
  )
}

/** 枠の下辺に重ねる「条件を追加」。PC は近づくと浮かび上がる */
const AddCondition = ({ search }: { search: EffectSearch }) => (
  <div className="fx-add-cond">
    <button type="button" className="mini" onClick={() => search.add()}>
      ＋条件を追加
    </button>
  </div>
)

/** サーヴァントの絞り込み。結果の一番上に、レア度・宝具タイプ・宝具の範囲の行と、クラスの行を置く */
function ServantBar({ search }: { search: EffectSearch }) {
  const { filter, patchFilter: patch } = search
  return (
    <div className="fx-svt-filters">
      <div className="fx-svt-row">
        <div role="group" aria-label="レア度">
          <RarityControl filter={filter} patch={patch} />
        </div>
        <div role="group" aria-label="宝具タイプ">
          <CardTypeControl filter={filter} patch={patch} />
        </div>
        <div role="group" aria-label="宝具の範囲">
          <NpRangeControl filter={filter} patch={patch} />
        </div>
      </div>
      <div className="fx-svt-row classes" role="group" aria-label="クラス">
        <ClassControl filter={filter} patch={patch} />
      </div>
    </div>
  )
}

export function EffectTab({ state }: { state: AppState }) {
  const search = useEffectSearch(state)
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches)
  const [sheet, setSheet] = useState(false)
  /** 効果を選んでいる条件の番号 */
  const [picking, setPicking] = useState<number | null>(null)
  const multi = search.conditions.length > 1
  const tags = search.conditions.flatMap((c, i) =>
    conditionTags(c, (p) => search.patch(i, p)).map(([text, remove]): [string, () => void] => [multi ? `条件${i + 1}：${text}` : text, remove]),
  )
  const picked = picking === null ? undefined : search.conditions[picking]

  return (
    <div className="effect-tab">
      {search.loading && <p className="muted">読み込み中…</p>}
      {search.error && <p className="error">読み込み失敗: {search.error}</p>}
      <SearchTabs search={search} onPickEffect={() => setPicking(0)} />
      <div className="fx-split">
        {wide && (
          <aside className="fx-side">
            <div className="section fx-side-body">
              <Panel search={search} onPickEffect={setPicking} />
            </div>
            <AddCondition search={search} />
          </aside>
        )}
        <div className="section fx-main">
          <ServantBar search={search} />
          <div className="fx-bar">
            <strong>該当 {search.results.length} 騎</strong>
            <OwnedControl filter={search.filter} patch={search.patchFilter} />
            <SortSelect search={search} />
          </div>
          <p className="fx-current">
            {search.conditions.map((c, n) => (
              <span key={c.id}>
                {multi ? `条件${n + 1}：` : ''}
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
          <button type="button" className="primary fx-fab" onClick={() => setSheet(true)}>
            絞り込み{tags.length ? `（${tags.length}）` : ''}
          </button>
        )}
        {!wide && sheet && (
          <Modal title="絞り込み" className="fx-sheet effect-tab" onClose={() => setSheet(false)}>
            <Panel search={search} onPickEffect={setPicking} />
            <AddCondition search={search} />
            <button type="button" className="primary fx-apply" onClick={() => setSheet(false)}>
              {search.results.length} 騎を表示
            </button>
          </Modal>
        )}
      </div>
      {picked && (
        <Popup title="効果を選ぶ" onClose={() => setPicking(null)}>
          <CategoryGrid
            search={search}
            index={picking!}
            onPick={(label) => {
              if (label !== picked.catLabel) search.choose(picking!, label)
              setPicking(null)
            }}
          />
        </Popup>
      )}
    </div>
  )
}
