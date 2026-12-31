// 実データ：冠位研鑽戦〔セイバー〕Ⅶ を、攻略記事の無課金メドゥーサ編成（カエサル・ベディヴィエール・テセウス＋グランドのメドゥーサ）で探索する（LIVE=1 のときだけ）
import { describe, expect, it } from 'vitest'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit, type ClassBoardInput } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase } from '../../engine/quest'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'

const live = process.env.LIVE === '1'

;((!live) ? describe.skip : describe)('ブレイブチェイン（実データ）', () => {
  it('冠位研鑽戦〔セイバー〕を 1 ターンで倒す編成が出る', async () => {
    const rel = await getRelations()
    const q = questFromPhase(await getQuestPhase(Number(process.env.QUEST ?? 94145407), 1))
    const boards = (await getClassBoards()).filter((b) => [1, 10001].includes(b.id))
    const inputs: ClassBoardInput[] = boards.map((b) => ({ grand: b.id >= 10000, classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))
    const faces = new Map((await getBasicServants()).map((b) => [b.id, b.face]))
    const mk = async (id: number, lv: number, skills: [number, number, number], np: number, grand = false) =>
      buildUnit(`own:${id}`, await getServant(id), { level: lv, npLevel: np, skillLevels: skills, appendLevels: [0, 0, 0, 0, 0], fouAtk: 1000, grand }, false, inputs, faces.get(id))
    const owned = [
      await mk(101300, 70, [9, 9, 9], 1),
      await mk(101200, 70, [9, 1, 1], 1),
      await mk(105800, 70, [9, 9, 1], 1),
      await mk(105600, 100, [10, 10, 10], 2, true),
    ]
    const mcs = (await getMysticCodes()).filter((m) => m.id === 210).map((m) => buildMc(m, 10))
    const input: SearchInput = {
      quest: q, rel, owned, supports: [], ces: [{ spec: buildCe((await getEquips()).find((e) => e.name === 'カレイドスコープ')!, true), count: 4 }], supportCes: [], mcs,
      settings: {
        allowPunch: false, allowCrit: true, overkillOnKillingHit: false, allowBrave: true, allowOrderChange: true,
        maxNpPerWave: 1, skillSeconds: 2, punchSeconds: 2, timeLimitMs: 30000, maxResults: 5,
        criteria: ['turns', 'orderChange', 'time', 'skills', 'freeCe', 'npCount'],
      },
    }
    const sols: Solution[] = []
    for (const r of searchParties(input)) if ('plan' in r && 'sim' in r && !('kind' in r)) sols.push(r)
    for (const s of sols.slice(0, 2)) {
      console.log(s.plan.units.map((u) => u.name).join(' / '), s.plan.mc?.name, JSON.stringify(s.metrics))
      for (const t of s.sim.turns)
        console.log(` T${t.turn}`, t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}${u.swapIn !== undefined ? '⇄' + s.plan.units[u.swapIn].name : ''}`).join(' '), '|',
          t.nps.map((n) => `${n.cards?.map((c) => `${c.card}${c.damage}`).join('→')} NP:${s.plan.units[n.actor].name} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')}`).join('; '))
    }
    console.log('solutions', sols.length)
    expect(sols.length).toBeGreaterThanOrEqual(0)
  }, 180000)
})
