// 所持サーヴァントの登録と違う値で編成しているときの通知（戻す・登録を更新・このまま保存）。
import type { BasicServant } from '../../data/atlasTypes'
import { changedValues, diffFromOwned, resetToOwned, updateOwned } from '../../state/ownedDiff'
import type { AppState, ServantEntry } from '../../state/store'
import { OwnedDiffNotice } from '../servants/OwnedDiffNotice'
import type { SavedMember } from './saved'

/** 所持の登録との違い（サポートは対象外） */
export const diffOfMember = (state: AppState, m: SavedMember, support: boolean) => (support ? null : diffFromOwned(state.owned, m.entry))

export function MemberDiffNotice({
  member: m,
  state,
  update,
  basics,
  onPatch,
}: {
  member: SavedMember
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  basics?: Map<number, BasicServant>
  onPatch: (fn: (m: SavedMember) => SavedMember) => void
}) {
  // サポートの騎には出さない（呼ぶ側で分ける）
  const diff = diffFromOwned(state.owned, m.entry)
  if (!diff) return null
  const name = basics?.get(m.entry.svtId)?.name ?? String(m.entry.svtId)
  const kept = m.kept === diff.sig
  /** 読み込み元の編成に、この値（null なら所持の値）を覚えさせる */
  const saveToParty = (override: Partial<ServantEntry> | null) =>
    update((s) => ({
      ...s,
      svtPresets: s.svtPresets?.map((p) =>
        p.id === m.fromParty
          ? { ...p, members: p.members.map((x) => (x.svtId !== m.entry.svtId ? x : override ? { ...x, override: { ...x.override, ...override } } : { svtId: x.svtId })) }
          : p,
      ),
    }))
  return (
    <OwnedDiffNotice
      name={name}
      diff={diff}
      onReset={() => onPatch((x) => ({ ...x, entry: resetToOwned(x.entry, diff), kept: undefined }))}
      onUpdate={() => {
        update((s) => updateOwned(s, m.entry, diff, basics))
        if (m.fromParty) saveToParty(null)
      }}
      onKeep={
        kept
          ? undefined
          : () => {
              if (m.fromParty) saveToParty(changedValues(m.entry, diff))
              onPatch((x) => ({ ...x, kept: diff.sig }))
            }
      }
    />
  )
}
