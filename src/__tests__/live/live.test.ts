// 実データ（Atlas API）を使った動作確認。ネットワークが必要なので LIVE=1 のときだけ実行する。
import { describe, expect, it } from 'vitest'
import { getEquips, getMysticCodes, getQuestPhase, getRelations, getServant } from '../../data/atlas'
import { buildUnit } from '../../engine/parse/unit'
import { buildMc, buildCe } from '../../engine/parse/ce'
import { searchParties } from '../../search/parties'
import type { Solution, SearchInput } from '../../search/types'
import { questFromPhase } from '../../engine/quest'

const live = process.env.LIVE === '1'

;((!live) ? describe.skip : describe)('live search', () => {
  it('finds a 3T setup on an LB6 free quest', async () => {
    const rel = await getRelations()
    const q = questFromPhase(await getQuestPhase(93031007, 3))
    const build = { level: 90, npLevel: 1, skillLevels: [10, 10, 10] as [number, number, number], appendLevels: [0, 10, 0, 0, 0], fouAtk: 1000 }
    const morgan = buildUnit('own:morgan', await getServant(704000), build, false, [])
    const koyaOwn = buildUnit('own:koya', await getServant(604200), build, false, [])
    const koyaSup = buildUnit('sup:koya', await getServant(604200), { ...build, appendLevels: [0, 0, 0, 0, 0] }, true, [])
    const equips = await getEquips()
    const kaleido = equips.find((e) => e.name === 'カレイドスコープ')!
    const mcs = await getMysticCodes()
    const input: SearchInput = {
      quest: q,
      rel,
      owned: [morgan, koyaOwn],
      supports: [koyaSup],
      ces: [{ spec: buildCe(kaleido, true), count: 1 }],
      supportCes: [buildCe(kaleido, true)],
      mcs: mcs.filter((m) => [20, 210].includes(m.id)).map((m) => buildMc(m, 10)),
      settings: {
        allowPunch: false,
        allowCrit: false,
        overkillOnKillingHit: false,
        maxNpPerWave: 1,
        skillSeconds: 2,
        punchSeconds: 2,
        timeLimitMs: 20000,
        maxResults: 20,
        criteria: ['orderChange', 'time', 'skills', 'freeCe'],
      },
    }
    console.log(q.waves.map((w) => w.map((e) => `${e.name}(${e.className}) ${e.hp}`).join(', ')).join('\n'))
    const sols: Solution[] = []
    for (const r of searchParties(input)) if ('plan' in r) sols.push(r)
    for (const s of sols.slice(0, 5)) {
      console.log(
        s.plan.units.map((u, i) => `${u.name}${u.isSupport ? '(S)' : ''}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / '),
        s.plan.mc?.name,
        JSON.stringify(s.metrics),
      )
      for (const t of s.sim.turns)
        console.log(
          ` T${t.turn}`,
          t.skills.map((u) => `${u.actor === 'mc' ? 'MC' : s.plan.units[u.actor].name}S${u.slot + 1}${u.target !== undefined ? '→' + s.plan.units[u.target].name : ''}`).join(' '),
          '| gauges', t.gaugesBefore.map((g) => g / 100).join('/'),
          '|', t.nps.map((n) => `${s.plan.units[n.actor].name} OC${n.oc} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(' ')} refund ${n.refund / 100}%`).join('; '),
        )
    }
    expect(sols.length).toBeGreaterThan(0)
  }, 120000)
})
