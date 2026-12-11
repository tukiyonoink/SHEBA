import { describe, expect, it } from 'vitest'
import { npSecondsNote, npSecondsOf } from '../npSeconds'

describe('宝具演出の秒数の表', () => {
  it('図鑑番号で引ける', () => {
    expect(npSecondsOf(39)).toBe(6.4) // 佐々木小次郎
    expect(npSecondsOf(281)).toBe(8.1) // ボイジャー
    expect(npSecondsOf(undefined)).toBeUndefined()
    expect(npSecondsOf(99999)).toBeUndefined()
  })
  it('条件つきで変わる秒数を説明できる', () => {
    expect(npSecondsNote(281)).toBe('11.6 秒（3）')
    expect(npSecondsNote(39)).toBeUndefined()
  })
})
