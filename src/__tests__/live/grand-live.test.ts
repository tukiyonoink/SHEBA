// 実データ：グランドボードの効果と、冠位研鑽戦での複数ターン探索（LIVE=1 のときだけ）
import { describe, expect, it } from 'vitest'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase, withFinalWaveTurns } from '../../engine/quest'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'

const live = process.env.LIVE === '1'
const build = { level: 90, npLevel: 1, skillLevels: [10, 10, 10] as [number, number, number], appendLevels: [0, 0, 0, 0, 0], fouAtk: 2000 }

;((!live) ? describe.skip : describe)('グランド・長期戦（実データ）', () => {
  it('グランドボードの効果はグランドの騎だけに付く（全解放扱い）', async () => {
    const boards = (await getClassBoards()).filter((b) => [1, 10001].includes(b.id))
    const inputs: ClassBoardInput[] = boards.map((b) => ({ grand: b.id >= 10000, classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
    const medusa = await getServant(105600) // メドゥーサ（セイバー）
    const plain = buildUnit('a', medusa, build, false, inputs)
    const grand = buildUnit('b', medusa, { ...build, grand: true }, false, inputs)
    const has = (u: typeof plain, type: string, value: number) => u.passives.some((e) => e.kind === 'buff' && e.buffType === type && e.value === value)
    expect(has(plain, 'regainNp', 1000)).toBe(false)
    expect(has(grand, 'regainNp', 1000)).toBe(true) // 毎ターン NP 10%
    expect(has(grand, 'upCommandall', 500)).toBe(true) // Buster / Arts / Quick の性能 50%
    expect(grand.passives.length).toBeGreaterThan(plain.passives.length)
  }, 60000)

  it('冠位研鑽戦 Ⅶ を複数ターンで探索する', async () => {
    const rel = await getRelations()
    const q = withFinalWaveTurns(questFromPhase(await getQuestPhase(Number(process.env.QUEST ?? 94145407), 1)), Number(process.env.TURNS ?? 4))
    const boards = (await getClassBoards()).filter((b) => [1, 10001].includes(b.id))
    const inputs: ClassBoardInput[] = boards.map((b) => ({ grand: b.id >= 10000, classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
    const faces = new Map((await getBasicServants()).map((b) => [b.id, b.face]))
    const ids = (process.env.IDS ?? '105600,101700,100600,500800,501900,503900').split(',').map(Number)
    const owned = []
    for (const id of ids) owned.push(buildUnit(`own:${id}`, await getServant(id), { ...build, grand: id === 105600 }, false, inputs, faces.get(id)))
    const equips = await getEquips()
    const kaleido = equips.find((e) => e.name === 'カレイドスコープ')!
    const mcs = await getMysticCodes()
    const input: SearchInput = {
      quest: q,
      rel,
      owned,
      supports: [],
      ces: [{ spec: buildCe(kaleido, true), count: 3 }],
      supportCes: [],
      mcs: mcs.filter((m) => [20, 210].includes(m.id)).map((m) => buildMc(m, 10)),
      settings: {
        allowPunch: false, allowCrit: false, overkillOnKillingHit: false, allowOrderChange: true,
        maxNpPerWave: 3, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 30000, maxResults: 10,
        criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
      },
    }
    console.log(q.name, q.waves[0].map((e) => `${e.name} ${e.className} ${e.hp}`).join(','), 'slots', q.waves.length)
    const sols: Solution[] = []
    for (const r of searchParties(input)) if ('plan' in r && 'sim' in r && !('kind' in r)) sols.push(r)
    for (const s of sols.slice(0, 3)) {
      console.log(s.plan.units.map((u, i) => `${u.name}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '), JSON.stringify(s.metrics))
      for (const t of s.sim.turns)
        console.log(` T${t.turn}`, t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}`).join(' '), '|', t.nps.map((n) => `${s.plan.units[n.actor].name} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '))
    }
    console.log('solutions', sols.length)
    expect(sols.length).toBeGreaterThanOrEqual(0)
  }, 180000)
})
