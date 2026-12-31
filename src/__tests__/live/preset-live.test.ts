// デバッグ用プリセット（src/search/debugPreset.ts）で、実データの探索がどう動くかの確認。npm run data の生成物がある LIVE=1 のときだけ動く。
//   LIVE=1 N=3,4,5 EXH=1 LIMIT=60 npx vitest run src/__tests__/live/preset-live.test.ts --disableConsoleIntercept
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { debugPresetState } from '../../search/debugPreset'
import { prepareSearch } from '../../state/prepare'
import { defaultState } from '../../state/store'
import { searchParties } from '../../search/parties'
import { searchPartiesV2 } from '../../search/exhaustiveV2'
import type { SearchProgress } from '../../search/types'
import type { TraceParty } from '../../search/trace'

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

const sizes = (process.env.N ?? '3,4,5,6,7').split(',').map(Number)
;(process.env.LIVE && existsSync(join(data, 'basic_servant.json')) ? describe : describe.skip)('デバッグ用プリセット', () => {
  for (const n of sizes) {
    it(`${n} 騎`, async () => {
      const state = debugPresetState(defaultState(), n)
      const input = await prepareSearch(state, () => {})
      const parties: TraceParty[] = []
      const exhaustive = !!process.env.EXH
      const t0 = Date.now()
      let sols = 0
      let last: SearchProgress | undefined
      const v2 = !!process.env.V2
      const settings = { ...input.settings, exhaustive: exhaustive || v2, ...(v2 ? { exhaustiveV2: true, exhaustiveLimitMs: Number(process.env.LIMIT ?? 60) * 1000 } : {}), npDb: !!process.env.NPDB, trace: true, timeLimitMs: Number(process.env.LIMIT ?? 60) * 1000 }
      for (const r of (v2 ? searchPartiesV2 : searchParties)({ ...input, settings, onTrace: (b) => parties.push(...b.parties) })) {
        if ('plan' in r) {
          sols++
          if (process.env.SHOW) console.log('SOL', r.plan.units.map((u, i) => u.name + (u.isSupport ? '(サ)' : '') + (r.plan.ces[i] ? '+' + r.plan.ces[i]!.name : '')).join('/'), 'MC:', r.plan.mc?.name ?? '-', 'T', r.sim.turns.length, '手', r.plan.skillUses.length, 'NP', JSON.stringify(r.plan.npOrder.map((o) => o.map((i) => r.plan.units[i].name))), JSON.stringify(r.plan.skillUses.map((u) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : r.plan.units[u.actor].name}S${u.slot + 1}${u.target !== undefined ? '→' + r.plan.units[u.target].name : ''}`)))
        }
        else if ('near' in r) {
          if (process.env.SHOW) console.log('NEAR', JSON.stringify(r.near, (k, v) => (k === 'plan' || k === 'sim' ? undefined : v)).slice(0, 600))
        } else if (!('changes' in r)) last = r
      }
      if (process.env.DUMP) console.log(JSON.stringify(parties.map((p) => [p.id, p.units, p.status, p.note])))
      const st = (s: string) => parties.filter((p) => p.status === s).length
      const beam = parties.flatMap((p) => p.solves).filter((s) => s.nodes.length)
      console.log(
        `${n} 騎 ${v2 ? '全件 v2' : exhaustive ? '全件' : '簡易'}: ${((Date.now() - t0) / 1000).toFixed(1)}秒 解 ${sols} 件 編成 ${parties.length}（通過 ${st('viable')}・コスト ${st('cost')}・火力 ${st('damage')}・NP ${st('supply')}）` +
          ` ビームあり ${beam.length} 件・手 ${beam.reduce((a, s) => a + s.nodes.length, 0)} cuts=${JSON.stringify(last?.cuts)}`,
      )
      // 全件探索の 3 騎：解が出る（仮想礼装が ON のときは、礼装の付け方違いの解も出るので件数は固定しない）
      if (n === 3 && exhaustive) expect(sols).toBeGreaterThan(0)
      // 6 騎：クロエ S2（退避）・ハベトロット S3（自爆）で前衛を入れ替える手順。スキルでの退場も探索に入れたので解が出る
      if (n === 6) expect(sols).toBeGreaterThan(0)
    }, 900_000)
  }
})
