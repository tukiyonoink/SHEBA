// 手動のクエスト計算：選んだ手順（スキル・対象・カード 3 枚）を、探索と同じシミュレータで順に実行する。
import { maxHp } from '../engine/attack'
import { Battle } from '../engine/battle'
import { endEnemyTurn, enemyAct, hpTurnEnd, type EnemyHit, type EnemyHits } from '../engine/enemyTurn'
import { STAR_CRIT, type ActiveBuff, type CommandRecord, type CommandPick, type EnemyState } from '../engine/battleTypes'
import {
  CARD_TRAIT,
  MAGIC_BULLET,
  type CardMod,
  type CardType,
  type CeSpec,
  type McSpec,
  type QuestSpec,
  type Relations,
  type SimOptions,
  type UnitSpec,
} from '../engine/types'

/** 令呪（NP 100%）を表す手順の slot（actor は 'mc'） */
export const SEAL_SLOT = 9
export const MAX_SEALS = 3

/** 騎は uid で指す（編成を並べ替えても手順が壊れないように） */
export interface QcSkill {
  actor: string | 'mc'
  slot: number
  target?: string
  swapIn?: string
  /** 任意効果（水着リリス S3 など）を発動する */
  choose?: boolean
  /** 選択式のスキルで選んだ番号 */
  pick?: number
  /** 使ったときに狙っていた敵（wave の敵の番号） */
  enemy: number
}

export interface QcCard {
  actor: string
  card: CardType | 'np'
  crit?: boolean
  /** 同じ色の何枚目の札か（画面で押した札を使用済みにするため） */
  k?: number
  /** 並びには残すが、攻撃しない（手順の目のボタン） */
  off?: boolean
  /** 刻印したコマンドコード・カード強化（画面側で、騎の札ごとの設定から入れる） */
  mod?: CardMod
}

/** 手で足すバフ・デバフの項目。value は画面の値（scale を掛けて戦闘の値にする） */
export interface ManualItem {
  key: string
  label: string
  buffType: string
  /** 1 = そのまま（固定値・段階）、10 = ％ を千分率にする */
  scale: number
  unit: string
  /** この色のカード（宝具を含む）の攻撃にだけ働く */
  card?: CardType
}
const pctItem = (key: string, label: string, buffType: string, card?: CardType): ManualItem => ({ key, label, buffType, card, scale: 10, unit: '%' })
const flatItem = (key: string, label: string, buffType: string, unit = ''): ManualItem => ({ key, label, buffType, scale: 1, unit })

export const MANUAL_ALLY: ManualItem[] = [
  pctItem('atk', '攻撃力', 'upAtk'),
  pctItem('buster', 'Buster性能', 'upCommandall', 'buster'),
  pctItem('arts', 'Arts性能', 'upCommandall', 'arts'),
  pctItem('quick', 'Quick性能', 'upCommandall', 'quick'),
  pctItem('np', '宝具威力', 'upNpdamage'),
  pctItem('power', '威力・特攻', 'upDamage'),
  pctItem('crit', 'クリ威力', 'upCriticaldamage'),
  pctItem('npGain', 'NP獲得量', 'upDropnp'),
  pctItem('star', 'スター発生率', 'upDropstar'),
  flatItem('flat', '与ダメージ加算', 'addDamage'),
  flatItem('oc', 'OCアップ', 'upChagetd', '段'),
  pctItem('defUp', '防御力', 'upDefence'),
  flatItem('cut', '被ダメージ軽減', 'subSelfdamage'),
]
/** 敵に足すもの。プラスが「下がる」向き（受けるダメージが増える） */
export const MANUAL_ENEMY: ManualItem[] = [
  pctItem('def', '防御力ダウン', 'downDefence'),
  pctItem('atkDown', '攻撃力ダウン', 'downAtk'),
  pctItem('buster', 'Buster耐性ダウン', 'downDefencecommandall', 'buster'),
  pctItem('arts', 'Arts耐性ダウン', 'downDefencecommandall', 'arts'),
  pctItem('quick', 'Quick耐性ダウン', 'downDefencecommandall', 'quick'),
  pctItem('np', '宝具耐性ダウン', 'downDefenceNpdamage'),
  pctItem('special', '特殊耐性ダウン', 'downSpecialdefence'),
  flatItem('flat', '被ダメージ加算', 'addSelfdamage'),
]
/** 項目の key → 値（0 や未指定は付けない） */
export type ManualValues = Record<string, number>

function manualBuffs(values: ManualValues | undefined, items: ManualItem[], side: 'ally' | 'enemy'): ActiveBuff[] {
  return items.flatMap((it) => {
    const v = values?.[it.key]
    if (!v) return []
    const trait = it.card ? [CARD_TRAIT[it.card]] : []
    // 色の条件は、味方なら自分（カード）側、敵なら相手（カード）側の特性で見る
    const cond = { self: side === 'ally' ? trait : [], selfAnd: false, op: side === 'enemy' ? trait : [], opAnd: false, holder: [], holderNegative: false }
    return [{ buffType: it.buffType, value: Math.round(v * it.scale), until: Infinity, count: -1, cond, label: it.label, manual: true }]
  })
}

/** 敵の行動 1 回。enemy は wave の敵の番号、target は騎の uid（無ければターゲット集中か先頭） */
export interface QcEnemyAction {
  enemy: number
  kind: 'attack' | 'skill' | 'np'
  /** 通常攻撃のカードの色 */
  card?: CardType
  crit?: boolean
  /** スキル番号（0〜2） */
  skill?: number
  target?: string
}

export interface QcTurn {
  /** このターンにだけ手で足すバフ・デバフ（キーは騎の uid、敵は `e番号`。`all` = 味方全体、`foes` = 敵全体） */
  manual?: Record<string, ManualValues>
  /** 画面でターンを見分ける番号（追加・削除のアニメーション用） */
  id?: string
  wave: number
  skills: QcSkill[]
  cards: QcCard[]
  /** 攻撃で狙う敵（wave の敵の番号） */
  target: number
  /** このターンの後の、敵のターンの行動（同じ wave に次のターンがあるときだけ使う） */
  enemyActions?: QcEnemyAction[]
}

export interface QcMember {
  uid: string
  spec: UnitSpec
  ce: CeSpec | null
  /** 全部のターンに手で足すバフ・デバフ */
  manual?: ManualValues
  /** false = 控え。前衛の枠が空いていても控えは前に出ない（未指定は先頭から 3 騎が前衛） */
  front?: boolean
}

/** 付いているバフ（同じ名前・残りのものは足してまとめる） */
export interface QcBuff {
  type: string
  label: string
  value: number
  /** 付けた騎の uid（マスタースキルは 'mc'）とスキル画像。np は宝具 */
  actor?: string
  icon?: string
  slot?: number
  np?: boolean
  /** 手で足したもの */
  manual?: boolean
  /** 常時効果（クラススキル・礼装・アペンド・クラススコア・イベント特攻。icon はその画像。actor は他の騎から付いたときだけ） */
  passive?: 'class' | 'ce' | 'append' | 'score' | 'event'
  /** 残りターン（このターンを含む。永続は undefined）と回数（無制限は undefined） */
  turns?: number
  count?: number
}

export interface QcTurnResult {
  /** スキルを使い終えて、カードを出す前に付いているバフ（味方は uid ごと、敵は enemies と同じ並び） */
  buffs: Record<string, QcBuff[]>
  enemyBuffs: QcBuff[][]
  /** wave の敵が全滅済みで、このターンは実行しない */
  skipped: boolean
  /** スキルを使い終えた時点の姿（変身後の騎・宝具が変化した騎は、その内容） */
  specs: Record<string, UnitSpec>
  /** 攻撃の後の姿（宝具で変身した騎は、変身後） */
  specsAfter: Record<string, UnitSpec>
  /** 通常カードの色が変わっている騎 */
  cardAs: Record<string, CardType>
  /** スキルを使い終えた時点の前衛（uid） */
  front: string[]
  /** 戦闘不能になった騎 */
  dead: string[]
  /** スキルを使い終えた時点の NP ゲージ（10000 = 100%） */
  gauges: Record<string, number>
  /** 攻撃とターン終了の後の NP ゲージ */
  gaugesAfter: Record<string, number>
  /** 騎ごとのスキルの残り CT（0 = 使える） */
  cooldowns: Record<string, number[]>
  mcCooldowns: number[]
  stunned: string[]
  stars: number
  /** スキルを使い終えた時点のフィールドの特性（スキルで付いたものを含む） */
  field: number[]
  /** wave の敵（並びはクエストの順）。出ている敵だけ active */
  enemies: { hp: number; hpAfter: number; active: boolean; charge: number }[]
  /** スキルを使い終えた時点の味方の HP と最大 HP（uid ごと） */
  hp: Record<string, number>
  maxHp: Record<string, number>
  /** このターンの後の敵のターン（敵が残っていて、同じ wave に次のターンがあるときだけ） */
  enemyTurn?: {
    /** 行動できる敵（場にいて生きている）と、行動前のチャージ */
    enemies: { index: number; charge: number }[]
    /** enemyActions と同じ並び */
    actions: { hits: (Omit<EnemyHit, 'unit'> & { uid: string })[]; error?: string }[]
    /** 行動を終えた時点の前衛と、通常の対象 */
    front: string[]
    /** チャージが最大で、まだ宝具を使っていない敵 */
    ready: number[]
  }
  /** 残りの令呪（このターンの分を使った後） */
  seals: number
  /** 実際に狙う敵の番号（指定した敵が倒れていれば先頭の敵） */
  target: number
  /** skills / cards と同じ並び。実行できなければ理由 */
  skillErrors: (string | null)[]
  cardErrors: (string | null)[]
  attacks: { card: CommandRecord['card']; actor: string; crit: boolean; oc?: number; stars: number; cleared?: boolean; skipped?: boolean; targets: { index: number; hp: number; damage: number; stars: number; np: number; instant?: boolean }[] }[]
  cleared: boolean
}

/** イベントのクエストの特性は、この番号から（94000196 など） */
const EVENT_TRAIT = 94000000

/** star = スターが 50 個以上（端数切り捨て）のターンだけ、always = いつも */
export type AutoCrit = 'star' | 'always' | 'off'
export const autoCritOn = (mode: AutoCrit, stars: number) => mode === 'always' || (mode === 'star' && stars >= STAR_CRIT)

export function runQuestCalc(
  members: QcMember[],
  mc: McSpec | null,
  quest: QuestSpec,
  rel: Relations,
  opts: SimOptions,
  turns: QcTurn[],
  /** NP ゲージが足りなくても宝具を撃てる（OC は足りないぶん 1 段階目から） */
  ignoreNp = false,
  /** 指定の無い通常カードをクリティカルにする条件 */
  autoCrit: AutoCrit = 'off',
  /** 敵のサーヴァント ID → 通常攻撃のヒット配分（無い敵は 1 ヒット） */
  enemyHits?: Map<number, EnemyHits>,
): QcTurnResult[] {
  const battle = new Battle(
    {
      units: members.map((m) => m.spec),
      ...(members.some((m) => m.front !== undefined) ? { frontCount: members.filter((m) => m.front).length } : {}),
      ces: members.map((m) => m.ce),
      mc,
      npOrder: [],
      skillUses: [],
    },
    quest,
    rel,
    opts,
  )
  const index = new Map(members.map((m, i) => [m.uid, i]))
  const uid = (i: number) => members[i].uid
  const record = (f: (i: number) => number) => Object.fromEntries(members.map((m, i) => [m.uid, f(i)]))
  let wave = -1
  let all: EnemyState[] = []
  let turn = 0
  let seals = 0
  return turns.map((tn, k) => {
    if (tn.wave !== wave) {
      wave = tn.wave
      battle.loadWave(wave)
      all = [...battle.enemies, ...battle.reserve]
    }
    const skipped = all.length > 0 && all.every((e) => e.hp <= 0)
    if (!skipped) turn++
    battle.ctx.turn = Math.max(turn, 1)
    battle.holdRefill = true

    // 手で足したバフは、このターンのあいだだけ付ける
    const manual = new Set<ActiveBuff>()
    const attach = (to: { buffs: ActiveBuff[] }, list: ActiveBuff[]) => {
      to.buffs.push(...list)
      for (const b of list) manual.add(b)
    }
    members.forEach((m, i) => {
      attach(battle.units[i], manualBuffs(m.manual, MANUAL_ALLY, 'ally'))
      attach(battle.units[i], manualBuffs(tn.manual?.all, MANUAL_ALLY, 'ally'))
      attach(battle.units[i], manualBuffs(tn.manual?.[m.uid], MANUAL_ALLY, 'ally'))
    })
    all.forEach((e, i) => {
      attach(e, manualBuffs(tn.manual?.foes, MANUAL_ENEMY, 'enemy'))
      attach(e, manualBuffs(tn.manual?.[`e${i}`], MANUAL_ENEMY, 'enemy'))
    })

    const skillErrors = tn.skills.map((s): string | null => {
      if (skipped) return null
      battle.aim = all[s.enemy] ?? null
      const actor: number | 'mc' | undefined = s.actor === 'mc' ? 'mc' : index.get(s.actor)
      const target = s.target === undefined ? undefined : index.get(s.target)
      const swapIn = s.swapIn === undefined ? undefined : index.get(s.swapIn)
      if (actor === undefined || (s.target !== undefined && target === undefined) || (s.swapIn !== undefined && swapIn === undefined))
        return '編成にいない'
      if (actor === 'mc' && s.slot === SEAL_SLOT) {
        if (seals >= MAX_SEALS) return `令呪は ${MAX_SEALS} 画まで`
        if (target === undefined || !battle.commandSpell(target)) return '前衛にいない'
        seals++
        return null
      }
      const use = { turn, actor, slot: s.slot, target, swapIn, choose: s.choose, pick: s.pick }
      if (actor !== 'mc' && sealed(actor, 'donotSkill')) return 'スキル封印'
      if (actor !== 'mc' && sealed(actor, 'donotAct')) return '行動不能'
      if (battle.blockedByGauge(use)) return 'NP 不足'
      if (battle.blockedByStars(use)) return 'スター不足'
      return battle.useSkill(use) ? null : '使えない（CT・前衛を確認）'
    })

    const snapshot = (list: ActiveBuff[], owner?: number) => {
      const out: QcBuff[] = []
      for (const b of list) {
        if (!b.label || b.until < battle.ctx.turn || b.count === 0) continue
        // このクエストでは働かない常時効果（別のイベントの特攻・礼装のイベント効果）は出さない
        const events = b.cond.holder.filter((t) => t >= EVENT_TRAIT)
        if (b.passive && events.length && !events.some((t) => battle.ctx.field.has(t))) continue
        const turns = Number.isFinite(b.until) ? b.until - battle.ctx.turn + 1 : undefined
        const count = b.count > 0 ? b.count : undefined
        const by = b.source?.actor
        const passive = b.passive?.kind
        const actor = by === undefined || (passive && by === owner) ? undefined : by === 'mc' ? 'mc' : members[by]?.uid
        const { slot, np } = b.source ?? {}
        const icon = passive ? b.passive?.icon : b.source?.icon
        // 〔魔弾〕は個数を数える
        const bullet = b.grants?.includes(MAGIC_BULLET)
        const value = bullet ? 1 : b.value
        const same = out.find((x) => x.label === b.label && x.type === (bullet ? 'magicBullet' : b.buffType) && x.turns === turns && x.count === count && x.actor === actor && x.icon === icon && x.slot === slot && x.np === np && x.manual === b.manual && x.passive === passive)
        if (same) same.value += value
        else out.push({ type: bullet ? 'magicBullet' : b.buffType, label: b.label, value, turns: b.manual ? undefined : turns, count, actor, icon, slot, np, manual: b.manual, passive })
      }
      return out.map((x) => (x.type === 'magicBullet' ? { ...x, label: `${x.label}×${x.value}`, value: 0 } : x))
    }
    const buffs = Object.fromEntries(members.map((m, i) => [m.uid, snapshot(battle.units[i].buffs, i)]))
    const enemyBuffs = all.map((e) => snapshot(e.buffs))
    const specs = Object.fromEntries(members.map((m, i) => {
      const u = battle.units[i]
      const np = battle.npOf(u)
      return [m.uid, np === u.spec.np ? u.spec : { ...u.spec, np }]
    }))
    const cardAs = Object.fromEntries(members.flatMap((m, i) => {
      const c = battle.cardTypeOf(battle.units[i])
      return c ? [[m.uid, c]] : []
    })) as Record<string, CardType>
    const front = battle.front.map(uid)
    const dead = members.filter((_, i) => battle.units[i].dead).map((m) => m.uid)
    const gauges = record((i) => battle.units[i].gauge)
    const cooldowns = Object.fromEntries(members.map((m, i) => [m.uid, battle.units[i].cdReady.map((c) => Math.max(0, c - battle.ctx.turn))]))
    const mcCooldowns = battle.mcReady.map((c) => Math.max(0, c - battle.ctx.turn))
    /** 敵が付けた状態で、そのことができない */
    const sealed = (i: number, type: string) => battle.units[i].buffs.some((b) => b.byEnemy && b.buffType === type && b.until >= battle.ctx.turn && b.count !== 0)
    const stunned = members.filter((_, i) => battle.units[i].stunUntil >= battle.ctx.turn || sealed(i, 'donotAct')).map((m) => m.uid)
    const hp = record((i) => battle.units[i].hp)
    const hpMax = record((i) => maxHp(battle.units[i], battle.ctx.turn))
    const charges = all.map((e) => e.charge)
    const stars = battle.stars
    const field = [...battle.ctx.field]
    const hpBefore = all.map((e) => e.hp)
    const active = all.map((e) => battle.enemies.includes(e))
    battle.aim = all[tn.target] ?? null
    const aimed = battle.focusEnemy()
    const target = aimed ? all.indexOf(aimed) : tn.target

    const picks: CommandPick[] = []
    const cardErrors = tn.cards.map((c): string | null => {
      if (skipped) return null
      const i = index.get(c.actor)
      if (i === undefined || !battle.front.includes(i)) return '前衛にいない'
      const u = battle.units[i]
      if (u.stunUntil >= battle.ctx.turn || sealed(i, 'donotAct')) return '行動不能'
      if (c.card === 'np' && sealed(i, 'donotNoble')) return '宝具封印'
      if (c.card === 'np') {
        if (!ignoreNp && !c.off && u.gauge < 10000) return 'NP 不足'
        if (!c.off && picks.some((p) => p.actor === i && p.card === 'np' && !p.off)) return '宝具は 1 ターン 1 回'
      } else if (picks.filter((p) => p.actor === i && p.card === c.card).length >= u.spec.cards.filter((x) => x === c.card).length) {
        return 'デッキの枚数を超えている'
      }
      const crit = c.card === 'np' || c.off ? false : (c.crit ?? autoCritOn(autoCrit, battle.stars))
      picks.push({ actor: i, card: c.card, crit, mod: c.card === 'np' ? undefined : c.mod, off: c.off })
      return null
    })
    // カードを出す前からあるもの（攻撃で付くデバフ・コマンドコードのバフを、後で足して出すため）
    const unitBuffs = battle.units.map((u) => u.buffs.map((b) => ({ ...b })))
    const foes = all.map((e) => ({ seen: new Set(e.buffs), list: e.buffs.map((b) => ({ ...b })) }))
    const attacks = battle.commandChain(picks).map((r) => ({
      card: r.card,
      actor: uid(r.actor),
      crit: r.crit,
      oc: r.oc,
      stars: r.stars,
      cleared: r.cleared,
      skipped: r.skipped,
      targets: r.targets.map((t) => ({ index: all.indexOf(t.enemy), hp: t.hp, damage: t.damage, stars: Math.round((t.stars ?? 0) * 1000) / 1000, np: t.np ?? 0, ...(t.instant ? { instant: true } : {}) })),
    }))
    // 攻撃で敵に付いた状態（毒・呪いなど）と、コマンドコードで味方に付いた状態も、このターンの欄に出す
    all.forEach((e, i) => {
      const added = e.buffs.filter((b) => !foes[i].seen.has(b))
      if (added.length) enemyBuffs[i] = snapshot([...foes[i].list, ...added])
    })
    members.forEach((m, i) => {
      const added = battle.codeGranted.filter((g) => g.unit === battle.units[i]).map((g) => g.buff)
      if (added.length) buffs[m.uid] = snapshot([...unitBuffs[i], ...added], i)
    })
    const enemies = all.map((e, i) => ({ hp: Math.max(0, hpBefore[i]), hpAfter: Math.max(0, e.hp), active: active[i], charge: charges[i] }))
    const cleared = all.every((e) => e.hp <= 0)
    const specsAfter = Object.fromEntries(members.map((m, i) => [m.uid, battle.units[i].spec]))
    battle.holdRefill = false
    let enemyTurn: QcTurnResult['enemyTurn']
    if (!skipped) {
      battle.refillEnemies()
      // 敵を残して同じ wave を続けるときは、敵のターンがある
      if (!cleared && turns[k + 1]?.wave === tn.wave) {
        const acting = battle.aliveEnemies().map((e) => ({ index: all.indexOf(e), charge: e.charge }))
        const usedNp = new Set<EnemyState>()
        const actions = (tn.enemyActions ?? []).map((a) => {
          const en = all[a.enemy]
          if (!en) return { hits: [], error: '敵がいない' }
          const to = a.target === undefined ? undefined : index.get(a.target)
          const act =
            a.kind === 'attack' ? { kind: a.kind, card: a.card ?? 'buster', crit: a.crit, target: to }
            : a.kind === 'skill' ? { kind: a.kind, skill: a.skill ?? 0, target: to }
            : { kind: a.kind, target: to }
          const r = enemyAct(battle, en, act, en.spec.svtId === undefined ? undefined : enemyHits?.get(en.spec.svtId), usedNp)
          return { ...(r.error ? { error: r.error } : {}), hits: r.hits.map(({ unit, ...h }) => ({ ...h, uid: uid(unit) })) }
        })
        const ready = battle.aliveEnemies().filter((e) => !usedNp.has(e) && e.spec.chargeTurn && e.charge >= e.spec.chargeTurn).map((e) => all.indexOf(e))
        endEnemyTurn(battle, usedNp)
        enemyTurn = { enemies: acting, actions, front: battle.front.map(uid), ready }
      }
      hpTurnEnd(battle)
    }
    for (const u of [...battle.units, ...all]) u.buffs = u.buffs.filter((b) => !manual.has(b))
    if (!skipped) battle.endTurn()
    return {
      skipped,
      buffs,
      enemyBuffs,
      specs,
      specsAfter,
      cardAs,
      front,
      dead,
      hp,
      maxHp: hpMax,
      enemyTurn,
      gauges,
      gaugesAfter: record((i) => battle.units[i].gauge),
      cooldowns,
      mcCooldowns,
      stunned,
      stars,
      seals: MAX_SEALS - seals,
      field,
      enemies,
      target,
      skillErrors,
      cardErrors,
      attacks,
      cleared,
    }
  })
}

