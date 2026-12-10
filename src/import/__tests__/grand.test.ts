import { describe, expect, it } from 'vitest'
import { grandScore, GRAND_THRESHOLD } from '../grand'

// カードの下の帯だけを塗った画像で、青（グランド）と金色（ふつう）を見分けられるか
function card(rgb: [number, number, number]) {
  const w = 100
  const h = 110
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const bar = y >= h * 0.94
      const c = bar ? rgb : ([120, 120, 120] as const)
      data[i] = c[0]
      data[i + 1] = c[1]
      data[i + 2] = c[2]
      data[i + 3] = 255
    }
  return { img: { width: w, height: h, data }, box: { x: 0, y: 0, w, h, col: 0, row: 0, score: 1 } }
}

describe('グランドの判定', () => {
  it('帯が青ければグランド、金色ならふつう', () => {
    const blue = card([40, 120, 220])
    const gold = card([240, 200, 40])
    expect(grandScore(blue.img, blue.box)).toBeGreaterThan(GRAND_THRESHOLD)
    expect(grandScore(gold.img, gold.box)).toBeLessThan(GRAND_THRESHOLD)
  })
})
