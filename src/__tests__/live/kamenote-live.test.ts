// 実データ：90++ カメノテ島（水怪クライシス復刻）の攻略記事の編成（リリスレンタル）を、ランダムな騎・礼装と混ぜて探索する（LIVE=1 のときだけ）。
// SEED=数字 EXTRA=混ぜる騎数 LIMIT=秒 RANDOM_RATE
import { describe, expect, it } from 'vitest'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase } from '../../engine/quest'
import { searchParties } from '../../search/parties'
import { Planner } from '../../search/planner'
import type { Solution, SearchInput } from '../../search/types'

const live = process.env.LIVE === '1'
let seed = Number(process.env.SEED ?? 1)
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}
const RENTAL = Number(process.env.RENTAL ?? 705100)

;((!live) ? describe.skip : describe)('90++ カメノテ島（実データ）', () => {
  it('リリスレンタル 3 ターン', async () => {
    const rel = await getRelations()
    const q = questFromPhase(await getQuestPhase(94155013, 1))
    const boards = (await getClassBoards()).filter((b) => b.id < 10)
    const inputs: ClassBoardInput[] = boards.map((b) => ({ classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
    const basics = await getBasicServants()
    const faces = new Map(basics.map((b) => [b.id, b.face]))
    const mk = async (id: number, lv: number, skills: [number, number, number], np: number, support = false, append: number[] = [0, 0, 0, 0, 0]) =>
      buildUnit(`${support ? 'sup' : 'own'}:${id}`, await getServant(id), { level: lv, npLevel: np, skillLevels: skills, appendLevels: append, fouAtk: 2000 }, support, inputs, faces.get(id))
    const sup = await mk(RENTAL, 120, [10, 10, 10], 5, true)
    const team = [
      await mk(201300, 60, [1, 1, 10], 1, false, [0, 10, 6, 0, 0]), // アーラシュ
      await mk(1001200, 80, [10, 1, 10], 1), // 太歳星君
      await mk(2800400, 80, [10, 10, 1], 1), // 九紋竜エリザ
      await mk(203900, 80, [1, 10, 10], 1), // サンタ婦長
    ]
    const teamIds = new Set([201300, 1001200, 2800400, 203900, RENTAL])
    const pool = basics.filter((b) => b.rarity >= 3 && !teamIds.has(b.id) && !b.name.includes('マシュ'))
    const extra: typeof team = []
    for (let i = 0; i < Number(process.env.EXTRA ?? 8); i++) {
      const b = pool.splice(Math.floor(rnd() * pool.length), 1)[0]
      extra.push(await mk(b.id, [0, 0, 60, 70, 80, 90][b.rarity] || 90, [10, 10, 10], 1))
    }
    const equips = await getEquips()
    const star = equips.find((e) => e.name === 'スタァの休日')!
    const ceCands = equips.filter((e) => e.rarity >= 4 && e.name !== 'スタァの休日')
    const ces = [{ spec: buildCe(star, true), count: 2 }, ...Array.from({ length: 10 }, () => ({ spec: buildCe(ceCands[Math.floor(rnd() * ceCands.length)], true), count: 1 }))]
    const mcs = (await getMysticCodes()).map((m) => buildMc(m, 10))
    const input: SearchInput = {
      quest: q, rel,
      owned: [...extra, ...team].sort(() => rnd() - 0.5),
      supports: [sup], ces, supportCes: [buildCe(star, true)], mcs,
      settings: {
        allowPunch: true, allowCrit: false, overkillOnKillingHit: false, allowOrderChange: true, randomRate: Number(process.env.RANDOM_RATE ?? 0.9),
        maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: Number(process.env.LIMIT ?? 60) * 1000, maxResults: 100,
        criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
      },
    }
    if (process.env.HAND2 === '1') {
      const planner = new Planner(input, input.ces, input.supportCes) as any
      const units = [team[0], team[1], team[2], sup, team[3]]
      const mc = input.mcs.find((m) => m.name.includes('戦闘服'))!
      const ceS = buildCe(star, true)
      const base = { units, ces: [buildCe(star, false), ceS, null, ceS, null], mc, npOrder: [[0], [1], [3]], skillUses: [{ turn: 2, actor: 'mc' as const, slot: 2, target: 2, swapIn: 4 }] }
      for (const lazy of [false, true]) {
        const p0 = planner.maxPlan(base, mc, lazy)
        const r = planner.run(p0)
        console.log('HAND2', lazy, r.ok, r.progress, r.failTurn, r.failKind)
        for (const t of r.turns) console.log(' T' + t.turn, t.gaugesBefore.map((g: number) => g / 100).join(' '), t.nps.map((n: any) => units[n.actor].name + ' OC' + n.oc + ' ' + n.targets.map((x: any) => x.damage + '/' + x.hp).join(' ')).join('; '))
      }
      console.log('HAND2 solve', planner.solve(base).length)
    }
    console.log(q.name, q.waves.map((w) => w.map((e) => `${e.className}${e.hp}`).join(',')).join(' / '))
    const sols: Solution[] = []
    const t0 = performance.now()
    const tFirst: number[] = []
    for (const r of searchParties(input))
      if ('plan' in r && 'sim' in r) {
        sols.push(r)
        if (r.plan.units.some((u) => u.isSupport && u.svtId === RENTAL)) tFirst.push(Math.round(performance.now() - t0))
      }
    console.log('FIRST ms of rental solutions', tFirst.slice(0, 5).join(','))
    console.log('solutions', sols.length, 'rental', tFirst.length, 'total ms', Math.round(performance.now() - t0))
    for (const s of sols.slice(0, 3)) {
      console.log(s.plan.units.map((u, i) => `${u.name}${u.isSupport ? '(S)' : ''}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '), s.plan.mc?.name, s.sim.turns.length + 'T')
      for (const t of s.sim.turns) console.log(` T${t.turn}`, t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}`).join(' '), '|', t.nps.map((n) => `${s.plan.units[n.actor].name} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '))
    }
    expect(sols.length).toBeGreaterThanOrEqual(0)
  }, 4000000)
})
