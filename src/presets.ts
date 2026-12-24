// 編成：探索に使う騎のまとまり（何騎でも。所持外・育成の上書きも可）と、クエスト計算に並べる 6 つの枠。
import type { BasicServant } from './data/atlasTypes'
import type { AppState, PresetMember, ServantEntry, SvtPreset } from './store'
import { newServantEntry } from './store'
import { defaultNpLevel } from './seed'
import { diffFromOwned } from './ownedDiff'

export const newPresetId = () => `p-${Math.random().toString(36).slice(2, 8)}`

/** 枠の数（0〜2 = 前衛、3〜5 = 控え） */
export const PARTY_SLOTS = 6

export const activePreset = (s: AppState): SvtPreset | undefined => (s.activeSvtPreset ? s.svtPresets?.find((p) => p.id === s.activeSvtPreset) : undefined)

/** 枠に入っている騎（枠の数にそろえる。空きは null） */
export const slotsOf = (p: SvtPreset): (number | null)[] => Array.from({ length: PARTY_SLOTS }, (_, i) => p.slots?.[i] ?? null)

/** 騎を枠に入れる（null で空ける）。同じ騎は 1 枠だけ。枠から枠へ動かすと中身が入れ替わる */
export function setSlot(p: SvtPreset, slot: number, svtId: number | null): SvtPreset {
  const slots = slotsOf(p)
  const from = svtId === null ? -1 : slots.indexOf(svtId)
  if (from >= 0) slots[from] = slots[slot]
  slots[slot] = svtId
  return { ...p, slots }
}

/** メンバーを外す（枠からも外れる） */
export function removeMember(p: SvtPreset, svtId: number): SvtPreset {
  return { ...p, members: p.members.filter((m) => m.svtId !== svtId), slots: slotsOf(p).map((id) => (id === svtId ? null : id)) }
}

/** 編成の騎 1 体を、探索に使う登録（所持の値 + 上書き。所持外は既定値 + 上書き）にする */
export function memberEntry(s: AppState, m: PresetMember, basic?: BasicServant): { entry: ServantEntry; owned: boolean; overridden: boolean } {
  const own = s.owned.find((e) => e.svtId === m.svtId)
  const base = own ?? { ...newServantEntry(m.svtId, false, defaultNpLevel(basic, s.addDefaults), basic?.rarity), uid: `pre-${m.svtId}` }
  const ov = m.override ?? {}
  const entry = { ...base, ...ov }
  // 所持している騎は、値が実際に違うときだけ「違う」とする
  const overridden = own ? !!diffFromOwned(s.owned, entry) : Object.keys(ov).length > 0
  return { entry, owned: !!own, overridden }
}

/** クエスト計算の枠に並べる騎（枠に入れた順ではなく、枠の番号つき） */
export function slotEntries(s: AppState, p: SvtPreset, basics: Map<number, BasicServant>): { slot: number; entry: ServantEntry }[] {
  return slotsOf(p).flatMap((id, slot) => {
    const m = p.members.find((x) => x.svtId === id)
    return m ? [{ slot, entry: memberEntry(s, m, basics.get(m.svtId)).entry }] : []
  })
}

/** 探索に使う（自分の）サーヴァント。編成を使っていなければ所持サーヴァント全部 */
export function searchOwned(s: AppState, basics: Map<number, BasicServant>): ServantEntry[] {
  const p = activePreset(s)
  if (!p) return s.owned
  return p.members.map((m) => memberEntry(s, m, basics.get(m.svtId)).entry)
}

/** 編成についての警告（所持外・上書きがあると、そのまま実行できない結果になる） */
export function presetWarnings(s: AppState, p: SvtPreset | undefined, basics: Map<number, BasicServant>): string[] {
  if (!p) return []
  const out: string[] = []
  const unowned = p.members.filter((m) => !s.owned.some((e) => e.svtId === m.svtId)).map((m) => basics.get(m.svtId)?.name ?? String(m.svtId))
  if (unowned.length) out.push(`所持していないサーヴァントを含みます（${unowned.join('・')}）。結果はそのままでは実行できません。`)
  const over = p.members.filter((m) => s.owned.some((e) => e.svtId === m.svtId) && memberEntry(s, m, basics.get(m.svtId)).overridden).map((m) => basics.get(m.svtId)?.name ?? String(m.svtId))
  if (over.length) out.push(`所持サーヴァントの登録と一部違う値を使っています（${over.join('・')}）。`)
  return out
}
