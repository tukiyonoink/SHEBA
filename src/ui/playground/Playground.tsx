// プレイグラウンドタブ：検索タブの詳細絞り込みの新レイアウト案を並べて試す。
// どの案も検索タブと同じ状態と部品（ui/effects/）を使うので、案を切り替えても選んだ条件は残る。
import { useState } from 'react'
import { SUM } from '../../data/effectSearch'
import type { AppState } from '../../state/store'
import { useEffectSearch } from '../effects/useEffectSearch'
import { LayoutCards } from './LayoutCards'
import { LayoutSplit } from './LayoutSplit'
import { LayoutSteps } from './LayoutSteps'

const LAYOUTS = [
  { id: 'steps', name: '案A 3ステップ', note: '効果 → 効き方 → サーヴァントの順に並べ、使わない段は閉じておけます。閉じても見出しに選んだ内容が出ます。' },
  { id: 'split', name: '案B 左右分割', note: 'ベースにする案。タブごとに別の検索ができ、タブ左のアイコンで効果を変えます。スマホでは下のボタンで絞り込みを開きます。' },
  { id: 'cards', name: '案C 条件カード', note: '効果ごとのカードに、条件を札で並べます。変えたい札だけを開きます。複数の効果を比べやすい形です。' },
] as const

export function Playground({ state }: { state: AppState }) {
  const search = useEffectSearch(state, SUM)
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]['id']>('split')
  return (
    <div className="playground effect-tab">
      <div className="pg-switch" role="tablist" aria-label="レイアウト案">
        {LAYOUTS.map((l) => (
          <button key={l.id} role="tab" aria-selected={layout === l.id} className={layout === l.id ? 'active' : ''} onClick={() => setLayout(l.id)}>
            {l.name}
          </button>
        ))}
      </div>
      <p className="muted pg-note">
        <small>{LAYOUTS.find((l) => l.id === layout)!.note}</small>
      </p>
      {search.loading && <p className="muted">読み込み中…</p>}
      {search.error && <p className="error">読み込み失敗: {search.error}</p>}
      {layout === 'steps' && <LayoutSteps search={search} />}
      {layout === 'split' && <LayoutSplit search={search} />}
      {layout === 'cards' && <LayoutCards search={search} />}
    </div>
  )
}
