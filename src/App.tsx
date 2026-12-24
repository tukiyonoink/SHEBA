import { useState } from 'react'
import { useSeedDefaults } from './seed'
import { useAppState } from './store'
import { CalcTab } from './ui/CalcTab'
import { CeTab } from './ui/CeTab'
import { ClassScoreTab } from './ui/ClassScore'
import { EffectTab } from './ui/EffectTab'
import { MasterTab } from './ui/MasterTab'
import { QuestTab } from './ui/QuestTab'
import { SearchTab } from './ui/SearchTab'
import { OwnedTab } from './ui/OwnedTab'
import { ServantTab } from './ui/ServantTab'
import { SettingsTab } from './ui/SettingsTab'

const TABS = [
  ['quest', 'クエスト'],
  ['owned', '所持サーヴァント'],
  ['supports', 'サポート候補'],
  ['ces', '概念礼装'],
  ['master', 'マスター'],
  ['score', 'クラススコア'],
  ['calc', '手動計算'],
  ['effects', '検索'],
  ['settings', '設定'],
  ['search', '探索'],
] as const

type TabId = (typeof TABS)[number][0]

export default function App() {
  const [state, update, replace] = useAppState()
  const [tab, setTab] = useState<TabId>('quest')
  useSeedDefaults(update)

  return (
    <div className="app">
      <header>
        <h1>SHEBA</h1>
        <span className="muted">FGO 周回編成サーチ</span>
      </header>
      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'owned' && state.owned.length > 0 && <span className="badge">{state.owned.length}</span>}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'quest' && <QuestTab state={state} update={update} />}
        {tab === 'owned' && <OwnedTab state={state} update={update} />}
        {tab === 'supports' && <ServantTab state={state} update={update} />}
        {tab === 'ces' && <CeTab state={state} update={update} />}
        {tab === 'master' && <MasterTab state={state} update={update} />}
        {tab === 'calc' && <CalcTab state={state} update={update} />}
        {tab === 'score' && <ClassScoreTab state={state} update={update} />}
        {tab === 'effects' && <EffectTab state={state} />}
        {tab === 'settings' && <SettingsTab state={state} update={update} replace={replace} />}
        {tab === 'search' && <SearchTab state={state} update={update} />}
      </main>
      <footer className="muted">
        ゲームデータ: <a href="https://atlasacademy.io/">Atlas Academy</a>。非公式ツールです。
      </footer>
    </div>
  )
}
