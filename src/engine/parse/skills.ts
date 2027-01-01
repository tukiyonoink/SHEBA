import { effectIcons } from '../../data/effectIndex'
import type { NiceFunction, NiceServant, NiceSkill } from '../../data/atlasTypes'
import { forPlayer, skillTip } from '../describe'
import { SKILL_FORMS } from '../../data/skillForms'
import { CARD_TRAIT, type BuffEffect, type Effect, type SkillSpec } from '../types'
import { type RandomPicks, randomChoices, playerEffects, pickRandom, pickSval, functionToEffects, CARD_ID_TO_TYPE, isRelevantEffect, noCond } from './effects'

export function skillEffects(skill: NiceSkill, level: number, picks?: RandomPicks): Effect[] {
  const act = skill.actIndividuality?.map((t) => t.id)
  // ほぼ必ず出る候補（重み 90% 以上。紅閻魔の通常の配膳）。重みは組のどれか 1 つの効果にだけ付いている
  const usual = skill.functions.map((f) => f.svals[0]).find((v) => Number(v?.ActSetWeight ?? 0) >= 90)?.ActSet
  const parse = (functions: NiceFunction[]) => playerEffects(functions, (f) => pickRandom(f, pickSval(f.svals, level - 1), skill.id, picks, Number(usual) || undefined))
  const out = [
    ...parse(skill.functions),
    ...(skill.branches ?? []).flatMap((b) => parse(b.functions).map((e): Effect => (b.when === 'always' ? e : { ...e, when: b.when }))),
  ]
  return act?.length ? out.map((e): Effect => ({ ...e, act })) : out
}

/** ランダムに 1 つ決まる効果（ActSet の組）を持つスキルは、出た組を選ぶ「選択式」にする。最後の選択肢は「スキップ」 */
function randomAsChoice(skill: NiceSkill, level: number, picks?: RandomPicks): { skill: NiceSkill; choices: NonNullable<SkillSpec['choices']>; defaultPick: number } | undefined {
  const { sets } = randomChoices(skill.functions, level)
  // 使うたびに内容が変わるスキル（紅閻魔）は、回ごとに候補が違うので選択式にしない
  if (!sets.length || skill.ranks) return undefined
  const tag = (functions: NiceFunction[]) =>
    functions.map((f) => {
      const k = sets.findIndex((s) => s.value === Number(f.svals[0]?.ActSet ?? 0))
      return k < 0 ? f : { ...f, svals: f.svals.map((v) => ({ ...v, ActSet: 0, ActSelectIndex: k })) }
    })
  const usual = skill.functions.map((f) => f.svals[0]).find((v) => Number(v?.ActSetWeight ?? 0) >= 90)?.ActSet
  const chosen = sets.findIndex((s) => s.value === (picks?.[`${skill.id}`] || Number(usual)))
  return {
    skill: { ...skill, functions: tag(skill.functions) },
    choices: [...sets.map((s) => ({ label: s.label, icons: s.icons })), { label: 'スキップ' }],
    defaultPick: chosen < 0 ? sets.length : chosen,
  }
}
export const cardUp = (value: number, trait: number): BuffEffect => ({
  kind: 'buff', target: 'self', buffType: 'upCommandall', value, turn: 1, count: 1, rate: 1000, cond: { ...noCond, self: [trait] }, targetTraits: [],
})
/**
 * ブレイブチェイン成立時に発動するグランドボードの効果（confirmCommandFunction の Value = スキル ID。スキルの中身は同梱データに無いので、
 * ここに説明文どおりの効果を書く）。他のクラスのものが必要になったら足す。
 */
export const BRAVE_CHAIN_SKILLS: Record<number, BuffEffect[]> = {
  // 魔力放出（剣）：Quick・Arts・Buster の威力 +50%（各 1 回）、Extra Attack の威力 +100%（1 回）
  5009001: [cardUp(500, CARD_TRAIT.quick), cardUp(500, CARD_TRAIT.arts), cardUp(500, CARD_TRAIT.buster), cardUp(1000, CARD_TRAIT.extra)],
}
/**
 * グランドスコア（グランドボードの効果）。効果量は解放数に応じて「基本値〜基本値＋CondParamRangeMaxValue」で増えるので、
 * 全解放（最大）として扱う（クラススコアを全解放として扱うのと同じ）。
 */
export function skillEffectsMaxRange(skill: NiceSkill, level: number): Effect[] {
  const out: Effect[] = []
  for (const f of skill.functions) {
    if (!forPlayer(f)) continue
    const sval = pickSval(f.svals, level - 1)
    const max = typeof sval?.CondParamRangeMaxValue === 'number' ? sval.CondParamRangeMaxValue : 0
    out.push(...functionToEffects(f, max && sval ? { ...sval, Value: (sval.Value ?? 0) + max } : sval))
  }
  return out
}
/** スキル番号ごとの使うスキル（強化後＝優先度が最も高いもの。霊基を選ぶサーヴァントは `override` か既定の姿） */

export function latestSkills(skills: NiceSkill[], svtId?: number, override?: Record<number, number>): NiceSkill[] {
  const byNum = new Map<number, NiceSkill>()
  for (const s of skills) {
    const cur = byNum.get(s.num)
    if (!cur || s.priority > cur.priority || (s.priority === cur.priority && s.id > cur.id)) byNum.set(s.num, s)
  }
  const preset = svtId === undefined ? undefined : SKILL_FORMS[svtId]?.[0].skills
  for (const num of byNum.keys()) {
    const want = preset && (override?.[num] ?? preset[num])
    const pick = want === undefined ? undefined : skills.find((s) => s.id === want && s.num === num)
    if (pick) byNum.set(num, pick)
  }
  return [...byNum.values()].sort((a, b) => a.num - b.num)
}
export interface VariantOption {
  id: number
  label: string
}
export const CARD_LABEL: Record<string, string> = { '1': 'Arts', '2': 'Buster', '3': 'Quick' }
export type NiceNp = NiceServant['noblePhantasms'][number]
export type NpRange = 'all' | 'one' | 'support'
export const RANGE_LABEL: Record<NpRange, string> = { all: '全体', one: '単体', support: '補助' }
/** 宝具の対象範囲 */
export function npRange(np: NiceNp): NpRange {
  const f = np.functions.find((x) => x.funcType.startsWith('damageNp'))
  return !f ? 'support' : f.funcTargetType === 'enemyAll' ? 'all' : 'one'
}
/** 宝具の既定（優先度が最も高い宝具） */
export function defaultNp(svt: NiceServant) {
  const list = [...svt.noblePhantasms].filter((np) => CARD_ID_TO_TYPE[np.card]).sort((a, b) => b.priority - a.priority || b.id - a.id)
  // 開始時に〔日輪〕（単体攻撃の宝具タイプ）になる騎（玉兎）は単体の方
  const sun = svt.classPassive.some((s) => s.functions.some((f) => f.buffs[0]?.type === 'tdTypeChangeArts' && f.buffs[0].vals?.some((t) => t.id === 3122)))
  return (sun ? list.find((np) => npRange(np) === 'one') : undefined) ?? list[0]
}
/** 宝具タイプ（カードの色と対象範囲）ごとの宝具。同じ組は優先度、次に威力の高いもの */
export function npTypes(svt: NiceServant): NiceNp[] {
  const value = (np: NiceNp) => Number(np.functions.find((f) => f.funcType.startsWith('damageNp'))?.svals[0]?.Value ?? 0)
  const best = new Map<string, NiceNp>()
  for (const np of svt.noblePhantasms) {
    if (!CARD_ID_TO_TYPE[np.card] || np.name.includes('？？？')) continue
    const k = `${np.card}:${npRange(np)}`
    const cur = best.get(k)
    if (!cur || np.priority > cur.priority || (np.priority === cur.priority && (value(np) > value(cur) || (value(np) === value(cur) && np.id > cur.id)))) best.set(k, np)
  }
  return [...best.values()].sort((a, b) => a.card.localeCompare(b.card) || npRange(a).localeCompare(npRange(b)))
}
/**
 * 宝具を切り替えられるサーヴァントの選択肢（宝具タイプ変更・形態変化など）。
 * 番号（num）とカードの組ごとに、優先度の最も高い宝具を 1 つ取る。名前が「？？？」の宝具（未実装の枠）は除く。
 * 選択肢が 1 つしかなければ空
 */

export function npVariants(svt: NiceServant): { options: VariantOption[]; defaultId: number } | null {
  const def = defaultNp(svt)
  if (!def) return null
  const groups = new Map<string, NiceServant['noblePhantasms'][number]>()
  for (const np of svt.noblePhantasms) {
    if (!CARD_ID_TO_TYPE[np.card] || np.name.includes('？？？')) continue
    const k = `${np.num}:${np.card}:${npRange(np)}`
    const cur = groups.get(k)
    if (!cur || np.priority > cur.priority || (np.priority === cur.priority && np.id > cur.id)) groups.set(k, np)
  }
  const list = [...groups.values()]
  // 同じカード・同じ名前（強化前後など）は 1 つにまとめる
  const byLabel = new Map<string, (typeof list)[number]>()
  for (const np of list) {
    const k = `${np.card}:${np.name}:${npRange(np)}`
    const cur = byLabel.get(k)
    if (!cur || np.priority > cur.priority || (np.priority === cur.priority && np.id > cur.id)) byLabel.set(k, np)
  }
  const uniq = [...byLabel.values()]
  if (uniq.length < 2) return null
  const names = new Set(uniq.map((n) => n.name))
  const ranged = new Set(uniq.map(npRange)).size > 1
  const options = uniq
    .sort((a, b) => a.num - b.num || a.card.localeCompare(b.card))
    .map((n) => {
      const type = `${CARD_LABEL[n.card]}${ranged ? `・${RANGE_LABEL[npRange(n)]}` : ''}`
      return { id: n.id, label: names.size > 1 ? `${n.name}（${type}）` : type }
    })
  // 既定の宝具と同じカード・名前・範囲の選択肢を既定にする
  const d = uniq.find((n) => n.card === def.card && n.name === def.name && npRange(n) === npRange(def))
  return { options, defaultId: d?.id ?? def.id }
}
/** 選択式のスキル（ActSelectIndex）の選択肢。選んで変わる効果が無ければ undefined */
export function skillChoices(skill: NiceSkill, effects: Effect[]): SkillSpec['choices'] {
  if (!effects.some((e) => e.pick !== undefined)) return undefined
  const names = skill.script?.SelectAddInfo?.at(-1)?.btn?.map((b) => b.name) ?? []
  const act = (f: NiceFunction) => (f.svals?.[0] as Record<string, unknown> | undefined)?.ActSelectIndex
  const count = Math.max(names.length, ...effects.map((e) => (e.pick ?? -1) + 1))
  return Array.from({ length: count }, (_, i) => {
    const own = skill.functions.filter((f) => forPlayer(f) && act(f) === i)
    const stars = own.find((f) => f.funcType === 'lossStar')?.svals[0]?.Value
    const label = names[i] || [...new Set(own.map((f) => f.buffs[0]?.name).filter(Boolean))].join('・') || (own.length ? `効果 ${i + 1}` : '通常')
    return { label, icons: effectIcons(own), ...(stars ? { needStars: stars } : {}) }
  })
}
export function toSkillSpec(owner: 'svt' | 'mc', slot: number, original: NiceSkill, level: number, picks?: RandomPicks): SkillSpec {
  const random = randomAsChoice(original, level, picks)
  const skill = random?.skill ?? original
  const effects = skillEffects(skill, level, picks)
  const choices = random?.choices ?? skillChoices(skill, effects)
  const ranks = skill.ranks?.map((functions) => skillEffects({ ...skill, functions }, level, picks))
  const cd = skill.coolDown[Math.min(level, skill.coolDown.length) - 1] ?? 99
  const needNp = skill.script?.NP_HIGHER?.[Math.min(level, skill.script.NP_HIGHER.length) - 1]
  const needStars = skill.script?.STAR_HIGHER?.[Math.min(level, skill.script.STAR_HIGHER.length) - 1]
  return {
    owner,
    slot,
    name: skill.name,
    tip: skillTip(original, level),
    ...(needNp ? { needGauge: needNp * 100 } : {}),
    ...(needStars ? { needStars } : {}),
    ...(skill.icon ? { icon: skill.icon } : {}),
    cooldown: cd,
    effects,
    relevant: effects.some(isRelevantEffect),
    needsTarget: !!skill.branches || effects.some((e) => e.target === 'ptOne'),
    ...(choices ? { choices } : {}),
    ...(random ? { random: true, defaultPick: random.defaultPick } : {}),
    ...(ranks?.length ? { ranks, ...(skill.functions.some((f) => f.buffs[0]?.type === 'skillRankUp') ? { rankLoop: true } : {}) } : {}),
    ...(skill.functions.some((f) => f.funcType === 'replaceMember') ? { orderChange: true } : {}),
    // 味方への効果の対象（HP 回復・解除など、探索に使わない効果も含む。マスター好感度の「マスタースキルの対象」用）
    ...(skill.functions.some((f) => f.funcTargetType === 'ptAll') ? { allyTarget: 'all' as const } : skill.functions.some((f) => f.funcTargetType === 'ptOne') ? { allyTarget: 'one' as const } : {}),
  }
}
