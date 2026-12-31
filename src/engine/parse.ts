// Atlas のデータ（スキル・宝具・礼装など）を計算エンジン用の Effect に変換する。
import { forPlayer, npTip, skillTip } from './describe'
import { formIndex, formOf, SKILL_FORMS } from '../data/skillForms'
export { SKILL_FORMS } from '../data/skillForms'
import { DEFAULT_ADD } from '../store'
import type { AddDefaults } from '../store'
import type { NiceFunction, NiceServant, NiceSkill, SVal } from '../data/atlasTypes'
import type { EquipSummary } from '../data/atlas'
import { CARD_TRAIT, MAGIC_BULLET } from './types'
import type {
  BuffEffect,
  CardType,
  CeSpec,
  Condition,
  Effect,
  McSpec,
  NpSpec,
  RelationOverride,
  SkillSpec,
  TargetKind,
  UnitSpec,
  PassiveSource,
} from './types'

export const CARD_ID_TO_TYPE: Record<string, CardType | undefined> = {
  '1': 'arts',
  '2': 'buster',
  '3': 'quick',
}

/** 計算に影響するバフ種別（味方側） */
export const ALLY_BUFF_TYPES = new Set([
  'upAtk',
  'downAtk',
  'upCommandall',
  'downCommandall',
  'upCommandatk',
  'upCommandnp',
  'upNpdamage',
  'downNpdamage',
  // 宝具威力アップブースト（オベロン S3 など）：宝具威力アップの値を増やす
  'boostNpdamage',
  'upDamage',
  'downDamage',
  'upDamageIndividuality',
  'upDamageIndividualityActiveonly',
  'upDamageSpecial',
  'addDamage',
  'upCriticaldamage',
  'upChagetd',
  'upDropnp',
  'downDropnp',
  // 毎ターン終了時の NP 獲得
  'regainNp',
  // 防御無視・攻撃の前後に発動する状態
  'pierceDefence',
  'onAttack',
  // ターン終了時・開始時・数ターン後・登場時に発動する状態
  'onTurnEnd',
  'onTurnStart',
  'onDelay',
  'onEntry',
  // ヒット数 2 倍・Extra Attack の全体化・マスタースキルの効果アップ
  'multiattack',
  'overwriteSvtCardType',
  'masterSkillValueUp',
  // ターン終了時に味方全体の NP を増やす（バーゲスト S など。呼び先スキルから値を取る）
  'regainNpParty',
  // カードの色の変化・スキル再装填・スキルランクアップ・回復を受けたとき / 味方の宝具のあとに発動するもの・デメリット無効
  'changeCommandCardType',
  'shortenSkillAfterUseSkill',
  'skillRankUp',
  'onHeal',
  'gainNpFromAllyNp',
  'avoidFunctionExecuteSelf',
  // Buster 攻撃時に自身の NP を増やす（宝具なら当たった敵 1 体ごと）
  'attackAfterNpBuster',
])

/** 計算に影響するバフ種別（敵に付与するデバフ） */
export const ENEMY_BUFF_TYPES = new Set([
  'downDefence',
  'upDefence',
  'downDefencecommandall',
  'upDefencecommandall',
])

function mapTarget(t: string): TargetKind {
  switch (t) {
    case 'self':
      return 'self'
    case 'ptOne':
    case 'ptOneOther':
      return 'ptOne'
    case 'ptAll':
    case 'ptFull':
      return 'ptAll'
    case 'ptOther':
    case 'ptOtherFull':
      return 'ptOther'
    case 'ptSelfAnotherFirst':
      return 'ptFirstOther'
    case 'enemy':
      return 'enemy'
    case 'enemyAll':
    case 'enemyFull':
      return 'enemyAll'
    default:
      return 'unsupported'
  }
}

function pickSval(list: SVal[] | undefined, index: number): SVal | undefined {
  if (!list || list.length === 0) return undefined
  return list[Math.min(Math.max(index, 0), list.length - 1)]
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' ? v : fallback
}

const signed = (t: { id: number; negative?: boolean }) => (t.negative ? -t.id : t.id)

/**
 * questTraits：その効果が働くクエストの特性（funcquestTvals。『〇〇』イベント期間限定の礼装効果・イベント特攻など）。
 * クエストの特性（QuestSpec.fieldTraits）のどれかを持つクエストでだけ効く。
 */
function buildCondition(buff: NiceFunction['buffs'][number], questTraits: number[] = []): Condition {
  const script = (buff.script ?? {}) as Record<string, unknown>
  const holder: number[] = []
  let holderNegative = false
  let holderAnd = false
  const indv = script.INDIVIDUALITIE as { id: number; negative?: boolean } | undefined
  if (indv && typeof indv.id === 'number') {
    holder.push(indv.id)
    holderNegative = !!indv.negative
  }
  for (const key of ['INDIVIDUALITIE_OR', 'INDIVIDUALITIE_AND']) {
    const list = script[key] as { id: number; negative?: boolean }[] | undefined
    if (!Array.isArray(list)) continue
    for (const t of list as { id: number; negative?: boolean }[]) holder.push(signed(t))
    if (key === 'INDIVIDUALITIE_AND') holderAnd = true
  }
  if (!holder.length) for (const id of questTraits) holder.push(id)
  const andCheck = script.checkIndvType === 1
  return {
    self: buff.ckSelfIndv.map(signed),
    selfAnd: andCheck,
    op: buff.ckOpIndv.map(signed),
    opAnd: andCheck,
    holder,
    holderNegative,
    ...(holderAnd ? { holderAnd } : {}),
    // checkIndvType 4：条件のどれか 1 つ（ＢＢドバイの「〔悪〕または〔サーヴァント以外〕」など）
    ...(script.checkIndvType === 4 ? { any: true } : {}),
  }
}

const RELATION_TYPE: Record<string, RelationOverride['type']> = {
  overwriteForce: 'force',
  // Atlas の名前と挙動が逆に見えるが、ゲームの挙動（Chaldea の実装）に合わせる
  overwriteMoreThanTarget: 'min',
  overwriteLessThanTarget: 'max',
}

/** overwriteClassRelation の script から、防御側として受けるときの上書きだけを取り出す */
function relationOverrides(buff: NiceFunction['buffs'][number]): RelationOverride[] {
  const script = (buff.script ?? {}) as { relationId?: { defSide?: Record<string, Record<string, { damageRate: number; type: string }>> } }
  const out: RelationOverride[] = []
  for (const [atkClass, defs] of Object.entries(script.relationId?.defSide ?? {}))
    for (const [defClass, d] of Object.entries(defs))
      out.push({ atkClass, defClass, rate: d.damageRate, type: RELATION_TYPE[d.type] ?? 'force' })
  return out
}

/**
 * 「～後に自分（対象）が前衛から外れる」状態を付ける function の中身（Value = 中のスキル ID）。
 * 中身は別のスキルとして定義されていて、同梱データには入らないので、Atlas で確認した ID を持つ。
 * 新しい自爆持ちが出たらここに足す。
 */
const LEAVE_BUFFS: Record<number, { mode: 'death' | 'retreat' | 'stun' | 'lossNp'; value?: number; timing: 'turnEnd' | 'afterAttack' | 'afterNp'; turns?: number; optional?: boolean }> = {
  930003: { mode: 'death', timing: 'turnEnd' }, // アンリマユ
  966262: { mode: 'death', timing: 'turnEnd' }, // ハベトロット：ターン終了時に即死
  966446: { mode: 'death', timing: 'turnEnd' }, // クー・フーリン：世界樹への生贄
  970911: { mode: 'death', timing: 'turnEnd' }, // アスカラポス：3T 後に対象が即死（ガッツ無視）
  964096: { mode: 'death', timing: 'afterAttack' }, // マンドリカルド：攻撃後にターン終了時即死
  970404: { mode: 'death', timing: 'afterAttack' },
  // 終わりのエリザベート：HP を 1 にして自焼。敵を全滅させたターンは HP1 で耐えないので、使ったターンの終わりに倒れる扱い
  970809: { mode: 'death', timing: 'turnEnd', turns: 1 },
  970937: { mode: 'death', timing: 'afterNp', turns: 3, optional: true }, // 水着リリス S3：3 ターン以内の宝具のあとに自分が即死（選択）
  970409: { mode: 'retreat', timing: 'turnEnd', turns: 1 }, // 水着クロエ：ターン終了時に控えへ退避
  966456: { mode: 'lossNp', value: 2000, timing: 'turnEnd', turns: 1 }, // オベロン「朝のひばり」：対象が NP を 20% 失う
  966458: { mode: 'stun', timing: 'turnEnd', turns: 1 }, // オベロン「夢のおわり」：対象が次のターン行動不能
}

/**
 * 「攻撃後に発動」する中身のうち、Buster 攻撃時に自身の NP を増やすもの（Value = 中のスキル ID、値は NP ゲージ 10000 = 100%）。
 * 中身は別のスキルで同梱データに無いので、Atlas で確認した ID を持つ。
 */
const BUSTER_ATTACK_NP: Record<number, number> = {
  970928: 1000, // アルトリア（強化後 S1「理想郷の騎士」）：Buster 攻撃時に NP +10%
}

/**
 * プレイヤー側は味方の HP が常に満タンとして扱うので、HP が減っていることが条件の効果は働かない。
 */
function needsLowHp(f: NiceFunction, sval: SVal): boolean {
  const script = (f.buffs?.[0]?.script ?? {}) as Record<string, unknown>
  return script.HP_LOWER !== undefined || (sval as Record<string, unknown>).TriggeredTargetHpRateRange !== undefined
}

/** 数ターン後（delayFunction）・ターン開始時・登場時に発動する状態 */
function delayedTrigger(f: NiceFunction, sval: SVal, buff: NiceFunction['buffs'][number], target: TargetKind): Effect[] | undefined {
  const phase = ({ delayFunction: 'expire', selfturnstartFunction: 'turnStart', entryFunction: 'entry' } as Record<string, 'expire' | 'turnStart' | 'entry'>)[buff.type]
  // 敵に付けるものは扱わない
  if (!phase || target === 'enemy' || target === 'enemyAll') return undefined
  const turn = num(sval.Turn, -1)
  // 数ターン後に自分が行動不能（巴御前・アルテラ・ザ・サン〔タ〕）
  if (phase === 'expire' && target === 'self' && f.sub?.some((x) => x.buffs[0]?.type === 'donotAct' && x.funcTargetType === 'self'))
    return [{ kind: 'leave', target, mode: 'stun', timing: 'turnEnd', turns: Math.max(1, turn), targetTraits: [] }]
  const effects = subEffects(f, num(sval.Value2, 1)).filter((e) => (phase === 'entry' ? e.kind === 'gainStar' : e.kind === 'gainNp' || e.kind === 'gainStar' || e.kind === 'transform' || (e.kind === 'buff' && isRelevantEffect(e))))
  if (!effects.length) return undefined
  const buffType = phase === 'expire' ? 'onDelay' : phase === 'turnStart' ? 'onTurnStart' : 'onEntry'
  return [{ kind: 'buff', target, buffType, trigger: { phase, command: false, effects }, value: 0, turn, count: phase === 'turnStart' ? num(sval.Count, -1) : -1, rate: num(sval.Rate, 1000), cond: buildCondition(buff), targetTraits: (f.functvals ?? []).map(signed), ...(buff.name ? { label: buff.name } : {}) }]
}

/** 1 つの function を、指定したパラメータ（スキルレベル等）で Effect に変換する */
export function functionToEffects(f: NiceFunction, sval: SVal | undefined): Effect[] {
  if (!sval || needsLowHp(f, sval)) return []
  const effects = rawEffects(f, sval)
  // 働くクエスト（フィールド）の条件。バフで特性の指定が無いものは、cond.holder に入れてある（働くときに見る）
  const questTraits = (f.funcquestTvals ?? []).map((t) => t.id)
  const groups = f.overWriteTvalsList?.map((g) => g.map(signed))
  const minStars = (sval as Record<string, unknown>).StarHigher
  return effects.map((e): Effect => {
    const holderHasQuest = e.kind === 'buff' && questTraits.length > 0 && questTraits.every((t) => e.cond.holder.includes(t))
    const out: Effect = {
      ...e,
      ...(questTraits.length && !holderHasQuest ? { quest: questTraits } : {}),
      ...(groups?.length ? { targetGroups: groups, ...('targetTraits' in e ? { targetTraits: [] } : {}) } : {}),
    }
    if (out.kind === 'buff' && typeof minStars === 'number' && minStars > 0) out.cond = { ...out.cond, minStars }
    return out
  })
}

const ATTACK_TRIGGER: Record<string, { phase: 'before' | 'after'; command: boolean; mainOnly?: boolean }> = {
  attackBeforeFunction: { phase: 'before', command: false },
  attackAfterFunction: { phase: 'after', command: false },
  commandattackBeforeFunction: { phase: 'before', command: true },
  commandattackAfterFunction: { phase: 'after', command: true },
  attackBeforeFunctionMainOnly: { phase: 'before', command: false, mainOnly: true },
  attackAfterFunctionMainOnly: { phase: 'after', command: false, mainOnly: true },
  commandattackBeforeFunctionMainOnly: { phase: 'before', command: true, mainOnly: true },
  commandattackAfterFunctionMainOnly: { phase: 'after', command: true, mainOnly: true },
}

/** 呼び先スキルの効果（レベルは呼び出し側の Value2）。計算に使えるものだけ */
function subEffects(f: NiceFunction, level: number): Effect[] {
  return playerEffects(f.sub ?? [], (x) => pickSval(x.svals, level - 1))
}

/** 攻撃の前後に発動する状態。〔魔弾〕の消費は別に扱うので作らない */
function attackTrigger(f: NiceFunction, sval: SVal, type: string): Pick<BuffEffect, 'buffType' | 'trigger'> | undefined {
  const kind = ATTACK_TRIGGER[type]
  if (!kind || f.sub?.some((x) => x.traitVals?.some((t) => t.id === MAGIC_BULLET))) return undefined
  const effects = subEffects(f, num(sval.Value2, 1)).filter((e) => e.kind === 'gainNp' || e.kind === 'gainStar' || e.kind === 'buff' || e.kind === 'remove')
  return effects.some((e) => e.kind !== 'remove') ? { buffType: 'onAttack', trigger: { ...kind, effects } } : undefined
}

function rawEffects(f: NiceFunction, sval: SVal): Effect[] {
  const target = mapTarget(f.funcTargetType)
  const rate = num(sval.Rate, 1000)
  const targetTraits = (f.functvals ?? []).map(signed)
  const ft = f.funcType

  if (ft === 'forceInstantDeath' || ft === 'instantDeath') {
    // 敵への即死：確殺のときだけ使う（設定 allowInstantDeath。戦闘側で判定）
    if (target === 'enemy' || target === 'enemyAll')
      return [{ kind: 'kill', target, rate, force: ft === 'forceInstantDeath', targetTraits }]
    if (target !== 'self' && target !== 'ptFirstOther' && target !== 'ptOne') return []
    return [{ kind: 'leave', target, mode: 'death', timing: 'immediate', turns: 1, targetTraits }]
  }
  if (ft === 'transformServant') return [{ kind: 'transform', target: 'self', ...(typeof sval.Value === 'number' ? { to: sval.Value } : {}) }]
  // HP の回復は扱わないが、回復を受けたときに発動する状態があるので残す
  if (ft === 'gainHp' || ft === 'gainHpPer') return target === 'enemy' || target === 'enemyAll' ? [] : [{ kind: 'heal', target }]
  if (ft === 'subState') {
    // 取り除く状態の特性が指定されている、味方向けのものだけ（弱体解除・敵の強化解除は扱わない）
    const traits = (f.traitVals ?? []).map((t) => t.id)
    if (!traits.length || target === 'enemy' || target === 'enemyAll') return []
    const max = num(sval.Value, 0)
    return [{ kind: 'remove', target, traits, ...(max > 0 ? { max } : {}) }]
  }
  if (ft === 'gainNpTargetSum') {
    // 場にいる対象の数だけ NP を増やす（Value2: 2 = 敵、3 = 敵味方全員、4 = 自分以外の全員）
    const per = num(sval.Value, 0)
    const trait = f.traitVals?.[0]?.id
    const scope = ({ 2: 'enemy', 3: 'field', 4: 'others' } as const)[num(sval.Value2, 0) as 2 | 3 | 4]
    return per > 0 && trait !== undefined && scope ? [{ kind: 'gainNp', target, value: per * 3, perTarget: { trait, value: per, scope }, rate, targetTraits }] : []
  }
  if (ft === 'gainNpFromTargets') {
    // 味方の NP を吸う（Λ）。敵のチャージを吸うもの（敵のチャージは扱わない）は何もしない
    const dep = sval as { DependFunc?: { funcType?: string; funcTargetType?: string }; DependFuncVals?: { Value?: number } }
    const value = num(dep.DependFuncVals?.Value, 0)
    return dep.DependFunc?.funcType === 'lossNp' && dep.DependFunc.funcTargetType === 'ptOther' && value > 0 ? [{ kind: 'gainNp', target, value, drain: true, rate, targetTraits }] : []
  }
  if (ft === 'gainNpIndividualSum') {
    const per = num(sval.Value, 0)
    const trait = f.traitVals?.[0]?.id
    return per > 0 && trait !== undefined ? [{ kind: 'gainNp', target, value: per * 3, perEnemy: { trait, value: per }, rate, targetTraits }] : []
  }
  if (ft === 'moveToLastSubmember') {
    return [{ kind: 'leave', target: 'self', mode: 'retreat', timing: 'immediate', turns: 1, targetTraits }]
  }
  if (ft === 'addFieldChangeToField') {
    // フィールド変化（ロウヒ S1「暗闇」など）：期間中、フィールドに特性が付き、「〇〇のフィールドで」の効果が働く
    const traits = Array.isArray(sval.FieldIndividuality) ? sval.FieldIndividuality : []
    if (!traits.length) return []
    return [{ kind: 'buff', target: 'self', buffType: 'fieldChange', value: 0, turn: num(sval.Turn, -1), count: -1, rate, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [], fieldTraits: traits }]
  }
  // フィールドにいる味方全体に付くもの（フローラの宝具）
  const toParty = ft === 'addStateShortToField' && (sval as Record<string, unknown>).FieldBuffApplyTarget === 1
  if (toParty) return rawEffects({ ...f, funcType: 'addStateShort', funcTargetType: 'ptAll' }, sval)
  if (ft === 'addState' || ft === 'addStateShort') {
    const buff = f.buffs[0]
    if (!buff) return []
    const enemySide = target === 'enemy' || target === 'enemyAll'
    // 最大 HP アップは、HP 回復と同じく「受けたとき」の判定にだけ使う
    if (buff.type === 'addMaxhp') return enemySide ? [] : [{ kind: 'heal', target }]
    // 敵単体と同じクラスになる（カズラドロップ S3）
    if (buff.type === 'overwriteBattleclass' && (sval as Record<string, unknown>).TargetEnemyClass === 1) return [{ kind: 'classChange', target: 'self', turn: num(sval.Turn, -1) }]
    const base = { kind: 'buff' as const, target, turn: num(sval.Turn, -1), count: num(sval.Count, -1), rate, cond: buildCondition(buff), targetTraits, ...(buff.name ? { label: buff.name } : {}) }
    // HP 回復・最大 HP アップを受けたときに発動する（インドラ・呼延灼）
    if (buff.type === 'functionedFunction' && (sval as { TargetFunctionIndividuality?: number[] }).TargetFunctionIndividuality?.includes(2984)) {
      const effects = subEffects(f, num(sval.Value2, 1)).filter((e) => e.kind === 'gainNp' || e.kind === 'buff')
      return effects.length ? [{ ...base, buffType: 'onHeal', value: 0, trigger: { phase: 'heal', command: false, effects } }] : []
    }
    // 宝具の前に発動する（北斎 S3）
    if (buff.type === 'npattackPrevBuff') {
      const effects = subEffects(f, num((sval as Record<string, unknown>).SkillLV, 1)).filter((e) => e.kind === 'gainNp' || e.kind === 'buff')
      return effects.length ? [{ ...base, count: -1, buffType: 'onAttack', value: 0, trigger: { phase: 'before', command: false, np: true, effects } }] : []
    }
    // 味方（キャスター）が宝具を使ったら、消費した NP に応じて自分の NP を増やす（ソロモン S2）
    if (buff.type === 'treasureDevicePostAfterFunction') {
      const gain = f.sub?.find((x) => x.funcType === 'gainNpFromOtherUsedNpValue')
      return gain ? [{ ...base, buffType: 'gainNpFromAllyNp', value: num((gain.svals[num(sval.Value2, 1) - 1] ?? gain.svals[0])?.Value, 0) }] : []
    }
    const busterNp = typeof sval.Value === 'number' && buff.type === 'attackAfterFunction' ? BUSTER_ATTACK_NP[sval.Value] : undefined
    if (busterNp !== undefined) {
      return [{ kind: 'buff', target, buffType: 'attackAfterNpBuster', value: busterNp, turn: num(sval.Turn, -1), count: num(sval.Count, -1), rate, cond: buildCondition(buff), targetTraits }]
    }
    const leave = typeof sval.Value === 'number' ? LEAVE_BUFFS[sval.Value] : undefined
    if (leave && /Function$/.test(buff.type)) {
      const eff: Effect = {
        kind: 'leave',
        target,
        mode: leave.mode,
        ...(leave.value !== undefined ? { value: leave.value } : {}),
        timing: leave.timing,
        turns: leave.turns ?? (typeof sval.Turn === 'number' && sval.Turn > 0 ? sval.Turn : 1),
        targetTraits: [],
        ...(leave.optional ? { optional: true } : {}),
      }
      return [eff]
    }
    const call = attackTrigger(f, sval, buff.type)
    if (call) {
      return [{ kind: 'buff', target, ...call, value: 0, turn: num(sval.Turn, -1), count: num(sval.Count, -1), rate, cond: buildCondition(buff), targetTraits, ...(buff.name ? { label: buff.name } : {}) }]
    }
    // 宝具の後などの自分のスタン（タマモキャット・フランケンシュタイン）：次のターンが行動不能
    if (buff.type === 'donotAct' && target === 'self' && num(sval.Turn, 1) >= 2) {
      return [{ kind: 'leave', target, mode: 'stun', timing: 'turnEnd', turns: 1, targetTraits: [] }]
    }
    const delayed = delayedTrigger(f, sval, buff, target)
    if (delayed) return delayed
    // フィールドに特性を付けるもの（エリザベート〔ハロウィン〕の宝具）
    if (buff.type === 'fieldIndividuality' && typeof sval.Value === 'number') {
      return [{ kind: 'buff', target: 'self', buffType: 'fieldChange', value: 0, turn: num(sval.Turn, -1), count: -1, rate, cond: noCond, targetTraits: [], fieldTraits: [sval.Value] }]
    }
    // ターン終了時に別のスキルで NP を増やすもの。値は呼び先（Value2 = 呼び先のレベル）から取る
    if (buff.type === 'selfturnendFunction') {
      const gain = f.sub?.find((x) => x.funcType === 'gainNp' && (x.funcTargetType === 'ptAll' || x.funcTargetType === 'self'))
      const value = gain ? num((gain.svals[num(sval.Value2, 1) - 1] ?? gain.svals[0])?.Value, 0) : 0
      if (gain && value > 0) {
        const buffType = gain.funcTargetType === 'ptAll' ? 'regainNpParty' : 'regainNp'
        return [{ kind: 'buff', target, buffType, value, turn: num(sval.Turn, -1), count: -1, rate, cond: buildCondition(buff), targetTraits, ...((buff.vals ?? []).length ? { grants: (buff.vals ?? []).map((t) => t.id) } : {}), ...(buff.name ? { label: buff.name } : {}) }]
      }
      // ターン終了時にバフやスターを付けるもの（源為朝・杉谷善住坊・スーパー青子の魔弾展開など）
      const effects = subEffects(f, num(sval.Value2, 1)).filter((e) => e.kind === 'gainStar' || (e.kind === 'gainNp' && !!e.drain) || (e.kind === 'buff' && isRelevantEffect(e)) || (e.kind === 'buff' && !!e.grants?.includes(MAGIC_BULLET)))
      if (effects.length) return [{ kind: 'buff', target, buffType: 'onTurnEnd', trigger: { phase: 'turnEnd', command: false, effects }, value: 0, turn: num(sval.Turn, -1), count: -1, rate, cond: buildCondition(buff), targetTraits, ...(buff.name ? { label: buff.name } : {}) }]
    }
    return [
      {
        kind: 'buff',
        target,
        // 魅了（donotAct の名前が「魅了」のもの。スタンも type は donotAct）は敵に特性 3012 を付ける効果として扱う
        buffType: buff.type === 'buffRate' && boostsNpDamage(buff) ? 'boostNpdamage' : buff.type === 'donotAct' && buff.name === '魅了' ? 'charm' : buff.type === 'selfturnendFunction' && buff.name === '混乱' ? 'confuse' : buff.type,
        value: num(sval.Value, 0),
        turn: num(sval.Turn, -1),
        count: num(sval.Count, -1),
        rate,
        cond: buildCondition(
          buff,
          (f.funcquestTvals ?? []).map((t) => t.id),
        ),
        // スキルランクアップの対象の特性は、付ける相手の絞り込みにだけ使う値なので見ない
        targetTraits: buff.type === 'skillRankUp' ? [] : targetTraits,
        ...((buff.vals ?? []).length ? { grants: (buff.vals ?? []).map((t) => t.id) } : {}),
        ...(buff.type === 'overwriteClassRelation' ? { relations: relationOverrides(buff) } : {}),
        ...(buff.name && forPlayer(f) ? { label: buff.name } : {}),
      },
    ]
  }
  if (ft === 'moveState') {
    // 呪い解除（subState・特性 3026）で取り除いた呪いを自分に移す（ヴァン・ゴッホ S3）。ほかの状態の移動は未対応
    const dep = (sval as { DependFunc?: { traitVals?: { id: number }[] } }).DependFunc
    if (!dep?.traitVals?.some((t) => t.id === 3026)) return []
    return [{ kind: 'buff', target: 'self', buffType: 'absorbCurse', value: 0, turn: 10, count: -1, rate, cond: buildCondition({ type: 'absorbCurse', ckSelfIndv: [], ckOpIndv: [] } as never), targetTraits: [] }]
  }
  if (ft === 'gainNpBuffIndividualSum') {
    // 呪い（reduceHp）の数だけ NP を増やす。ほかの特性の数え上げは未対応（呪い以外は空）
    const per = num(sval.Value, 0)
    return per > 0 ? [{ kind: 'gainNp', target, value: per * 5, perCurse: per, rate, targetTraits }] : []
  }
  if (ft === 'gainNp' || ft === 'lossNp') {
    return [{ kind: ft, target, value: num(sval.Value, 0), rate, targetTraits }]
  }
  if (ft === 'gainMultiplyNp') return [{ kind: 'mulNp', target, value: num(sval.Value, 0), rate, targetTraits }]
  if (ft === 'gainStar') return [{ kind: 'gainStar', target, value: num(sval.Value, 0) }]
  if (ft === 'shortenSkill') {
    // Value2 = 縮めるスキルの番号（マシュの聖剣装填は 2 番だけ）
    const only = num((sval as Record<string, unknown>).Value2, 0)
    return [{ kind: 'shortenSkill', target, value: num(sval.Value, 0), ...(only > 0 ? { slot: only - 1 } : {}) }]
  }
  if (ft === 'damageNpBattlePointPhase') {
    return [
      {
        kind: 'damage',
        target: target === 'enemyAll' ? 'enemyAll' : 'enemy',
        funcType: ft,
        multiplier: num(sval.Value, 0),
        pierce: false,
        bpPhase: { base: num(sval.Value2, 1000), per: num(sval.Correction, 0) },
      },
    ]
  }
  if (ft.startsWith('damageNp')) {
    const eff: Effect = {
      kind: 'damage',
      target: target === 'enemyAll' ? 'enemyAll' : 'enemy',
      funcType: ft,
      multiplier: num(sval.Value, 0),
      pierce: ft === 'damageNpPierce',
    }
    // 特攻：対象特性を持つ敵へ Correction 倍。複雑な条件の特攻は保守的に無視する
    // damageNpStateIndividualFix は「その状態（バフ）の特性を持つ敵」への特攻（魅了 3012 など。シミュレータが付けた特性だけ見る）
    const sum = sval as { TargetList?: number[]; ParamAddMaxCount?: number }
    if (ft === 'damageNpIndividualSum' && sval.Target === 0 && sum.TargetList?.length && typeof sval.Correction === 'number') {
      eff.countBonus = { traits: sum.TargetList, base: num(sval.Value2, 1000), per: sval.Correction, max: sum.ParamAddMaxCount ?? 99 }
    }
    if ((ft === 'damageNpIndividual' || ft === 'damageNpStateIndividualFix') && typeof sval.Target === 'number' && typeof sval.Correction === 'number') {
      eff.superTrait = sval.Target
      eff.superCorrection = sval.Correction
    }
    return [eff]
  }
  return []
}

export function isRelevantEffect(e: Effect): boolean {
  switch (e.kind) {
    case 'transform':
    case 'remove':
    case 'npChange':
    case 'classChange':
    case 'heal':
      return false
    case 'gainNp':
    case 'lossNp':
    case 'mulNp':
      return e.target !== 'enemy' && e.target !== 'enemyAll' && e.target !== 'unsupported'
    case 'gainStar':
      return false
    case 'shortenSkill':
      return true
    case 'leave':
      return false
    case 'kill':
      return true
    case 'damage':
      return true
    case 'buff':
      if (e.target === 'enemy' || e.target === 'enemyAll') return ENEMY_BUFF_TYPES.has(e.buffType)
      if (e.target === 'unsupported') return false
      return ALLY_BUFF_TYPES.has(e.buffType)
  }
}

/**
 * ランダムに発生する効果の選択（情報欄の「その他」で決める）。何も選ばなければ、どれも発動しない。
 * キー `${スキルや宝具の ID}` = 候補（ActSet）から選んだ番号、`${ID}p` = 確率の効果を発動する（1）
 */
export type RandomPicks = Record<string, number>

/** 確率で発生する効果か（即死は別の仕組みで扱う） */
function isChance(f: NiceFunction, sval: SVal): boolean {
  const rate = num(sval.Rate, 1000)
  return rate > 0 && rate < 1000 && !/instantDeath/i.test(f.funcType)
}

/** 選択に合わせた sval。発動しない効果は undefined */
function pickRandom(f: NiceFunction, sval: SVal | undefined, id: number, picks?: RandomPicks, usual?: number): SVal | undefined {
  if (!sval) return undefined
  if (sval.ActSet) {
    // 指定が無ければ、ほぼ必ず出る候補（usual）を使う
    if (sval.ActSet !== (picks?.[`${id}`] || usual)) return undefined
  }
  if (!isChance(f, sval)) return sval
  return picks?.[`${id}p`] ? { ...sval, Rate: 1000 } : undefined
}

const SET_LABEL: Record<string, string> = { gainNp: 'NP増加', gainStar: 'スター獲得', gainHp: 'HP回復' }

/** その「スキルや宝具」でランダムに発生する効果。sets は候補から 1 つ選ぶ型、chance は確率型があるか */
export function randomChoices(functions: NiceFunction[], level: number): { sets: { value: number; label: string }[]; chance: boolean } {
  const sets = new Map<number, Set<string>>()
  let chance = false
  for (const f of functions) {
    const sval = pickSval(f.svals, level - 1)
    if (!sval || f.funcType === 'displayBuffstring' || !forPlayer(f)) continue
    const act = Number(sval.ActSet ?? 0)
    if (act) {
      const enemy = f.funcTargetType.startsWith('enemy')
      const label = f.buffs[0]?.name || SET_LABEL[f.funcType]
      if (!sets.has(act)) sets.set(act, new Set())
      if (label) sets.get(act)!.add(enemy && f.buffs[0] ? `敵の${label}` : label)
    } else if (isChance(f, sval) && functionToEffects(f, { ...sval, Rate: 1000 }).some((e) => e.kind === 'gainStar' || isRelevantEffect(e))) chance = true
  }
  return { sets: [...sets].sort((a, b) => a[0] - b[0]).map(([value, names]) => ({ value, label: [...names].join('・') || `候補 ${value}` })), chance }
}

/**
 * スキル・宝具の効果の並びを、プレイヤーが使うときの Effect にする（敵が使うとき専用の効果は除く）。
 * 「前の効果が成功したときだけ」（TriggeredFuncPosition）があるときは、何番目の効果かも残す。
 */
export function playerEffects(functions: NiceFunction[], sval: (f: NiceFunction) => SVal | undefined): Effect[] {
  const position = (f: NiceFunction) => (f.svals?.[0] as Record<string, unknown> | undefined)?.TriggeredFuncPosition
  const chained = functions.some((f) => forPlayer(f) && typeof position(f) === 'number')
  return functions.flatMap((f, i) => {
    if (!forPlayer(f)) return []
    const pick = (f.svals?.[0] as Record<string, unknown> | undefined)?.ActSelectIndex
    // 任意効果（水着リリス S3）は、選択肢ではなく「任意効果」の指定で扱う
    const list = functionToEffects(f, sval(f)).map((e): Effect => (typeof pick === 'number' && !(e.kind === 'leave' && e.optional) ? { ...e, pick } : e))
    if (!chained) return list
    // 表示だけの効果を条件にしているもの（フローラの宝具）は、いつも働く
    const at = position(f)
    const after = typeof at === 'number' && functions[Math.abs(at) - 1]?.funcType === 'displayBuffstring' ? undefined : at
    return list.map((e): Effect => ({ ...e, fn: i + 1, ...(typeof after === 'number' && after !== 0 ? { after } : {}) }))
  })
}

function skillEffects(skill: NiceSkill, level: number, picks?: RandomPicks): Effect[] {
  const act = skill.actIndividuality?.map((t) => t.id)
  // ほぼ必ず出る候補（重み 90% 以上。紅閻魔の通常の配膳）。重みは組のどれか 1 つの効果にだけ付いている
  const usual = skill.functions.map((f) => f.svals[0]).find((v) => Number(v?.ActSetWeight ?? 0) >= 90)?.ActSet
  const out = playerEffects(skill.functions, (f) => pickRandom(f, pickSval(f.svals, level - 1), skill.id, picks, Number(usual) || undefined))
  return act?.length ? out.map((e): Effect => ({ ...e, act })) : out
}

const noCond: Condition = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const cardUp = (value: number, trait: number): BuffEffect => ({
  kind: 'buff', target: 'self', buffType: 'upCommandall', value, turn: 1, count: 1, rate: 1000, cond: { ...noCond, self: [trait] }, targetTraits: [],
})
/**
 * ブレイブチェイン成立時に発動するグランドボードの効果（confirmCommandFunction の Value = スキル ID。スキルの中身は同梱データに無いので、
 * ここに説明文どおりの効果を書く）。他のクラスのものが必要になったら足す。
 */
const BRAVE_CHAIN_SKILLS: Record<number, BuffEffect[]> = {
  // 魔力放出（剣）：Quick・Arts・Buster の威力 +50%（各 1 回）、Extra Attack の威力 +100%（1 回）
  5009001: [cardUp(500, CARD_TRAIT.quick), cardUp(500, CARD_TRAIT.arts), cardUp(500, CARD_TRAIT.buster), cardUp(1000, CARD_TRAIT.extra)],
}

/**
 * グランドスコア（グランドボードの効果）。効果量は解放数に応じて「基本値〜基本値＋CondParamRangeMaxValue」で増えるので、
 * 全解放（最大）として扱う（クラススコアを全解放として扱うのと同じ）。
 */
function skillEffectsMaxRange(skill: NiceSkill, level: number): Effect[] {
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

const CARD_LABEL: Record<string, string> = { '1': 'Arts', '2': 'Buster', '3': 'Quick' }

type NiceNp = NiceServant['noblePhantasms'][number]
type NpRange = 'all' | 'one' | 'support'
const RANGE_LABEL: Record<NpRange, string> = { all: '全体', one: '単体', support: '補助' }

/** 宝具の対象範囲 */
function npRange(np: NiceNp): NpRange {
  const f = np.functions.find((x) => x.funcType.startsWith('damageNp'))
  return !f ? 'support' : f.funcTargetType === 'enemyAll' ? 'all' : 'one'
}

/** 宝具の既定（優先度が最も高い宝具） */
function defaultNp(svt: NiceServant) {
  const list = [...svt.noblePhantasms].filter((np) => CARD_ID_TO_TYPE[np.card]).sort((a, b) => b.priority - a.priority || b.id - a.id)
  // 開始時に〔月下〕（全体攻撃の宝具タイプ）になる騎（玉兎）は全体の方
  const moon = svt.classPassive.some((s) => s.functions.some((f) => f.buffs[0]?.type === 'tdTypeChangeArts' && f.buffs[0].vals?.some((t) => t.id === 3122)))
  return (moon ? list.find((np) => npRange(np) === 'all') : undefined) ?? list[0]
}

/** 宝具タイプ（カードの色と対象範囲）ごとの宝具。同じ組は優先度、次に威力の高いもの */
function npTypes(svt: NiceServant): NiceNp[] {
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

/** 選択肢で中身が変わる（計算に関係する）効果か */
const choiceMatters = (e: Effect) => isRelevantEffect(e) || e.kind === 'gainStar' || e.kind === 'transform' || e.kind === 'npChange'

/** 選択式のスキル（ActSelectIndex）の選択肢。計算に関係する違いが無ければ undefined */
function skillChoices(skill: NiceSkill, effects: Effect[]): SkillSpec['choices'] {
  if (!effects.some((e) => e.pick !== undefined && choiceMatters(e))) return undefined
  const names = skill.script?.SelectAddInfo?.at(-1)?.btn?.map((b) => b.name) ?? []
  const act = (f: NiceFunction) => (f.svals?.[0] as Record<string, unknown> | undefined)?.ActSelectIndex
  const count = Math.max(names.length, ...effects.map((e) => (e.pick ?? -1) + 1))
  return Array.from({ length: count }, (_, i) => {
    const own = skill.functions.filter((f) => forPlayer(f) && act(f) === i)
    const stars = own.find((f) => f.funcType === 'lossStar')?.svals[0]?.Value
    const label = names[i] || [...new Set(own.map((f) => f.buffs[0]?.name).filter(Boolean))].join('・') || (own.length ? `効果 ${i + 1}` : '通常')
    return { label, ...(stars ? { needStars: stars } : {}) }
  })
}

export function toSkillSpec(owner: 'svt' | 'mc', slot: number, skill: NiceSkill, level: number, picks?: RandomPicks): SkillSpec {
  const effects = skillEffects(skill, level, picks)
  const choices = skillChoices(skill, effects)
  const ranks = skill.ranks?.map((functions) => skillEffects({ ...skill, functions }, level, picks))
  const cd = skill.coolDown[Math.min(level, skill.coolDown.length) - 1] ?? 99
  const needNp = skill.script?.NP_HIGHER?.[Math.min(level, skill.script.NP_HIGHER.length) - 1]
  const needStars = skill.script?.STAR_HIGHER?.[Math.min(level, skill.script.STAR_HIGHER.length) - 1]
  return {
    owner,
    slot,
    name: skill.name,
    tip: skillTip(skill, level),
    ...(needNp ? { needGauge: needNp * 100 } : {}),
    ...(needStars ? { needStars } : {}),
    ...(skill.icon ? { icon: skill.icon } : {}),
    cooldown: cd,
    effects,
    relevant: effects.some(isRelevantEffect),
    needsTarget: effects.some((e) => e.target === 'ptOne'),
    ...(choices ? { choices } : {}),
    ...(ranks?.length ? { ranks, ...(skill.functions.some((f) => f.buffs[0]?.type === 'skillRankUp') ? { rankLoop: true } : {}) } : {}),
    ...(skill.functions.some((f) => f.funcType === 'replaceMember') ? { orderChange: true } : {}),
    // 味方への効果の対象（HP 回復・解除など、探索に使わない効果も含む。マスター好感度の「マスタースキルの対象」用）
    ...(skill.functions.some((f) => f.funcTargetType === 'ptAll') ? { allyTarget: 'all' as const } : skill.functions.some((f) => f.funcTargetType === 'ptOne') ? { allyTarget: 'one' as const } : {}),
  }
}

export interface ServantBuild {
  level: number
  npLevel: number
  skillLevels: [number, number, number]
  /** アペンドスキル 1〜5 のレベル（0 = 未開放） */
  appendLevels: number[]
  fouAtk: number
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
const CE_COST: Record<number, number> = { 5: 12, 4: 9, 3: 5, 2: 3, 1: 1 }

/** buffRate（バフ強化）の対象が「宝具威力アップ」（バフ特性 3030）か */
function boostsNpDamage(buff: { script?: Record<string, unknown> }): boolean {
  const list = buff.script?.UpBuffRateBuffIndiv
  return Array.isArray(list) && list.some((x) => (x as { id?: number })?.id === 3030)
}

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
      const moon = f.buffs[0].vals?.some((t) => t.id === 3122)
      const sun = f.buffs[0].vals?.some((t) => t.id === 3121)
      const np = types.find((n) => npRange(n) === (moon ? 'all' : 'one'))
      const pick = Number(f.svals[0]?.ActSelectIndex ?? 0)
      if (!np) continue
      add(np, num(f.svals[0]?.Turn, -1), pick)
      const count = Math.max(sk.choices?.length ?? 0, pick + 1)
      const label = sun ? '日輪（単体）' : moon ? '月下（全体）' : '単体化する'
      sk.choices = Array.from({ length: count }, (_, k) => (k === pick ? { label } : (sk.choices?.[k] ?? { label: '通常' })))
    }
  })
  for (const sk of skills) if (sk.choices) sk.defaultPick = defaultPick(sk, np.card, npChoice && npRange(npChoice))

  const passives: Effect[] = []
  // 常時効果は、計算に関係するものだけ画面に出せるように出どころの印を付ける
  const shown = (effects: Effect[], passive: PassiveSource) => effects.map((e): Effect => (e.kind === 'buff' && isRelevantEffect(e) ? { ...e, passive } : e))
  for (const p of svt.classPassive) passives.push(...shown(skillEffects(p, 1), { kind: 'class', icon: p.icon }))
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

/**
 * 礼装の 1 回の限界突破で上がるレベル上限（★1〜3 は 10、★4 は 15、★5 は 20）。
 * 4 回で最大レベル（lvMax）になるので、凸数 n の上限は lvMax - (4 - n) × これ
 */
export function ceLimitStep(e: EquipSummary): number {
  return e.rarity >= 5 ? 20 : e.rarity === 4 ? 15 : 10
}

/** 凸数ごとのレベル上限。レベルが 1 固定（lvMax 1）の礼装は凸の概念が無いので undefined */
export function ceLevelCaps(e: EquipSummary): number[] | undefined {
  const max = e.lvMax ?? e.atkGrowth?.length
  if (!max || max <= 1) return undefined
  const step = ceLimitStep(e)
  return [0, 1, 2, 3, 4].map((n) => max - (4 - n) * step)
}

/** レベル上限から凸数を出す（表に無い上限なら undefined） */
export function ceLimitFromCap(e: EquipSummary, cap: number): number | undefined {
  const i = ceLevelCaps(e)?.indexOf(cap)
  return i === undefined || i < 0 ? undefined : i
}

/** このレベルなら限凸しかありえないか（3 凸の上限を超えている） */
export function ceLevelNeedsMlb(e: EquipSummary, level: number): boolean {
  const caps = ceLevelCaps(e)
  return !!caps && level > caps[3]
}

/** このレベルにするのに最低限必要な凸数 */
export function ceLimitForLevel(e: EquipSummary, level: number): number {
  const caps = ceLevelCaps(e)
  if (!caps) return 0
  const i = caps.findIndex((c) => level <= c)
  return i < 0 ? 4 : i
}

/**
 * 新しく登録するときの凸数とレベル。★4・★5（と★1〜3 のイベント礼装）は ceHigh（既定：未凸の最大レベル）、
 * それ以外の★1〜3 は ceLow（既定：限凸の Lv1）
 */
export function defaultCeState(e: EquipSummary, d: AddDefaults = DEFAULT_ADD): { limit: number; level: number } {
  const caps = ceLevelCaps(e)
  if (!caps) return { limit: 0, level: 1 }
  const c = e.rarity <= 3 && !e.event ? d.ceLow : d.ceHigh
  const limit = c.mlb ? 4 : 0
  return { limit, level: c.level === 'max' ? caps[limit] : 1 }
}

/** レベルが未設定の（古い）登録の既定のレベル（限凸は最大レベル、未凸は Lv1） */
export function defaultCeLevel(e: EquipSummary, mlb: boolean): number {
  return mlb ? (e.lvMax ?? e.atkGrowth?.length ?? 1) : 1
}

/** 礼装のレベルでの ATK。表が無ければ（古いキャッシュ）凸済みは最大、未凸は Lv1 の値 */
export function ceAtk(e: EquipSummary, mlb: boolean, level?: number): number {
  const g = e.atkGrowth
  if (!g?.length) return mlb ? e.atkMax : e.atkBase
  const lv = Math.min(Math.max(Math.round(level ?? defaultCeLevel(e, mlb)), 1), g.length)
  return g[lv - 1]
}

/** 礼装のスキルは凸状態（condLimitCount）ごとに別スキルなので、該当するものを選ぶ */
export function buildCe(e: EquipSummary, mlb: boolean, level?: number): CeSpec {
  const limit = mlb ? 4 : 0
  // 同じ番号でも、働くクエスト（イベント）が違う効果（『〇〇』限定・『復刻版:〇〇』限定）は別々に残す
  const byNum = new Map<string, NiceSkill>()
  for (const s of e.skills) {
    if ((s.condLimitCount ?? 0) > limit) continue
    const quests = s.functions.flatMap((f) => (f.funcquestTvals ?? []).map((t) => t.id)).join(',')
    const key = `${s.num}:${quests}`
    const cur = byNum.get(key)
    if (!cur || (s.condLimitCount ?? 0) > (cur.condLimitCount ?? 0) || s.priority > cur.priority) byNum.set(key, s)
  }
  const effects: Effect[] = []
  for (const s of byNum.values()) effects.push(...skillEffects(s, 1).map((x): Effect => (x.kind === 'buff' ? { ...x, passive: { kind: 'ce', icon: e.face } } : x)))
  const atk = ceAtk(e, mlb, level)
  return {
    key: `ce:${e.id}:${mlb ? 'mlb' : 'nlb'}:${atk}`,
    equipId: e.id,
    name: e.name,
    face: e.face,
    atk,
    cost: e.cost ?? CE_COST[e.rarity] ?? 12,
    mlb,
    effects,
    relevant: effects.some(isRelevantEffect),
  }
}

export function buildMc(mc: { id: number; name: string; icon?: string; skills: NiceSkill[] }, level: number): McSpec {
  const skillLv = Math.min(Math.max(level, 1), 10)
  return {
    key: `mc:${mc.id}`,
    mcId: mc.id,
    name: mc.name,
    icon: mc.icon,
    level,
    skills: [...mc.skills]
      .sort((a, b) => a.num - b.num)
      .map((s, i) => toSkillSpec('mc', i, s, skillLv)),
  }
}
