// スクショの読み取り（サーヴァント・礼装の取り込みで共通）。
// 画像を RGBA にして Web Worker に渡し、読み取ったカードとその絵（確認用の小さな画像）を返す。
import { useCallback, useEffect, useRef } from 'react'
import { getFaceRefs } from '../../data/atlas'
import type { ImportRequest, ImportResponse } from '../../import/worker'
import type { CardKind, RecognizedCard } from '../../import/recognize'

export interface ReadCard {
  card: RecognizedCard
  /** 何枚目のスクショか */
  shot: number
  /** 読み取ったカードの絵 */
  thumb: string
}

/** 画像ファイルを RGBA にする */
async function decode(file: File): Promise<{ canvas: HTMLCanvasElement; data: ImageData }> {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('画像を読み込めません')
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height) }
}

function cropThumb(src: HTMLCanvasElement, c: RecognizedCard): string {
  const w = 72
  const h = Math.round((w * c.box.h) / c.box.w)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')?.drawImage(src, c.box.x, c.box.y, c.box.w, c.box.h, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', 0.8)
}

/** スクショを読み取る関数を返す（Worker は最初の呼び出しで作り、画面を離れるときに止める） */
export function useShotReader(kind: CardKind): (files: File[], onProgress: (text: string) => void) => Promise<ReadCard[]> {
  const workerRef = useRef<Worker | null>(null)
  useEffect(() => () => workerRef.current?.terminate(), [])
  return useCallback(
    async (files, onProgress) => {
      onProgress('準備中…')
      if (!workerRef.current) {
        const refs = await getFaceRefs(kind)
        const w = new Worker(new URL('../../import/worker.ts', import.meta.url), { type: 'module' })
        w.postMessage({ type: 'refs', refs, kind } satisfies ImportRequest)
        workerRef.current = w
      }
      const worker = workerRef.current
      const out: ReadCard[] = []
      for (let i = 0; i < files.length; i++) {
        onProgress(`読み取り中… ${i + 1} / ${files.length} 枚目`)
        const { canvas, data } = await decode(files[i])
        const cards = await new Promise<RecognizedCard[]>((resolve, reject) => {
          worker.onmessage = (ev: MessageEvent<ImportResponse>) => {
            const m = ev.data
            if (m.type === 'result') resolve(m.cards)
            else reject(new Error(m.message))
          }
          worker.postMessage(
            { type: 'image', id: i, width: data.width, height: data.height, data: data.data } satisfies ImportRequest,
            [data.data.buffer],
          )
        })
        for (const card of cards) out.push({ card, shot: i, thumb: cropThumb(canvas, card) })
      }
      return out
    },
    [kind],
  )
}
