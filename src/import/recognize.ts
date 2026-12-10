// スクショ 1 枚からサーヴァント（スキル強化画面）または礼装（霊基一覧）と、レベル・スキルレベルを読み取る
import { detectGrid } from './grid.ts'
import type { CardBox, Img } from './grid.ts'
import { cardFeature, distance, faceBox, FEAT_LEN, matchFace, regionFeature } from './match.ts'
import type { Candidate, FaceRefs } from './match.ts'
import { grandScore, GRAND_THRESHOLD } from './grand.ts'
import { BANDS, readCardText, readCeMlb } from './ocr.ts'

export interface RecognizedCard {
  box: CardBox
  candidates: Candidate[]
  /** 照合に自信があるか */
  confident: boolean
  level?: number
  maxLevel?: number
  /** スキルレベル（未開放は 0） */
  skills?: [number, number, number]
  /** 礼装の凸数の星がすべて点いているか（礼装のみ） */
  mlbStars?: boolean
  /** グランドサーヴァント（枠が青い。サーヴァントのみ） */
  grand?: boolean
}

/** この距離より遠ければカードとみなさない */
const MAX_DIST = 40
/** 1 位がこの距離以内で、2 位との比がこれ以上なら自信あり */
const SURE_DIST = 30
const SURE_RATIO = 1.8

function isSure(c: Candidate[]): boolean {
  return c.length > 0 && c[0].dist < SURE_DIST && (c.length < 2 || c[1].dist / c[0].dist >= SURE_RATIO)
}

/** 自信のあるカードで顔アイコンの位置のずれを探し、全カードに共通の補正量を返す */
function refineOffset(img: Img, refs: FaceRefs, sure: { box: CardBox; c: Candidate }[]): { dx: number; dy: number } {
  const idx = new Map(refs.names.map((n, i) => [n, i]))
  const dxs: number[] = []
  const dys: number[] = []
  for (const { box, c } of sure.slice(0, 6)) {
    const i = idx.get(c.face)
    if (i === undefined) continue
    const fb = faceBox(box)
    const at = (dx: number, dy: number) => distance(regionFeature(img, fb.x + dx, fb.y + dy, fb.s), refs.feats, i * FEAT_LEN)
    // 粗く（カード幅の 3% 刻みで ±15%）探してから、そのまわりを 1% 刻みで探す
    let best = { d: Infinity, dx: 0, dy: 0 }
    const search = (cx: number, cy: number, step: number, r: number) => {
      for (let oy = -r; oy <= r; oy++)
        for (let ox = -r; ox <= r; ox++) {
          const dx = cx + ox * step
          const dy = cy + oy * step
          const d = at(dx, dy)
          if (d < best.d) best = { d, dx, dy }
        }
    }
    search(0, 0, box.w * 0.03, 5)
    search(best.dx, best.dy, box.w * 0.01, 2)
    dxs.push(best.dx)
    dys.push(best.dy)
  }
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0)
  return { dx: med(dxs), dy: med(dys) }
}

/** 霊基一覧で、カードの一覧が始まる位置（画面の高さに対する比）。これより上はタブなどに隠れる */
const CE_LIST_TOP = 0.245

export type CardKind = 'servant' | 'ce'

export function recognize(img: Img, refs: FaceRefs, kind: CardKind = 'servant'): RecognizedCard[] {
  const grid = detectGrid(img)
  if (!grid) return []
  // 1 回目：大まかな位置で照合し、自信のあるカードで位置を補正する
  const first = grid.cards.map((box) => ({ box, c: matchFace(cardFeature(img, box), refs, 2) }))
  const sure = first.filter((x) => isSure(x.c)).map((x) => ({ box: x.box, c: x.c[0] }))
  const { dx, dy } = sure.length ? refineOffset(img, refs, sure) : { dx: 0, dy: 0 }
  const out: RecognizedCard[] = []
  for (const b of grid.cards) {
    const box = { ...b, x: b.x + dx, y: b.y + dy }
    // 縦の補正で画面から大きくはみ出したカードは除く（礼装は Lv が上にあるので半分見えていればよい）
    const minVisible = kind === 'ce' ? 0.55 : 0.75
    if (Math.min(img.height, box.y + box.h) - Math.max(0, box.y) < box.h * minVisible) continue
    const candidates = matchFace(cardFeature(img, box), refs, 5)
    if (!candidates.length || candidates[0].dist > MAX_DIST) continue
    let text = readCardText(img, box, kind === 'servant')
    // 一覧の上端で切れたカードは Lv の数字が欠けて別の数字に読めることがあるので読まない
    if (kind === 'ce' && box.y + BANDS.LV_BAND.y0 * box.h < CE_LIST_TOP * img.height) text = {}
    const mlbStars = kind === 'ce' ? readCeMlb(img, box) : undefined
    const grand = kind === 'servant' ? grandScore(img, box) > GRAND_THRESHOLD : undefined
    out.push({ box, candidates, confident: isSure(candidates), ...text, ...(mlbStars !== undefined ? { mlbStars } : {}), ...(grand !== undefined ? { grand } : {}) })
  }
  return out
}
