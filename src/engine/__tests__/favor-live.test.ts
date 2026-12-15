// スペース・エレシュキガルの手組みの確認（4 騎プリセット。常夏即売会場）。LIVE=1 [NP5=1] で実行。
//   T1 エレ S1〜S3・サンタ S2・礼装 S2（エレ対象）→ エレ宝具 / T2 エレ↔オベロン・サンタ S3・オベロン S1 → サンタ宝具 / T3 邪ンヌ S2・S3・オベロン S2・S3・礼装 S1 → 邪ンヌ宝具
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { debugPresetState } from '../../debugPreset'
import { prepareSearch } from '../../prepare'
import { defaultState } from '../../store'
import { simulate } from '../battle'

const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')
;(globalThis as Record<string, unknown>).self ??= globalThis
;(globalThis as Record<string, unknown>).location = new URL('http://localhost/')
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input)
  if (u.startsWith('http://localhost/data/JP/')) {
    const file = join(data, decodeURIComponent(u.slice('http://localhost/data/JP/'.length)))
    return existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 })
  }
  return realFetch(input, init)
}) as typeof fetch
;(process.env.LIVE && existsSync(join(data, 'basic_servant.json')) ? it : it.skip)('エレシュキガルの手組み', async () => {
  const st = debugPresetState(defaultState(), 7)
  if (process.env.NP5) st.owned.find((o) => o.svtId === 3300200)!.npLevel = 5
  const input = await prepareSearch(st, () => {})
  const by = (id: number) => input.owned.find((u) => u.svtId === id)!
  const units = [by(3300200), by(402200), by(703100), by(2800100)]
  const ceS = (n: string) => input.ces.find((c) => c.spec.name.includes(n))!.spec
  const S = (turn: number, actor: number | 'mc', slot: number, target?: number, swapIn?: number) => ({ turn, actor, slot, target, swapIn })
  const plan = {
    units, ces: [ceS('黒の聖杯'), ceS('エアリアル'), ceS('名探偵'), null], mc: input.mcs[0],
    npOrder: [[0], [1], [2]],
    skillUses: [
      S(1, 0, 0), S(1, 0, 1), S(1, 0, 2), S(1, 1, 1), S(1, 'mc', 1, 0),
      S(2, 'mc', 2, 0, 3), S(2, 1, 2), S(2, 3, 0),
      S(3, 2, 1), S(3, 2, 2), S(3, 3, 1, 2), S(3, 3, 2, 1), S(3, 'mc', 0),
    ],
  }
  if (process.env.SKILLS) for (const u of units) for (const k of u.skills) console.log('SK', u.name.slice(0, 5), k.name, k.cooldown, k.effects.filter((e) => e.kind !== 'buff' || e.target === 'self' || e.target === 'ptAll').map((e) => e.kind === 'buff' ? e.buffType + ':' + e.target : e.kind + ':' + e.target + ':' + (e as { value?: number }).value).join(' '))
  const sim = simulate(plan as never, input.quest, input.rel, { ...input.settings, randomRate: 0.9 } as never)
  for (const t of sim.turns) {
    console.log('T' + t.turn, 'gauges', t.gaugesBefore.map((g, i) => units[i].name.slice(0, 4) + ':' + g / 100).join(' '))
    for (const n of t.nps) console.log('  NP', units[n.actor].name, 'OC' + n.oc, 'favor', JSON.stringify(n.favor), n.targets.map((x) => x.damage + '/' + x.hp).join(' '))
  }
  console.log('RESULT', sim.ok, sim.failKind, sim.failTurn)
  expect(sim.turns[0].nps[0].favor?.points).toBe(34) // 絆 5 + 開始 5 + スキル 3×3 + 最初 2 + 礼装 S2 の対象 5 + カード 3 + OC2 5
}, 60000)
