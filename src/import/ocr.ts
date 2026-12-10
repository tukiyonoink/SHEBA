// カードの数字（Lv と スキルレベル。礼装は Lv だけ）を読む。
// 数字は白（スキルは黄色のこともある）で黒い縁取りがあるので、その色の画素の連結成分を 1 文字として切り出し、
// 縦横を正規化した形をテンプレート（実際のスクショから作ったもの）と比べて文字を決める。
import { DIGIT_TEMPLATES } from './digitTemplates.ts'
import type { CardBox, Img } from './grid.ts'

/** 文字の形の特徴量の大きさ */
export const GW = 8
export const GH = 12

export interface Glyph {
  x0: number
  y0: number
  x1: number
  y1: number
  /** GW×GH に正規化した塗りの割合 */
  feat: Float32Array
}

export interface Band {
  x0: number
  x1: number
  y0: number
  y1: number
  /** 黄色の文字も拾うか */
  yellow: boolean
}

// カード内の位置（幅・高さに対する比）
const LV_BAND: Band = { x0: 0.33, x1: 0.99, y0: 0.05, y1: 0.18, yellow: false }
const SKILL_BAND: Band = { x0: 0.25, x1: 0.99, y0: 0.61, y1: 0.78, yellow: true }
/** 数字の高さ（カードの高さに対する比）の目安 */
const DIGIT_H = 0.08

function isText(r: number, g: number, b: number, yellow: boolean): boolean {
  if (r > 185 && g > 185 && b > 185) return true
  return yellow && r > 190 && g > 150 && b < 150 && r - b > 80
}

/** 帯の中の文字を左から順に切り出す */
export function segment(img: Img, box: CardBox, band: Band): Glyph[] {
  const X0 = Math.max(0, Math.round(box.x + band.x0 * box.w))
  const X1 = Math.min(img.width, Math.round(box.x + band.x1 * box.w))
  const Y0 = Math.max(0, Math.round(box.y + band.y0 * box.h))
  const Y1 = Math.min(img.height, Math.round(box.y + band.y1 * box.h))
  const w = X1 - X0
  const h = Y1 - Y0
  if (w <= 0 || h <= 0) return []
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = ((Y0 + y) * img.width + X0 + x) * 4
      if (isText(img.data[p], img.data[p + 1], img.data[p + 2], band.yellow)) mask[y * w + x] = 1
    }
  // 連結成分（8 近傍）
  const label = new Int32Array(w * h).fill(-1)
  const comps: { x0: number; y0: number; x1: number; y1: number; n: number; px: number[] }[] = []
  const stack: number[] = []
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || label[i] >= 0) continue
    const id = comps.length
    const c = { x0: w, y0: h, x1: -1, y1: -1, n: 0, px: [] as number[] }
    label[i] = id
    stack.push(i)
    while (stack.length) {
      const k = stack.pop()!
      const x = k % w
      const y = (k - x) / w
      c.n++
      c.px.push(k)
      if (x < c.x0) c.x0 = x
      if (x > c.x1) c.x1 = x
      if (y < c.y0) c.y0 = y
      if (y > c.y1) c.y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const kk = yy * w + xx
          if (mask[kk] && label[kk] < 0) {
            label[kk] = id
            stack.push(kk)
          }
        }
    }
    comps.push(c)
  }
  const dh = DIGIT_H * box.h
  const out: Glyph[] = []
  for (const c of comps) {
    const cw = c.x1 - c.x0 + 1
    const ch = c.y1 - c.y0 + 1
    const isDigitLike = ch >= dh * 0.6 && ch <= dh * 1.4 && cw <= dh * 1.0
    // 「-」（未開放のスキル）は横長で低い
    const isDash = ch >= dh * 0.1 && ch <= dh * 0.4 && cw >= dh * 0.3 && cw <= dh * 0.9
    if (!isDigitLike && !isDash) continue
    if (c.n < ch * 1.2) continue
    // 「-」は文字の高さに合わせた枠で正規化する（形が潰れないように）
    let fy0 = c.y0
    let fy1 = c.y1
    if (isDash) {
      const mid = (c.y0 + c.y1) / 2
      fy0 = mid - dh / 2
      fy1 = mid + dh / 2
    }
    const feat = new Float32Array(GW * GH)
    const fw = cw
    const fh = fy1 - fy0 + 1
    for (const k of c.px) {
      const x = k % w
      const y = (k - x) / w
      const gx = Math.min(GW - 1, Math.floor(((x - c.x0) / fw) * GW))
      const gy = Math.min(GH - 1, Math.max(0, Math.floor(((y - fy0) / fh) * GH)))
      feat[gy * GW + gx]++
    }
    const cellArea = (fw / GW) * (fh / GH)
    for (let i = 0; i < feat.length; i++) feat[i] = Math.min(1, feat[i] / cellArea)
    out.push({ x0: X0 + c.x0, y0: Y0 + c.y0, x1: X0 + c.x1, y1: Y0 + c.y1, feat })
  }
  return out.sort((a, b) => a.x0 - b.x0)
}

/** 縦横比も特徴に加えた距離 */
function glyphDist(g: Glyph, t: { aspect: number; feat: number[] }): number {
  let s = 0
  for (let i = 0; i < g.feat.length; i++) s += Math.abs(g.feat[i] - t.feat[i])
  const aspect = (g.x1 - g.x0 + 1) / (g.y1 - g.y0 + 1)
  return s / g.feat.length + Math.abs(aspect - t.aspect) * 0.5
}

export function classify(g: Glyph): { ch: string; dist: number } {
  let best = { ch: '?', dist: Infinity }
  for (const t of DIGIT_TEMPLATES) {
    const d = glyphDist(g, t)
    if (d < best.dist) best = { ch: t.ch, dist: d }
  }
  return best
}

/** これより形が遠いものは文字とみなさない */
const MAX_GLYPH_DIST = 0.3

/**
 * 帯の中の文字の行を取り出す。背景の髪や装飾からも白っぽい塊が拾えるので、
 * 文字らしい形のものだけを残し、高さのそろった右寄せの 1 行を取り出す
 */
export function lineGlyphs(img: Img, box: CardBox, band: Band): { g: Glyph; c: { ch: string; dist: number } }[] {
  const dh = DIGIT_H * box.h
  const gs = segment(img, box, band)
    .map((g) => ({ g, c: classify(g), cy: (g.y0 + g.y1) / 2 }))
    .filter((x) => x.c.dist < MAX_GLYPH_DIST)
  const digits = gs.filter((x) => x.c.ch !== '-').map((x) => x.cy)
  if (!digits.length) return []
  const mid = digits.sort((a, b) => a - b)[digits.length >> 1]
  const line = gs.filter((x) => Math.abs(x.cy - mid) < dh * 0.35)
  // 右端から、間が空きすぎない範囲をたどる
  const run = [line[line.length - 1]]
  for (let i = line.length - 2; i >= 0; i--) {
    if (run[0].g.x0 - line[i].g.x1 > dh * 0.7) break
    run.unshift(line[i])
  }
  return run.map(({ g, c }) => ({ g, c }))
}

export function readBand(img: Img, box: CardBox, band: Band): { ch: string; dist: number }[] {
  return lineGlyphs(img, box, band).map((x) => x.c)
}

/**
 * 書式に合う読み方を探す。背景から余計な記号が混ざることがあるので、
 * 合わなければ記号や形の一致が悪い文字から順に最大 2 文字まで捨ててみる
 */
function parseWith<T>(chars: { ch: string; dist: number }[], parse: (s: string) => T | undefined): T | undefined {
  const direct = parse(chars.map((c) => c.ch).join(''))
  if (direct !== undefined) return direct
  const n = chars.length
  // 背景から混ざるのはほとんど「-」「/」のような細い塊なので、記号を先に捨てる
  const bias = (c: { ch: string }) => (c.ch === '-' ? 5 : c.ch === '/' ? 2 : 0)
  const tries: { drop: number[]; cost: number }[] = []
  for (let i = 0; i < n; i++) {
    tries.push({ drop: [i], cost: 10 - chars[i].dist - bias(chars[i]) })
    for (let j = i + 1; j < n; j++) tries.push({ drop: [i, j], cost: 20 - chars[i].dist - chars[j].dist - bias(chars[i]) - bias(chars[j]) })
  }
  tries.sort((a, b) => a.cost - b.cost)
  for (const t of tries) {
    const r = parse(
      chars
        .filter((_, k) => !t.drop.includes(k))
        .map((c) => c.ch)
        .join(''),
    )
    if (r !== undefined) return r
  }
  return undefined
}

function parseLevel(s: string): { level: number; maxLevel: number } | undefined {
  const m = /^(\d{1,3})\/(\d{2,3})$/.exec(s)
  if (!m) return undefined
  const level = Number(m[1])
  const maxLevel = Number(m[2])
  return level >= 1 && maxLevel >= level && maxLevel <= 120 ? { level, maxLevel } : undefined
}

function parseSkills(s: string): [number, number, number] | undefined {
  const m = /^(10|[1-9])\/(10|[1-9]|-)\/(10|[1-9]|-)$/.exec(s)
  if (!m) return undefined
  // 「-」（未開放）は 0 にする。3 番目だけが開放されていることはない
  const v = [m[1], m[2], m[3]].map((x) => (x === '-' ? 0 : Number(x))) as [number, number, number]
  return v[1] === 0 && v[2] > 0 ? undefined : v
}

export function readCardText(
  img: Img,
  box: CardBox,
  withSkills = true,
): { level?: number; maxLevel?: number; skills?: [number, number, number] } {
  const lv = parseWith(readBand(img, box, LV_BAND), parseLevel)
  const skills = withSkills ? parseWith(readBand(img, box, SKILL_BAND), parseSkills) : undefined
  return { ...lv, ...(skills ? { skills } : {}) }
}

export const BANDS = { LV_BAND, SKILL_BAND }

/**
 * 礼装の凸数の星（レアリティの星の上に並ぶ 4 つ）がすべて点いているか。
 * 点いた星は黄色、点いていない星は灰色なので、星ごとに黄色い画素の割合を見る。画面外なら undefined
 */
export function readCeMlb(img: Img, box: CardBox): boolean | undefined {
  const y0 = Math.round(box.y + 0.63 * box.h)
  const y1 = Math.round(box.y + 0.73 * box.h)
  if (y0 < 0 || y1 > img.height) return undefined
  for (let k = 0; k < 4; k++) {
    const x0 = Math.max(0, Math.round(box.x + (0.46 + k * 0.125) * box.w))
    const x1 = Math.min(img.width, Math.round(box.x + (0.46 + (k + 1) * 0.125) * box.w))
    let n = 0
    let lit = 0
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const p = (y * img.width + x) * 4
        const r = img.data[p]
        const g = img.data[p + 1]
        n++
        if (r > 160 && g > 160 && img.data[p + 2] < 0.6 * Math.min(r, g)) lit++
      }
    // 実測では点いた星は 0.09 以上、消えた星は 0.00〜0.01
    if (!n || lit / n < 0.05) return false
  }
  return true
}
