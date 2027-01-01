// 概念礼装タブ：スクショ取り込み・所持の登録（「＋」のポップアップ）・概念礼装グループ。
import { useMemo, useState } from 'react'
import { getEquips } from '../../data/atlas'
import { favoritesOf, toggleFavorite, type AppState, type CeEntry } from '../../state/store'
import { newDefaultCe } from '../../state/ceEntries'
import { CeGroupPanel } from './CeGroupPanel'
import { CeImportPanel } from './CeImportPanel'
import { CeRows, CeTiles } from './CeItems'
import { CeSelectGrid } from './CeSelectGrid'
import { Section } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { Modal } from '../shared/Modal'
import { useToast } from '../shared/Toast'

export function CeTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data, error, loading } = useAsync(getEquips, [])
  const equipMap = useMemo(() => new Map((data ?? []).map((e) => [e.id, e])), [data])
  const registered = useMemo(() => new Set(state.ces.map((c) => c.equipId)), [state.ces])
  const favIds = favoritesOf(state, 'ces')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const toast = useToast()

  const setCes = (fn: (l: CeEntry[]) => CeEntry[]) => update((s) => ({ ...s, ces: fn(s.ces) }))
  const unregister = (ids: number[]) => {
    const removed = state.ces.filter((c) => ids.includes(c.equipId))
    if (!removed.length) return
    setCes((l) => l.filter((c) => !ids.includes(c.equipId)))
    toast.show({
      text: `${ids.length === 1 ? (equipMap.get(ids[0])?.name ?? ids[0]) : `${ids.length} 件`} を解除しました`,
      action: '元に戻す',
      run: () => setCes((l) => [...l.filter((c) => !ids.includes(c.equipId)), ...removed]),
    })
  }
  const toggle = (id: number) => {
    if (registered.has(id)) return unregister([id])
    const e = equipMap.get(id)
    if (e) setCes((l) => [...l, newDefaultCe(e, state.addDefaults)])
  }
  const total = state.ces.reduce((s, c) => s + c.count, 0)

  return (
    <div>
      {loading && <p className="muted">礼装データを読み込み中…</p>}
      {error && <p className="error">読み込み失敗: {error}</p>}
      {data && (
        <Section title="スクショから取り込む">
          <p className="muted">
            ゲームの「霊基一覧」の概念礼装のスクショ（並び順・アイコンの大きさは何でも可）を選ぶと、礼装・レベル・限凸を読み取ります。複数枚まとめて選べます。
          </p>
          <CeImportPanel owned={state.ces} equips={equipMap} onApply={setCes} />
        </Section>
      )}
      <Section
        title={`所持概念礼装（${registered.size} 種類・${total} 枚）`}
        actions={
          <button className="add-btn" aria-label="所持概念礼装を登録" title="所持概念礼装を登録" disabled={!data} onClick={() => setAdding(true)}>
            ＋
          </button>
        }
      >
        {state.ces.length === 0 && <p className="muted">「＋」を押して、持っている礼装を登録してください。未登録の枠は「自由枠」（ATK 0）として扱います。</p>}
        {data && <CeTiles items={state.ces} equips={equipMap} favorites={favIds} onOpen={setEditing} />}
        {state.ces.length > 0 && <p className="muted small">アイコンをタップすると、凸数・レベル・枚数の入力と登録の解除ができます。</p>}
      </Section>
      {data && <CeGroupPanel state={state} update={update} equips={equipMap} />}

      {data && adding && (
        <Modal title="所持概念礼装を登録（タップで登録・解除）" onClose={() => setAdding(false)}>
          <p className="muted small">★4・★5 とイベント礼装は未凸の Lv20、それ以外の★1〜3 は限凸の Lv1 で登録します。</p>
          <CeSelectGrid equips={data} state={state} update={update} selected={registered} onToggle={toggle} onClear={unregister} />
          {toast.view}
        </Modal>
      )}
      {data && editing !== null && registered.has(editing) && (
        <Modal title={equipMap.get(editing)?.name ?? editing} onClose={() => setEditing(null)}>
          <div className="row">
            <button className={`fav-btn ${favIds.includes(editing) ? 'on' : ''}`} onClick={() => update((s) => toggleFavorite(s, 'ces', editing))}>
              {favIds.includes(editing) ? '★ お気に入り' : '☆ お気に入り'}
            </button>
          </div>
          <CeRows equipId={editing} items={state.ces} equips={equipMap} addDefaults={state.addDefaults} setItems={setCes} removeLabel="削除" merge />
        </Modal>
      )}
      {!adding && toast.view}
    </div>
  )
}
