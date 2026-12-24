// 手動のクエスト計算：選んだ手順（スキル・対象・カード 3 枚）を、探索と同じシミュレータで順に実行する。
import { Battle } from './engine/battle'
import type { ActiveBuff } from './engine/battle'
import type { CommandPick, CommandRecord, EnemyState } from './engine/battle'
import type { CardMod, CardType, CeSpec, McSpec, QuestSpec, Relations, SimOptions, UnitSpec } from './engine/types'

/** 騎は uid で指す（編成を並べ替えても手順が壊れないように） */
export interface QcSkill {
  actor: string | 'mc'
  slot: number
  target?: string
  swapIn?: string
  /** 任意効果（水着リリス S3 など）を発動する */
  choose?: boolean
  /** 使ったときに狙っていた敵（wave の敵の番号） */
  enemy: number
}

export interface QcCard {
  actor: string
  card: CardType | 'np'
  crit?: boolean
  /** 同じ色の何枚目の札か（画面で押した札を使用済みにするため） */
  k?: number
  /** 刻印したコマンドコード・カード強化（画面側で、騎の札ごとの設定から入れる） */
  mod?: CardMod
}

export interface QcTurn {
  /** 画面でターンを見分ける番号（追加・削除のアニメーション用） */
  id?: string
  wave: number
  skills: QcSkill[]
  cards: QcCard[]
  /** 攻撃で狙う敵（wave の敵の番号） */
  target: number
}

export interface QcMember {
  uid: string
  spec: UnitSpec
  ce: CeSpec | null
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
  /** wave の敵（並びはクエストの順）。出ている敵だけ active */
  enemies: { hp: number; hpAfter: number; active: boolean }[]
  /** 実際に狙う敵の番号（指定した敵が倒れていれば先頭の敵） */
  target: number
  /** skills / cards と同じ並び。実行できなければ理由 */
  skillErrors: (string | null)[]
  cardErrors: (string | null)[]
  attacks: { card: CommandRecord['card']; actor: string; crit: boolean; oc?: number; targets: { index: number; hp: number; damage: number }[] }[]
  cleared: boolean
}

export function runQuestCalc(
  members: QcMember[],
  mc: McSpec | null,
  quest: QuestSpec,
  rel: Relations,
  opts: SimOptions,
  turns: QcTurn[],
  /** NP ゲージが足りなくても宝具を撃てる（OC は足りないぶん 1 段階目から） */
  ignoreNp = false,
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
  return turns.map((tn) => {
    if (tn.wave !== wave) {
      wave = tn.wave
      battle.loadWave(wave)
      all = [...battle.enemies, ...battle.reserve]
    }
    const skipped = all.length > 0 && all.every((e) => e.hp <= 0)
    if (!skipped) turn++
    battle.ctx.turn = Math.max(turn, 1)
    battle.holdRefill = true

    const skillErrors = tn.skills.map((s): string | null => {
      if (skipped) return null
      battle.aim = all[s.enemy] ?? null
      const actor: number | 'mc' | undefined = s.actor === 'mc' ? 'mc' : index.get(s.actor)
      const target = s.target === undefined ? undefined : index.get(s.target)
      const swapIn = s.swapIn === undefined ? undefined : index.get(s.swapIn)
      if (actor === undefined || (s.target !== undefined && target === undefined) || (s.swapIn !== undefined && swapIn === undefined))
        return '編成にいない'
      const use = { turn, actor, slot: s.slot, target, swapIn, choose: s.choose }
      if (battle.blockedByGauge(use)) return 'NP 不足'
      return battle.useSkill(use) ? null : '使えない（CT・前衛を確認）'
    })

    const snapshot = (list: ActiveBuff[]) => {
      const out: QcBuff[] = []
      for (const b of list) {
        if (!b.label || b.until < battle.ctx.turn || b.count === 0) continue
        const turns = Number.isFinite(b.until) ? b.until - battle.ctx.turn + 1 : undefined
        const count = b.count > 0 ? b.count : undefined
        const by = b.source?.actor
        const actor = by === undefined ? undefined : by === 'mc' ? 'mc' : members[by]?.uid
        const { icon, slot, np } = b.source ?? {}
        const same = out.find((x) => x.label === b.label && x.type === b.buffType && x.turns === turns && x.count === count && x.actor === actor && x.icon === icon && x.slot === slot && x.np === np)
        if (same) same.value += b.value
        else out.push({ type: b.buffType, label: b.label, value: b.value, turns, count, actor, icon, slot, np })
      }
      return out
    }
    const buffs = Object.fromEntries(members.map((m, i) => [m.uid, snapshot(battle.units[i].buffs)]))
    const enemyBuffs = all.map((e) => snapshot(e.buffs))
    const front = battle.front.map(uid)
    const dead = members.filter((_, i) => battle.units[i].dead).map((m) => m.uid)
    const gauges = record((i) => battle.units[i].gauge)
    const cooldowns = Object.fromEntries(members.map((m, i) => [m.uid, battle.units[i].cdReady.map((c) => Math.max(0, c - battle.ctx.turn))]))
    const mcCooldowns = battle.mcReady.map((c) => Math.max(0, c - battle.ctx.turn))
    const stunned = members.filter((_, i) => battle.units[i].stunUntil >= battle.ctx.turn).map((m) => m.uid)
    const stars = battle.stars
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
      if (u.stunUntil >= battle.ctx.turn) return '行動不能'
      if (c.card === 'np') {
        if (!ignoreNp && u.gauge < 10000) return 'NP 不足'
        if (picks.some((p) => p.actor === i && p.card === 'np')) return '宝具は 1 ターン 1 回'
      } else if (picks.filter((p) => p.actor === i && p.card === c.card).length >= u.spec.cards.filter((x) => x === c.card).length) {
        return 'デッキの枚数を超えている'
      }
      picks.push({ actor: i, card: c.card, crit: c.crit, mod: c.card === 'np' ? undefined : c.mod })
      return null
    })
    const attacks = battle.commandChain(picks).map((r) => ({
      card: r.card,
      actor: uid(r.actor),
      crit: r.crit,
      oc: r.oc,
      targets: r.targets.map((t) => ({ index: all.indexOf(t.enemy), hp: t.hp, damage: t.damage })),
    }))
    const enemies = all.map((e, i) => ({ hp: Math.max(0, hpBefore[i]), hpAfter: Math.max(0, e.hp), active: active[i] }))
    const cleared = all.every((e) => e.hp <= 0)

    battle.holdRefill = false
    if (!skipped) {
      battle.refillEnemies()
      battle.endTurn()
    }
    return {
      skipped,
      buffs,
      enemyBuffs,
      front,
      dead,
      gauges,
      gaugesAfter: record((i) => battle.units[i].gauge),
      cooldowns,
      mcCooldowns,
      stunned,
      stars,
      enemies,
      target,
      skillErrors,
      cardErrors,
      attacks,
      cleared,
    }
  })
}

