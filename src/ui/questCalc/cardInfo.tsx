// 札ごとの情報：コマンドコード・カード強化の設定と、説明チップの文。
import type { QcCard, QcTurnResult } from '../../calc/questCalc'
import type { CommandCodeSummary } from '../../data/slim'
import type { CardType, UnitSpec } from '../../engine/types'
import { BOOSTS, type SavedMember } from './saved'

/** 説明チップの行をまとめる（無ければ出さない） */
export const tip = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('\n') || undefined

export type CardInfo = ReturnType<typeof cardInfo>

export function cardInfo({
  saved,
  codes,
  specOf,
  result: r,
  hitTip,
}: {
  saved: SavedMember[]
  codes: CommandCodeSummary[]
  specOf: (uid: string) => UnitSpec | undefined
  result: QcTurnResult
  hitTip: boolean
}) {
  const settingOf = (uid: string, card: CardType, k: number) => saved.find((m) => m.entry.uid === uid)?.cardSettings?.[`${card}${k}`]
  const hasSetting = (uid: string, card: CardType, k: number) => !!settingOf(uid, card, k)
  const codeOf = (uid: string, card: CardType, k: number) => {
    const st = settingOf(uid, card, k)
    return st?.code ? codes.find((c) => c.id === st.code) : undefined
  }
  const codeName = (uid: string, card: CardType, k: number) => codeOf(uid, card, k)?.name
  /** 刻んだコマンドコード：画像があれば画像、無ければ名前 */
  const codeMark = (uid: string, card: CardType, k: number, size: number) => {
    const code = codeOf(uid, card, k)
    if (!code) return null
    return code.face ? <img className="qc-code" src={code.face} alt={code.name} width={size} height={size} /> : <small className="muted">{code.name}</small>
  }
  const settingTip = (uid: string, card: CardType, k: number) => {
    const st = settingOf(uid, card, k)
    if (!st) return undefined
    const parts = [codeName(uid, card, k), ...BOOSTS.filter(([f]) => st[f]).map(([f, l]) => `${l}+${st[f]}`)].filter(Boolean)
    return parts.join('／')
  }
  /** その札のヒット数（説明チップの 1 行） */
  const hitText = (uid: string, card: QcCard['card'] | 'extra') => {
    const u = specOf(uid)
    if (!hitTip || !u) return undefined
    const hits = card === 'np' ? (u.np.damaging ? u.np.hits : undefined) : card === 'extra' ? (u.exHits ?? [100]) : u.cardHits[r.cardAs[uid] ?? card]
    return hits && `${hits.length}ヒット`
  }
  return { settingOf, hasSetting, codeOf, codeMark, settingTip, hitText }
}
