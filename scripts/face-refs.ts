// スクショ取り込み用に、顔アイコンの特徴量を作る（サーヴァントは全再臨・霊衣、礼装はアイコン 1 枚）。
// 画像は .cache/faces/ に保存して再利用する（CI でもキャッシュする）。
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import type { NiceEquip, NiceServant } from '../src/data/atlasTypes.ts'
import { FEAT_LEN, regionFeature } from '../src/import/match.ts'

const CACHE = join(import.meta.dirname, '..', '.cache', 'faces')

async function download(url: string, file: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`${res.status} ${url}`)
      await writeFile(file, Buffer.from(await res.arrayBuffer()))
      return
    } catch (e) {
      if (attempt >= 4) throw e
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
}

export interface FaceSource {
  /** サーヴァント ID または礼装 ID */
  id: number
  url: string
}

export function servantFaces(servants: NiceServant[]): FaceSource[] {
  return servants.flatMap((s) => {
    const faces = s.extraAssets?.faces
    return [...Object.values(faces?.ascension ?? {}), ...Object.values(faces?.costume ?? {})].map((url) => ({ id: s.id, url }))
  })
}

export function equipFaces(equips: NiceEquip[]): FaceSource[] {
  return equips.flatMap((e) => Object.values(e.extraAssets?.faces?.equip ?? {}).map((url) => ({ id: e.id, url })))
}

/** `${prefix}.json`（ID とファイル名）と `${prefix}.bin`（特徴量）を書き出す。書いたバイト数を返す */
export async function buildFaceRefs(sources: FaceSource[], outDir: string, prefix: string): Promise<number> {
  await mkdir(CACHE, { recursive: true })
  const seen = new Set<string>()
  const list: { id: number; url: string; name: string }[] = []
  for (const f of sources) {
    const name = f.url.split('/').pop()!.replace(/\.png$/, '')
    if (seen.has(name)) continue
    seen.add(name)
    list.push({ ...f, name })
  }
  // 並列でダウンロード（キャッシュにあるものは飛ばす）
  let next = 0
  let fetched = 0
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (next < list.length) {
        const f = list[next++]
        const file = join(CACHE, `${f.name}.png`)
        if (existsSync(file)) continue
        await download(f.url, file)
        fetched++
      }
    }),
  )
  const feats = new Uint8Array(list.length * FEAT_LEN)
  for (let i = 0; i < list.length; i++) {
    const png = PNG.sync.read(await readFile(join(CACHE, `${list[i].name}.png`)))
    const f = regionFeature({ width: png.width, height: png.height, data: png.data }, 0, 0, png.width)
    for (let j = 0; j < FEAT_LEN; j++) feats[i * FEAT_LEN + j] = Math.round(f[j])
  }
  const json = JSON.stringify({ ids: list.map((f) => f.id), names: list.map((f) => f.name) })
  await writeFile(join(outDir, `${prefix}.json`), json)
  await writeFile(join(outDir, `${prefix}.bin`), feats)
  console.log(`${prefix}: ${list.length}（新規取得 ${fetched}）`)
  return json.length + feats.length
}

/** 面積平均で縮小する（RGBA → RGB、透明部分は白に混ぜる） */
function resize(src: { width: number; height: number; data: Uint8Array | Buffer }, size: number): Buffer {
  const out = Buffer.alloc(size * size * 4)
  const sx = src.width / size
  const sy = src.height / size
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let w = 0
      const x0 = x * sx
      const x1 = (x + 1) * sx
      const y0 = y * sy
      const y1 = (y + 1) * sy
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const wy = Math.min(y1, yy + 1) - Math.max(y0, yy)
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const wx = Math.min(x1, xx + 1) - Math.max(x0, xx)
          const p = (yy * src.width + xx) * 4
          const a = src.data[p + 3] / 255
          const k = wx * wy
          r += k * (src.data[p] * a + 255 * (1 - a))
          g += k * (src.data[p + 1] * a + 255 * (1 - a))
          b += k * (src.data[p + 2] * a + 255 * (1 - a))
          w += k
        }
      }
      const o = (y * size + x) * 4
      out[o] = Math.round(r / w)
      out[o + 1] = Math.round(g / w)
      out[o + 2] = Math.round(b / w)
      out[o + 3] = 255
    }
  return out
}

/**
 * アイコンをサイトに同梱する（外部の画像サーバーを待たずに表示できるように）。
 * buildFaceRefs で .cache/faces に落とした画像を縮小して `${dir}/${id}.jpg` に書く。書いた ID の一覧とバイト数を返す
 */
export async function writeIcons(sources: FaceSource[], dir: string, size = 96): Promise<{ ids: Set<number>; bytes: number }> {
  await mkdir(dir, { recursive: true })
  const ids = new Set<number>()
  let bytes = 0
  for (const f of sources) {
    if (ids.has(f.id)) continue
    const file = join(CACHE, `${f.url.split('/').pop()!.replace(/\.png$/, '')}.png`)
    if (!existsSync(file)) continue
    const png = PNG.sync.read(await readFile(file))
    const jpg = jpeg.encode({ width: size, height: size, data: resize(png, size) }, 82).data
    await writeFile(join(dir, `${f.id}.jpg`), jpg)
    ids.add(f.id)
    bytes += jpg.length
  }
  return { ids, bytes }
}

/**
 * 画面に出す画像をサイトに同梱する。返す関数は URL をサイト内の相対パスに差し替える（取れない画像は元の URL のまま）。
 * サーヴァントの顔（Faces）は不透明なので JPEG にして `face/` へ、敵の顔（Enemys）は透過があるので PNG のまま `face/` へ、
 * ほかのアイコンやバナーは Atlas と同じ並びで `asset/` へ置く
 */
export function assetStore(outDir: string) {
  const done = new Map<string, Promise<string>>()
  const stats = { count: 0, bytes: 0 }
  // 同時に取りに行く数を抑える
  let active = 0
  const waiting: (() => void)[] = []
  const save = async (url: string, out: string, jpg: boolean) => {
    while (active >= 16) await new Promise<void>((r) => waiting.push(r))
    active++
    try {
      await mkdir(CACHE, { recursive: true })
      await mkdir(dirname(join(outDir, out)), { recursive: true })
      // キャッシュの名前は、顔は今までどおりファイル名、ほかはパス全体
      const name = out.startsWith('face/') ? out.slice(5).replace(/\.(jpg|png)$/, '') : out.replace(/\.png$/, '').replaceAll('/', '_')
      const file = join(CACHE, `${name}.png`)
      if (!existsSync(file)) await download(url, file)
      let data = await readFile(file)
      if (jpg) {
        const png = PNG.sync.read(data)
        data = jpeg.encode({ width: png.width, height: png.width, data: resize(png, png.width) }, 85).data
      }
      await writeFile(join(outDir, out), data)
      stats.count++
      stats.bytes += data.length
      return `data/JP/${out}`
    } catch (e) {
      console.warn(`asset ${url}: ${e}`)
      return url
    } finally {
      active--
      waiting.shift()?.()
    }
  }
  const once = (url: string, out: string, jpg = false) => {
    let p = done.get(out)
    if (!p) done.set(out, (p = save(url, out, jpg)))
    return p
  }
  /** 顔アイコン。顔でない URL はそのまま返す */
  const face = (url: string): Promise<string> => {
    const m = url.match(/\/(Faces|Enemys)\/([^/]+)\.png$/)
    if (!m) return Promise.resolve(url)
    // 名前が重ならないように分ける
    return m[1] === 'Enemys' ? once(url, `face/enemy_${m[2]}.png`) : once(url, `face/${m[2]}.jpg`, true)
  }
  /** 加工せずに置く画像 */
  const asset = (url: string): Promise<string> => {
    const m = url.match(/^https:\/\/static\.atlasacademy\.io\/JP\/(.+\.png)$/)
    return m ? once(url, `asset/${m[1]}`) : Promise.resolve(url)
  }
  /** JSON の中のスキル・クラス・報酬などのアイコンをまとめて差し替える */
  const icons = async (json: string): Promise<string> => {
    const re = /https:\/\/static\.atlasacademy\.io\/JP\/(?:SkillIcons|BuffIcons|ClassIcons|ClassBoard|Items)\/[^"]+?\.png/g
    const found = [...new Set(json.match(re) ?? [])]
    const local = new Map(await Promise.all(found.map(async (u) => [u, await asset(u)] as const)))
    return json.replace(re, (u) => local.get(u)!)
  }
  return { face, asset, icons, stats }
}
