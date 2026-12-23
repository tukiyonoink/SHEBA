// サーヴァントのプリセット：所持サーヴァントを大元に、探索に使う騎を選ぶ（所持外・育成の上書きも可）。
import type { BasicServant } from './data/atlasTypes'
import type { AppState, PresetMember, ServantEntry, SvtPreset } from './store'
import { newServantEntry } from './store'
import { defaultNpLevel } from './seed'

export const newPresetId = () => `p-${Math.random().toString(36).slice(2, 8)}`

export const activePreset = (s: AppState): SvtPreset | undefined => (s.activeSvtPreset ? s.svtPresets?.find((p) => p.id === s.activeSvtPreset) : undefined)

/** プリセットの騎 1 体を、探索に使う登録（所持の値 + 上書き。所持外は既定値 + 上書き）にする */
export function memberEntry(s: AppState, m: PresetMember, basic?: BasicServant): { entry: ServantEntry; owned: boolean; overridden: boolean } {
  const own = s.owned.find((e) => e.svtId === m.svtId)
  const base = own ?? { ...newServantEntry(m.svtId, false, defaultNpLevel(basic, s.addDefaults), basic?.rarity), uid: `pre-${m.svtId}` }
  const ov = m.override ?? {}
  return { entry: { ...base, ...ov }, owned: !!own, overridden: Object.keys(ov).length > 0 }
}

/** 探索に使う（自分の）サーヴァント。プリセットを使っていなければ所持サーヴァント全部 */
export function searchOwned(s: AppState, basics: Map<number, BasicServant>): ServantEntry[] {
  const p = activePreset(s)
  if (!p) return s.owned
  return p.members.map((m) => memberEntry(s, m, basics.get(m.svtId)).entry)
}

/** プリセットについての警告（所持外・上書きがあると、そのまま実行できない結果になる） */
export function presetWarnings(s: AppState, p: SvtPreset | undefined, basics: Map<number, BasicServant>): string[] {
  if (!p) return []
  const out: string[] = []
  const unowned = p.members.filter((m) => !s.owned.some((e) => e.svtId === m.svtId)).map((m) => basics.get(m.svtId)?.name ?? String(m.svtId))
  if (unowned.length) out.push(`所持していないサーヴァントを含みます（${unowned.join('・')}）。結果はそのままでは実行できません。`)
  const over = p.members.filter((m) => m.override && Object.keys(m.override).length).map((m) => basics.get(m.svtId)?.name ?? String(m.svtId))
  if (over.length) out.push(`育成状況を一時的に上書きしています（${over.join('・')}）。`)
  return out
}
