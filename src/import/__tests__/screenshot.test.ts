// スクショ取り込みの回帰テスト。スクショはリポジトリに入れないので、
// SHOTS_DIR（col5-1.jpg・ce6.jpg などを置いたディレクトリ）と npm run data の生成物があるときだけ動く。
// 実行: SHOTS_DIR=/path/to/shots npx vitest run src/import
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import ceExpected from './ce-screenshots.expected.json'
import expected from './screenshots.expected.json'
import type { FaceRefs } from '../match'
import { recognize } from '../recognize'
import type { CardKind } from '../recognize'

const dir = process.env.SHOTS_DIR
const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')

function loadRefs(prefix: string): FaceRefs | null {
  if (!dir || !existsSync(join(data, `${prefix}.bin`))) return null
  const meta = JSON.parse(readFileSync(join(data, `${prefix}.json`), 'utf8')) as { ids: number[]; names: string[] }
  return { ...meta, feats: new Uint8Array(readFileSync(join(data, `${prefix}.bin`))) }
}

function suite(title: string, prefix: string, kind: CardKind, want: Record<string, string[]>) {
  const refs = loadRefs(prefix)
  describe.skipIf(!refs)(title, () => {
    for (const [file, cards] of Object.entries(want)) {
      it.skipIf(!existsSync(join(dir ?? '', file)))(file, () => {
        const img = jpeg.decode(readFileSync(join(dir!, file)), { useTArray: true })
        const got = recognize(img, refs!, kind).map((c) => {
          const lv = `${c.candidates[0].id} ${c.level}/${c.maxLevel}`
          return kind === 'servant' ? `${lv} ${c.skills?.join('/')}` : `${lv} ${c.mlbStars ? 'MLB' : '-'}`
        })
        expect(got).toEqual(cards)
      })
    }
  })
}

suite('スクショ取り込み（サーヴァント）', 'faces', 'servant', expected)
suite('スクショ取り込み（礼装）', 'ce_faces', 'ce', ceExpected)
