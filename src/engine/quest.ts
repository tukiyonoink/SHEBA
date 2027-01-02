// クエスト情報を計算用の形に変換する。
import type { NiceSkill, NiceQuestPhase, QuestEnemy, NiceFunction } from '../data/atlasTypes'
import { functionToEffects } from './parse/effects'
import { enemyActionSpec } from './parse/enemy'
import type { BuffEffect, EnemySpec, QuestSpec } from './types'

/** 敵の常時効果のうち、こちらの与ダメージに影響するもの */
const ENEMY_PASSIVE_TYPES = new Set([
  'upDefence',
  'downDefence',
  'upDefencecommandall',
  'downDefencecommandall',
  'upDefenceCommanddamage',
  'downDefenceCommanddamage',
  'upDefenceCommandnp',
  'downDefenceCommandnp',
  'upSpecialdefence',
  'downSpecialdefence',
  'upDefenceNpdamage',
  'downDefenceNpdamage',
  'subSelfdamage',
  'addSelfdamage',
  'overwriteClassRelation',
])

/** 敵が使うときに働く効果か（parse の forPlayer の敵側。味方が使うとき専用の効果は除く） */
const forEnemy = (f: NiceFunction) => f.funcTargetTeam !== (f.funcTargetType.startsWith('enemy') ? 'enemy' : 'player')

/**
 * 敵のクラススキル等から、防御系の常時効果を取り出す。
 * 自分自身に付くものだけを扱う。能動スキル（AI が使う）は、1 ターン 1 Wave の前提では
 * 敵が行動する前に倒すことが多いので扱わない。
 */
export function enemyPassives(skills: NiceSkill[]): BuffEffect[] {
  const out: BuffEffect[] = []
  for (const sk of skills)
    for (const f of sk.functions.filter(forEnemy))
      for (const e of functionToEffects(f, f.svals?.[0])) {
        if (e.kind !== 'buff' || e.target !== 'self' || !ENEMY_PASSIVE_TYPES.has(e.buffType)) continue
        // 値が 0 の防御アップ等は意味がないので落とす
        if (e.buffType !== 'overwriteClassRelation' && e.value === 0) continue
        out.push({ ...e, passive: { kind: 'class', icon: sk.icon } })
      }
  return out
}

function enemyFromQuest(e: QuestEnemy): EnemySpec {
  const passives = enemyPassives([...(e.classPassive?.classPassive ?? []), ...(e.classPassive?.addPassive ?? [])])
  return {
    name: e.name,
    className: e.svt.className,
    attribute: e.svt.attribute,
    traits: e.traits.map((t) => t.id),
    hp: e.hp,
    ...(typeof e.deathRate === 'number' ? { deathRate: e.deathRate } : {}),
    tdRate: e.serverMod?.tdRate ?? 1000,
    ...(e.serverMod?.starRate ? { starRate: e.serverMod.starRate } : {}),
    face: e.svt.face,
    ...(e.roleType === 'servant' ? { servant: true } : {}),
    ...(passives.length ? { passives } : {}),
    ...enemyActionSpec(e),
  }
}

/** 最後の wave を最大 turns ターンかけて倒す戦いにする（turns が 1 以下なら何もしない） */
export function withFinalWaveTurns(q: QuestSpec, turns: number): QuestSpec {
  const n = Math.floor(turns)
  if (n <= 1 || !q.waves.length || q.carry?.some(Boolean)) return q
  const last = q.waves[q.waves.length - 1]
  const carry = [...q.waves.map(() => false), ...Array(n - 1).fill(true)]
  const sizes = q.fieldSizes ? [...q.fieldSizes, ...Array(n - 1).fill(q.fieldSizes[q.waves.length - 1] ?? 3)] : undefined
  return { ...q, waves: [...q.waves, ...Array.from({ length: n - 1 }, () => last)], carry, ...(sizes ? { fieldSizes: sizes } : {}) }
}

export function questFromPhase(q: NiceQuestPhase): QuestSpec {
  const stages = q.stages.slice().sort((a, b) => a.wave - b.wave)
  return {
    id: q.id,
    phase: q.phase,
    warId: q.warId,
    level: q.recommendLv,
    name: `${q.warLongName.replace(/\n/g, ' ')} ${q.spotName} ${q.name}`.trim(),
    fieldTraits: [...q.individuality, ...(q.phaseIndividuality ?? [])].map((t) => t.id),
    waves: stages.map((st) =>
      st.enemies
        .filter((e) => e.deck === 'enemy')
        .sort((a, b) => a.deckId - b.deckId)
        .map(enemyFromQuest),
    ),
    fieldSizes: stages.map((st) => st.enemyFieldPosCount ?? 3),
  }
}
