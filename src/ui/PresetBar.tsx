// サーヴァントのプリセットの選択（所持サーヴァントタブ・探索欄）と、プリセットの編集（所持サーヴァントタブ）。
import { useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import { activePreset, memberEntry, newPresetId, presetWarnings } from '../presets'
import type { AppState, ServantOverride } from '../store'
import { Face } from './common'
import { ServantPicker } from './ServantPicker'
import { ServantFields } from './ServantFields'
import { SupportCePicker } from './SupportCePicker'

export function PresetSelect({ state, update, byId }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; byId: Map<number, BasicServant> }) {
  const presets = state.svtPresets ?? []
  const cur = activePreset(state)
  const warns = presetWarnings(state, cur, byId)
  return (
    <div className="preset-select">
      <label>
        使うサーヴァント：
        <select value={state.activeSvtPreset ?? ''} onChange={(e) => update((s) => ({ ...s, activeSvtPreset: e.target.value || null }))}>
          <option value="">所持サーヴァント全部（{state.owned.length}）</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              プリセット：{p.name}（{p.members.length}）
            </option>
          ))}
        </select>
      </label>
      {warns.map((w) => (
        <p key={w} className="error small">
          ⚠ {w}
        </p>
      ))}
    </div>
  )
}

export function PresetEditor({ state, update, byId }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; byId: Map<number, BasicServant> }) {
  const presets = state.svtPresets ?? []
  const cur = activePreset(state)
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const setPresets = (fn: (l: typeof presets) => typeof presets) => update((s) => ({ ...s, svtPresets: fn(s.svtPresets ?? []) }))
  const create = () => {
    const id = newPresetId()
    const name = `プリセット${presets.length + 1}`
    update((s) => ({ ...s, svtPresets: [...(s.svtPresets ?? []), { id, name, members: [] }], activeSvtPreset: id }))
  }
  const remove = () => {
    if (!cur || !confirm(`プリセット「${cur.name}」を削除します。よろしいですか？`)) return
    update((s) => ({ ...s, svtPresets: (s.svtPresets ?? []).filter((p) => p.id !== cur.id), activeSvtPreset: null }))
  }
  const patchPreset = (fn: (p: NonNullable<typeof cur>) => NonNullable<typeof cur>) => cur && setPresets((l) => l.map((p) => (p.id === cur.id ? fn(p) : p)))
  const setOv = (i: number, patch: ServantOverride) =>
    patchPreset((p) => ({ ...p, members: p.members.map((x, j) => (j === i ? { ...x, override: { ...x.override, ...patch } } : x)) }))
  const warns = presetWarnings(state, cur, byId)
  return (
    <div className="preset-editor">
      <PresetSelect state={state} update={update} byId={byId} />
      <div className="row wrap">
        <button onClick={create}>＋ 新しいプリセット</button>
        {cur && (
          <>
            <input value={cur.name} onChange={(e) => patchPreset((p) => ({ ...p, name: e.target.value }))} aria-label="プリセット名" />
            <button onClick={() => setPicking(true)}>騎を追加（所持外も可）</button>
            <button
              onClick={() =>
                patchPreset((p) => ({
                  ...p,
                  members: [...p.members, ...state.owned.filter((e) => !p.members.some((m) => m.svtId === e.svtId)).map((e) => ({ svtId: e.svtId }))],
                }))
              }
            >
              所持を全部入れる
            </button>
            <button onClick={remove}>削除</button>
          </>
        )}
      </div>
      {!cur && <p className="muted small">プリセットは、所持サーヴァントの中から探索に使う騎を選ぶ編成の候補です（人数の制限なし）。所持していない騎や、スキルを強化した場合などの一時的な上書きも登録できます（警告が出ます）。</p>}
      {cur && (
        <div className="svt-list">
          {warns.map((w) => (
            <p key={w} className="error small">
              ⚠ {w}
            </p>
          ))}
          {cur.members.length === 0 && <p className="muted">騎が入っていません。</p>}
          {cur.members.map((m, i) => {
            const b = byId.get(m.svtId)
            const { entry, owned, overridden } = memberEntry(state, m, b)
            return (
              <div key={m.svtId} className="svt-entry">
                <div className="row wrap">
                  <Face src={b?.face} size={32} />
                  <strong>{b?.name ?? m.svtId}</strong>
                  {!owned && <small className="error">所持外</small>}
                  {overridden && <small className="muted">上書きあり</small>}
                  <button onClick={() => setEditing(editing === i ? null : i)}>{editing === i ? '閉じる' : '育成を上書き'}</button>
                  {overridden && <button onClick={() => patchPreset((p) => ({ ...p, members: p.members.map((x, j) => (j === i ? { svtId: x.svtId } : x)) }))}>上書きを消す</button>}
                  <button onClick={() => patchPreset((p) => ({ ...p, members: p.members.filter((_, j) => j !== i) }))}>外す</button>
                </div>
                {editing === i && (
                  <ServantFields
                    entry={entry}
                    servant={b}
                    defaultNpSeconds={state.settings.defaultNpSeconds}
                    onPatch={(patch) =>
                      patchPreset((p) => ({
                        ...p,
                        members: p.members.map((x, j) => (j === i ? { ...x, override: { ...x.override, ...(patch as ServantOverride) } } : x)),
                      }))
                    }
                    onDelete={() => patchPreset((p) => ({ ...p, members: p.members.filter((_, j) => j !== i) }))}
                    showVariants
                    ceRow={
                      <SupportCePicker
                        ceId={entry.ceId}
                        favorites={state.favorites?.ces ?? []}
                        onChange={(ceId) => setOv(i, { ceId, ...(ceId !== undefined ? { cePresetId: undefined } : {}) })}
                        presets={state.cePresets ?? []}
                        presetId={entry.cePresetId}
                        onPreset={(cePresetId) => setOv(i, { cePresetId })}
                      />
                    }
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
      {picking && (
        <ServantPicker
          onPick={(b) => {
            patchPreset((p) => (p.members.some((m) => m.svtId === b.id) ? p : { ...p, members: [...p.members, { svtId: b.id }] }))
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
