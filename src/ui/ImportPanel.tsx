// スクショ（スキル強化画面）からの取り込み。
// 読み取った結果を一覧で確認・修正してから、所持サーヴァントに登録（既存なら Lv・スキルを更新）する。
import { useMemo, useRef, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import type { ServantEntry } from '../store'
import { defaultServantLevel, newServantEntry } from '../store'
import { defaultNpLevel } from '../seed'
import type { AddDefaults } from '../store'
import { Face, NumberInput } from './common'
import { useShotReader } from './shotReader'

interface Item {
  key: number
  /** 取り込むサーヴァント（0 なら取り込まない） */
  svtId: number
  candidates: number[]
  confident: boolean
  level?: number
  skills?: [number, number, number]
  /** グランドサーヴァント（枠が青い） */
  grand?: boolean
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
  const sameGrand = item.grand === undefined || item.grand === !!e.grand
  return sameLv && sameSk && sameGrand ? 'same' : 'update'
}

const STATUS_LABEL: Record<Status, string> = { new: '新規', update: '更新', same: '変更なし' }

const stepLevel = (v: number, rarity?: number) => (v < 1 ? defaultServantLevel(rarity) : Math.min(120, v))

export function ImportPanel({
  owned,
  defaults,
  byId,
  onApply,
}: {
  defaults?: AddDefaults
  owned: ServantEntry[]
  byId: Map<number, BasicServant>
  onApply: (fn: (l: ServantEntry[]) => ServantEntry[]) => void
}) {
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const keyRef = useRef(0)
  const read = useShotReader('servant')

  const run = async (files: File[]) => {
    setError('')
    setMessage('')
    try {
      const found: Item[] = (await read(files, setBusy)).map(({ card: c, thumb }) => ({
        key: ++keyRef.current,
        svtId: c.candidates[0].id,
        candidates: c.candidates.map((x) => x.id),
        confident: c.confident,
        level: c.level,
        skills: c.skills,
        grand: c.grand,
        thumb,
        include: true,
      }))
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
        if (x.grand !== undefined) p.grand = x.grand
        if (i >= 0) out[i] = { ...out[i], ...p }
        else out.push({ ...newServantEntry(x.svtId, false, defaultNpLevel(byId.get(x.svtId), defaults), byId.get(x.svtId)?.rarity), ...p })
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
                      <span className="field">
                        Lv
                        <input
                          type="number"
                          aria-label="レベル"
                          value={x.level ?? ''}
                          min={0}
                          max={120}
                          style={{ width: 52 }}
                          // 1 より下にすると、聖杯を使っていないときの最大レベルになる（入力欄を空にしたときは何もしない）
                          onChange={(e) => e.target.value !== '' && patch(x.key, { level: stepLevel(Number(e.target.value), byId.get(x.svtId)?.rarity) })}
                        />
                        <button className="mini" aria-label="レベルを下げる" onClick={() => patch(x.key, { level: stepLevel((x.level ?? 1) - 1, byId.get(x.svtId)?.rarity) })}>
                          ▼
                        </button>
                        <button className="mini" aria-label="レベルを上げる" onClick={() => patch(x.key, { level: Math.min(120, (x.level ?? 0) + 1) })}>
                          ▲
                        </button>
                      </span>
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
                      <label title="グランドサーヴァント（枠が青いカードを自動で判定）">
                        <input type="checkbox" checked={!!x.grand} onChange={(e) => patch(x.key, { grand: e.target.checked })} />
                        グランド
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
    } else {
      const grand = x.grand || out[i].grand
      if (score(x) > score(out[i])) out[i] = x
      if (grand !== undefined) out[i] = { ...out[i], grand }
    }
  }
  return out
}
