// スクショ取り込みの回帰テスト。スクショはリポジトリに入れないので、
// SHOTS_DIR（col5-1.jpg などを置いたディレクトリ）と npm run data の生成物があるときだけ動く。
// 実行: SHOTS_DIR=/path/to/shots npx vitest run src/import
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import expected from './screenshots.expected.json'
import { recognize } from '../recognize'

const dir = process.env.SHOTS_DIR
const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')
const ready = !!dir && existsSync(join(data, 'faces.bin'))

describe.skipIf(!ready)('スクショ取り込み', () => {
  const meta = ready ? (JSON.parse(readFileSync(join(data, 'faces.json'), 'utf8')) as { svtIds: number[]; names: string[] }) : null
  const refs = meta && { ...meta, feats: new Uint8Array(readFileSync(join(data, 'faces.bin'))) }
  for (const [file, want] of Object.entries(expected as Record<string, string[]>)) {
    it.skipIf(!existsSync(join(dir ?? '', file)))(file, () => {
      const img = jpeg.decode(readFileSync(join(dir!, file)), { useTArray: true })
      const got = recognize(img, refs!).map((c) => `${c.candidates[0].svtId} ${c.level}/${c.maxLevel} ${c.skills?.join('/')}`)
      expect(got).toEqual(want)
    })
  }
})
