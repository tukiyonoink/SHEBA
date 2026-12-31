import { Battle } from '../engine/battle'
import { type Plan, FRONT_SIZE, GAUGE_FULL } from '../engine/battleTypes'
import { calcNpGain, NP_GAIN_DEFAULTS } from '../engine/formula'
import { groupSize, inGroup, isCarry, type BuffEffect, type CeSpec, type Effect, type UnitSpec } from '../engine/types'
import { castsWithin, minCooldown } from './plan'
import type { NpAssign } from './assign'
import type { SearchInput } from './types'

export const EPS = 1e-9
export function isDamageBuff(e: Effect): boolean {
  return (
    e.kind === 'buff' &&
    [
      'upAtk',
      'upCommandall',
      'upCommandatk',
      'upNpdamage',
      'boostNpdamage',
      'upDamage',
      'upDamageIndividuality',
      'upDamageIndividualityActiveonly',
      'addDamage',
      'upCriticaldamage',
      'downDefence',
      'downDefencecommandall',
      'upChagetd',
    ].includes(e.buffType)
  )
}
export function isGaugeEffect(e: Effect): boolean {
  return e.kind === 'gainNp' || e.kind === 'mulNp' || (e.kind === 'buff' && e.buffType === 'upDropnp')
}
/** 宝具で攻撃できる（宝具で変身した後の宝具が攻撃のもの＝蒼崎青子も含む） */
export const canDamage = (u: UnitSpec) => u.np.damaging || !!u.transform?.np.damaging
/** 変身しないと宝具で攻撃できない騎は、上限の見積もりでは変身した状態で撃つ */
export function transformFirst(b: Battle, party: UnitSpec[], actor: number) {
  const u = party[actor]
  if (!u.np.damaging && u.transform?.np.damaging) b.applyEffect({ kind: 'transform', target: 'self', to: u.transform.svtId }, actor, actor, false)
}
/** 「全スキル・全マスター礼装スキル・最強礼装」で、その wave を倒しきれるかの上限チェック */
/** 上限チェック：敵を倒せるなら 1 以上（余裕の大きさ＝与ダメージ/HP の最小値）、倒せなければ 1 未満 */
export function upperBoundRatio(
  party: UnitSpec[],
  npActor: number,
  wave: number,
  input: SearchInput,
  virtualCe: CeSpec,
  checkGauge: boolean): number {
  const plan: Plan = {
    units: party,
    ces: party.map((_, i) => (i === npActor ? virtualCe : null)),
    mc: null,
    npOrder: [],
    skillUses: [],
  }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  b.setMaxBp()
  transformFirst(b, party, npActor)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, npActor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, npActor, npActor, false)
  // 他の騎が先に撃った宝具が味方に付ける強化（ロウヒ宝具の宝具威力アップなど）。先の wave（または同じ wave の先の宝具）で撃てる前提で、最大 OC の値を足す（上限なので多めに）
  if (wave > 0 || input.settings.maxNpPerWave > 1)
    party.forEach((u, i) => {
      if (i === npActor) return
      const effs = u.np.effectsByOc[u.np.effectsByOc.length - 1] ?? []
      for (const e of effs)
        if (e.kind === 'buff' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.target !== 'self' && isDamageBuff(e)) b.applyEffect(e, i, npActor, false)
    })
  const multi = inGroup(input.quest, wave)
  if (checkGauge && !multi && b.units[npActor].gauge < GAUGE_FULL) return 0
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  const brave = !!input.settings.allowBrave
  const rec = brave ? b.fireBrave(npActor) : b.fireNp(npActor, 0)
  if (multi) {
    // 複数ターンで戦うときは、1 回で倒せなくてよい。区間のターン数 × 1 ターンの宝具回数で届くかを見る
    let dmg = 0
    let hp = 0
    for (const t of rec?.targets ?? []) {
      dmg += t.damage
      hp += t.hp
    }
    const perTurn = Math.min(FRONT_SIZE, Math.max(input.settings.maxNpPerWave, 3))
    return hp > 0 ? (dmg / hp) * groupSize(input.quest, wave) * perTurn : 1
  }
  if (b.aliveEnemies().length === 0 && b.reserve.length === 0) {
    const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 1
    return Math.max(1, Number.isFinite(worst) ? worst : 1)
  }
  if (!brave && input.settings.allowPunch && b.punch(1, party[npActor].np.card).ok) return 1
  return 0.5
}
/** 宝具を撃たずに通常カード 3 枚＋Extra Attack で、その wave を倒せる見込みがあるか（全スキル・最強礼装の上限チェック） */

export function cardUpperBound(party: UnitSpec[], actor: number, wave: number, input: SearchInput, virtualCe: CeSpec): boolean {
  if (actor < 0) return false
  const plan: Plan = { units: party, ces: party.map((_, i) => (i === actor ? virtualCe : null)), mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, actor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, actor, actor, false)
  b.fireCardChain(actor)
  return b.aliveEnemies().length === 0 && b.reserve.length === 0
}
/** upperBoundRatio の連続版：倒せなくても「与ダメージ/HP」の最小値を返す（編成の有望さの見積もり用） */
export function damageRatio(party: UnitSpec[], npActor: number, wave: number, input: SearchInput, virtualCe: CeSpec): number {
  const plan: Plan = { units: party, ces: party.map((_, i) => (i === npActor ? virtualCe : null)), mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  b.setMaxBp()
  transformFirst(b, party, npActor)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, npActor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, npActor, npActor, false)
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  const rec = input.settings.allowBrave ? b.fireBrave(npActor) : b.fireNp(npActor, 0)
  const alive = b.aliveEnemies().length
  const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 1
  const r = Number.isFinite(worst) ? worst : 1
  return alive === 0 ? Math.max(1, r) : Math.min(0.95, r)
}
/** 宝具火力 DB：騎ごとの最大の宝具火力（探索の開始時に 1 回だけ作る） */

export interface NpDb {
  /** 騎 → wave ごとの最大の与ダメージ/HP（全スキル・最強礼装・最良の支援込み）の最小値 */
  margin: Map<UnitSpec, number>
  /** 宝具に特攻（特性・クラス相性以外の倍率）があり、クエストの敵のどれかに当たるか */
  special: Map<UnitSpec, boolean>
  /** どの wave も、宝具で倒せる見込みの騎が編成にいるか */
  covers(party: UnitSpec[], waves: number): boolean
}
export function buildNpDb(input: SearchInput, ok: Map<UnitSpec, boolean[]>, margin: Map<UnitSpec, number>): NpDb {
  const enemies = input.quest.waves.flat()
  const special = new Map<UnitSpec, boolean>()
  for (const u of [...input.owned, ...input.supports]) {
    const effs = u.np.effectsByOc.flat()
    special.set(
      u,
      effs.some((e) => e.kind === 'damage' && e.superTrait !== undefined && enemies.some((en) => en.traits.includes(e.superTrait as number)))
    )
  }
  return {
    margin,
    special,
    covers: (party, waves) => {
      for (let w = 0; w < waves; w++) if (!party.some((u) => ok.get(u)?.[w])) return false
      return true
    },
  }
}
/**
 * 宝具 1 回で、敵 1 体に当たったときの NP 獲得の上限（10000 = 100%）。
 * 全 hit オーバーキル、味方の NP 獲得量アップ・カード性能アップ（スキル・パッシブ・マスター礼装・礼装の最良）を全部乗せ、
 * 敵のカード耐性ダウンも全部乗せ、敵の NP 獲得補正は出現する敵の最大で、計算式（calcNpGain）に通す。
 */
export function npRefundBound(party: UnitSpec[], u: UnitSpec, input: SearchInput, withCe: boolean): number {
  const waves = input.quest.waves.length
  const total = (types: string[], enemySide: boolean) => {
    let sum = 0
    const add = (e: Effect, times: number) => {
      if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) sum += Math.abs(e.value) * times
    }
    for (const s of party) {
      for (const e of s.passives) add(e, 1)
      for (const sk of s.skills) if (sk.relevant) for (const e of sk.effects) add(e, castsWithin(minCooldown(sk), waves))
    }
    let mcBest = 0
    for (const mc of input.mcs) {
      let t = 0
      for (const sk of mc.skills) for (const e of sk.effects) if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) t += Math.abs(e.value) * castsWithin(minCooldown(sk), waves)
      mcBest = Math.max(mcBest, t)
    }
    let ceBest = 0
    if (withCe)
      for (const c of [...input.ces.map((x) => x.spec), ...input.supportCes]) {
        let t = 0
        for (const e of c.effects) if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) t += Math.abs(e.value)
        ceBest = Math.max(ceBest, t)
      }
    return sum + mcBest + ceBest
  }
  const drop = Math.min(total(['upDropnp'], false), 4000)
  const cardUp = Math.min(total(['upCommandall', 'upCommandnp'], false), 4000)
  const resistDown = total(['downDefencecommandall', 'downDefenceCommandnp'], true)
  const tdRate = Math.max(1000, ...input.quest.waves.flat().map((e) => e.tdRate ?? 1000))
  const perHit = calcNpGain({
    ...NP_GAIN_DEFAULTS,
    attackerNpCharge: u.np.npGain,
    defenderNpRate: tdRate,
    isNp: true,
    card: u.np.card,
    cardBuff: 1000 + cardUp,
    cardResist: 1000 - resistDown,
    npGainBuff: 1000 + drop,
    isOverkill: true,
  })
  return perHit * Math.max(1, u.np.hits.length)
}
/**
 * NP ゲージの上限チェック：Buster 宝具には NP 獲得が無いので、撃つ回数 × 100% を、
 * 開始時のゲージ・礼装・全スキル・マスター礼装・他の騎の宝具で賄えない担当は成り立たない。
 * 返すのは 供給/必要 の最小値（1 未満なら不成立。Buster 担当がいなければ Infinity）。
 * （Arts / Quick は宝具の NP 獲得の目安を足す）
 */

export function gaugeSurplus(party: UnitSpec[], npOrder: NpAssign, input: SearchInput, ceGain: number, only?: number): number {
  const waves = input.quest.waves.length
  const uses = new Map<number, number>()
  const cardWaves = (npOrder.cards ?? []).filter((c) => c !== null && c !== undefined).length
  // 続きのターンの分は数えない（撃てるときに撃つので、回数は決まらない。最低 1 回で見る）
  npOrder.forEach((slot, w) => {
    if (isCarry(input.quest, w)) return
    for (const a of slot) uses.set(a, (uses.get(a) ?? 0) + 1)
  })
  const gainOf = (e: Effect, owner: number, a: number): number => {
    if (e.kind === 'gainNp') {
      if (e.rate < 1000) return 0
      if (e.target === 'self') return owner === a ? e.value : 0
      if (e.target === 'ptOther' || e.target === 'ptFirstOther') return owner === a ? 0 : e.value
      return e.target === 'ptOne' || e.target === 'ptAll' ? e.value : 0
    }
    // NP 倍化は、そこまでに溜めたゲージを 2 倍にする（最大でも 100% ぶんとして見る）
    if (e.kind === 'mulNp') return e.rate >= 1000 && e.target === 'self' && owner === a ? 10000 : 0
    if (e.kind === 'buff' && (e.buffType === 'regainNp' || e.buffType === 'regainNpParty') && e.rate >= 1000) {
      const own = e.target === 'self' ? owner === a : true
      return own ? e.value * Math.min(e.turn < 0 ? waves : e.turn, waves) : 0
    }
    return 0
  }
  // 宝具が当たる敵の数の最大（Buster 宝具の NP 獲得の見積もり用）
  const hitCount = Math.max(1, ...input.quest.waves.map((w, i) => Math.min(w.length, input.quest.fieldSizes?.[i] ?? 3)))
  let worst = Infinity
  for (const [a, n] of uses) {
    if (only !== undefined && a !== only) continue
    const u = party[a]
    // Arts / Quick は宝具自身の NP 獲得で賄える（目安：Arts 30%、Quick 15%。最後の宝具の分は要らない）
    // 宝具自身の NP 獲得（gainNp）と、Buster 宝具の「Buster 攻撃時の NP 獲得」（当たった敵の数ぶん）も数える
    const selfNp = (u.np.effectsByOc[0] ?? []).reduce((m, e) => (e.kind === 'gainNp' && e.target === 'self' && e.rate >= 1000 ? m + e.value : m), 0)
    const busterNp = u.np.card === 'buster'
      ? [...u.passives, ...u.skills.flatMap((sk) => sk.effects)].reduce((m, e) => (e.kind === 'buff' && e.buffType === 'attackAfterNpBuster' && e.rate >= 1000 ? m + e.value : m), 0) * hitCount
      : 0
    // 宝具で当たった敵ぶんの NP 獲得の上限：全 hit がオーバーキル・NP 獲得量アップとカード性能アップを最大・敵の補正を最大として、実際の計算式で出す
    const targets = u.np.aoe ? hitCount : 1
    const byRate = u.np.card === 'buster' ? 0 : npRefundBound(party, u, input, only === undefined) * targets
    const refund = Math.max(u.np.card === 'buster' ? 0 : u.np.card === 'arts' ? 3000 : 1500, byRate) + selfNp + busterNp
    // 宝具を撃たない wave（通常カード 3 枚）の NP 獲得も見込む（上限なので多めに：1 wave 60%）
    let supply = ceGain + refund * (n - 1) + cardWaves * 6000
    for (const e of u.passives) supply += gainOf(e, a, a)
    party.forEach((s, i) => {
      for (const sk of s.skills) {
        if (!sk.relevant) continue
        const casts = castsWithin(minCooldown(sk), waves)
        for (const e of sk.effects) supply += gainOf(e, i, a) * casts
      }
      // 他の騎の宝具の NP 獲得（蛇女房など）
      const k = uses.get(i) ?? 0
      if (k && i !== a) for (const e of s.np.effectsByOc[0] ?? []) supply += gainOf(e, i, a) * k
    })
    let mcBest = 0
    for (const mc of input.mcs) {
      let t = 0
      for (const sk of mc.skills) for (const e of sk.effects) t += gainOf(e, -1, a) * castsWithin(minCooldown(sk), waves)
      mcBest = Math.max(mcBest, t)
    }
    supply += mcBest
    worst = Math.min(worst, supply / (GAUGE_FULL * n))
  }
  return worst
}
/**
 * 宝具担当 actor が、スキル・マスター礼装・他の騎の NP 獲得を全部使っても足りない NP ゲージ量（礼装なしで。10000 = 100%）。
 * 供給は上限の見積もりなので、これは不足の下限（0 なら礼装なしで足りる可能性がある）
 */
export function gaugeDeficit(party: UnitSpec[], npOrder: NpAssign, input: SearchInput, actor: number): number {
  const s = gaugeSurplus(party, npOrder, input, 0, actor)
  if (!Number.isFinite(s)) return 0
  let n = 0
  npOrder.forEach((slot, w) => {
    if (!isCarry(input.quest, w)) for (const a of slot) if (a === actor) n++
  })
  return Math.max(0, Math.round((1 - s) * GAUGE_FULL * n))
}
export const relevantSkillScore = (u: UnitSpec) => u.skills.reduce((n, s) => n + (s.relevant ? s.effects.filter((e) => isDamageBuff(e) || isGaugeEffect(e)).length : 0), 0)
/** 支援役の効果を「各種類の最大値」で合成した仮想の騎。どんな支援を受けても勝てない攻撃役を除くために使う */

export function makeVirtualHelper(pool: UnitSpec[], proto: UnitSpec): UnitSpec {
  const best = new Map<string, Effect>()
  for (const u of pool) {
    const effects = [...u.skills.flatMap((s) => s.effects), ...u.passives]
    for (const e of effects) {
      if (!isDamageBuff(e) || e.kind !== 'buff') continue
      if (e.target === 'self' || e.target === 'unsupported') continue
      const enemy = e.target === 'enemy' || e.target === 'enemyAll'
      const key = `${e.buffType}:${enemy ? 'e' : 'a'}:${e.cond.self.join(',')}`
      const cur = best.get(key) as BuffEffect | undefined
      if (!cur || cur.value < e.value) best.set(key, e)
    }
  }
  const effects: Effect[] = [...best.values()].map((e) => {
    const b = e as BuffEffect
    const enemy = b.target === 'enemy' || b.target === 'enemyAll'
    return { ...b, target: enemy ? 'enemyAll' : 'ptOne', targetTraits: [], cond: { ...b.cond, holder: [] } } as Effect
  })
  return {
    ...proto,
    key: 'virtual-helper',
    isSupport: false,
    cost: 0,
    skills: [{ owner: 'svt', slot: 0, name: 'virtual', cooldown: 1, effects, relevant: true, needsTarget: true }],
    passives: [],
    np: { ...proto.np, damaging: false },
  }
}
