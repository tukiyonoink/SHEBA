// スクショ（スキル強化画面などのサーヴァント一覧）からカードの位置を見つける。
// 1. 縦エッジの列ごとの量の自己相関でカードの横の間隔（＝表示サイズ）を求める
// 2. カード幅が TW px になるよう縮小したエッジ画像に、カードの平均的なエッジ形状（テンプレート）を当て、
//    格子の位置（位相）を決める。5〜7 列のどの表示サイズでもカードの形は相似なので同じテンプレートで扱える
import { CARD_TEMPLATE } from './cardTemplate.ts'

/** RGBA の画像（canvas の ImageData と同じ形） */
export interface Img {
  width: number
  height: number
  data: Uint8ClampedArray | Uint8Array
}

export interface CardBox {
  /** カード外枠の左上と大きさ（px） */
  x: number
  y: number
  w: number
  h: number
  col: number
  row: number
  /** テンプレートとの一致度 */
  score: number
}

export interface Grid {
  pitchX: number
  pitchY: number
  cards: CardBox[]
}

// カードの寸法は横の間隔を 1 とした比（5 列表示の実測：間隔 318px、幅 278px、高さ 305px、縦の間隔 339px）
export const CARD_W = 278 / 318
export const CARD_H = 305 / 318
const PITCH_Y = 339 / 318
/** テンプレートの大きさ（カード幅を TW px に縮小したもの） */
export const TW = 32
export const TH = Math.round((TW * CARD_H) / CARD_W)
const EDGE = 40

function luminance(img: Img): Float32Array {
  const { width: w, height: h, data } = img
  const L = new Float32Array(w * h)
  for (let i = 0, p = 0; i < L.length; i++, p += 4) L[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
  return L
}

/** 横の間隔：列ごとの縦エッジの量の自己相関が最大になる周期 */
function pitchOf(L: Float32Array, W: number, H: number): number {
  const p = new Float32Array(W)
  for (let y = Math.round(H * 0.25); y < H; y++) {
    const r = y * W
    for (let x = 0; x < W - 1; x++) if (Math.abs(L[r + x + 1] - L[r + x]) > EDGE) p[x]++
  }
  let mean = 0
  for (const v of p) mean += v
  mean /= W
  const lo = Math.round(W / 16)
  const hi = Math.round(W / 3)
  const ac: number[] = []
  let best = lo
  for (let k = lo; k <= hi; k++) {
    let s = 0
    for (let i = 0; i + k < W; i++) s += (p[i] - mean) * (p[i + k] - mean)
    ac[k] = s / (W - k)
    if (ac[k] > ac[best]) best = k
  }
  const a = ac[best - 1] ?? ac[best]
  const c = ac[best + 1] ?? ac[best]
  const denom = a - 2 * ac[best] + c
  return best + (denom < 0 ? (0.5 * (a - c)) / denom : 0)
}

/** (x0, y0) から scale px ごとに平均した w×h の縮小輝度画像。画面外は端の値を延ばす（偽のエッジを作らない） */
function downsample(img: Img, scale: number, x0: number, y0: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h)
  const { width: W, height: H, data } = img
  const step = Math.max(1, Math.round(scale))
  for (let j = 0; j < h; j++) {
    let ya = Math.max(0, Math.round(y0 + j * scale))
    let yb = Math.min(H, Math.round(y0 + (j + 1) * scale))
    if (yb <= ya) [ya, yb] = ya >= H ? [H - step, H] : [0, step]
    for (let i = 0; i < w; i++) {
      let xa = Math.max(0, Math.round(x0 + i * scale))
      let xb = Math.min(W, Math.round(x0 + (i + 1) * scale))
      if (xb <= xa) [xa, xb] = xa >= W ? [W - step, W] : [0, step]
      let s = 0
      for (let y = ya; y < yb; y++) {
        let p = (y * W + xa) * 4
        for (let x = xa; x < xb; x++, p += 4) s += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
      }
      out[j * w + i] = s / ((xb - xa) * (yb - ya))
    }
  }
  return out
}

function gradient(D: Float32Array, w: number, h: number): Float32Array {
  const E = new Float32Array(w * h)
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i
      E[k] = Math.abs(D[k + 1] - D[k]) + Math.abs(D[k + w] - D[k])
    }
  return E
}

/** 縮小したエッジ画像（テンプレート作成と検出で共用） */
export function edgeMap(img: Img, scale: number, x0: number, y0: number, w: number, h: number): Float32Array {
  const D = downsample(img, scale, x0, y0, w + 1, h + 1)
  const E1 = gradient(D, w + 1, h + 1)
  const E = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) E[j * w + i] = E1[j * (w + 1) + i]
  return E
}

/** 平均 0・ノルム 1 にしたテンプレート */
const template: Float32Array = (() => {
  const t = Float32Array.from(CARD_TEMPLATE)
  let m = 0
  for (const v of t) m += v
  m /= t.length || 1
  let n = 0
  for (let i = 0; i < t.length; i++) {
    t[i] -= m
    n += t[i] * t[i]
  }
  n = Math.sqrt(n) || 1
  for (let i = 0; i < t.length; i++) t[i] /= n
  return t
})()

export function detectGrid(img: Img): Grid | null {
  const { width: W, height: H } = img
  if (template.length !== TW * TH) return null
  const L = luminance(img)
  const pitchX = pitchOf(L, W, H)
  const pitchY = pitchX * PITCH_Y
  const cw = CARD_W * pitchX
  const ch = CARD_H * pitchX
  const scale = cw / TW

  // 上下が切れたカードも拾えるよう、縦にテンプレートの 1/4 ずつ余白を足す
  const pad = Math.ceil(TH / 4)
  const ew = Math.floor(W / scale)
  const eh = Math.floor(H / scale) + 2 * pad
  const E = edgeMap(img, scale, 0, -pad * scale, ew, eh)

  // 各位置での正規化相関（テンプレートは平均 0 なので、局所のノルムで割るだけでよい）
  const cwN = ew - TW + 1
  const chN = eh - TH + 1
  if (cwN <= 0 || chN <= 0) return null
  const sq = new Float64Array((ew + 1) * (eh + 1))
  const sm = new Float64Array((ew + 1) * (eh + 1))
  for (let j = 0; j < eh; j++)
    for (let i = 0; i < ew; i++) {
      const v = E[j * ew + i]
      const k = (j + 1) * (ew + 1) + i + 1
      sq[k] = v * v + sq[k - 1] + sq[k - ew - 1] - sq[k - ew - 2]
      sm[k] = v + sm[k - 1] + sm[k - ew - 1] - sm[k - ew - 2]
    }
  const rect = (a: Float64Array, i: number, j: number) =>
    a[(j + TH) * (ew + 1) + i + TW] - a[j * (ew + 1) + i + TW] - a[(j + TH) * (ew + 1) + i] + a[j * (ew + 1) + i]
  const C = new Float32Array(cwN * chN)
  const n = TW * TH
  for (let j = 0; j < chN; j++)
    for (let i = 0; i < cwN; i++) {
      let s = 0
      for (let tj = 0; tj < TH; tj++) {
        const er = (j + tj) * ew + i
        const tr = tj * TW
        for (let ti = 0; ti < TW; ti++) s += template[tr + ti] * E[er + ti]
      }
      const sum = rect(sm, i, j)
      const varSum = rect(sq, i, j) - (sum * sum) / n
      C[j * cwN + i] = varSum > 1e-6 ? s / Math.sqrt(varSum) : 0
    }

  // 格子の位相：格子点での相関（正の部分）の合計が最大になる位置
  const pX = pitchX / scale
  const pY = pitchY / scale
  const at = (x: number, y: number) => {
    const xi = Math.round(x)
    const yi = Math.round(y)
    return xi >= 0 && yi >= 0 && xi < cwN && yi < chN ? C[yi * cwN + xi] : NaN
  }
  let best = { s: -Infinity, a: 0, b: 0 }
  for (let b = 0; b < pY; b++)
    for (let a = 0; a < pX; a++) {
      let s = 0
      for (let y = b; y < chN; y += pY)
        for (let x = a; x < cwN; x += pX) {
          const v = at(x, y)
          if (v > 0) s += v
        }
      if (s > best.s) best = { s, a, b }
    }
  // 位相のまわりを細かく見て小数の位置にする
  let fine = { s: -Infinity, a: best.a, b: best.b }
  for (let db = -1; db <= 1; db += 0.25)
    for (let da = -1; da <= 1; da += 0.25) {
      let s = 0
      for (let y = best.b + db; y < chN; y += pY)
        for (let x = best.a + da; x < cwN; x += pX) {
          const v = at(x, y)
          if (v > 0) s += v
        }
      if (s > fine.s) fine = { s, a: best.a + da, b: best.b + db }
    }

  const points: { x: number; y: number; v: number; col: number; row: number }[] = []
  let row = 0
  for (let y = fine.b; y < chN; y += pY, row++) {
    let col = 0
    for (let x = fine.a; x < cwN; x += pX, col++) {
      const v = at(x, y)
      if (!Number.isNaN(v)) points.push({ x, y, v, col, row })
    }
  }
  if (!points.length) return null
  // 一致する格子点のある列・行をカードの列・行とする（見出しや横のボタンの位置は一致が弱い）。
  // 下端で切れたカードは一致が弱くなるので、点ごとではなく列×行で候補にし、残りは顔の照合で落とす
  const top = points.map((p) => p.v).sort((p, q) => q - p)
  const ref = top[Math.min(4, top.length - 1)]
  const th = Math.max(0.15, ref * 0.3)
  // 列・行は連続しているので、一致のあった最小〜最大の間を埋める（グランドの青い枠などで、列全体の一致が弱いことがある）
  const strong = points.filter((p) => p.v >= th)
  const range = (key: 'col' | 'row') => {
    const set = new Set<number>()
    if (!strong.length) return set
    const vals = strong.map((p) => p[key])
    for (let i = Math.min(...vals); i <= Math.max(...vals); i++) set.add(i)
    return set
  }
  const cols = range('col')
  const rows = range('row')
  const cards: CardBox[] = []
  for (const p of points) {
    if (!cols.has(p.col) || !rows.has(p.row)) continue
    const x = p.x * scale
    const y = (p.y - pad) * scale
    const visible = Math.min(H, y + ch) - Math.max(0, y)
    if (visible < ch * 0.75) continue
    cards.push({ x, y, w: cw, h: ch, col: p.col, row: p.row, score: p.v })
  }
  return { pitchX, pitchY, cards }
}
