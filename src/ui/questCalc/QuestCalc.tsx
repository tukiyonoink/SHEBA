// クエスト計算（ホーム画面）：選んでいるクエストの全 Wave を並べて、スキル（順番・対象）とカード 3 枚を手で組み、敵の残り HP をその場で見る。
import { useEffect, useState } from 'react'
import type { AppState } from '../../state/store'
import { TabBar } from '../shared/TabBar'
import { GLOBAL_KEY, loadGlobal, type GlobalSettings } from './global'
import { QuestCalcTab } from './QuestCalcTab'
import { emptySaved, loadTabs, TABS_KEY, type Saved, type Tabs } from './saved'

/** クエスト計算：タブごとにクエスト・編成・手順を持つ */
export function QuestCalc({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [tabs, setTabs] = useState<Tabs>(loadTabs)
  useEffect(() => localStorage.setItem(TABS_KEY, JSON.stringify(tabs)), [tabs])
  const [global, setGlobalState] = useState(loadGlobal)
  useEffect(() => localStorage.setItem(GLOBAL_KEY, JSON.stringify(global)), [global])
  const setGlobal = (p: Partial<GlobalSettings>) => setGlobalState((g) => ({ ...g, ...p }))
  const idx = Math.min(tabs.idx, tabs.list.length - 1)
  const setSaved = (fn: (s: Saved) => Saved) =>
    setTabs((t) => {
      const i = Math.min(t.idx, t.list.length - 1)
      return { ...t, list: t.list.map((x, k) => (k === i ? fn(x) : x)) }
    })
  return (
    <div>
      <TabBar
        labels={tabs.list.map((_, i) => `タブ${i + 1}`)}
        idx={idx}
        onSelect={(i) => setTabs((t) => ({ ...t, idx: i }))}
        // 新しいタブは、開いていたタブのクエストを引き継ぐ
        onAdd={() =>
          setTabs((t) => {
            const { questRef, customWaves } = t.list[Math.min(t.idx, t.list.length - 1)]
            return { list: [...t.list, { ...emptySaved(), ...structuredClone({ questRef, customWaves }) }], idx: t.list.length }
          })
        }
        // 複製は元のタブのすぐ右に入れて、そちらを開く
        onDuplicate={() => setTabs((t) => ({ list: [...t.list.slice(0, idx + 1), structuredClone(t.list[idx]), ...t.list.slice(idx + 1)], idx: idx + 1 }))}
        onRemove={
          tabs.list.length > 1
            ? (i) =>
                (!global.confirmTabDelete || window.confirm(`タブ${i + 1}（編成と手順）を削除しますか？`)) &&
                setTabs((t) => ({ list: t.list.filter((_, k) => k !== i), idx: Math.max(0, Math.min(i < idx ? idx - 1 : idx, t.list.length - 2)) }))
            : undefined
        }
      />
      <QuestCalcTab key={idx} saved={tabs.list[idx]} setSaved={setSaved} global={global} setGlobal={setGlobal} state={state} update={update} />
    </div>
  )
}
