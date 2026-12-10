// グランドサーヴァントの判定。霊基一覧のカードは、グランドだと枠と下の帯（「Grand Servant」）が青くなる
// （ふつうのカードは金色。フォウの +% が付いていても帯の左右の端は金色のまま）。
import type { CardBox, Img } from './grid.ts'

/** 帯の左右の端の色（青 − 赤）の平均。大きいほど青い */
export function grandScore(img: Img, box: CardBox): number {
  let sum = 0
  let n = 0
  for (const [x0, x1] of [
    [0.04, 0.16],
    [0.84, 0.96],
  ]) {
    for (let y = Math.round(box.y + box.h * 0.945); y <= Math.round(box.y + box.h * 0.985); y++) {
      if (y < 0 || y >= img.height) continue
      for (let x = Math.round(box.x + box.w * x0); x < box.x + box.w * x1; x++) {
        if (x < 0 || x >= img.width) continue
        const i = (y * img.width + x) * 4
        sum += img.data[i + 2] - img.data[i]
        n++
      }
    }
  }
  return n ? sum / n : 0
}

export const GRAND_THRESHOLD = 40
