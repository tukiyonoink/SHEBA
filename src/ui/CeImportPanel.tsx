// スクショ（霊基一覧の概念礼装）からの取り込み。
// 礼装ごとにまとめ、限凸（Lv の上限が最大レベル）・レベル・枚数を出して、確認・修正してから登録する。
import { useMemo, useRef, useState } from 'react'
import type { EquipSummary } from '../data/atlas'
import { ceLevelNeedsMlb, ceLimitFromCap, defaultCeLevel } from '../engine/parse'
import type { CeEntry } from '../store'
import { Face, NumberInput } from './common'
import { useShotReader } from './shotReader'
import type { ReadCard } from './shotReader'

interface Item {
  /** 取り込む礼装 */
  equipId: number
  /** まとめたカードの読み取り結果の礼装（候補を選び直したときに付け替える） */
  sources: number[]
  candidates: number[]
  confident: boolean
  mlb: boolean
  /** 凸数（Lv の上限から分かったときだけ） */
  limit?: number
  /** Lv が読めなかった（限凸かどうかも分からない） */
  unread: boolean
  level?: number
  count: number
  thumb: string
  include: boolean
}

type Status = 'new' | 'update' | 'same'
const STATUS_LABEL: Record<Status, string> = { new: '新規', update: '更新', same: '変更なし' }

/** 登録するときの内容。登録済みが限凸で、読み取りが未凸なら登録済みのまま（凸は戻らないので） */
function entryOf(item: Item, owned: CeEntry | undefined, e: EquipSummary | undefined): CeEntry | undefined {
  if (owned?.mlb && !item.mlb) return owned
  const level = item.level !== undefined && e && item.level !== defaultCeLevel(e, item.mlb) ? item.level : undefined
  const keepLevel = item.unread && owned && owned.mlb === item.mlb
  return {
    equipId: item.equipId,
    mlb: item.mlb,
    count: Math.max(item.count, owned?.mlb === item.mlb ? owned.count : 0),
    ...(keepLevel ? (owned.level !== undefined ? { level: owned.level } : {}) : level !== undefined ? { level } : {}),
  }
}

function statusOf(item: Item, owned: CeEntry | undefined, e: EquipSummary | undefined): Status {
  if (!owned) return 'new'
  const n = entryOf(item, owned, e)
  return n && (n.mlb !== owned.mlb || n.level !== owned.level || n.count !== owned.count) ? 'update' : 'same'
}

/** 読み取ったカードを礼装ごとにまとめる。限凸のカードがあれば限凸とし、レベルはその中で一番高いもの */
function group(cards: ReadCard[], equips: Map<number, EquipSummary>, remap: Map<number, number>): Item[] {
  const by = new Map<number, ReadCard[]>()
  for (const c of cards) {
    const src = c.card.candidates[0].id
    const id = remap.get(src) ?? src
    by.set(id, [...(by.get(id) ?? []), c])
  }
  const out: Item[] = []
  for (const [id, list] of by) {
    const e = equips.get(id)
    // 凸数は Lv の上限（凸数ごとに決まっている）から出す。上限が読めなければ、
    // 3 凸の上限を超えるレベルか、凸数の星がすべて点いているかで限凸かどうかだけ決める
    const limitOf = (c: ReadCard) => (e && c.card.maxLevel !== undefined ? ceLimitFromCap(e, c.card.maxLevel) : undefined)
    const isMlb = (c: ReadCard) => {
      if (e && c.card.level !== undefined && ceLevelNeedsMlb(e, c.card.level)) return true
      const n = limitOf(c)
      return n !== undefined ? n === 4 : !!c.card.mlbStars
    }
    const mlb = list.some(isMlb)
    const same = list.filter((c) => (mlb ? isMlb(c) : true))
    const read = same.filter((c) => c.card.level !== undefined)
    const best = read.length ? read.reduce((a, b) => (b.card.level! > a.card.level! ? b : a)) : same[0]
    out.push({
      equipId: id,
      sources: [...new Set(list.map((c) => c.card.candidates[0].id))],
      candidates: [...new Set([id, ...list.flatMap((c) => c.card.candidates.map((x) => x.id))])],
      confident: list.some((c) => c.card.confident),
      mlb,
      limit: mlb ? 4 : maxLimit(same.map(limitOf)),
      unread: !read.length,
      level: best.card.level,
      count: Math.min(6, countCopies(same)),
      thumb: best.thumb,
      include: true,
    })
  }
  return out
}

function maxLimit(list: (number | undefined)[]): number | undefined {
  const known = list.filter((n): n is number => n !== undefined)
  return known.length ? Math.max(...known) : undefined
}

/**
 * 枚数。スクショどうしが重なると同じカードが何度も写るので、1 枚のスクショの中の枚数の最大を基本にする。
 * レベルが違うカードは別の礼装なので、レベルごとに数えた合計の方が多ければそちらにする
 */
function countCopies(cards: ReadCard[]): number {
  const max = (key: (c: ReadCard) => string) => {
    const n = new Map<string, number>()
    for (const c of cards) {
      const k = key(c)
      n.set(k, (n.get(k) ?? 0) + 1)
    }
    const best = new Map<string, number>()
    for (const [k, v] of n) {
      const lv = k.split(':')[1]
      // レベルが読めなかったカード（上端で切れたもの）は、ほかのスクショのカードと同じものとみなす
      if (lv === '?') continue
      best.set(lv, Math.max(best.get(lv) ?? 0, v))
    }
    return [...best.values()].reduce((a, b) => a + b, 0)
  }
  const perShot = max((c) => `${c.shot}:all`)
  const perLevel = max((c) => `${c.shot}:${c.card.level ?? '?'}`)
  return Math.max(perShot, perLevel)
}

export function CeImportPanel({
  owned,
  equips,
  onApply,
}: {
  owned: CeEntry[]
  equips: Map<number, EquipSummary>
  onApply: (fn: (l: CeEntry[]) => CeEntry[]) => void
}) {
  const [cards, setCards] = useState<ReadCard[]>([])
  const [edits, setEdits] = useState<Map<number, Partial<Item>>>(new Map())
  const [remap, setRemap] = useState<Map<number, number>>(new Map())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const shotRef = useRef(0)
  const read = useShotReader('ce')
  const ownedMap = useMemo(() => new Map(owned.map((c) => [c.equipId, c])), [owned])

  // 編集は礼装 ID ごとに持ち、まとめ直しても消えないようにする
  const items = useMemo(
    () => group(cards, equips, remap).map((x) => ({ ...x, ...edits.get(x.equipId) })),
    [cards, equips, remap, edits],
  )

  const run = async (files: File[]) => {
    setError('')
    setMessage('')
    try {
      const found = await read(files, setBusy)
      // スクショの番号は追加するたびにずらす（枚数をスクショごとに数えるため）
      const base = shotRef.current
      shotRef.current += files.length
      setCards((prev) => [...prev, ...found.map((c) => ({ ...c, shot: base + c.shot }))])
      if (!found.length) setMessage('礼装のカードが見つかりませんでした。霊基一覧（概念礼装）のスクショか確認してください。')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  const patch = (id: number, p: Partial<Item>) => setEdits((m) => new Map(m).set(id, { ...m.get(id), ...p }))
  const live = items.filter((x) => x.include)
  const targets = live.filter((x) => statusOf(x, ownedMap.get(x.equipId), equips.get(x.equipId)) !== 'same')
  const counts = { new: 0, update: 0, same: 0 }
  for (const x of live) counts[statusOf(x, ownedMap.get(x.equipId), equips.get(x.equipId))]++

  const reset = () => {
    setCards([])
    setEdits(new Map())
    setRemap(new Map())
  }

  const apply = () => {
    const list = targets
    onApply((l) => {
      const out = [...l]
      for (const x of list) {
        const i = out.findIndex((c) => c.equipId === x.equipId)
        const n = entryOf(x, i >= 0 ? out[i] : undefined, equips.get(x.equipId))
        if (!n) continue
        if (i >= 0) out[i] = n
        else out.push(n)
      }
      return out
    })
    setMessage(`${list.length} 種類を登録・更新しました。`)
    reset()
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
            <button onClick={reset}>やめる</button>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="muted">{message}</p>}
      {items.length > 0 && (
        <>
          <p className="muted">
            読み取り結果です（同じ礼装は 1 つにまとめています）。凸数は Lv の上限から（読めなければ凸数の星で限凸かどうかだけ）判定します。枚数はスクショの重なりを除いた推定です。間違っていれば直してから登録してください。
          </p>
          <div className="import-list">
            {items.map((x) => {
              const e = equips.get(x.equipId)
              const st = statusOf(x, ownedMap.get(x.equipId), e)
              return (
                <div key={x.equipId} className={`import-item ${x.include ? '' : 'off'} ${x.confident ? '' : 'unsure'}`}>
                  <input type="checkbox" checked={x.include} onChange={(ev) => patch(x.equipId, { include: ev.target.checked })} />
                  <img className="import-thumb" src={x.thumb} alt="" />
                  <Face src={e?.face} size={40} />
                  <div className="import-fields">
                    <select
                      value={x.equipId}
                      onChange={(ev) => {
                        const id = Number(ev.target.value)
                        setRemap((m) => {
                          const n = new Map(m)
                          for (const src of x.sources) n.set(src, id)
                          return n
                        })
                      }}
                    >
                      {x.candidates.map((id) => (
                        <option key={id} value={id}>
                          {equips.get(id)?.name ?? id}
                        </option>
                      ))}
                    </select>
                    <div className="row wrap">
                      <label>
                        限凸
                        <input type="checkbox" checked={x.mlb} onChange={(ev) => patch(x.equipId, { mlb: ev.target.checked, limit: undefined })} />
                      </label>
                      {x.limit !== undefined && !x.mlb && <small className="muted">{x.limit}凸</small>}
                      <label>
                        Lv
                        <NumberInput
                          value={x.level ?? (e ? defaultCeLevel(e, x.mlb) : 1)}
                          min={1}
                          max={e?.lvMax ?? 100}
                          width={52}
                          onChange={(v) => patch(x.equipId, { level: v, unread: false, ...(e && ceLevelNeedsMlb(e, v) ? { mlb: true } : {}) })}
                        />
                      </label>
                      <label>
                        枚数
                        <NumberInput value={x.count} min={1} max={6} width={40} onChange={(v) => patch(x.equipId, { count: v })} />
                      </label>
                      <span className={`import-status ${st}`}>{STATUS_LABEL[st]}</span>
                      {!x.confident && <span className="import-status warn">要確認</span>}
                      {x.unread && <span className="import-status warn">Lv を読めず</span>}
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
