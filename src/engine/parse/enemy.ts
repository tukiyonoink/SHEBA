// 敵のスキル・宝具を、クエスト計算の「敵の行動」で使う形にする。
import type { NiceFunction, NiceSkill, QuestEnemy, SVal } from '../../data/atlasTypes'
import { skillTip } from '../describe'
import type { EnemyEffect, EnemyNpSpec, EnemySide, EnemySkillSpec, EnemySpec } from '../types'
import { buildCondition, CARD_ID_TO_TYPE, num, pickSval, signed } from './effects'

/** 敵が使うときに働く効果か（味方が使うとき専用の効果は除く） */
const forEnemy = (f: NiceFunction) => f.funcTargetTeam !== (f.funcTargetType.startsWith('enemy') ? 'enemy' : 'player')

/** 敵から見た対象（enemy = こちら） */
function sideOf(t: string): EnemySide | undefined {
  if (t === 'self') return 'self'
  if (t === 'enemy') return 'one'
  if (t === 'enemyAll' || t === 'enemyFull') return 'all'
  if (t.startsWith('pt')) return t === 'ptOne' || t === 'ptOneOther' ? 'self' : 'party'
  return undefined
}

function effectOf(f: NiceFunction, sval: SVal): EnemyEffect | undefined {
  const side = sideOf(f.funcTargetType)
  // 確率で起きる効果は入れない
  if (!side || num(sval.Rate, 1000) < 1000) return undefined
  const ft = f.funcType
  const value = num(sval.Value, 0)
  const foe = side === 'one' || side === 'all'
  if (ft.startsWith('damageNp')) {
    if (!foe) return undefined
    const special = (ft === 'damageNpIndividual' || ft === 'damageNpStateIndividualFix') && typeof sval.Target === 'number' && typeof sval.Correction === 'number'
    return { kind: 'damage', side, multiplier: value, pierce: ft === 'damageNpPierce', ...(special ? { superTrait: sval.Target as number, superCorrection: sval.Correction as number } : {}) }
  }
  if (ft === 'addState' || ft === 'addStateShort') {
    const buff = f.buffs[0]
    // 中で別のスキルを呼ぶ状態は扱わない
    if (!buff || /Function/.test(buff.type)) return undefined
    const grants = (buff.vals ?? []).map((t) => t.id)
    return {
      kind: 'buff',
      side,
      buffType: buff.type,
      value,
      turn: num(sval.Turn, -1),
      count: num(sval.Count, -1),
      cond: buildCondition(buff),
      targetTraits: (f.functvals ?? []).map(signed),
      ...(buff.name ? { label: buff.name } : {}),
      ...(grants.length ? { grants } : {}),
    }
  }
  if (ft === 'hastenNpturn' || ft === 'delayNpturn') return foe ? undefined : { kind: 'charge', side, value: ft === 'hastenNpturn' ? value : -value }
  if (ft === 'gainHp' || ft === 'gainHpPer') return { kind: 'hp', side, value, ...(ft === 'gainHpPer' ? { per: true } : {}) }
  if (ft === 'lossHp' || ft === 'lossHpSafe') return { kind: 'hp', side, value: -value }
  if (ft === 'gainNp' || ft === 'lossNp') return foe ? { kind: 'np', side, value: ft === 'gainNp' ? value : -value } : undefined
  if (ft === 'subState') {
    // 3004 = 強化状態、3005 = 弱体状態
    const traits = (f.traitVals ?? []).map((t) => t.id)
    if (foe && traits.includes(3004)) return { kind: 'remove', side, positive: true }
    if (!foe && traits.includes(3005)) return { kind: 'remove', side, positive: false }
  }
  return undefined
}

function effectsOf(functions: NiceFunction[], level: number): EnemyEffect[] {
  return functions.filter(forEnemy).flatMap((f) => {
    const sval = pickSval(f.svals, level - 1)
    const e = sval && effectOf(f, sval)
    return e ? [e] : []
  })
}

function skillSpec(skill: NiceSkill, level: number): EnemySkillSpec {
  return { name: skill.name, ...(skill.icon ? { icon: skill.icon } : {}), tip: skillTip(skill, level), effects: effectsOf(skill.functions, level) }
}

export function enemyActionSpec(e: QuestEnemy): Pick<EnemySpec, 'atk' | 'chargeTurn' | 'tdAttackRate' | 'svtId' | 'actions' | 'np'> {
  const actions = ([1, 2, 3] as const).flatMap((n) => {
    const skill = e.skills?.[`skill${n}`]
    return skill ? [skillSpec(skill, e.skills?.[`skillLv${n}`] || 1)] : []
  })
  const raw = e.noblePhantasm?.noblePhantasm
  const card = raw && CARD_ID_TO_TYPE[raw.card]
  const np: EnemyNpSpec | undefined =
    raw && card ? { name: raw.name, card, hits: raw.npDistribution?.length ? raw.npDistribution : [100], effects: effectsOf(raw.functions, e.noblePhantasm?.noblePhantasmLv || 1) } : undefined
  return {
    ...(e.atk ? { atk: e.atk } : {}),
    ...(e.chargeTurn ? { chargeTurn: e.chargeTurn } : {}),
    ...(e.serverMod?.tdAttackRate ? { tdAttackRate: e.serverMod.tdAttackRate } : {}),
    ...(e.svt.id ? { svtId: e.svt.id } : {}),
    ...(actions.length ? { actions } : {}),
    ...(np ? { np } : {}),
  }
}
