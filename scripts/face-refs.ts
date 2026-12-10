// スクショ取り込み用に、顔アイコンの特徴量を作る（サーヴァントは全再臨・霊衣、礼装はアイコン 1 枚）。
// 画像は .cache/faces/ に保存して再利用する（CI でもキャッシュする）。
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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
