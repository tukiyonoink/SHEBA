// カード絵と Atlas の顔アイコン（全再臨・霊衣）の照合。
// 顔アイコン（128px）を FEAT×FEAT のマスに分けた平均色を特徴量にする。
// カードの上には Lv・スキルの数字・星・「強化可能」などが重なり、スキル上限のカードは暗くなるので、
// 明るさの倍率を合わせたうえで、差の小さいマスだけ（一部を捨てて）平均した値を距離にする。
import type { CardBox, Img } from './grid.ts'

export const FEAT = 16
export const FEAT_LEN = FEAT * FEAT * 3

// 顔アイコンがカードのどこにあるか（横の間隔ではなくカード幅に対する比。5 列表示の実測）
const FACE_X = 6 / 278
const FACE_Y = 10 / 278
const FACE_S = 269 / 278

export function faceBox(c: CardBox): { x: number; y: number; s: number } {
  return { x: c.x + FACE_X * c.w, y: c.y + FACE_Y * c.w, s: FACE_S * c.w }
}

/** 画像の正方形領域を FEAT×FEAT に分けた平均色。範囲外のマスは NaN */
export function regionFeature(img: Img, x: number, y: number, s: number): Float32Array {
  const f = new Float32Array(FEAT_LEN)
  const cell = s / FEAT
  for (let j = 0; j < FEAT; j++) {
    const y0 = Math.round(y + j * cell)
    const y1 = Math.round(y + (j + 1) * cell)
    for (let i = 0; i < FEAT; i++) {
      const x0 = Math.round(x + i * cell)
      const x1 = Math.round(x + (i + 1) * cell)
      const o = (j * FEAT + i) * 3
      if (x0 < 0 || y0 < 0 || x1 > img.width || y1 > img.height || x1 <= x0 || y1 <= y0) {
        f[o] = f[o + 1] = f[o + 2] = NaN
        continue
      }
      let r = 0
      let g = 0
      let b = 0
      // 縁は隣のマスとまざるので少し内側だけ使う
      const mx = Math.floor((x1 - x0) / 6)
      const my = Math.floor((y1 - y0) / 6)
      for (let yy = y0 + my; yy < y1 - my; yy++) {
        let p = (yy * img.width + x0 + mx) * 4
        for (let xx = x0 + mx; xx < x1 - mx; xx++, p += 4) {
          r += img.data[p]
          g += img.data[p + 1]
          b += img.data[p + 2]
        }
      }
      const n = (x1 - x0 - 2 * mx) * (y1 - y0 - 2 * my)
      f[o] = r / n
      f[o + 1] = g / n
      f[o + 2] = b / n
    }
  }
  return f
}

export function cardFeature(img: Img, c: CardBox): Float32Array {
  const b = faceBox(c)
  return regionFeature(img, b.x, b.y, b.s)
}

/** 照合に使う参照データ（顔アイコンごとの特徴量） */
export interface FaceRefs {
  /** 各顔アイコンのサーヴァント ID */
  svtIds: number[]
  /** 各顔アイコンの画像 URL のファイル名部分（f_xxxx） */
  names: string[]
  /** FEAT_LEN バイトずつ並べた特徴量 */
  feats: Uint8Array
}

export interface Candidate {
  svtId: number
  face: string
  dist: number
}

/** 捨てずに使うマスの割合 */
const KEEP = 0.55

const scratch = new Float32Array(FEAT * FEAT)
const ratios = new Float32Array(FEAT * FEAT)

/** 特徴量どうしの距離（小さいほど似ている） */
export function distance(card: Float32Array, refs: Uint8Array, offset: number): number {
  return distanceN(card, refs, offset, FEAT * FEAT)
}

function distanceN(card: Float32Array, refs: ArrayLike<number>, offset: number, n: number): number {
  // 明るさの倍率：輝度比の中央値（暗くなったカードに合わせる）
  let m = 0
  for (let i = 0; i < n; i++) {
    const o = i * 3
    if (Number.isNaN(card[o])) continue
    const lc = card[o] + card[o + 1] + card[o + 2]
    const lr = refs[offset + o] + refs[offset + o + 1] + refs[offset + o + 2]
    if (lr < 30) continue
    ratios[m++] = lc / lr
  }
  let gain = 1
  if (m > 8) {
    const r = ratios.subarray(0, m).sort()
    gain = Math.min(1.3, Math.max(0.3, r[m >> 1]))
  }
  let k = 0
  for (let i = 0; i < n; i++) {
    const o = i * 3
    if (Number.isNaN(card[o])) continue
    scratch[k++] =
      Math.abs(card[o] - gain * refs[offset + o]) +
      Math.abs(card[o + 1] - gain * refs[offset + o + 1]) +
      Math.abs(card[o + 2] - gain * refs[offset + o + 2])
  }
  if (k < n / 3) return Infinity
  const d = scratch.subarray(0, k).sort()
  const keep = Math.max(1, Math.round(k * KEEP))
  let s = 0
  for (let i = 0; i < keep; i++) s += d[i]
  // 暗いカードは差も小さくなるので倍率で割って揃える
  return s / keep / gain
}

// 絞り込み用の粗い特徴（8×8 マス）。照合の方法は distance と同じ（明るさの倍率合わせと、差の大きいマスを捨てる）
const SMALL = 8
export const SMALL_LEN = SMALL * SMALL * 3
/** 精密に比べる候補の数 */
const PREFILTER = 150

/** FEAT×FEAT の特徴を SMALL×SMALL に縮める（範囲外のマスがあれば NaN） */
export function shrink(f: ArrayLike<number>, offset: number, out: Float32Array, outOffset: number): void {
  const step = FEAT / SMALL
  for (let cj = 0; cj < SMALL; cj++)
    for (let ci = 0; ci < SMALL; ci++) {
      let r = 0
      let g = 0
      let b = 0
      let bad = false
      for (let j = cj * step; j < (cj + 1) * step; j++)
        for (let i = ci * step; i < (ci + 1) * step; i++) {
          const o = offset + (j * FEAT + i) * 3
          if (Number.isNaN(f[o])) bad = true
          r += f[o]
          g += f[o + 1]
          b += f[o + 2]
        }
      const k = outOffset + (cj * SMALL + ci) * 3
      const n = step * step
      out[k] = bad ? NaN : r / n
      out[k + 1] = bad ? NaN : g / n
      out[k + 2] = bad ? NaN : b / n
    }
}

const smallCache = new WeakMap<FaceRefs, Float32Array>()
export function smallRefs(refs: FaceRefs): Float32Array {
  let c = smallCache.get(refs)
  if (!c) {
    c = new Float32Array(refs.svtIds.length * SMALL_LEN)
    for (let i = 0; i < refs.svtIds.length; i++) shrink(refs.feats, i * FEAT_LEN, c, i * SMALL_LEN)
    smallCache.set(refs, c)
  }
  return c
}

/** 距離の近い順の候補（同じサーヴァントは一番近い顔だけ残す） */
export function matchFace(card: Float32Array, refs: FaceRefs, top = 5, allowed?: (svtId: number) => boolean): Candidate[] {
  const sr = smallRefs(refs)
  const sc = new Float32Array(SMALL_LEN)
  shrink(card, 0, sc, 0)
  const pre: { i: number; d: number }[] = []
  for (let i = 0; i < refs.svtIds.length; i++) {
    if (allowed && !allowed(refs.svtIds[i])) continue
    pre.push({ i, d: distanceN(sc, sr, i * SMALL_LEN, SMALL * SMALL) })
  }
  pre.sort((a, b) => a.d - b.d)
  const best = new Map<number, Candidate>()
  for (const { i } of pre.slice(0, PREFILTER)) {
    const svtId = refs.svtIds[i]
    const d = distance(card, refs.feats, i * FEAT_LEN)
    const cur = best.get(svtId)
    if (!cur || d < cur.dist) best.set(svtId, { svtId, face: refs.names[i], dist: d })
  }
  return [...best.values()].sort((a, b) => a.dist - b.dist).slice(0, top)
}
