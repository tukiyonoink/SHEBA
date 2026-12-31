import { describe, expect, it } from 'vitest'
import { GRAND_ATK, newServantEntry } from '../../state/store'

describe('グランド強化', () => {
  it('既定はオフ、ATK の上乗せは 1000', () => {
    expect(newServantEntry(1, false).grand).toBeFalsy()
    expect(GRAND_ATK).toBe(1000)
  })
})
