// 実データ：攻略記事（AppMedia「流れ星ひとつ90++の3ターン周回編成」）の 3 編成を、ランダムなサーヴァント・礼装と混ぜた状態で探索して、クリア編成が出るかを見る（LIVE=1 のときだけ）。
// 環境変数: TEAM=A|B|C（既定は全部）  SEED=数字  EXTRA=混ぜる騎数  LIMIT=秒  EXH=1（全件探索）  CE_BONUS=0（礼装の特攻を付けない）  RANDOM_RATE=0.9
import { describe, expect, it } from 'vitest'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase } from '../../engine/quest'
import { searchParties } from '../../search/parties'
import { Planner } from '../../search/planner'
import type { Solution, SearchInput } from '../../search/types'
import type { BuffEffect, CeSpec, UnitSpec } from '../../engine/types'

const live = process.env.LIVE === '1'
const QUEST_ID = 94145908 // 空の砕片集め 流れ星ひとつ（90++）

let seed = Number(process.env.SEED ?? 1)
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

// イベント特攻サーヴァント（記事・ユーザー提供の表）。自身の攻撃の威力アップ（千分率）
const bonusOf = (name: string): number => {
  if (name === 'インドラ') return 1000
  if (name === 'ラーマ' || name === 'アルジュナ' || name === 'ヴリトラ') return 500
  const thirty = ['伊吹童子', '徴', 'ガウェイン', 'カルナ', '玉藻', 'ビーマ', '頼光', 'イスカンダル', 'オジマンディアス', 'ケツァルコアトル', 'アレキサンダー', 'アナスタシア', 'スカサハ', 'スカディ', '張角', '卑弥呼', '丑御前', 'テノチティトラン', 'ククルカン', 'ワンジナ', 'トラロック', 'ロウヒ']
  return thirty.some((k) => name.includes(k)) ? 300 : 0
}
const noCond = { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }
const upAtk = (value: number): BuffEffect => ({ kind: 'buff', target: 'self', buffType: 'upAtk', value, turn: -1, count: -1, rate: 1000, cond: noCond, targetTraits: [] })

interface Member {
  id: number
  /** アペンドスキル 1〜5 のレベル */
  append?: number[]
}
// 記事の編成（全員自前として扱う）
const TEAMS: Record<string, { name: string; members: Member[]; mc: number }> = {
  A: {
    name: 'BB・シエル + 水着スカディ + インドラ（オダチェン）',
    members: [{ id: 2300900 }, { id: 2300200 }, { id: 901400 }, { id: 305900, append: [0, 10, 0, 0, 0] }],
    mc: 20,
  },
  B: {
    name: 'BB・シエル + 光のコヤンスカヤ + アルジュナ〔オルタ〕（オダチェン）',
    members: [{ id: 2300900 }, { id: 2300200 }, { id: 604200 }, { id: 703300, append: [0, 10, 0, 0, 6] }],
    mc: 20,
  },
  C: {
    name: 'ロウヒ + 水着虞美人 + 水着スカディ + オベロン（クリ殴り）',
    members: [{ id: 705000 }, { id: 304400, append: [0, 1, 0, 0, 0] }, { id: 901400 }, { id: 2800100, append: [0, 1, 0, 0, 0] }],
    mc: 210,
  },
}

;(live ? describe : describe.skip)('流れ星ひとつ90++（実データ）', () => {
  const which = (process.env.TEAM ?? 'A,B,C').split(',')
  for (const key of which) {
    it(`編成 ${key}：${TEAMS[key].name}`, async () => {
      const T = TEAMS[key]
      const rel = await getRelations()
      const q = questFromPhase(await getQuestPhase(QUEST_ID, 1))
      const boards = (await getClassBoards()).filter((b) => b.id < 10)
      const inputs: ClassBoardInput[] = boards.map((b) => ({ classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
      const basics = await getBasicServants()
      const faces = new Map(basics.map((b) => [b.id, b.face]))
      const mk = async (id: number, lv: number, np: number, append: number[] = [0, 0, 0, 0, 0]): Promise<UnitSpec> => {
        const u = buildUnit(`own:${id}`, await getServant(id), { level: lv, npLevel: np, skillLevels: [10, 10, 10], appendLevels: append, fouAtk: 2000 }, false, inputs, faces.get(id))
        const b = bonusOf(u.name)
        return b ? { ...u, passives: [...u.passives, upAtk(b)] } : u
      }
      const team: UnitSpec[] = []
      for (const m of T.members) team.push(await mk(m.id, 100, 1, m.append))

      // ランダムな他のサーヴァント（★3 以上）
      const teamIds = new Set(T.members.map((m) => m.id))
      const pool = basics.filter((b) => b.rarity >= 3 && !teamIds.has(b.id) && !b.name.includes('マシュ'))
      const extra: UnitSpec[] = []
      for (let i = 0; i < Number(process.env.EXTRA ?? 20); i++) {
        const b = pool.splice(Math.floor(rnd() * pool.length), 1)[0]
        extra.push(await mk(b.id, [0, 0, 60, 70, 80, 90][b.rarity] || 90, 1))
      }

      // 礼装：イベント礼装（サン・シャワー）の未凸 2 枚・完凸 1 枚、ランダムな ★4 以上 10 枚
      const equips = await getEquips()
      const sun = equips.find((e) => e.name === 'サン・シャワー')!
      const withBonus = (c: CeSpec, v: number): CeSpec => (process.env.CE_BONUS === '0' ? c : { ...c, effects: [...c.effects, upAtk(v)] })
      const sun0 = withBonus(buildCe(sun, false), 1000)
      const sun4 = withBonus(buildCe(sun, true), 2000)
      const ceCands = equips.filter((e) => e.rarity >= 4 && e.name !== 'サン・シャワー')
      const ces = [
        { spec: sun0, count: 2 },
        { spec: sun4, count: 1 },
        ...Array.from({ length: 10 }, () => ({ spec: buildCe(ceCands[Math.floor(rnd() * ceCands.length)], true), count: 1 })),
      ]
      const mcs = (await getMysticCodes()).map((m) => buildMc(m, 10))
      const full = process.env.EXH === '1'
      const input: SearchInput = {
        quest: q, rel,
        ...(process.env.SHARD_COUNT ? { shard: { index: Number(process.env.SHARD_INDEX), count: Number(process.env.SHARD_COUNT) } } : {}),
        owned: [...extra, ...team].sort(() => rnd() - 0.5),
        supports: [], ces, supportCes: [], mcs,
        settings: {
          allowPunch: true, allowCrit: true, allowBrave: process.env.BRAVE === '1', allowCardWave: process.env.CARD === '1', overkillOnKillingHit: false, allowOrderChange: true, randomRate: Number(process.env.RANDOM_RATE ?? 0.9),
          maxNpPerWave: 2, skillSeconds: 2, punchSeconds: 2, timeLimitMs: Number(process.env.LIMIT ?? 60) * 1000, maxResults: 100,
          criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
          ...(full ? { exhaustive: true } : {}),
        },
      }
      if (process.env.HAND === '1') {
        // 記事の 4 騎（前衛 3 + 控え 1）で、最大限の支援プラン（maxPlan）が各 wave にどれだけ届くかを見る
        const planner = new Planner(input, input.ces, input.supportCes) as any
        const mc = input.mcs.find((m) => m.mcId === T.mc)!
        const ocSlot = mc.skills.findIndex((sk) => sk.orderChange)
        const atk = team[team.length - 1]
        const front = team.slice(0, 3)
        const units = [...front, atk]
        const ceFor = key === 'B' ? sun4 : sun0
        const npOrderCandidates = [[[3], [3], [3]], [[3], [], [3]]]
        for (const npOrder of npOrderCandidates) {
          const base = { units, ces: [null, null, null, ceFor], mc, npOrder, skillUses: [{ turn: 1, actor: 'mc' as const, slot: ocSlot, target: 0, swapIn: 3 }] }
          for (const lazy of [false, true]) {
            const p0 = planner.maxPlan(base, mc, lazy)
            const r = planner.run(p0)
            console.log(`HAND[${key}] np=${JSON.stringify(npOrder)} lazy=${lazy} ok=${r.ok} progress=${r.progress} fail=${r.failKind}@T${r.failTurn}`)
            for (const t of r.turns) console.log(`  T${t.turn}`, t.nps.map((n: any) => `${p0.units[n.actor].name} OC${n.oc} ${n.targets.map((x: any) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '), '| gauges', t.gaugesBefore.map((g: number, i: number) => `${p0.units[i].name}:${g / 100}`).join(' '))
          }
        }
      }
      console.log(`[${key}] ${q.name}`, q.waves.map((w) => w.map((e) => `${e.className}${e.hp}`).join(',')).join(' / '))
      const sols: Solution[] = []
      const sugg: unknown[] = []
      const t0 = performance.now()
      for (const r of searchParties(input))
        if ('kind' in r) sugg.push(r)
        else if ('plan' in r && 'sim' in r) sols.push(r)
      const teamKeys = new Set(team.map((u) => u.key))
      const withTeam = sols.filter((s) => [...teamKeys].every((k) => s.plan.units.some((u) => u.key === k)))
      console.log(`[${key}] ${full ? '全件' : '簡易'} ${((performance.now() - t0) / 1000).toFixed(1)} 秒  解 ${sols.length} 件  記事の4騎を全部含む ${withTeam.length} 件  強化の提案 ${sugg.length} 件`)
      for (const s of sols.slice(0, 4)) {
        console.log(s.plan.units.map((u, i) => `${u.name}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '), '|', s.plan.mc?.name, JSON.stringify(s.metrics))
        for (const t of s.sim.turns)
          console.log(` T${t.turn}`, t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}${u.swapIn !== undefined ? '⇄' + s.plan.units[u.swapIn].name : ''}`).join(' '), '|', t.nps.map((n) => `${s.plan.units[n.actor].name} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '))
      }
      expect(sols.length).toBeGreaterThanOrEqual(0)
    }, 4000000)
  }
})
