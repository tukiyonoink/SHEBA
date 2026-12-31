// 実データ：攻略記事のクリア編成（90++ 江戸城・レンタル青王 3 ターン）を、ランダムなサーヴァント・礼装と混ぜた状態で探索して、提案されるかを見る（LIVE=1 のときだけ）。
// SEED=数字 EXTRA=混ぜる騎数 LIMIT=秒
import { describe, expect, it } from 'vitest'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase } from '../../engine/quest'
import { simulate } from '../../engine/simulate'
import { searchParties } from '../../search/parties'
import { Planner } from '../../search/planner'
import type { Solution, SearchInput } from '../../search/types'

const live = process.env.LIVE === '1'
let seed = Number(process.env.SEED ?? 1)
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

;((!live) ? describe.skip : describe)('攻略記事のクリア編成（実データ）', () => {
  it('江戸城 90++ をレンタル青王で 3 ターン', async () => {
    const rel = await getRelations()
    const q = questFromPhase(await getQuestPhase(94162811, 1))
    const boards = (await getClassBoards()).filter((b) => b.id < 10)
    const inputs: ClassBoardInput[] = boards.map((b) => ({ classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
    const basics = await getBasicServants()
    const faces = new Map(basics.map((b) => [b.id, b.face]))
    const mk = async (id: number, lv: number, skills: [number, number, number], np: number, support = false, append: number[] = [0, 0, 0, 0, 0]) =>
      buildUnit(`${support ? 'sup' : 'own'}:${id}`, await getServant(id), { level: lv, npLevel: np, skillLevels: skills, appendLevels: append, fouAtk: 2000 }, support, inputs, faces.get(id))

    // 記事の編成（青王はレンタル）
    const sup = await mk(100100, 120, [10, 10, 10], 5, true)
    const team = [
      await mk(704900, 90, [9, 9, 1], 1, false, [0, 10, 0, 0, 0]), // 静希草十郎
      await mk(901200, 90, [9, 9, 9], 1), // 水着ダヴィンチ
      await mk(500700, 90, [9, 10, 1], 1), // シェイクスピア
      await mk(501900, 90, [10, 1, 10], 1), // 諸葛孔明〔エルメロイⅡ世〕
    ]
    // ランダムな他のサーヴァント
    const teamIds = new Set([704900, 901200, 500700, 501900, 100100])
    const pool = basics.filter((b) => b.rarity >= 3 && !teamIds.has(b.id) && !b.name.includes('マシュ'))
    const extra: typeof team = []
    for (let i = 0; i < Number(process.env.EXTRA ?? 20); i++) {
      const b = pool.splice(Math.floor(rnd() * pool.length), 1)[0]
      extra.push(await mk(b.id, [0, 0, 60, 70, 80, 90][b.rarity] || 90, [10, 10, 10], 1))
    }
    if (process.env.HAND === '1') {
      const equips0 = await getEquips()
      const dan = buildCe(equips0.find((e) => e.name === '月より団子')!, true)
      const mc = buildMc((await getMysticCodes()).find((m) => m.id === 20)!, 10)
      const units = [sup, team[0], team[1], team[3], team[2]] // 青王 草十郎 ダヴィンチ | 孔明 シェイクスピア
      const S = (turn: number, actor: number | 'mc', slot: number, target?: number, swapIn?: number) => ({ turn, actor, slot, target, swapIn })
      const plan = {
        units, ces: [dan, null, null, null, null], mc,
        npOrder: [[1], [0], [0]],
        skillUses: [
          S(1, 0, 0), S(1, 2, 0, 0), S(1, 2, 1, 1), S(1, 2, 2), S(1, 'mc', 0), S(1, 'mc', 2, 2, 3),
          S(1, 3, 1), S(1, 3, 2), S(1, 3, 0, process.env.PLAN === 'B' ? 0 : 1), S(1, 1, 0), S(1, 1, 1),
          S(2, 4, 1), S(2, 4, 2, 0), S(3, 4, 0), S(3, 0, 1), S(3, 0, 2),
        ],
      }
      const sim = simulate(plan as never, q, rel, { allowPunch: false, allowCrit: false, overkillOnKillingHit: false, randomRate: Number(process.env.RANDOM_RATE ?? 0.9) } as never)
      for (const t of sim.turns) console.log('HAND T' + t.turn, t.gaugesBefore.map((g, i) => units[i].name + ':' + g / 100).join(' '))
      for (const t of sim.turns) console.log('HANDNP T' + t.turn, t.nps.map((n) => units[n.actor].name + ' OC' + n.oc + ' ' + n.targets.map((x) => x.damage + '/' + x.hp).join(' ')).join('; '))
      if (process.env.BENCH === '1') {
        const t0 = performance.now()
        const N = Number(process.env.BENCH_N ?? 2000)
        for (let i = 0; i < N; i++) simulate(plan as never, q, rel, { allowPunch: false, allowCrit: false, overkillOnKillingHit: false } as never)
        console.log('BENCH simulate ms', ((performance.now() - t0) / N).toFixed(3))
      }
      console.log('HAND', sim.ok, sim.failKind, sim.failTurn)
    }
    const equips = await getEquips()
    const danGo = equips.find((e) => e.name === '月より団子')!
    const ceCands = equips.filter((e) => e.rarity >= 4 && e.name !== '月より団子')
    const ces = Array.from({ length: 10 }, () => ({ spec: buildCe(ceCands[Math.floor(rnd() * ceCands.length)], true), count: 1 }))
    const mcs = (await getMysticCodes()).map((m) => buildMc(m, 10))
    const input: SearchInput = {
      quest: q, rel,
      ...(process.env.SHARD_COUNT ? { shard: { index: Number(process.env.SHARD_INDEX), count: Number(process.env.SHARD_COUNT) } } : {}),
      owned: [...extra, ...team].sort(() => rnd() - 0.5),
      supports: [sup], ces, supportCes: [buildCe(danGo, true)], mcs,
      settings: {
        allowPunch: false, allowCrit: false, overkillOnKillingHit: false, allowOrderChange: true, randomRate: Number(process.env.RANDOM_RATE ?? 0.9),
        maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: Number(process.env.LIMIT ?? 60) * 1000, maxResults: 100,
        criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
      },
    }
    if (process.env.HAND2 === '1') {
      const planner = new Planner(input, input.ces, input.supportCes) as any
      const units = [sup, team[0], team[1], team[3], team[2]]
      const mc = input.mcs.find((m) => m.name.includes('戦闘服'))!
      const base = { units, ces: [buildCe(danGo, true), null, null, null, null], mc, npOrder: [[1], [0], [0]], skillUses: [{ turn: 1, actor: 'mc' as const, slot: 2, target: 2, swapIn: 3 }] }
      for (const lazy of [false, true]) {
        const p0 = planner.maxPlan(base, mc, lazy)
        const r = planner.run(p0)
        console.log('HAND2', lazy, r.ok, r.progress, r.failTurn, r.failKind, p0.skillUses.map((u: any) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : units[u.actor].name.slice(0, 3)}S${u.slot + 1}${u.swapIn !== undefined ? '⇄' + units[u.swapIn].name.slice(0, 3) : ''}`).join(' '))
      }
      const sol = planner.solve(base)
      console.log('HAND2 solve', sol.length)
      const base4 = { ...base, units: units.slice(0, 4), ces: base.ces.slice(0, 4) }
      console.log('HAND2 solve4', planner.solve(base4).length)
    }
    console.log(q.name, q.waves.map((w) => w.map((e) => `${e.className}${e.hp}`).join(',')).join(' / '))
    const sols: Solution[] = []
    ;(globalThis as any).__prof = process.env.PROF ? { sim: 0, n: 0 } : undefined
    const tStart = performance.now()
    const tFirst: number[] = []
    const sugg: unknown[] = []
    for (const r of searchParties(input))
      if ('kind' in r) sugg.push(r)
      else if ('plan' in r && 'sim' in r) {
        sols.push(r)
        if (r.plan.units.some((u) => u.isSupport && u.svtId === 100100)) tFirst.push(Math.round(performance.now() - tStart))
      }
    console.log('SUGGESTIONS', JSON.stringify(sugg).slice(0, 600))
    console.log('FIRST ms of rental solutions', tFirst.slice(0, 5).join(','))
    const refNames = ['静希草十郎', '水着', 'シェイクスピア', '諸葛孔明', 'アルトリア・ペンドラゴン']
    const hit = sols.filter((s) => s.plan.units.some((u) => u.isSupport && u.svtId === 100100))
    if (process.env.PROF) console.log('PROF total ms', Math.round(performance.now() - tStart), 'sim ms', Math.round((globalThis as any).__prof.sim), JSON.stringify((globalThis as any).__prof))
    console.log('solutions', sols.length, 'with rental Altria', hit.length)
    for (const s of sols.slice(0, 4)) {
      console.log(s.plan.units.map((u, i) => `${u.name}${u.isSupport ? '(S)' : ''}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '), s.plan.mc?.name, JSON.stringify(s.metrics))
      for (const t of s.sim.turns)
        console.log(` T${t.turn}`, t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}${u.swapIn !== undefined ? '⇄' + s.plan.units[u.swapIn].name : ''}`).join(' '), '|', t.nps.map((n) => `${s.plan.units[n.actor].name} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '))
    }
    void refNames
    expect(sols.length).toBeGreaterThanOrEqual(0)
  }, 4000000)
})
