// 所持礼装の一覧の操作。礼装は 1 枚ずつ（凸数・レベルごと）に持ち、凸数もレベルも同じものだけ枚数でまとめる。
import type { EquipSummary } from './data/atlas'
import { ceLevelCaps, ceLimitForLevel, defaultCeLevel, defaultCeState } from './engine/parse'
import type { AddDefaults, CeEntry } from './store'
import { newCeUid } from './store'

/** 実際のレベル（未設定なら既定のレベル） */
export function ceLevel(c: Pick<CeEntry, 'mlb' | 'level'>, e: EquipSummary | undefined): number {
  return c.level ?? (e ? defaultCeLevel(e, c.mlb) : 1)
}

/** まとめてよいかの判定に使う値（礼装・凸数・レベル） */
export function ceGroupKey(c: Pick<CeEntry, 'equipId' | 'mlb' | 'limit' | 'level'>, e: EquipSummary | undefined): string {
  return `${c.equipId}:${c.limit}:${ceLevel(c, e)}`
}

/** 凸数・レベルが同じものを 1 件にまとめる（先にある方に枚数を足す） */
export function normalizeCes(list: CeEntry[], equips: Map<number, EquipSummary>): CeEntry[] {
  const out: CeEntry[] = []
  const at = new Map<string, number>()
  for (const c of list) {
    const k = ceGroupKey(c, equips.get(c.equipId))
    const i = at.get(k)
    if (i === undefined) {
      at.set(k, out.length)
      out.push(c)
    } else out[i] = { ...out[i], count: out[i].count + c.count }
  }
  return out
}

export function newCeEntry(equipId: number, limit: number, level: number, count = 1): CeEntry {
  return { uid: newCeUid(equipId), equipId, mlb: limit === 4, limit, level, count }
}

/** 既定の凸数・レベルで新しく登録する */
export function newDefaultCe(e: EquipSummary, defaults?: AddDefaults): CeEntry {
  const d = defaultCeState(e, defaults)
  return newCeEntry(e.id, d.limit, d.level)
}

/** 凸数を変える。レベルがその凸数の上限を超えていれば上限まで下げる */
export function withLimit(c: CeEntry, e: EquipSummary | undefined, limit: number): CeEntry {
  const cap = e ? ceLevelCaps(e)?.[limit] : undefined
  const level = ceLevel(c, e)
  return { ...c, limit, mlb: limit === 4, level: cap !== undefined ? Math.min(level, cap) : level }
}

/** レベルを変える。いまの凸数の上限を超えるなら、必要な凸数まで上げる */
export function withLevel(c: CeEntry, e: EquipSummary | undefined, level: number): CeEntry {
  const need = e ? ceLimitForLevel(e, level) : 0
  const limit = Math.max(c.limit, need)
  return { ...c, level, limit, mlb: limit === 4 }
}
