import { describe, expect, it } from 'vitest'
import { isRealNp } from '../slim'

describe('伏せ字の宝具の枠', () => {
  it('名前が「？？？」で効果が無いものだけ除く', () => {
    expect(isRealNp({ name: '？？？', functions: [] })).toBe(false)
    expect(isRealNp({ name: '？？？', functions: [{}] })).toBe(true)
    expect(isRealNp({ name: '秘剣・比翼閃耀', functions: [{}] })).toBe(true)
  })
})
