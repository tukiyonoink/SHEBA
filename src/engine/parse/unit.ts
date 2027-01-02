// Atlas のデータ（スキル・宝具・礼装など）を計算エンジン用の Effect に変換する。
import { npTip } from '../describe'
import { formIndex, formOf, SKILL_FORMS } from '../../data/skillForms'
import type { NiceServant, NiceSkill } from '../../data/atlasTypes'
import { CARD_TRAIT, MAGIC_BULLET, type BuffEffect, type CardType, type Effect, type NpSpec, type SkillSpec, type UnitSpec, type PassiveSource } from '../types'
import { CARD_ID_TO_TYPE, pickSval, num, isRelevantEffect, type RandomPicks, pickRandom, playerEffects } from './effects'
import { BRAVE_CHAIN_SKILLS, CARD_LABEL, defaultNp, latestSkills, type NiceNp, npRange,type NpRange, npTypes, RANGE_LABEL, skillEffects, skillEffectsMaxRange, toSkillSpec } from './skills'

export interface ServantBuild {
  level: number
  npLevel: number
  skillLevels: [number, number, number]
  /** アペンドスキル 1〜5 のレベル（0 = 未開放） */
  appendLevels: number[]
  fouAtk: number
  /** フォウくんの HP */
  fouHp?: number
  npSeconds?: number
  /** グランドサーヴァントとして出す（グランドボードの効果が付く） */
  grand?: boolean
  /** 絆レベル（マスター好感度ゲージを持つ騎だけ使う） */
  bond?: number
  /** 使う宝具（NiceNoblePhantasm の ID。宝具タイプ変更・形態変化。未設定は既定の宝具） */
  npId?: number
  /** スキル番号ごとに使うスキル（スキル ID。形態変化。未設定は既定のスキル） */
  skillIds?: Record<number, number>
  /** ランダムに発生する効果の選択（未設定は発動しない） */
  random?: RandomPicks
}

export interface ClassBoardInput {
  /** グランドボード（グランドサーヴァントにだけ付く） */
  grand?: boolean
  classes: string[]
  skills: NiceSkill[]
}

export const DEFAULT_NP_SECONDS = 15

// データにコストが無いとき（古いキャッシュ）のレアリティ別の値
const SERVANT_COST: Record<number, number> = { 5: 16, 4: 12, 3: 7, 2: 4, 1: 3, 0: 4 }
/** 使う宝具（指定が無ければ既定の宝具） */
export function chosenNp(svt: NiceServant, npId?: number) {
  return (npId !== undefined ? svt.noblePhantasms.find((np) => np.id === npId && CARD_ID_TO_TYPE[np.card]) : undefined) ?? defaultNp(svt)
}

function toNpSpec(np: NiceServant['noblePhantasms'][number] | undefined, npLevel: number, picks?: RandomPicks): NpSpec {
  const effectsByOc: Effect[][] = []
  if (np) {
    for (let oc = 1; oc <= 5; oc++) {
      const key = (oc === 1 ? 'svals' : `svals${oc}`) as 'svals' | 'svals2' | 'svals3' | 'svals4' | 'svals5'
      effectsByOc.push(playerEffects(np.functions, (f) => pickRandom(f, pickSval(f[key] ?? f.svals, npLevel - 1), np.id, picks)))
    }
  }
  const dmg = effectsByOc[0]?.find((e) => e.kind === 'damage')
  return {
    name: np?.name ?? '',
    ...(np ? { tip: npTip(np, npLevel) } : {}),
    card: (np && CARD_ID_TO_TYPE[np.card]) || 'buster',
    hits: np?.npDistribution ?? [100],
    npGain: np?.npGain?.np?.[0] ?? 0,
    effectsByOc,
    damaging: !!dmg,
    aoe: dmg?.kind === 'damage' && dmg.target === 'enemyAll',
  }
}

const CARD_KEY: Record<string, CardType | 'extra'> = { '1': 'arts', '2': 'buster', '3': 'quick', '4': 'extra' }

/**
 * 指定が無いときに選ぶ番号：宝具タイプは今の宝具のまま、ほかは宝具に効くもの（威力・カード性能・NP）が大きい方。
 */
function defaultPick(sk: SkillSpec, card: CardType, range: NpRange | undefined): number {
  const score = (e: Effect): number => {
    if (e.kind === 'npChange') return 0
    if (e.kind === 'gainNp') return e.value / 10
    if (e.kind !== 'buff') return 0
    if (e.trigger) return e.trigger.effects.reduce((s, x) => s + score(x), 0)
    if (e.buffType === 'changeCommandCardType') return ({ arts: 1, buster: 2, quick: 3 }[card] === e.value ? 1 : 0)
    if (e.buffType === 'upCommandall') return !e.cond.self.length || e.cond.self.includes(CARD_TRAIT[card]) ? e.value : 0
    return ['upAtk', 'upDamage', 'upNpdamage'].includes(e.buffType) ? e.value : 0
  }
  const totals = sk.choices!.map((_, i) => sk.effects.filter((e) => e.pick === i).reduce((s, e) => s + score(e), 0))
  if (sk.effects.some((e) => e.kind === 'npChange')) {
    // 今の宝具と同じタイプになる選択肢。無ければ切り替えない（通常）の選択肢
    const same = sk.choices!.findIndex((c) => range !== undefined && (c.label === CARD_LABEL[{ arts: '1', buster: '2', quick: '3' }[card]] || c.label.includes(RANGE_LABEL[range])))
    if (same >= 0) return same
    const plain = sk.choices!.findIndex((_, i) => !sk.effects.some((e) => e.pick === i && e.kind === 'npChange'))
    return Math.max(plain, 0)
  }
  return totals.indexOf(Math.max(...totals))
}

function aoeCards(svt: NiceServant): Pick<UnitSpec, 'aoeCards' | 'extraAll'> {
  const all = Object.entries(svt.cardDetails ?? {}).filter(([k, d]) => d.attackType === 'all' && CARD_KEY[k])
  const extra = svt.cardDetails?.['104']
  const extraAll = extra?.attackType === 'all' ? { extraAll: { damage: extra.damageRate ?? 1000, np: extra.attackNpRate ?? 1000, star: extra.dropStarRate ?? 1000, ...(extra.single ? { single: true } : {}) } } : {}
  if (!all.length) return extraAll
  return { ...extraAll, aoeCards: Object.fromEntries(all.map(([k, d]) => [CARD_KEY[k], { damage: d.damageRate ?? 1000, np: d.attackNpRate ?? 1000, star: d.dropStarRate ?? 1000 }])) }
}

/** クラススキルに〔魔弾〕の消費がある（蒼崎青子） */
function usesMagicBullet(svt: NiceServant): boolean {
  return svt.classPassive.some((s) => s.functions.some((f) => (f.buffs[0]?.script as { INDIVIDUALITIE?: { id?: number } } | undefined)?.INDIVIDUALITIE?.id === MAGIC_BULLET))
}

/**
 * イベント特攻のスキル。同じ枠（num）・同じクエスト条件で段階があるものは、いちばん上だけ
 *（絆レベルが条件の段階は、入力した絆レベルで届くものまで）
 */
export function eventSkills(svt: NiceServant, bond: number) {
  const best = new Map<string, { priority: number; skill: NonNullable<NiceServant['extraPassive']>[number] }>()
  for (const skill of svt.extraPassive ?? []) {
    const quests = skill.functions.flatMap((f) => (f.funcquestTvals ?? []).map((t) => t.id)).join(',')
    for (const x of skill.extraPassive) {
      if ((x.condFriendshipRank ?? 0) > bond) continue
      const key = `${x.num}:${quests}`
      if (x.priority > (best.get(key)?.priority ?? -Infinity)) best.set(key, { priority: x.priority, skill })
    }
  }
  return [...new Set([...best.values()].map((x) => x.skill))]
}
export function buildUnit(
  key: string,
  svt: NiceServant,
  build: ServantBuild,
  isSupport: boolean,
  classBoards: ClassBoardInput[],
  face?: string,
  /** 戦闘中の変化先を作っているとき（さらに先は作らない） */
  shifted = false,
): UnitSpec {
  const form = formOf(svt.id, build.skillIds)
  // 段階で宝具が変わる騎は、姿で宝具が決まる
  const npChoice = chosenNp(svt, form?.np ?? build.npId)
  // その姿のスキルに変身があれば、もう一方の姿に変われる（プトレマイオス・メリュジーヌ）
  const forms = SKILL_FORMS[svt.id]
  const other =
    !shifted && forms?.[0].np !== undefined && latestSkills(svt.skills, svt.id, build.skillIds).some((s) => s.functions.some((f) => f.funcType === 'transformServant'))
      ? forms[1 - formIndex(svt.id, build.skillIds)]
      : undefined
  const npLevel = Math.min(Math.max(build.npLevel, 1), 5)
  const np = toNpSpec(npChoice, npLevel, build.random)
  const effectsByOc = np.effectsByOc
  // 使うと宝具が変わる状態を付ける宝具（マシュの聖剣装填）は、変わった後の宝具も持つ
  const loads = npChoice?.functions.some((f) => f.buffs[0]?.type === 'tdTypeChangeBuster')
  const alt = loads ? svt.noblePhantasms.find((n) => n.num !== npChoice!.num && CARD_ID_TO_TYPE[n.card] === 'buster') : undefined

  const skills = latestSkills(svt.skills, svt.id, build.skillIds).map((s, i) => {
    const lv = build.skillLevels[i] ?? 10
    // レベル 0 は未開放（使えない）
    if (lv <= 0) return { ...toSkillSpec('svt', i, s, 1), cooldown: 99, effects: [], relevant: false, needsTarget: false, orderChange: undefined }
    return toSkillSpec('svt', i, s, lv, build.random)
  })

  // 戦闘中の宝具タイプの切り替え
  const npForms: Record<number, NpSpec> = {}
  const types = npTypes(svt)
  latestSkills(svt.skills, svt.id, build.skillIds).forEach((raw, i) => {
    const sk = skills[i]
    const changes = raw.functions.filter((f) => /^tdTypeChange/.test(f.buffs[0]?.type ?? '') && !f.buffs[0].vals?.some((t) => t.id === 2967))
    // 変身で宝具が変わるもの（フローラ）・マシュの聖剣装填は別に扱う
    if (!sk?.relevant || !changes.length || types.length < 2 || raw.functions.some((f) => f.funcType === 'transformServant')) return
    const add = (np: NiceNp, turn: number, pick: number) => {
      npForms[np.id] ??= toNpSpec(np, npLevel, build.random)
      sk.effects = [...sk.effects, { kind: 'npChange', target: 'self', npId: np.id, turn, pick }]
    }
    if (changes.some((f) => f.buffs[0].type === 'tdTypeChange')) {
      // どのタイプにするか選ぶ
      const byCard = new Set(types.map((n) => n.card)).size > 1
      const turn = num(changes[0].svals[0]?.Turn, -1)
      types.forEach((np, k) => add(np, turn, k))
      sk.choices = types.map((np) => ({ label: byCard ? CARD_LABEL[np.card] : RANGE_LABEL[npRange(np)] }))
      return
    }
    for (const f of changes) {
      // 特性 3121 = 〔月下〕（全体攻撃の宝具タイプ）、3122 = 〔日輪〕（単体）
      const moon = f.buffs[0].vals?.some((t) => t.id === 3121)
      const sun = f.buffs[0].vals?.some((t) => t.id === 3122)
      const np = types.find((n) => npRange(n) === (moon ? 'all' : 'one'))
      const pick = Number(f.svals[0]?.ActSelectIndex ?? 0)
      if (!np) continue
      add(np, num(f.svals[0]?.Turn, -1), pick)
      const count = Math.max(sk.choices?.length ?? 0, pick + 1)
      const label = sun ? '日輪（単体）' : moon ? '月下（全体）' : '単体化する'
      sk.choices = Array.from({ length: count }, (_, k) => (k === pick ? { label } : (sk.choices?.[k] ?? { label: '通常' })))
    }
  })
  for (const sk of skills) if (sk.choices && !sk.random) sk.defaultPick = defaultPick(sk, np.card, npChoice && npRange(npChoice))

  const passives: Effect[] = []
  // 常時効果は、計算に関係するものだけ画面に出せるように出どころの印を付ける
  const shown = (effects: Effect[], passive: PassiveSource) => effects.map((e): Effect => (e.kind === 'buff' && isRelevantEffect(e) ? { ...e, passive } : e))
  for (const p of svt.classPassive) passives.push(...shown(skillEffects(p, 1), { kind: 'class', icon: p.icon }))
  for (const p of eventSkills(svt, build.bond ?? 0)) passives.push(...shown(skillEffects(p, 1), { kind: 'event', icon: p.icon }))
  const appends = [...svt.appendPassive].sort((a, b) => a.num - b.num)
  appends.forEach((a, i) => {
    const lv = build.appendLevels[i] ?? 0
    if (lv > 0) passives.push(...shown(skillEffects(a.skill, lv), { kind: 'append' }))
  })
  // アペンド5（スキル再装填）：各スキル 1 回だけ CT が 1 短くなる（回数の合計はレベルで決まる。戦闘側で扱う）
  if ((build.appendLevels[4] ?? 0) > 0) for (const s of skills) if (s.cooldown < 99) s.reload = true
  // 使うたびにスキルが強化されるもの（八百比丘尼）は、使うと強化の状態が減る
  if (svt.collectionNo !== 285) for (const s of skills) if (s.ranks && !s.rankLoop) s.rankKeep = true

  const braveEffects: BuffEffect[] = []
  for (const b of classBoards) {
    if (b.grand) {
      const want = `grand${svt.className}`.toLowerCase()
      if (!build.grand || !b.classes.some((c) => c.toLowerCase() === want)) continue
      for (const sk of b.skills) {
        passives.push(...shown(skillEffectsMaxRange(sk, 1), { kind: 'score' }))
        for (const f of sk.functions)
          for (const bf of f.buffs ?? [])
            if (bf.type === 'confirmCommandFunction') braveEffects.push(...(BRAVE_CHAIN_SKILLS[Number(pickSval(f.svals, 0)?.Value)] ?? []))
      }
      continue
    }
    if (!b.classes.includes(svt.className)) continue
    for (const sk of b.skills) passives.push(...shown(skillEffects(sk, 1), { kind: 'score' }))
  }

  const level = Math.min(Math.max(build.level, 1), svt.atkGrowth.length)
  const baseAtk = svt.atkGrowth[level - 1] ?? 0

  const cardHits = {
    arts: svt.hitsDistribution['1'] ?? [100],
    buster: svt.hitsDistribution['2'] ?? [100],
    quick: svt.hitsDistribution['3'] ?? [100],
  }
  const allEffects = [...skills.flatMap((s) => s.effects)]
  const hasBp = effectsByOc.some((l) => l.some((e) => e.kind === 'damage' && !!e.bpPhase))

  return {
    key,
    svtId: svt.id,
    name: svt.name,
    face: form?.face ?? face,
    className: svt.className,
    attribute: svt.attribute,
    traits: svt.traits.map((t) => t.id),
    atk: baseAtk + build.fouAtk,
    ...(svt.hpGrowth?.length ? { hp: (svt.hpGrowth[Math.min(level, svt.hpGrowth.length) - 1] ?? 0) + (build.fouHp ?? 0) } : {}),
    defNpGain: svt.noblePhantasms[0]?.npGain?.defence?.[npLevel - 1] ?? 0,
    cost: svt.cost ?? SERVANT_COST[svt.rarity] ?? 16,
    ...(svt.starGen ? { starGen: svt.starGen } : {}),
    isSupport,
    cards: svt.cards.map((c) => CARD_ID_TO_TYPE[c]).filter((c): c is CardType => !!c),
    cardHits,
    cardNpGain: svt.noblePhantasms[0]?.npGain?.arts?.[0] ?? 0,
    np,
    ...(npChoice ? { npId: npChoice.id } : {}),
    ...(Object.keys(npForms).length ? { npForms } : {}),
    ...(alt ? { altNp: toNpSpec(alt, npLevel, build.random) } : {}),
    ...(svt.transform ? { transform: buildUnit(key, svt.transform, { ...build, npId: undefined, skillIds: undefined }, isSupport, classBoards, svt.transform.face ?? face) } : {}),
    ...(other ? { transform: buildUnit(key, svt, { ...build, npId: undefined, skillIds: other.skills }, isSupport, classBoards, face, true) } : {}),
    ...aoeCards(svt),
    ...(usesMagicBullet(svt) ? { magicBullet: true } : {}),
    npLevel,
    skills,
    passives,
    npSeconds: build.npSeconds ?? DEFAULT_NP_SECONDS,
    exHits: svt.hitsDistribution['4'] ?? [100],
    ...(braveEffects.length ? { braveEffects } : {}),
    ...(hasBp ? { bp: { bond: build.bond ?? 0 } } : {}),
    hasCardFix: allEffects.some((e) => e.kind === 'buff' && /fixCommandcard/i.test(e.buffType)),
  }
}

