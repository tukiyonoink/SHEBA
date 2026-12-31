// スクショ（霊基一覧の概念礼装）からの取り込み。
// 礼装・凸・レベルが同じカードごとにまとめて枚数を出し、確認・修正してから登録する。
import { useMemo, useRef, useState } from 'react'
import type { EquipSummary } from '../../data/atlas'
import { ceGroupKey, newCeEntry, normalizeCes } from '../../state/ceEntries'
import { defaultCeLevel, ceLimitForLevel, ceLevelNeedsMlb, ceLimitFromCap, ceLevelCaps } from '../../engine/parse/ce'
import type { CeEntry } from '../../state/store'
import { Face, NumberInput } from '../shared/common'
import { LimitStars } from '../shared/LimitStars'
import { useShotReader, type ReadCard } from '../shared/shotReader'

interface Item {
  /** まとめ方（礼装・凸・レベル）から決まる識別子。修正内容はこれに結びつける */
  key: string
  /** 取り込む礼装 */
  equipId: number
  /** まとめたカードの読み取り結果の礼装（候補を選び直したときに付け替える） */
  sources: number[]
  candidates: number[]
  confident: boolean
  /** 限凸か（limit === 4） */
  mlb: boolean
  /** 凸数 0〜4（Lv の上限から。読めなければ凸数の星やレベルから推定） */
  limit: number
  /** Lv が読めなかった */
  unread: boolean
  level?: number
  count: number
  thumb: string
  include: boolean
}

type Status = 'new' | 'update' | 'same'
const STATUS_LABEL: Record<Status, string> = { new: '新規', update: '枚数を更新', same: '変更なし' }

/** 登録済みのうち、凸もレベルも同じもの */
function findOwned(item: Item, owned: CeEntry[], equips: Map<number, EquipSummary>): CeEntry | undefined {
  const e = equips.get(item.equipId)
  const k = ceGroupKey(item, e)
  return owned.find((c) => c.equipId === item.equipId && ceGroupKey(c, e) === k)
}

/** スクショは手持ちの一部を写したものなので、登録済みより枚数が多いときだけ増やす（減らしはしない） */
function statusOf(item: Item, owned: CeEntry[], equips: Map<number, EquipSummary>): Status {
  const o = findOwned(item, owned, equips)
  return !o ? 'new' : item.count > o.count ? 'update' : 'same'
}

/**
 * 読み取ったカードを、礼装・凸・レベルが同じものごとにまとめる。
 * 枚数は、スクショどうしが重なると同じカードが何度も写るので、1 枚のスクショの中の枚数の最大にする
 */
function group(cards: ReadCard[], equips: Map<number, EquipSummary>, remap: Map<number, number>): Item[] {
  const byEquip = new Map<number, ReadCard[]>()
  for (const c of cards) {
    const src = c.card.candidates[0].id
    const id = remap.get(src) ?? src
    byEquip.set(id, [...(byEquip.get(id) ?? []), c])
  }
  const out: Item[] = []
  for (const [id, list] of byEquip) {
    const e = equips.get(id)
    // 凸数は Lv の上限（凸数ごとに決まっている）から出す。上限が読めなければ、
    // 3 凸の上限を超えるレベルか、凸数の星がすべて点いているかで限凸かどうかだけ決める
    const limitOf = (c: ReadCard) => (e && c.card.maxLevel !== undefined ? ceLimitFromCap(e, c.card.maxLevel) : undefined)
    const limOf = (c: ReadCard): number => {
      if (e && c.card.level !== undefined && ceLevelNeedsMlb(e, c.card.level)) return 4
      const n = limitOf(c)
      if (n !== undefined) return n
      if (c.card.mlbStars) return 4
      // 上限が読めず限凸でもなければ、そのレベルにするのに必要な凸数とみなす
      return e && c.card.level !== undefined ? ceLimitForLevel(e, c.card.level) : 0
    }
    const isMlb = (c: ReadCard) => limOf(c) === 4
    const groups = new Map<string, { mlb: boolean; limit: number; level?: number; cards: ReadCard[] }>()
    for (const c of list) {
      const limit = limOf(c)
      const k = `${limit}:${c.card.level ?? '?'}`
      const g = groups.get(k) ?? { mlb: limit === 4, limit, level: c.card.level, cards: [] }
      g.cards.push(c)
      groups.set(k, g)
    }
    const items: Item[] = []
    for (const [k, g] of groups) {
      const read = g.level !== undefined
      // レベルが読めなかったカード（一覧の上端で切れたもの）は、同じ凸のレベルが読めたカードがあれば後で枚数にだけ足す
      if (!read && [...groups.values()].some((x) => x.mlb === g.mlb && x.level !== undefined)) continue
      items.push({
        key: `${id}:${k}`,
        equipId: id,
        sources: [...new Set(list.map((c) => c.card.candidates[0].id))],
        candidates: [...new Set([id, ...list.flatMap((c) => c.card.candidates.map((x) => x.id))])],
        confident: g.cards.some((c) => c.card.confident),
        mlb: g.mlb,
        limit: g.limit,
        unread: !read,
        level: g.level,
        count: maxPerShot(g.cards),
        thumb: g.cards[0].thumb,
        include: true,
      })
    }
    // 凸ごとに、1 枚のスクショに写っている枚数（レベルが読めなかったカードも含む）の最大より合計が少なければ、
    // 足りない分をそのスクショで一番レベルの高い組に足す（一覧はレベル順で、上端で切れるのはそのすぐ上のカードなので）
    for (const mlb of [true, false]) {
      const cs = list.filter((c) => isMlb(c) === mlb)
      const mine = items.filter((x) => x.mlb === mlb)
      if (!cs.length || !mine.length) continue
      const perShot = new Map<number, ReadCard[]>()
      for (const c of cs) perShot.set(c.shot, [...(perShot.get(c.shot) ?? []), c])
      const [, shotCards] = [...perShot].reduce((a, b) => (b[1].length > a[1].length ? b : a))
      const extra = shotCards.length - mine.reduce((n, x) => n + x.count, 0)
      if (extra <= 0) continue
      const levels = shotCards.map((c) => c.card.level).filter((v): v is number => v !== undefined)
      const top = levels.length ? mine.find((x) => x.level === Math.max(...levels)) : undefined
      ;(top ?? mine[0]).count += extra
    }
    out.push(...items)
  }
  return out
}

/** 表示・登録するレベル。読めなかったときは限凸なら最大レベル、そうでなければ Lv1 とする */
function shownLevel(x: Item, e: EquipSummary | undefined): number {
  return x.level ?? (e ? defaultCeLevel(e, x.mlb) : 1)
}

function maxPerShot(cards: ReadCard[]): number {
  const n = new Map<number, number>()
  for (const c of cards) n.set(c.shot, (n.get(c.shot) ?? 0) + 1)
  return Math.max(...n.values())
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
  const [edits, setEdits] = useState<Map<string, Partial<Item>>>(new Map())
  const [remap, setRemap] = useState<Map<number, number>>(new Map())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const shotRef = useRef(0)
  const read = useShotReader('ce')

  // 修正はまとめ方の識別子ごとに持ち、スクショを追加してまとめ直しても消えないようにする
  const items = useMemo(
    () => group(cards, equips, remap).map((x) => ({ ...x, ...edits.get(x.key) })),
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

  const patch = (key: string, p: Partial<Item>) => setEdits((m) => new Map(m).set(key, { ...m.get(key), ...p }))
  const live = items.filter((x) => x.include)
  const targets = live.filter((x) => statusOf(x, owned, equips) !== 'same')
  const counts = { new: 0, update: 0, same: 0 }
  for (const x of live) counts[statusOf(x, owned, equips)]++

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
        const o = findOwned(x, out, equips)
        if (o) out[out.indexOf(o)] = { ...o, count: Math.max(o.count, x.count) }
        else out.push(newCeEntry(x.equipId, x.limit, x.level ?? shownLevel(x, equips.get(x.equipId)), x.count))
      }
      // 既定のレベルを外し、同じ内容をまとめる
      return normalizeCes(out, equips)
    })
    setMessage(`${list.length} 件を登録・更新しました。`)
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
            読み取り結果です。礼装・凸・レベルが同じものを 1 行にまとめています。凸数は Lv の上限から（読めなければ凸数の星やレベルから）判定します。枚数はスクショの重なりを除いた推定で、登録済みより多いときだけ増やします。間違っていれば直してから登録してください。
          </p>
          <div className="import-list">
            {items.map((x) => {
              const e = equips.get(x.equipId)
              const st = statusOf(x, owned, equips)
              return (
                <div key={x.key} className={`import-item ${x.include ? '' : 'off'} ${x.confident ? '' : 'unsure'}`}>
                  <input type="checkbox" checked={x.include} onChange={(ev) => patch(x.key, { include: ev.target.checked })} />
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
                      {e && ceLevelCaps(e) && (
                        <LimitStars
                          value={x.limit}
                          onChange={(n) => {
                            const cap = ceLevelCaps(e)?.[n]
                            const lv = shownLevel(x, e)
                            patch(x.key, { limit: n, mlb: n === 4, ...(cap !== undefined && lv > cap ? { level: cap } : {}) })
                          }}
                        />
                      )}
                      <label>
                        Lv
                        <NumberInput
                          value={shownLevel(x, e)}
                          min={1}
                          max={e?.lvMax ?? 100}
                          width={52}
                          onChange={(v) => {
                            // いまの凸数の上限を超えるレベルなら、必要な凸数まで上げる
                            const limit = Math.max(x.limit, e ? ceLimitForLevel(e, v) : 0)
                            patch(x.key, { level: v, unread: false, limit, mlb: limit === 4 })
                          }}
                        />
                      </label>
                      <label>
                        枚数
                        <NumberInput value={x.count} min={1} max={99} width={44} onChange={(v) => patch(x.key, { count: v })} />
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
