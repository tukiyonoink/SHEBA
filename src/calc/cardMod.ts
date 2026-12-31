// コマンドコード・カード強化を、戦闘に渡す形にする
import type { CommandCodeSummary } from '../data/slim'
import { playerEffects } from '../engine/parse/effects'
import type { CardMod } from '../engine/types'

/** 札 1 枚への強化：コマンドコードと、手入力のカード強化（％。固定ダメージだけ数値） */
export interface CardSetting {
  code?: number
  /** カード強化（与ダメージ加算。0〜500、既定 0） */
  flat?: number
}
/** 札の設定を、戦闘に渡す形にする */
export function cardModOf(st: CardSetting | undefined, codes: CommandCodeSummary[], key: string): CardMod | undefined {
  if (!st) return undefined
  const code = st.code ? codes.find((c) => c.id === st.code) : undefined
  const buffs: CardMod['buffs'] = (code?.buffs ?? []).map((b) => ({ ...b }))
  const add = (buffType: string, value: number | undefined, mul = 10) => value && buffs.push({ buffType, value: value * mul, op: [], self: [] })
  add('addDamage', Math.min(500, st.flat ?? 0), 1)
  const effects = (phase: 'before' | 'after') =>
    (code?.onAttack ?? [])
      .filter((x) => x.phase === phase)
      .flatMap((x) =>
        // ランダムに発動する効果は、サーヴァントと同じく発動しないものとする
        playerEffects(x.functions.filter((f) => !isRandom(f.svals?.[0])), (f) => f.svals?.[0]),
      )
  const onAttack = code?.onAttack ? { before: effects('before'), after: effects('after') } : undefined
  const cooldown = Number(/再使用に(\d+)ターン/.exec(code?.detail ?? '')?.[1] ?? 0)
  return buffs.length || code?.pierce || onAttack ? { buffs, coded: code?.buffs, pierce: code?.pierce, onAttack, icon: code?.face, cooldown, key } : undefined
}

function isRandom(sval: object | undefined): boolean {
  const v = (sval ?? {}) as { ActSet?: number; ActSetWeight?: number; Rate?: number }
  return v.ActSet !== undefined || v.ActSetWeight !== undefined || (v.Rate !== undefined && v.Rate > 0 && v.Rate < 1000)
}

