// 宝具威力ランキング：味方のスキルを使ってから、対象の騎が自分のスキルを使って宝具を撃ったときのダメージを、クエスト計算と同じシミュレータで出す。
import type { CardType, CeSpec, McSpec, QuestSpec, Relations, SimOptions, SkillSpec, UnitSpec } from '../engine/types'
import { runQuestCalc, type QcMember, type QcSkill, type QcTurn } from './questCalc'

/** ランキングする騎の uid */
export const ATTACKER = 'atk'
/** 撃破でターゲットが移ったり、倒れて次の敵が出たりしないように、敵の HP は実際より大きくする */
const ENDLESS_HP = 1e12
/** 味方の前衛（対象の騎のほか） */
export const HELPER_FRONT = 2

/** スキルの使い方（指定が無ければ使う） */
export interface SkillSel {
  /** 使わないスキル枠 */
  off?: number[]
  /** 単体対象のスキルの対象（uid。無ければランキングする騎） */
  target?: Record<number, string>
  /** 選択式のスキルの選択肢 */
  pick?: Record<number, number>
}

export interface RankHelper {
  member: QcMember
  sel: SkillSel
}

export interface RankInput {
  helpers: RankHelper[]
  mc: McSpec | null
  mcSel: SkillSel
  /** 全ウェーブのクエストと、計算するウェーブ・狙う敵 */
  quest: QuestSpec
  wave: number
  target: number
  rel: Relations
  opts: SimOptions
}

export interface RankResult {
  /** 敵ごとのダメージ（wave の敵の番号） */
  hits: { index: number; damage: number }[]
  /** 狙った敵へのダメージ（当たらなければ 0） */
  main: number
  total: number
  /** スキルを使ったあとの宝具 */
  np: UnitSpec['np']
  card: CardType
}

/** 使うスキルの枠（取り消した枠と、オーダーチェンジは除く） */
const usable = (skills: SkillSpec[], sel: SkillSel) =>
  skills.map((s, slot) => ({ s, slot })).filter(({ s, slot }) => s && s.relevant && !s.orderChange && !sel.off?.includes(slot))

function skillUses(actor: string | 'mc', skills: SkillSpec[], sel: SkillSel, allies: Set<string>): QcSkill[] {
  return usable(skills, sel).map(({ s, slot }) => ({
    actor,
    slot,
    enemy: 0,
    // 対象にできるのは前衛だけ（外した騎・控えを指していたら、ランキングする騎にする）
    ...(s.needsTarget ? { target: allies.has(sel.target?.[slot] ?? '') ? sel.target![slot] : ATTACKER } : {}),
    ...(s.choices ? { pick: sel.pick?.[slot] ?? s.defaultPick ?? 0 } : {}),
  }))
}

/** 対象の騎 1 騎の宝具ダメージ。宝具で攻撃しないなら null */
export function rankNp(input: RankInput, spec: UnitSpec, ce: CeSpec | null, self: SkillSel): RankResult | null {
  const enemies = input.quest.waves[input.wave].map((e) => ({ ...e, hp: ENDLESS_HP }))
  const members: QcMember[] = [
    { uid: ATTACKER, spec, ce, front: true },
    ...input.helpers.map((h, i) => ({ ...h.member, front: i < HELPER_FRONT })),
  ]
  const allies = new Set([ATTACKER, ...input.helpers.slice(0, HELPER_FRONT).map((h) => h.member.uid)])
  const skills = [
    ...input.helpers.flatMap((h) => skillUses(h.member.uid, h.member.spec.skills, h.sel, allies)),
    ...(input.mc ? skillUses('mc', input.mc.skills, input.mcSel, allies) : []),
    ...skillUses(ATTACKER, spec.skills, self, allies),
  ]
  const turn: QcTurn = { wave: 0, skills, cards: [{ actor: ATTACKER, card: 'np' }], target: input.target }
  const [r] = runQuestCalc(members, input.mc, { ...input.quest, waves: [enemies] }, input.rel, input.opts, [turn], true)
  const hits = r.attacks.find((a) => a.card === 'np')?.targets.map((t) => ({ index: t.index, damage: t.damage })) ?? []
  if (!hits.length) return null
  const np = (r.specs[ATTACKER] ?? spec).np
  return {
    hits,
    main: hits.find((h) => h.index === input.target)?.damage ?? 0,
    total: hits.reduce((s, h) => s + h.damage, 0),
    np,
    card: np.card,
  }
}
