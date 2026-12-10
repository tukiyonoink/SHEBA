// スクショ取り込み用に、全サーヴァントの顔アイコン（全再臨・霊衣）の特徴量を作る。
// 画像は .cache/faces/ に保存して再利用する（CI でもキャッシュする）。
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { NiceServant } from '../src/data/atlasTypes.ts'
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

/** faces.json（サーヴァント ID とファイル名）と faces.bin（特徴量）を書き出す。書いたバイト数を返す */
export async function buildFaceRefs(servants: NiceServant[], outDir: string): Promise<number> {
  await mkdir(CACHE, { recursive: true })
  const list: { svtId: number; url: string; name: string }[] = []
  for (const s of servants) {
    const faces = s.extraAssets?.faces
    for (const url of [...Object.values(faces?.ascension ?? {}), ...Object.values(faces?.costume ?? {})]) {
      const name = url.split('/').pop()!.replace(/\.png$/, '')
      list.push({ svtId: s.id, url, name })
    }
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
  const json = JSON.stringify({ svtIds: list.map((f) => f.svtId), names: list.map((f) => f.name) })
  await writeFile(join(outDir, 'faces.json'), json)
  await writeFile(join(outDir, 'faces.bin'), feats)
  console.log(`faces: ${list.length}（新規取得 ${fetched}）`)
  return json.length + feats.length
}
