// 所持礼装の一覧の操作。礼装は 1 枚ずつ（凸・レベルごと）に持ち、凸もレベルも同じものだけ枚数でまとめる。
import type { EquipSummary } from './data/atlas'
import { defaultCeLevel } from './engine/parse'
import type { CeEntry } from './store'
import { newCeUid } from './store'

/** 実際のレベル（未設定なら既定のレベル） */
export function ceLevel(c: Pick<CeEntry, 'mlb' | 'level'>, e: EquipSummary | undefined): number {
  return c.level ?? (e ? defaultCeLevel(e, c.mlb) : 1)
}

/** まとめてよいかの判定に使う値（礼装・凸・レベル） */
export function ceGroupKey(c: Pick<CeEntry, 'equipId' | 'mlb' | 'level'>, e: EquipSummary | undefined): string {
  return `${c.equipId}:${c.mlb ? 1 : 0}:${ceLevel(c, e)}`
}

/** 既定のレベルと同じなら level を持たせない（既定の扱いが変わっても追従するように） */
function tidy(c: CeEntry, e: EquipSummary | undefined): CeEntry {
  if (c.level === undefined || !e || c.level !== defaultCeLevel(e, c.mlb)) return c
  const { level: _, ...rest } = c
  return rest
}

/** 凸・レベルが同じものを 1 件にまとめる（先にある方に枚数を足す） */
export function normalizeCes(list: CeEntry[], equips: Map<number, EquipSummary>): CeEntry[] {
  const out: CeEntry[] = []
  const at = new Map<string, number>()
  for (const raw of list) {
    const e = equips.get(raw.equipId)
    const c = tidy(raw, e)
    const k = ceGroupKey(c, e)
    const i = at.get(k)
    if (i === undefined) {
      at.set(k, out.length)
      out.push(c)
    } else out[i] = { ...out[i], count: out[i].count + c.count }
  }
  return out
}

export function newCeEntry(equipId: number, mlb: boolean, level?: number, count = 1): CeEntry {
  return { uid: newCeUid(equipId), equipId, mlb, count, ...(level !== undefined ? { level } : {}) }
}
