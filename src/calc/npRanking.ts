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
  /** 宝具を撃つか（既定は撃つ） */
  np?: boolean
  /** 切るコマンドカードの枚数（同じ騎が 3 枚〔宝具を含む〕になると Extra Attack も出る） */
  cards?: number
  /** コマンドカードを確定クリティカルにする */
  crit?: boolean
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
  /** 出した順の、狙った敵へのダメージ（Extra Attack は末尾） */
  parts: { card: CardType | 'np' | 'extra'; damage: number }[]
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

/** 手持ちのカードから n 枚を選んで並べる出し方。withNp なら宝具をどこかに入れる */
function cardOrders(deck: CardType[], n: number, withNp: boolean): (CardType | 'np')[][] {
  let picks: { cards: CardType[]; rest: CardType[] }[] = [{ cards: [], rest: deck }]
  for (let i = 0; i < n; i++)
    picks = picks.flatMap((p) => [...new Set(p.rest)].map((c) => {
      const rest = [...p.rest]
      rest.splice(rest.indexOf(c), 1)
      return { cards: [...p.cards, c], rest }
    }))
  if (!withNp) return picks.map((p) => p.cards)
  return picks.flatMap((p) => Array.from({ length: p.cards.length + 1 }, (_, at) => [...p.cards.slice(0, at), 'np' as const, ...p.cards.slice(at)]))
}

/**
 * 対象の騎 1 騎のダメージ（カードを切るときは、いちばんダメージが出る出し方）。
 * 宝具を撃つ指定で宝具が攻撃しないなら null
 */
export function rankNp(input: RankInput, spec: UnitSpec, ce: CeSpec | null, self: SkillSel): RankResult | null {
  const withNp = input.np ?? true
  const count = input.cards ?? 0
  if (!withNp && !count) return null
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
    const cards = order.map((card) => ({ actor: ATTACKER, card, crit: card !== 'np' && !!input.crit }))
    const turn: QcTurn = { wave: 0, skills, cards, target: input.target }
    return runQuestCalc(members, input.mc, quest, input.rel, input.opts, [turn], true)[0]
  }
  const result = (r: ReturnType<typeof run>): RankResult | null => {
    // 宝具で攻撃しない騎は、宝具のランキングに入れない
    if (withNp && !r.attacks.some((a) => a.card === 'np' && a.targets.length)) return null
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
      parts: r.attacks.map((a) => ({ card: a.card, damage: a.targets.find((t) => t.index === input.target)?.damage ?? 0 })),
    }
  }
  // 手持ちのカードは、スキルを使ったあとの形で見る
  const first = run(withNp ? ['np'] : [])
  const alone = withNp ? result(first) : null
  if (!count) return alone
  if (withNp && !alone) return null
  const by = input.by ?? 'main'
  let best: RankResult | null = null
  for (const order of cardOrders((first.specs[ATTACKER] ?? spec).cards, count, withNp)) {
    const r = result(run(order))
    if (r && (!best || r[by] > best[by] || (r[by] === best[by] && r.total > best.total))) best = r
  }
  return best ?? alone
}
