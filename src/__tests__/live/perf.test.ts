// 登録数が多い場合の探索時間の確認（LIVE=1 のときだけ）
import { describe, expect, it } from 'vitest'
import { getBasicServants, getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { questFromPhase } from '../../engine/quest'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'

const live = process.env.LIVE === '1'
const N = Number(process.env.N ?? 40)

;((!live) ? describe.skip : describe)('perf', () => {
  it('searches a large roster in time', async () => {
    const rel = await getRelations()
    const q = questFromPhase(await getQuestPhase(93031007, 3))
    const basics = await getBasicServants()
    const pick = basics.filter((b) => b.rarity >= 3).filter((_, i) => i % 7 === 0).slice(0, N)
    const build = { level: 90, npLevel: 1, skillLevels: [10, 10, 10] as [number, number, number], appendLevels: [0, 10, 0, 0, 0], fouAtk: 1000 }
    const owned = []
    for (const b of pick) owned.push(buildUnit(`own:${b.id}`, await getServant(b.id), build, false, []))
    const supIds = [504500, 503900, 604200, 2800100, 501900, 500800, 901400]
    const supports = []
    for (const id of supIds) supports.push(buildUnit(`sup:${id}`, await getServant(id), { ...build, appendLevels: [0, 0, 0, 0, 0] }, true, []))
    const equips = await getEquips()
    const ceNames = ['カレイドスコープ', 'ブラック・グレイル', 'ザ・ボーダーランド', '魔性菩薩', 'アトラス院礼装']
    const ceList = equips.filter((e) => ceNames.includes(e.name))
    const mcs = await getMysticCodes()
    const input: SearchInput = {
      quest: q,
      rel,
      owned,
      supports,
      ces: ceList.map((e) => ({ spec: buildCe(e, true), count: 1 })),
      supportCes: ceList.map((e) => buildCe(e, true)),
      mcs: mcs.filter((m) => [20, 210, 30, 110].includes(m.id)).map((m) => buildMc(m, 10)),
      settings: {
        allowPunch: false,
        allowCrit: false,
        overkillOnKillingHit: false,
        maxNpPerWave: 1,
        skillSeconds: 2,
        punchSeconds: 2,
        timeLimitMs: 60000,
        maxResults: 100,
        criteria: ['orderChange', 'time', 'skills', 'freeCe'],
      },
    }
    const t0 = Date.now()
    const sols: Solution[] = []
    let last
    for (const r of searchParties(input)) {
      if ('plan' in r) sols.push(r)
      else last = r
    }
    console.log('owned', owned.length, 'time', Date.now() - t0, 'ms', JSON.stringify(last), 'solutions', sols.length)
    for (const s of sols.slice(0, 8)) console.log(s.plan.units.map((u, i) => `${u.name}${u.isSupport ? '(S)' : ''}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '), JSON.stringify(s.metrics))
    expect(true).toBe(true)
  }, 600000)
})
