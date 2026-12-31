import { describe, expect, it } from 'vitest'
import { ceDominates } from '../virtualCe'
import type { CeSpec, Effect } from '../../engine/types'

const buff = (value: number): Effect =>
  ({ kind: 'buff', buffType: 'upNpdamage', value, target: 'self', cond: { self: [], holder: [] } }) as unknown as Effect
const ce = (key: string, atk: number, cost: number, v: number): CeSpec => ({ key, equipId: 0, name: key, atk, cost, mlb: true, effects: [buff(v)], relevant: true })

describe('ceDominates', () => {
  it('効果・ATK が上でコストが同じか低いなら上位互換', () => {
    expect(ceDominates(ce('a', 2000, 9, 80), ce('b', 1000, 9, 60))).toBe(true)
  })
  it('コストが低い礼装は下位互換にしない', () => {
    expect(ceDominates(ce('a', 2000, 12, 80), ce('b', 1000, 9, 60))).toBe(false)
  })
  it('効果が劣る側は上位互換にならない', () => {
    expect(ceDominates(ce('a', 2000, 9, 50), ce('b', 1000, 9, 60))).toBe(false)
  })
})
