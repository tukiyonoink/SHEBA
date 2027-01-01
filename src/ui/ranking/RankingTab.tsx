// ランキングタブ：宝具威力ランキング。タブごとにクエスト・味方・使うスキルを持つ。
import { useEffect, useState } from 'react'
import type { AppState } from '../../state/store'
import { TabBar } from '../shared/TabBar'
import { RankingBoard } from './RankingBoard'
import { loadRankTabs, newRankTab, RANK_KEY, type RankTab, type RankTabs } from './saved'

export function RankingTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [tabs, setTabs] = useState<RankTabs>(loadRankTabs)
  useEffect(() => localStorage.setItem(RANK_KEY, JSON.stringify(tabs)), [tabs])
  const idx = Math.min(tabs.idx, tabs.list.length - 1)
  const setSaved = (fn: (s: RankTab) => RankTab) =>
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
        onAdd={() => setTabs((t) => ({ list: [...t.list, newRankTab(structuredClone(t.list[Math.min(t.idx, t.list.length - 1)]))], idx: t.list.length }))}
        onDuplicate={() => setTabs((t) => ({ list: [...t.list.slice(0, idx + 1), structuredClone(t.list[idx]), ...t.list.slice(idx + 1)], idx: idx + 1 }))}
        onRemove={
          tabs.list.length > 1
            ? (i) =>
                window.confirm(`タブ${i + 1}を削除しますか？`) &&
                setTabs((t) => ({ list: t.list.filter((_, k) => k !== i), idx: Math.max(0, Math.min(i < idx ? idx - 1 : idx, t.list.length - 2)) }))
            : undefined
        }
      />
      <RankingBoard key={idx} saved={tabs.list[idx]} setSaved={setSaved} state={state} update={update} />
    </div>
  )
}
