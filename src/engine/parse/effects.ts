import { effectIcons } from '../../data/effectIndex'
import type { NiceFunction, SVal } from '../../data/atlasTypes'
import { buffValue, forPlayer } from '../describe'
import { MAGIC_BULLET, type BuffEffect, type CardType, type Condition, type Effect, type RelationOverride, type TargetKind } from '../types'

/** 条件なし */
export const noCond: Condition = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }

/** buffRate（バフ強化）の対象が「宝具威力アップ」（バフ特性 3030）か */
function boostsNpDamage(buff: { script?: Record<string, unknown> }): boolean {
  const list = buff.script?.UpBuffRateBuffIndiv
  return Array.isArray(list) && list.some((x) => (x as { id?: number })?.id === 3030)
}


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
export function mapTarget(t: string): TargetKind {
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
export function pickSval(list: SVal[] | undefined, index: number): SVal | undefined {
  if (!list || list.length === 0) return undefined
  return list[Math.min(Math.max(index, 0), list.length - 1)]
}
export function num(v: unknown, fallback: number): number {
  return typeof v === 'number' ? v : fallback
}
export const signed = (t: { id: number; negative?: boolean }) => (t.negative ? -t.id : t.id)
/**
 * questTraits：その効果が働くクエストの特性（funcquestTvals。『〇〇』イベント期間限定の礼装効果・イベント特攻など）。
 * クエストの特性（QuestSpec.fieldTraits）のどれかを持つクエストでだけ効く。
 */
export function buildCondition(buff: NiceFunction['buffs'][number], questTraits: number[] = []): Condition {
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
export const RELATION_TYPE: Record<string, RelationOverride['type']> = {
  overwriteForce: 'force',
  // Atlas の名前と挙動が逆に見えるが、ゲームの挙動（Chaldea の実装）に合わせる
  overwriteMoreThanTarget: 'min',
  overwriteLessThanTarget: 'max',
}
/** overwriteClassRelation の script から、防御側として受けるときの上書きだけを取り出す */
export function relationOverrides(buff: NiceFunction['buffs'][number]): RelationOverride[] {
  const script = (buff.script ?? {}) as { relationId?: { defSide?: Record<string, Record<string, { damageRate: number; type: string} >>} } 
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
export const LEAVE_BUFFS: Record<number, { mode: 'death' | 'retreat' | 'stun' | 'lossNp'; value?: number; timing: 'turnEnd' | 'afterAttack' | 'afterNp'; turns?: number; optional?: boolean} > = {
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
export const BUSTER_ATTACK_NP: Record<number, number> = {
  970928: 1000, // アルトリア（強化後 S1「理想郷の騎士」）：Buster 攻撃時に NP +10%
}
/**
 * プレイヤー側は味方の HP が常に満タンとして扱うので、HP が減っていることが条件の効果は働かない。
 */
export function needsLowHp(f: NiceFunction, sval: SVal): boolean {
  const script = (f.buffs?.[0]?.script ?? {}) as Record<string, unknown>
  return script.HP_LOWER !== undefined || (sval as Record<string, unknown>).TriggeredTargetHpRateRange !== undefined
}
/** 数ターン後（delayFunction）・ターン開始時・登場時に発動する状態 */
export function delayedTrigger(f: NiceFunction, sval: SVal, buff: NiceFunction['buffs'][number], target: TargetKind): Effect[] | undefined {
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
export const ATTACK_TRIGGER: Record<string, { phase: 'before' | 'after'; command: boolean; mainOnly?: boolean} > = {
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

export function subEffects(f: NiceFunction, level: number): Effect[] {
  return playerEffects(f.sub ?? [], (x) => pickSval(x.svals, level - 1))
}
/** 攻撃の前後に発動する状態。〔魔弾〕の消費は別に扱うので作らない */
export function attackTrigger(f: NiceFunction, sval: SVal, type: string): Pick<BuffEffect, 'buffType' | 'trigger'> | undefined {
  const kind = ATTACK_TRIGGER[type]
  if (!kind || f.sub?.some((x) => x.traitVals?.some((t) => t.id === MAGIC_BULLET))) return undefined
  const effects = subEffects(f, num(sval.Value2, 1)).filter((e) => e.kind === 'gainNp' || e.kind === 'gainStar' || e.kind === 'buff' || e.kind === 'remove')
  return effects.some((e) => e.kind !== 'remove') ? { buffType: 'onAttack', trigger: { ...kind, effects } } : undefined
}
export function rawEffects(f: NiceFunction, sval: SVal): Effect[] {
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
  // 回復量はクエスト計算の HP に使う。回復を受けたときに発動する状態もある
  if (ft === 'gainHp' || ft === 'gainHpPer') return target === 'enemy' || target === 'enemyAll' ? [] : [{ kind: 'heal', target, value: num(sval.Value, 0), ...(ft === 'gainHpPer' ? { per: true } : {}) }]
  if (ft === 'lossHp' || ft === 'lossHpSafe') return target === 'enemy' || target === 'enemyAll' || rate < 1000 ? [] : [{ kind: 'heal', target, value: -num(sval.Value, 0) }]
  if (ft === 'delayNpturn' || ft === 'hastenNpturn') {
    const value = num(sval.Value, 0)
    return target === 'enemy' || target === 'enemyAll' ? [{ kind: 'charge', target, value: ft === 'delayNpturn' ? -value : value, rate }] : []
  }
  if (ft === 'subState') {
    // 取り除く状態の特性が指定されている、味方向けのものだけ（弱体解除・敵の強化解除は扱わない）
    const traits = (f.traitVals ?? []).map((t) => t.id)
    if (!traits.length) return []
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
    const dep = sval as { DependFunc?: { funcType?: string; funcTargetType?: string} ; DependFuncVals?: { Value?: number} } 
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
    if (buff.type === 'addMaxhp') return enemySide ? [] : [{ kind: 'heal', target, value: num(sval.Value, 0), maxUp: true, turn: num(sval.Turn, -1) }]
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
          (f.funcquestTvals ?? []).map((t) => t.id)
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
    const dep = (sval as { DependFunc?: { traitVals?: { id: number }[]} } ).DependFunc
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
    const sum = sval as { TargetList?: number[]; ParamAddMaxCount?: number} 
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
    case 'charge':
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
export function isChance(f: NiceFunction, sval: SVal): boolean {
  const rate = num(sval.Rate, 1000)
  return rate > 0 && rate < 1000 && !/instantDeath/i.test(f.funcType)
}
/** 選択に合わせた sval。発動しない効果は undefined */
export function pickRandom(f: NiceFunction, sval: SVal | undefined, id: number, picks?: RandomPicks, usual?: number): SVal | undefined {
  if (!sval) return undefined
  if (sval.ActSet) {
    // 指定が無ければ、ほぼ必ず出る候補（usual）を使う
    if (sval.ActSet !== (picks?.[`${id}`] || usual)) return undefined
  }
  if (!isChance(f, sval)) return sval
  return picks?.[`${id}p`] ? { ...sval, Rate: 1000 } : undefined
}
export const SET_LABEL: Record<string, string> = { gainNp: 'NP増加', gainStar: 'スター獲得', gainHp: 'HP回復' }
/** 候補の名前に添える値（NP・バフの量） */
function setValue(f: NiceFunction, sval: SVal): string {
  if (f.funcType === 'gainNp') return `${num(sval.Value, 0) / 100}%`
  if (f.funcType === 'gainStar') return `${num(sval.Value, 0)}個`
  const type = f.buffs[0]?.type
  return type ? buffValue(type, num(sval.Value, 0)) : ''
}
/** その「スキルや宝具」でランダムに発生する効果。sets は候補から 1 つ選ぶ型、chance は確率型があるか */

export function randomChoices(functions: NiceFunction[], level: number): { sets: { value: number; label: string; icons: number[] }[]; chance: boolean } {
  const sets = new Map<number, Set<string>>()
  const own = new Map<number, NiceFunction[]>()
  let chance = false
  for (const f of functions) {
    const sval = pickSval(f.svals, level - 1)
    if (!sval || f.funcType === 'displayBuffstring' || !forPlayer(f)) continue
    const act = Number(sval.ActSet ?? 0)
    if (act) {
      const enemy = f.funcTargetType.startsWith('enemy')
      const name = f.buffs[0]?.name || SET_LABEL[f.funcType]
      const value = setValue(f, sval)
      const label = name && value ? `${name}${value}` : name
      if (!sets.has(act)) sets.set(act, new Set())
      own.set(act, [...(own.get(act) ?? []), f])
      if (label) sets.get(act)!.add(enemy && f.buffs[0] ? `敵の${label}` : label)
    } else if (isChance(f, sval) && functionToEffects(f, { ...sval, Rate: 1000 }).some((e) => e.kind === 'gainStar' || isRelevantEffect(e))) chance = true
  }
  return { sets: [...sets].sort((a, b) => a[0] - b[0]).map(([value, names]) => ({ value, label: [...names].join('・') || `候補 ${value}`, icons: effectIcons(own.get(value) ?? []) })), chance }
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
