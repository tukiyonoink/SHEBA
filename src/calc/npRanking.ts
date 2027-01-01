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
  /** 選択式のスキルの選択肢 */
  pick?: Record<number, number>
}

export interface RankHelper {
  member: QcMember
  sel: SkillSel
}

/** 宝具のほかに切るカードの枚数（2 枚なら同じ騎の 3 枚になるので Extra Attack も出る） */
export type ExtraCards = 0 | 1 | 2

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
  cards?: ExtraCards
  /** 切るカードを選ぶ基準（既定は狙った敵へのダメージ） */
  by?: 'main' | 'total'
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
  /** 出した順（Extra Attack は含まない） */
  order: (CardType | 'np')[]
  extra: boolean
}

/** 使うスキルの枠（取り消した枠と、オーダーチェンジは除く） */
const usable = (skills: SkillSpec[], sel: SkillSel) =>
  skills.map((s, slot) => ({ s, slot })).filter(({ s, slot }) => s && s.relevant && !s.orderChange && !sel.off?.includes(slot))

// 単体対象のスキルは、すべてランキングする騎に使う
function skillUses(actor: string | 'mc', skills: SkillSpec[], sel: SkillSel): QcSkill[] {
  return usable(skills, sel).map(({ s, slot }) => ({
    actor,
    slot,
    enemy: 0,
    ...(s.needsTarget ? { target: ATTACKER } : {}),
    ...(s.choices ? { pick: sel.pick?.[slot] ?? s.defaultPick ?? 0 } : {}),
  }))
}

/** 宝具と、手持ちのカードから選んだ n 枚の、すべての出し方 */
function cardOrders(deck: CardType[], n: ExtraCards): (CardType | 'np')[][] {
  let picks: { cards: CardType[]; rest: CardType[] }[] = [{ cards: [], rest: deck }]
  for (let i = 0; i < n; i++)
    picks = picks.flatMap((p) => [...new Set(p.rest)].map((c) => {
      const rest = [...p.rest]
      rest.splice(rest.indexOf(c), 1)
      return { cards: [...p.cards, c], rest }
    }))
  return picks.flatMap((p) => Array.from({ length: p.cards.length + 1 }, (_, at) => [...p.cards.slice(0, at), 'np' as const, ...p.cards.slice(at)]))
}

/** 対象の騎 1 騎の宝具ダメージ（カードを切るときは、いちばんダメージが出る出し方）。宝具で攻撃しないなら null */
export function rankNp(input: RankInput, spec: UnitSpec, ce: CeSpec | null, self: SkillSel): RankResult | null {
  const enemies = input.quest.waves[input.wave].map((e) => ({ ...e, hp: ENDLESS_HP }))
  const members: QcMember[] = [
    { uid: ATTACKER, spec, ce, front: true },
    ...input.helpers.map((h, i) => ({ ...h.member, front: i < HELPER_FRONT })),
  ]
  const skills = [
    ...input.helpers.flatMap((h) => skillUses(h.member.uid, h.member.spec.skills, h.sel)),
    ...(input.mc ? skillUses('mc', input.mc.skills, input.mcSel) : []),
    ...skillUses(ATTACKER, spec.skills, self),
  ]
  const quest = { ...input.quest, waves: [enemies] }
  const run = (order: (CardType | 'np')[]) => {
    const turn: QcTurn = { wave: 0, skills, cards: order.map((card) => ({ actor: ATTACKER, card, crit: false })), target: input.target }
    return runQuestCalc(members, input.mc, quest, input.rel, input.opts, [turn], true)[0]
  }
  const result = (order: (CardType | 'np')[], r: ReturnType<typeof run>): RankResult | null => {
    // 宝具で攻撃しない騎は、ランキングに入れない
    if (!r.attacks.some((a) => a.card === 'np' && a.targets.length)) return null
    const sum = new Map<number, number>()
    for (const a of r.attacks) for (const t of a.targets) sum.set(t.index, (sum.get(t.index) ?? 0) + t.damage)
    const hits = [...sum].sort((a, b) => a[0] - b[0]).map(([index, damage]) => ({ index, damage }))
    const np = (r.specs[ATTACKER] ?? spec).np
    return {
      hits,
      main: sum.get(input.target) ?? 0,
      total: hits.reduce((s, h) => s + h.damage, 0),
      np,
      card: np.card,
      order,
      extra: r.attacks.some((a) => a.card === 'extra'),
    }
  }
  const first = run(['np'])
  const alone = result(['np'], first)
  if (!alone || !input.cards) return alone
  const by = input.by ?? 'main'
  let best: RankResult | null = null
  for (const order of cardOrders((first.specs[ATTACKER] ?? spec).cards, input.cards)) {
    const r = result(order, run(order))
    if (r && (!best || r[by] > best[by] || (r[by] === best[by] && r.total > best.total))) best = r
  }
  return best ?? alone
}
