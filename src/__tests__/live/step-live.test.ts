// ステップ実行（settings.stepMode）の確認：区切りごとに止まり、通常の探索と同じ解が出る。デバッグプリセットで確認する（LIVE=1）。
//   LIVE=1 [N=3,6] npx vitest run src/__tests__/live/step-live.test.ts --disableConsoleIntercept
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { debugPresetState } from '../../search/debugPreset'
import { prepareSearch } from '../../state/prepare'
import { defaultState } from '../../state/store'
import { searchParties } from '../../search/parties'
import { STEP_PHASES, type StepInfo } from '../../search/steps'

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

;(process.env.LIVE && existsSync(join(data, 'basic_servant.json')) ? describe : describe.skip)('ステップ実行', () => {
  for (const n of (process.env.N ?? '3,6').split(',').map(Number)) {
    it(`${n} 騎のプリセット`, async () => {
      const input = await prepareSearch(debugPresetState(defaultState(), n), () => {})
      const run = (stepMode: boolean) => {
        const sigs: string[] = []
        const steps: StepInfo[] = []
        for (const r of searchParties({ ...input, settings: { ...input.settings, stepMode, timeLimitMs: 120_000 } })) {
          if ('stepInfo' in r) steps.push(r.stepInfo)
          else if ('plan' in r) sigs.push(r.signature)
        }
        return { sigs: sigs.sort(), steps }
      }
      const plain = run(false)
      const stepped = run(true)
      expect(plain.steps.length).toBe(0)
      expect(stepped.sigs).toEqual(plain.sigs)
      // フェーズは 1〜7 の順に進み、フェーズの中のステップ番号は 1 から連番
      let phase = 0
      let step = 0
      for (const s of stepped.steps) {
        expect(s.phaseName).toBe(STEP_PHASES[s.phase - 1])
        if (s.phase !== phase) {
          expect(s.phase).toBeGreaterThan(phase)
          phase = s.phase
          step = 0
        }
        expect(s.step).toBe(++step)
      }
      expect(stepped.steps.at(-1)?.phase).toBe(STEP_PHASES.length)
      const per = STEP_PHASES.map((_, i) => stepped.steps.filter((s) => s.phase === i + 1).length)
      console.log(`${n} 騎：解 ${plain.sigs.length} 件・ステップ ${stepped.steps.length}（フェーズごと ${per.join('/')}）`, stepped.steps.slice(0, 2).map((s) => `F${s.phase}-S${s.step} ${s.title}`).join(' | '))
    }, 600_000)
  }
})
