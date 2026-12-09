// クエスト情報を計算用の形に変換する。
import type { NiceSkill, NiceQuestPhase, QuestEnemy } from '../data/atlasTypes'
import { functionToEffects } from './parse'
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

/**
 * 敵のクラススキル等から、防御系の常時効果を取り出す。
 * 自分自身に付くものだけを扱う。能動スキル（AI が使う）は、1 ターン 1 Wave の前提では
 * 敵が行動する前に倒すことが多いので扱わない。
 */
export function enemyPassives(skills: NiceSkill[]): BuffEffect[] {
  const out: BuffEffect[] = []
  for (const sk of skills)
    for (const f of sk.functions)
      for (const e of functionToEffects(f, f.svals?.[0])) {
        if (e.kind !== 'buff' || e.target !== 'self' || !ENEMY_PASSIVE_TYPES.has(e.buffType)) continue
        // 値が 0 の防御アップ等は意味がないので落とす
        if (e.buffType !== 'overwriteClassRelation' && e.value === 0) continue
        out.push(e)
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
    tdRate: e.serverMod?.tdRate ?? 1000,
    face: e.svt.face,
    ...(passives.length ? { passives } : {}),
  }
}

export function questFromPhase(q: NiceQuestPhase): QuestSpec {
  return {
    id: q.id,
    phase: q.phase,
    name: `${q.warLongName.replace(/\n/g, ' ')} ${q.spotName} ${q.name}`.trim(),
    fieldTraits: q.individuality.map((t) => t.id),
    waves: q.stages
      .slice()
      .sort((a, b) => a.wave - b.wave)
      .map((st) =>
        st.enemies
          .filter((e) => e.deck === 'enemy')
          .sort((a, b) => a.deckId - b.deckId)
          .map(enemyFromQuest),
      ),
  }
}
