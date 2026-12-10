// スクショ取り込みのテンプレート（カードの形・数字の形）を作り直す。
// 正解（src/import/__tests__/screenshots.expected.json）のあるスクショから、
// 認識したカードのエッジの平均と、正解の文字列に対応づけた文字の平均を取る。
// 実行: SHOTS_DIR=/path/to/shots node scripts/import-templates.ts   （先に npm run data が必要）
// スクショを増やすときは、expected.json に正解を足してから実行する。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { edgeMap, TH, TW } from '../src/import/grid.ts'
import { BANDS, GH, GW, lineGlyphs } from '../src/import/ocr.ts'
import { recognize } from '../src/import/recognize.ts'

const dir = process.env.SHOTS_DIR
if (!dir) throw new Error('SHOTS_DIR を指定してください')
const root = join(import.meta.dirname, '..')
const data = join(root, 'public', 'data', 'JP')
const meta = JSON.parse(readFileSync(join(data, 'faces.json'), 'utf8')) as { svtIds: number[]; names: string[] }
const refs = { ...meta, feats: new Uint8Array(readFileSync(join(data, 'faces.bin'))) }
const expected = JSON.parse(readFileSync(join(root, 'src', 'import', '__tests__', 'screenshots.expected.json'), 'utf8')) as Record<
  string,
  string[]
>

const card = new Float64Array(TW * TH)
let cards = 0
const glyphs = new Map<string, { feat: Float64Array; aspect: number; n: number }>()
let skipped = 0

for (const [file, want] of Object.entries(expected)) {
  const img = jpeg.decode(readFileSync(join(dir, file)), { useTArray: true })
  const got = recognize(img, refs)
  if (got.length !== want.length) {
    console.warn(`${file}: カードの数が正解と違うので飛ばします（${got.length} / ${want.length}）`)
    continue
  }
  got.forEach((c, i) => {
    const [, lv, sk] = want[i].split(' ')
    // カードの形：上下が切れていないものだけ
    if (c.box.y >= 0 && c.box.y + c.box.h <= img.height) {
      const e = edgeMap(img, c.box.w / TW, c.box.x, c.box.y, TW, TH)
      for (let k = 0; k < e.length; k++) card[k] += e[k]
      cards++
    }
    // 数字：切り出した文字の数が正解の文字数と同じときだけ対応づける
    const labels: [keyof typeof BANDS, string][] = [
      ['LV_BAND', lv],
      ['SKILL_BAND', sk.replace(/(^|\/)0(?=\/|$)/g, '$1-')],
    ]
    for (const [band, text] of labels) {
      if (text.includes('undefined')) continue
      const line = lineGlyphs(img, c.box, BANDS[band])
      if (line.length !== text.length) {
        skipped++
        continue
      }
      line.forEach(({ g }, k) => {
        const ch = text[k]
        const cur = glyphs.get(ch) ?? { feat: new Float64Array(GW * GH), aspect: 0, n: 0 }
        for (let j = 0; j < g.feat.length; j++) cur.feat[j] += g.feat[j]
        cur.aspect += (g.x1 - g.x0 + 1) / (g.y1 - g.y0 + 1)
        cur.n++
        glyphs.set(ch, cur)
      })
    }
  })
}

const avg = Array.from(card, (v) => v / cards)
const max = Math.max(...avg)
const rows: string[] = []
for (let j = 0; j < TH; j++)
  rows.push(
    '  ' +
      avg
        .slice(j * TW, (j + 1) * TW)
        .map((v) => Math.round((v / max) * 255))
        .join(', ') +
      ',',
  )
writeFileSync(
  join(root, 'src', 'import', 'cardTemplate.ts'),
  `// カードの平均的なエッジ形状（カード幅 ${TW}px に縮小、${TW}×${TH}）。
// スキル強化画面のスクショから位置合わせしたカードを平均して作ったもの（作り直すときは scripts/import-templates.ts）
export const CARD_TEMPLATE: number[] = [
${rows.join('\n')}
]
`,
)

const entries = [...glyphs.entries()].sort((a, b) => a[0].localeCompare(b[0]))
writeFileSync(
  join(root, 'src', 'import', 'digitTemplates.ts'),
  `// 数字のテンプレート（スキル強化画面のスクショから切り出した文字の平均。${GW}×${GH} の塗りの割合と縦横比）
// 作り直すときは scripts/import-templates.ts
export const DIGIT_TEMPLATES: { ch: string; aspect: number; feat: number[] }[] = [
${entries
  .map(
    ([ch, g]) =>
      `  { ch: ${JSON.stringify(ch)}, aspect: ${(g.aspect / g.n).toFixed(3)}, feat: [${Array.from(g.feat, (v) => (v / g.n).toFixed(2)).join(', ')}] },`,
  )
  .join('\n')}
]
`,
)
console.log(`カード ${cards} 枚、文字 ${entries.map(([ch, g]) => `${ch}:${g.n}`).join(' ')}（対応づけできなかった行 ${skipped}）`)
