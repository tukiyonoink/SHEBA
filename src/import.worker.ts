// スクショの読み取りは重いので Web Worker で行う。
// 最初に顔アイコンの特徴量（refs）とカードの種類を受け取り、以降は画像（RGBA）を 1 枚ずつ受け取って結果を返す。
import type { FaceRefs } from './import/match'
import { recognize } from './import/recognize'
import type { CardKind, RecognizedCard } from './import/recognize'

export type ImportRequest =
  | { type: 'refs'; refs: FaceRefs; kind: CardKind }
  | { type: 'image'; id: number; width: number; height: number; data: Uint8ClampedArray }

export type ImportResponse = { type: 'result'; id: number; cards: RecognizedCard[] } | { type: 'error'; id: number; message: string }

let refs: FaceRefs | null = null
let kind: CardKind = 'servant'

self.onmessage = (ev: MessageEvent<ImportRequest>) => {
  const m = ev.data
  if (m.type === 'refs') {
    refs = m.refs
    kind = m.kind
    return
  }
  try {
    if (!refs) throw new Error('取り込み用のデータが読み込まれていません')
    const cards = recognize({ width: m.width, height: m.height, data: m.data }, refs, kind)
    postMessage({ type: 'result', id: m.id, cards } satisfies ImportResponse)
  } catch (e) {
    postMessage({ type: 'error', id: m.id, message: e instanceof Error ? e.message : String(e) } satisfies ImportResponse)
  }
}
