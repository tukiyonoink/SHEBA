// スクショ（スキル強化画面）からの取り込み。
// 読み取った結果を一覧で確認・修正してから、所持サーヴァントに登録（既存なら Lv・スキルを更新）する。
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import { getFaceRefs } from '../data/atlas'
import type { ImportRequest, ImportResponse } from '../import.worker'
import type { RecognizedCard } from '../import/recognize'
import type { ServantEntry } from '../store'
import { newServantEntry } from '../store'
import { Face, NumberInput } from './common'

interface Item {
  key: number
  /** 取り込むサーヴァント（0 なら取り込まない） */
  svtId: number
  candidates: number[]
  confident: boolean
  level?: number
  skills?: [number, number, number]
  /** 読み取ったカードの絵 */
  thumb: string
  include: boolean
}

type Status = 'new' | 'update' | 'same'

function statusOf(item: Item, owned: ServantEntry[]): Status {
  const e = owned.find((x) => x.svtId === item.svtId)
  if (!e) return 'new'
  const sameLv = item.level === undefined || item.level === e.level
  const sameSk = !item.skills || item.skills.every((v, i) => v === e.skills[i])
  return sameLv && sameSk ? 'same' : 'update'
}

const STATUS_LABEL: Record<Status, string> = { new: '新規', update: '更新', same: '変更なし' }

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

export function ImportPanel({
  owned,
  byId,
  onApply,
}: {
  owned: ServantEntry[]
  byId: Map<number, BasicServant>
  onApply: (fn: (l: ServantEntry[]) => ServantEntry[]) => void
}) {
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const workerRef = useRef<Worker | null>(null)
  const keyRef = useRef(0)
  useEffect(() => () => workerRef.current?.terminate(), [])

  const run = async (files: File[]) => {
    setError('')
    setMessage('')
    try {
      setBusy('準備中…')
      if (!workerRef.current) {
        const refs = await getFaceRefs()
        const w = new Worker(new URL('../import.worker.ts', import.meta.url), { type: 'module' })
        w.postMessage({ type: 'refs', refs } satisfies ImportRequest)
        workerRef.current = w
      }
      const worker = workerRef.current
      const found: Item[] = []
      for (let i = 0; i < files.length; i++) {
        setBusy(`読み取り中… ${i + 1} / ${files.length} 枚目`)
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
        for (const c of cards)
          found.push({
            key: ++keyRef.current,
            svtId: c.candidates[0].svtId,
            candidates: c.candidates.map((x) => x.svtId),
            confident: c.confident,
            level: c.level,
            skills: c.skills,
            thumb: cropThumb(canvas, c),
            include: true,
          })
      }
      setItems((prev) => merge([...prev, ...found]))
      if (!found.length) setMessage('サーヴァントのカードが見つかりませんでした。スキル強化画面のスクショか確認してください。')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  const patch = (key: number, p: Partial<Item>) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)))
  const targets = items.filter((x) => x.include && x.svtId && statusOf(x, owned) !== 'same')
  const counts = useMemo(() => {
    const c = { new: 0, update: 0, same: 0 }
    for (const x of items) if (x.include && x.svtId) c[statusOf(x, owned)]++
    return c
  }, [items, owned])

  const apply = () => {
    const list = targets
    onApply((l) => {
      const out = [...l]
      for (const x of list) {
        const i = out.findIndex((e) => e.svtId === x.svtId)
        const p: Partial<ServantEntry> = {}
        if (x.level !== undefined) p.level = x.level
        if (x.skills) p.skills = x.skills
        if (i >= 0) out[i] = { ...out[i], ...p }
        else out.push({ ...newServantEntry(x.svtId, false), ...p })
      }
      return out
    })
    setMessage(`${list.length} 騎を登録・更新しました。`)
    setItems([])
  }

  return (
    <div className="import-panel">
      <div className="row wrap">
        <label className="file-button">
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={!!busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) void run(files)
            }}
          />
          <span>スクショを選ぶ</span>
        </label>
        {busy && <span className="muted">{busy}</span>}
        {items.length > 0 && !busy && (
          <>
            <button className="primary" disabled={!targets.length} onClick={apply}>
              登録する（新規 {counts.new}・更新 {counts.update}）
            </button>
            <button onClick={() => setItems([])}>やめる</button>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="muted">{message}</p>}
      {items.length > 0 && (
        <>
          <p className="muted">
            読み取り結果です。間違っていれば直してから登録してください（同じサーヴァントは 1 つにまとめています）。「変更なし」は登録済みと同じ内容です。
          </p>
          <div className="import-list">
            {items.map((x) => {
              const st = x.svtId ? statusOf(x, owned) : null
              return (
                <div key={x.key} className={`import-item ${x.include && x.svtId ? '' : 'off'} ${x.confident ? '' : 'unsure'}`}>
                  <input type="checkbox" checked={x.include} onChange={(e) => patch(x.key, { include: e.target.checked })} />
                  <img className="import-thumb" src={x.thumb} alt="" />
                  <Face src={byId.get(x.svtId)?.face} size={40} />
                  <div className="import-fields">
                    <select value={x.svtId} onChange={(e) => patch(x.key, { svtId: Number(e.target.value) })}>
                      {x.candidates.map((id) => (
                        <option key={id} value={id}>
                          {byId.get(id)?.name ?? id}
                        </option>
                      ))}
                      <option value={0}>（取り込まない）</option>
                    </select>
                    <div className="row wrap">
                      <label>
                        Lv
                        <NumberInput value={x.level ?? 0} min={1} max={120} width={52} onChange={(v) => patch(x.key, { level: v })} />
                      </label>
                      <label title="スキルレベル（0 = 未開放）">
                        スキル
                        {[0, 1, 2].map((i) => (
                          <NumberInput
                            key={i}
                            value={x.skills?.[i] ?? 0}
                            min={0}
                            max={10}
                            width={40}
                            onChange={(v) => {
                              const skills = [...(x.skills ?? [1, 1, 1])] as [number, number, number]
                              skills[i] = v
                              patch(x.key, { skills })
                            }}
                          />
                        ))}
                      </label>
                      {st && <span className={`import-status ${st}`}>{STATUS_LABEL[st]}</span>}
                      {!x.confident && <span className="import-status warn">要確認</span>}
                      {(x.level === undefined || !x.skills) && <span className="import-status warn">数字を読めず</span>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * 同じサーヴァントの重複（スクショの重なりなど）を 1 つにまとめる。
 * 数字が読めたもの、レベルが高いものを優先する
 */
function merge(items: Item[]): Item[] {
  const out: Item[] = []
  const bySvt = new Map<number, number>()
  const score = (x: Item) => (x.level !== undefined ? 1000 : 0) + (x.skills ? 500 : 0) + (x.level ?? 0) + (x.confident ? 0.5 : 0)
  for (const x of items) {
    const i = bySvt.get(x.svtId)
    if (i === undefined) {
      bySvt.set(x.svtId, out.length)
      out.push(x)
    } else if (score(x) > score(out[i])) out[i] = x
  }
  return out
}
