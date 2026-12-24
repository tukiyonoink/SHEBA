// 編成の選択（探索欄）と、編成の登録（所持サーヴァントタブ）。
import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { BasicServant } from '../data/atlasTypes'
import { diffFromOwned, updateOwned } from '../ownedDiff'
import { activePreset, memberEntry, newPresetId, presetWarnings, removeMember, setSlot, slotsOf } from '../presets'
import type { AppState, PresetMember, ServantOverride, SvtPreset } from '../store'
import { favoritesOf, toggleFavorite } from '../store'
import { Face, Section } from './common'
import { Modal } from './Modal'
import { OwnedDiffNotice } from './OwnedDiffNotice'
import { ServantGrid } from './ServantGrid'
import { ServantFields } from './ServantFields'
import { SupportCePicker } from './SupportCePicker'
import { useMemberDrag } from './useMemberDrag'

type Update = (fn: (s: AppState) => AppState) => void

const SLOT_LABEL = ['前衛1', '前衛2', '前衛3', '控え1', '控え2', '控え3']

function Warnings({ list }: { list: string[] }) {
  return list.map((w) => (
    <p key={w} className="error small">
      ⚠ {w}
    </p>
  ))
}

export function PartySelect({ state, update, byId }: { state: AppState; update: Update; byId: Map<number, BasicServant> }) {
  const presets = state.svtPresets ?? []
  return (
    <div className="preset-select">
      <label>
        使うサーヴァント：
        <select value={state.activeSvtPreset ?? ''} onChange={(e) => update((s) => ({ ...s, activeSvtPreset: e.target.value || null }))}>
          <option value="">所持サーヴァント全部（{state.owned.length}）</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              編成：{p.name}（{p.members.length}）
            </option>
          ))}
        </select>
      </label>
      <Warnings list={presetWarnings(state, activePreset(state), byId)} />
    </div>
  )
}

export function PartyPanel({ state, update, byId }: { state: AppState; update: Update; byId: Map<number, BasicServant> }) {
  const presets = state.svtPresets ?? []
  const [curId, setCurId] = useState<string | null>(state.activeSvtPreset ?? presets[0]?.id ?? null)
  const cur = presets.find((p) => p.id === curId) ?? presets[0]
  const [adding, setAdding] = useState(false)
  const [ownedOnly, setOwnedOnly] = useState(true)
  /** 詳細を開いているメンバー */
  const [editing, setEditing] = useState<number | null>(null)
  /** 中身を選んでいる枠 */
  const [slotPick, setSlotPick] = useState<number | null>(null)

  const patch = (fn: (p: SvtPreset) => SvtPreset) =>
    update((s) => ({ ...s, svtPresets: (s.svtPresets ?? []).map((p) => (p.id === cur?.id ? fn(p) : p)) }))
  const create = () => {
    const id = newPresetId()
    update((s) => ({ ...s, svtPresets: [...(s.svtPresets ?? []), { id, name: `編成${presets.length + 1}`, members: [] }] }))
    setCurId(id)
  }
  const remove = () => {
    if (!cur || !confirm(`編成「${cur.name}」を削除します。よろしいですか？`)) return
    update((s) => ({
      ...s,
      svtPresets: (s.svtPresets ?? []).filter((p) => p.id !== cur.id),
      activeSvtPreset: s.activeSvtPreset === cur.id ? null : s.activeSvtPreset,
    }))
    setCurId(null)
  }
  const add = (ids: number[]) =>
    patch((p) => ({ ...p, members: [...p.members, ...ids.filter((id) => !p.members.some((m) => m.svtId === id)).map((svtId) => ({ svtId }))] }))
  const drop = (ids: number[]) => patch((p) => ids.reduce(removeMember, p))
  const setOverride = (svtId: number, ov: ServantOverride) =>
    patch((p) => ({ ...p, members: p.members.map((x) => (x.svtId === svtId ? { ...x, override: { ...x.override, ...ov } } : x)) }))

  const { drag, start, moved } = useMemberDrag((svtId, _from, to) => patch((p) => setSlot(p, to, svtId)))

  const slots = cur ? slotsOf(cur) : []
  const memberTile = (m: PresetMember, onClick: () => void, dragFrom: number | null = null) => {
    const b = byId.get(m.svtId)
    const { entry, owned, overridden } = memberEntry(state, m, b)
    return (
      <button
        key={m.svtId}
        className="svt-tile on party-member"
        title={`${b?.name ?? m.svtId}${owned ? (overridden ? '（所持の登録と違う）' : '') : '（所持外）'}`}
        onPointerDown={(ev) => start(ev, m.svtId, dragFrom, b?.face)}
        onClick={() => !moved() && onClick()}
      >
        <Face src={b?.face} size={52} />
        {entry.npLevel > 1 && <span className="np-badge">宝{entry.npLevel}</span>}
        {(!owned || overridden) && <span className="member-mark">{owned ? '所持と違う' : '所持外'}</span>}
      </button>
    )
  }
  const editingMember = cur?.members.find((m) => m.svtId === editing)
  const selected = new Map((cur?.members ?? []).map((m) => [m.svtId, 1]))

  return (
    <Section title="編成">
      <div className="row wrap">
        {presets.map((p) => (
          <button key={p.id} className={`chip ${p.id === cur?.id ? 'on' : ''}`} onClick={() => setCurId(p.id)}>
            {p.name}（{p.members.length}）
          </button>
        ))}
        <button className="add-btn" aria-label="編成を追加" title="編成を追加" onClick={create}>
          ＋
        </button>
      </div>
      {!cur && <p className="muted small">編成は、探索やクエスト計算で使うサーヴァントのまとまりです。「＋」で作ります。</p>}
      {cur && (
        <>
          <div className="row wrap">
            <input value={cur.name} onChange={(e) => patch((p) => ({ ...p, name: e.target.value }))} aria-label="編成の名前" />
            <button className="danger mini" onClick={remove}>
              この編成を削除
            </button>
          </div>
          <Warnings list={presetWarnings(state, cur, byId)} />
          <h3 className="sub-head">
            枠<small className="muted">（任意。クエスト計算でこの編成を選ぶと、このとおりに並びます）</small>
          </h3>
          <div className="party-slots">
            {slots.map((id, i) => {
              const m = cur.members.find((x) => x.svtId === id)
              return (
                <div key={i} data-party-slot={i} className={`party-slot ${i === 3 ? 'back-start' : ''} ${drag?.over === i ? 'over' : ''}`}>
                  <small className="muted">{SLOT_LABEL[i]}</small>
                  {m ? (
                    memberTile(m, () => setSlotPick(i), i)
                  ) : (
                    <button className="slot-empty" aria-label={`${SLOT_LABEL[i]}に入れる`} onClick={() => setSlotPick(i)}>
                      ＋
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <h3 className="sub-head">
            メンバー<small className="muted">（{cur.members.length} 騎。探索ではこの全員が候補）</small>
            <button className="add-btn" aria-label="メンバーを追加" title="メンバーを追加" onClick={() => setAdding(true)}>
              ＋
            </button>
          </h3>
          {cur.members.length === 0 && <p className="muted">まだ誰も入っていません。</p>}
          <div className="svt-grid">{cur.members.map((m) => memberTile(m, () => setEditing(m.svtId)))}</div>
          {cur.members.length > 0 && (
            <p className="muted small">アイコンを枠へドラッグ（スマホは長押ししてから）すると枠に入ります。枠をタップして選ぶこともできます。メンバーをタップすると、この編成だけの育成の変更と削除ができます。</p>
          )}
        </>
      )}

      {drag &&
        createPortal(
          <div className="qc-ghost" style={{ left: drag.x, top: drag.y }}>
            {drag.image ? <img src={drag.image} alt="" /> : '騎'}
          </div>,
          document.body,
        )}

      {cur && slotPick !== null && (
        <Modal title={`${SLOT_LABEL[slotPick]}に入れる`} onClose={() => setSlotPick(null)}>
          {cur.members.length === 0 && <p className="muted">先にメンバーを追加してください。</p>}
          <div className="svt-grid">
            {cur.members.map((m) =>
              memberTile(m, () => {
                patch((p) => setSlot(p, slotPick, m.svtId))
                setSlotPick(null)
              }),
            )}
          </div>
          {slots[slotPick] !== null && (
            <div className="row">
              <button
                onClick={() => {
                  patch((p) => setSlot(p, slotPick, null))
                  setSlotPick(null)
                }}
              >
                この枠を空ける
              </button>
            </div>
          )}
        </Modal>
      )}

      {cur && adding && (
        <Modal title={`「${cur.name}」のメンバー（タップで追加・解除）`} onClose={() => setAdding(false)}>
          <div className="row wrap">
            <label>
              <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} />
              所持サーヴァントだけ表示
            </label>
            <button onClick={() => add(state.owned.map((e) => e.svtId))}>所持を全部入れる</button>
          </div>
          <ServantGrid
            only={ownedOnly ? new Set([...state.owned.map((e) => e.svtId), ...selected.keys()]) : undefined}
            selected={selected}
            onToggle={(b, registered) => (registered ? drop([b.id]) : add([b.id]))}
            onClear={drop}
            onSelectMany={(bs) => add(bs.map((b) => b.id))}
            favorites={favoritesOf(state, 'owned')}
            onFavorite={(b) => update((s) => toggleFavorite(s, 'owned', b.id))}
          />
        </Modal>
      )}

      {editingMember &&
        (() => {
          const b = byId.get(editingMember.svtId)
          const { entry, owned, overridden } = memberEntry(state, editingMember, b)
          const id = editingMember.svtId
          const leave = () => {
            drop([id])
            setEditing(null)
          }
          const diff = diffFromOwned(state.owned, entry)
          const clearOverride = () => patch((p) => ({ ...p, members: p.members.map((x) => (x.svtId === id ? { svtId: id } : x)) }))
          return (
            <Modal title={b?.name ?? id} onClose={() => setEditing(null)}>
              <p className="muted small">
                {owned ? 'ここで変えた値は、この編成の中だけで使います（所持の登録は変わりません）。' : '所持していないサーヴァントです。ここの値はこの編成だけで使います。'}
              </p>
              {diff && (
                <OwnedDiffNotice
                  name={b?.name ?? String(id)}
                  diff={diff}
                  onReset={clearOverride}
                  onUpdate={() => {
                    update((s) => updateOwned(s, entry, diff))
                    clearOverride()
                  }}
                  onKeep={() => setEditing(null)}
                />
              )}
              <ServantFields
                entry={entry}
                servant={b}
                defaultNpSeconds={state.settings.defaultNpSeconds}
                onPatch={(p) => setOverride(id, p as ServantOverride)}
                onDelete={leave}
                showVariants
                ceRow={
                  <SupportCePicker
                    ceId={entry.ceId}
                    favorites={favoritesOf(state, 'ces')}
                    onChange={(ceId) => setOverride(id, { ceId, ...(ceId !== undefined ? { cePresetId: undefined } : {}) })}
                    presets={state.cePresets ?? []}
                    presetId={entry.cePresetId}
                    onPreset={(cePresetId) => setOverride(id, { cePresetId })}
                  />
                }
              />
              <div className="row wrap">
                {!owned && overridden && <button onClick={clearOverride}>変えた値を消す</button>}
                <button className="danger" onClick={leave}>
                  編成から外す
                </button>
              </div>
            </Modal>
          )
        })()}
    </Section>
  )
}
