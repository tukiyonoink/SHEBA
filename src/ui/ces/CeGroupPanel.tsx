// 概念礼装グループ（名前つきの礼装リスト）の登録と、仮想礼装の説明。
import { useState } from 'react'
import type { EquipSummary } from '../../data/atlas'
import { VIRTUAL_NP, VIRTUAL_ATK } from '../../search/virtualCe'
import { newDefaultCe } from '../../state/ceEntries'
import { newPresetId } from '../../state/presets'
import { favoritesOf, type AppState, type CeEntry, type CePreset, type ServantEntry } from '../../state/store'
import { CeRows, CeTiles } from './CeItems'
import { CeSelectGrid } from './CeSelectGrid'
import { Section } from '../shared/common'
import { Modal } from '../shared/Modal'

export function CeGroupPanel({
  state,
  update,
  equips,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  equips: Map<number, EquipSummary>
}) {
  const groups = state.cePresets ?? []
  const [curId, setCurId] = useState<string | null>(null)
  const cur = groups.find((p) => p.id === curId) ?? groups[0]
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const setGroups = (fn: (l: CePreset[]) => CePreset[]) => update((s) => ({ ...s, cePresets: fn(s.cePresets ?? []) }))
  const setItems = (fn: (l: CeEntry[]) => CeEntry[]) => setGroups((l) => l.map((p) => (p.id === cur?.id ? { ...p, items: fn(p.items) } : p)))
  const create = () => {
    const id = newPresetId()
    setGroups((l) => [...l, { id, name: `礼装グループ${l.length + 1}`, items: [] }])
    setCurId(id)
  }
  const remove = () => {
    if (!cur || !confirm(`概念礼装グループ「${cur.name}」を削除します。よろしいですか？`)) return
    const clear = <T extends Partial<ServantEntry>>(e: T): T => (e.cePresetId === cur.id ? { ...e, cePresetId: undefined } : e)
    update((s) => ({
      ...s,
      cePresets: (s.cePresets ?? []).filter((p) => p.id !== cur.id),
      owned: s.owned.map(clear),
      supports: s.supports.map(clear),
      svtPresets: s.svtPresets?.map((p) => ({ ...p, members: p.members.map((m) => (m.override ? { ...m, override: clear(m.override) } : m)) })),
    }))
    setCurId(null)
  }
  const selected = new Set(cur?.items.map((c) => c.equipId))
  const drop = (ids: number[]) => setItems((l) => l.filter((c) => !ids.includes(c.equipId)))
  const owned = new Set(state.ces.map((c) => c.equipId))

  return (
    <>
      <Section title="概念礼装グループ">
        <div className="row wrap">
          {groups.map((p) => (
            <button key={p.id} className={`chip ${p.id === cur?.id ? 'on' : ''}`} onClick={() => setCurId(p.id)}>
              {p.name}（{new Set(p.items.map((c) => c.equipId)).size}）
            </button>
          ))}
          <button className="add-btn" aria-label="概念礼装グループを追加" title="概念礼装グループを追加" onClick={create}>
            ＋
          </button>
        </div>
        <p className="muted small">
          サーヴァントの詳細で礼装を「おまかせ」にしてグループを選ぶと、探索はその中から礼装を選びます（複数の騎で使い回せます）。所持していない礼装も入れられます。
        </p>
        {cur && (
          <>
            <div className="row wrap">
              <input value={cur.name} onChange={(e) => setGroups((l) => l.map((p) => (p.id === cur.id ? { ...p, name: e.target.value } : p)))} aria-label="グループの名前" />
              <button className="danger mini" onClick={remove}>
                このグループを削除
              </button>
            </div>
            <h3 className="sub-head">
              礼装
              <button className="add-btn" aria-label="グループに礼装を追加" title="グループに礼装を追加" onClick={() => setAdding(true)}>
                ＋
              </button>
            </h3>
            {cur.items.length === 0 && <p className="muted">礼装が入っていません。</p>}
            <CeTiles items={cur.items} equips={equips} favorites={favoritesOf(state, 'ces')} unowned={owned} onOpen={setEditing} />
          </>
        )}
        {cur && adding && (
          <Modal title={`「${cur.name}」の礼装（タップで追加・解除）`} onClose={() => setAdding(false)}>
            <div className="row wrap">
              <button
                onClick={() =>
                  setItems((l) => [...l, ...state.ces.filter((c) => !l.some((x) => x.equipId === c.equipId && x.limit === c.limit)).map((c) => ({ ...c, uid: `${c.uid}-p${Math.random().toString(36).slice(2, 5)}` }))])
                }
              >
                所持礼装を全部入れる
              </button>
            </div>
            <CeSelectGrid
              equips={[...equips.values()]}
              state={state}
              update={update}
              selected={selected}
              owned={owned}
              onToggle={(id) => {
                const e = equips.get(id)
                if (selected.has(id)) drop([id])
                else if (e) setItems((l) => [...l, newDefaultCe(e, state.addDefaults)])
              }}
              onClear={drop}
            />
          </Modal>
        )}
        {cur && editing !== null && selected.has(editing) && (
          <Modal title={equips.get(editing)?.name ?? editing} onClose={() => setEditing(null)}>
            <CeRows equipId={editing} items={cur.items} equips={equips} addDefaults={state.addDefaults} setItems={setItems} removeLabel="外す" />
          </Modal>
        )}
      </Section>
      <Section title="仮想礼装（探索が自動で使う）">
        <p className="muted">
          礼装なしで足りないとき、探索は所持礼装を調べる前に、次の仮想礼装で解けるかを試します。実在しない礼装で、必要な最小の値を結果に出します（条件を満たす所持礼装も併記します）。設定で切れます。
        </p>
        <ul className="muted">
          <li>仮想礼装（ATK）：ATK だけが要る（上限 {VIRTUAL_ATK}）。効果は戦闘と無関係で自由</li>
          <li>仮想礼装（NP）：開始時 NP だけが要る（上限 {VIRTUAL_NP / 100}%）。効果は自由</li>
          <li>仮想礼装（ATK＋NP）：両方が要る。効果は自由</li>
          <li>礼装がまったく要らないとき：結果の礼装欄は「自由」（ATK 0・効果も戦闘向きでなくてよい）</li>
        </ul>
      </Section>
    </>
  )
}
