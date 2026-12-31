import { Battle } from './battle'
import { GAUGE_FULL, type FailKind, type Plan, type SimResult, type SkillUse, type TurnRecord } from './battleTypes'
import { type QuestSpec, type Relations, type SimOptions, isCarry, inGroup, groupEnd } from './types'

/**
 * そのターンのスキル使用順。基本はプランの並び順だが、オーダーチェンジがあるターンは
 * 「入れ替わって下がる騎の自身のスキル → オーダーチェンジ → その他」の順にする
 * （下がる前にバフを配り、出てきた騎のスキルは入れ替えの後に使う）。
 */

export function orderedUses(uses: SkillUse[], turn: number): SkillUse[] {
  const list = uses.filter((u) => u.turn === turn)
  const oc = list.find((u) => u.swapIn !== undefined)
  if (!oc) return list
  const before = list.filter((u) => u !== oc && u.actor === oc.target)
  const after = list.filter((u) => u !== oc && u.actor !== oc.target)
  return [...before, oc, ...after]
}
export function simulate(plan: Plan, quest: QuestSpec, rel: Relations, opts: SimOptions): SimResult {
  const battle = new Battle(plan, quest, rel, opts)
  const turns: TurnRecord[] = []
  const waves = quest.waves.length
  // 続きのターン（carry）は同じ wave の続きなので、wave の数としては数えない
  const realLeft = (w: number) => {
    let n = 0
    for (let i = w; i < waves; i++) if (!isCarry(quest, i)) n++
    return Math.max(n, 0)
  }
  const realWaves = Math.max(realLeft(0), 1)
  let npCount = 0
  let punchCount = 0
  // 最初の失敗（探索が「どこを直すか」に使う）と、失敗しても最後まで進めたときの不足量の合計（探索の進み具合に使う）
  let fail: Pick<SimResult, 'failTurn' | 'failKind' | 'failActor' | 'gaugeShort'> | null = null
  let shortfall = 0
  const hard = (turn: number, kind: FailKind, actor?: number): SimResult => ({
    ok: false,
    turns,
    failTurn: turn,
    failKind: kind,
    ...(actor !== undefined ? { failActor: actor } : {}),
    progress: Math.max(0, 1 - (shortfall + realLeft(turn - 1)) / realWaves),
    npCount,
    punchCount,
    leaves: battle.leaves,
  })
  let groupHp = 0
  for (let w = 0; w < waves; w++) {
    const turn = w + 1
    const carry = isCarry(quest, w)
    // 続きのターンで敵がもういなければ、前のターンで倒しきっている
    if (carry && battle.aliveEnemies().length === 0 && battle.reserve.length === 0) break
    battle.ctx.turn = turn
    if (!carry) {
      battle.loadWave(w)
      groupHp = [...battle.enemies, ...battle.reserve].reduce((s, e) => s + e.hp, 0)
    }
    const multi = inGroup(quest, w)
    const closing = groupEnd(quest, w) === w
    const rec: TurnRecord = { turn, frontStart: [...battle.front], frontAfter: [], skills: [], gaugesBefore: [], nps: [], punches: [] }
    turns.push(rec)
    for (const use of orderedUses(plan.skillUses, turn)) {
      // 必要な NP が足りないスキルは押せないので、使わなかったことにする（CT も始まらない）
      if (battle.blockedByGauge(use)) continue
      if (!battle.useSkill(use)) return hard(turn, 'cooldown')
      rec.skills.push(use)
    }
    rec.frontAfter = [...battle.front]
    rec.gaugesBefore = battle.units.map((u) => u.gauge)
    let order = plan.npOrder[w] ?? []
    if (multi) {
      // 複数ターンで戦うときは、ゲージが溜まっている担当だけが撃つ（撃てないターンは撃たない）
      order = order.filter((a) => battle.front.includes(a) && battle.units[a].stunUntil < turn && battle.units[a].gauge >= GAUGE_FULL)
    } else {
      // ゲージ確認は宝具を撃つ前にまとめて行う（宝具選択時点のゲージで判定される）。
      // 足りなくても最後まで進めて、不足量を数える
      for (const a of order) {
        if (!battle.front.includes(a) || battle.units[a].stunUntil >= turn) return hard(turn, 'invalid', a)
        const g = battle.units[a].gauge
        if (g < GAUGE_FULL) {
          shortfall += (GAUGE_FULL - g) / GAUGE_FULL
          fail ??= { failTurn: turn, failKind: 'gauge', failActor: a, gaugeShort: GAUGE_FULL - g }
        }
      }
    }
    let fired = 0
    // 宝具を撃たない wave：通常カード 3 枚 → Extra Attack で倒す
    const cardActor = !multi && order.length === 0 && opts.allowCardWave ? plan.cards?.[w] ?? null : null
    if (cardActor !== null) {
      if (!battle.front.includes(cardActor) || battle.units[cardActor].stunUntil >= turn) return hard(turn, 'invalid', cardActor)
      const cs = battle.fireCardChain(cardActor)
      if (cs) rec.cardTurn = { actor: cardActor, cards: cs }
      fired = 3
    }
    const brave = !!opts.allowBrave && !!plan.brave?.[w] && order.length === 1
    for (const a of order) {
      if (battle.aliveEnemies().length === 0 && battle.reserve.length === 0) break
      // 同じターンの前の宝具で自爆・退避させられた騎は撃てない
      if (!battle.front.includes(a)) {
        if (multi) continue
        return hard(turn, 'invalid', a)
      }
      const r = brave ? battle.fireBrave(a) : battle.fireNp(a, fired)
      if (r) {
        rec.nps.push(r)
        fired++
        npCount++
        if (brave) fired = 3 // 通常カード 2 枚＋宝具で 3 枚すべて使った
      }
    }
    // 続きのターンがある間は、倒しきれなくても次のターンに持ち越す
    if ((battle.aliveEnemies().length > 0 || battle.reserve.length > 0) && closing) {
      const remainHp = [...battle.aliveEnemies(), ...battle.reserve].reduce((s, e) => s + Math.max(e.hp, 0), 0)
      const firstCard = order.length ? battle.npOf(battle.units[order[0]]).card : null
      const p = battle.punch(fired, firstCard)
      if (!p.ok) {
        const left = groupHp ? Math.max(0.001, Math.min(remainHp / groupHp, 1)) : 1
        shortfall += left
        fail ??= { failTurn: turn, failKind: 'damage' }
      } else {
        rec.punches = p.records
        punchCount += p.records.length
      }
    }
    battle.endTurn()
  }
  if (fail) {
    return {
      ok: false,
      turns,
      ...fail,
      progress: Math.max(0, 1 - shortfall / realWaves),
      npCount,
      punchCount,
      leaves: battle.leaves,
    }
  }
  return { ok: true, turns, progress: 1, npCount, punchCount, leaves: battle.leaves }
}
