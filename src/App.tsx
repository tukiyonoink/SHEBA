import { useState } from 'react'
import { useSeedDefaults } from './state/seed'
import { useAppState } from './state/store'
import { CeTab } from './ui/ces/CeTab'
import { DamageCalc } from './ui/damageCalc/DamageCalc'
import { EffectTab } from './ui/effects/EffectTab'
import { ClassScoreTab } from './ui/master/ClassScore'
import { MasterTab } from './ui/master/MasterTab'
import { Playground } from './ui/playground/Playground'
import { QuestCalc } from './ui/questCalc/QuestCalc'
import { RankingTab } from './ui/ranking/RankingTab'
import { SearchTab } from './ui/search/SearchTab'
import { OwnedTab } from './ui/servants/OwnedTab'
import { ServantTab } from './ui/servants/ServantTab'
import { SettingsTab } from './ui/settings/SettingsTab'

/** 先頭がホーム画面 */
const TABS = [
  ['quest', 'クエスト計算'],
  ['owned', '所持サーヴァント'],
  ['supports', 'サポート候補'],
  ['ces', '概念礼装'],
  ['master', 'マスター'],
  ['score', 'クラススコア'],
  ['search', '探索'],
  ['damage', '手動計算'],
  ['effects', '検索'],
  ['ranking', 'ランキング'],
  ['settings', '設定'],
  ['playground', 'プレイグラウンド'],
] as const

type TabId = (typeof TABS)[number][0]

/** タブの並びに出さないタブ（機能は残してある。戻すときはここから外す） */
const HIDDEN_TABS: ReadonlySet<TabId> = new Set(['search'])

export default function App() {
  const [state, update, replace] = useAppState()
  const [tab, setTab] = useState<TabId>(TABS[0][0])
  useSeedDefaults(update)

  return (
    <div className="app">
      <header>
        <h1>SHEBA</h1>
        <span className="muted">FGO クエスト計算</span>
      </header>
      <nav className="tabs">
        {TABS.filter(([id]) => !HIDDEN_TABS.has(id)).map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'owned' && state.owned.length > 0 && <span className="badge">{state.owned.length}</span>}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'quest' && <QuestCalc state={state} update={update} />}
        {tab === 'owned' && <OwnedTab state={state} update={update} />}
        {tab === 'supports' && <ServantTab state={state} update={update} />}
        {tab === 'ces' && <CeTab state={state} update={update} />}
        {tab === 'master' && <MasterTab state={state} update={update} />}
        {tab === 'score' && <ClassScoreTab state={state} update={update} />}
        {tab === 'search' && <SearchTab state={state} update={update} />}
        {tab === 'damage' && <DamageCalc state={state} />}
        {tab === 'effects' && <EffectTab state={state} />}
        {tab === 'ranking' && <RankingTab state={state} update={update} />}
        {tab === 'settings' && <SettingsTab state={state} update={update} replace={replace} />}
        {tab === 'playground' && <Playground />}
      </main>
      <footer className="muted">
        ゲームデータ: <a href="https://atlasacademy.io/">Atlas Academy</a>。非公式ツールです。
      </footer>
    </div>
  )
}
