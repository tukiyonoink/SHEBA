import { useMemo, useState } from 'react'
import { getEquips } from '../data/atlas'
import type { EquipSummary } from '../data/atlas'
import { buildCe } from '../engine/parse'
import type { AppState, CeEntry } from '../store'
import { Face, NumberInput, Section, useAsync } from './common'

/** 周回で役立つ効果（開始時 NP・火力・NP 獲得量）を持つか */
function isUseful(e: EquipSummary) {
  const spec = buildCe(e, true)
  return spec.relevant
}

export function CeTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [load, setLoad] = useState(state.ces.length > 0)
  const { data, error, loading } = useAsync(() => (load ? getEquips() : Promise.resolve(undefined)), [load])
  const [q, setQ] = useState('')
  const [usefulOnly, setUsefulOnly] = useState(true)
  const byId = useMemo(() => new Map((data ?? []).map((e) => [e.id, e])), [data])
  const useful = useMemo(() => new Set((data ?? []).filter(isUseful).map((e) => e.id)), [data])

  const results = useMemo(() => {
    if (!data) return []
    const query = q.trim()
    if (!query) return []
    return data
      .filter((e) => (!usefulOnly || useful.has(e.id)) && (e.name.includes(query) || String(e.collectionNo) === query))
      .slice(0, 40)
  }, [data, q, usefulOnly, useful])

  const setCes = (fn: (l: CeEntry[]) => CeEntry[]) => update((s) => ({ ...s, ces: fn(s.ces) }))

  return (
    <div>
      <Section title="所持概念礼装">
        <p className="muted">
          周回に使う礼装を登録してください（カレイドスコープ、ブラック・グレイル など）。未登録の枠は「自由枠」（ATK 0）として扱います。
          未凸の礼装は Lv1 の ATK で計算します。
        </p>
        {!load && <button onClick={() => setLoad(true)}>礼装データを読み込む（初回のみ約 20MB）</button>}
        {loading && load && <p className="muted">礼装データを読み込み中…</p>}
        {error && <p className="error">読み込み失敗: {error}</p>}
        {data && (
          <div className="picker">
            <div className="row">
              <input placeholder="礼装名または図鑑番号で検索" value={q} onChange={(e) => setQ(e.target.value)} />
              <label>
                <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
                周回向けの効果のみ
              </label>
            </div>
            {results.length > 0 && (
              <ul className="pick-list">
                {results.map((e) => (
                  <li key={e.id}>
                    <button
                      className="pick"
                      onClick={() =>
                        setCes((l) => (l.some((c) => c.equipId === e.id) ? l : [...l, { equipId: e.id, mlb: true, count: 1 }]))
                      }
                    >
                      <Face src={e.face} size={32} />
                      <span>
                        No.{e.collectionNo} {e.name} <small className="muted">★{e.rarity}</small>
                      </span>
                      <span className="pick-label">追加</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Section>
      <Section title={`登録済み（${state.ces.length}）`}>
        {state.ces.length === 0 && <p className="muted">まだ登録がありません。</p>}
        <div className="svt-list">
          {state.ces.map((c) => {
            const e = byId.get(c.equipId)
            return (
              <div key={c.equipId} className="svt-row">
                <div className="svt-name">
                  <Face src={e?.face} />
                  <div>{e?.name ?? c.equipId}</div>
                </div>
                <div className="svt-fields">
                  <label>
                    限凸
                    <input
                      type="checkbox"
                      checked={c.mlb}
                      onChange={(ev) => setCes((l) => l.map((x) => (x.equipId === c.equipId ? { ...x, mlb: ev.target.checked } : x)))}
                    />
                  </label>
                  <label>
                    枚数
                    <NumberInput
                      value={c.count}
                      min={1}
                      max={6}
                      width={44}
                      onChange={(v) => setCes((l) => l.map((x) => (x.equipId === c.equipId ? { ...x, count: v } : x)))}
                    />
                  </label>
                  <button className="danger" onClick={() => setCes((l) => l.filter((x) => x.equipId !== c.equipId))}>
                    削除
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </Section>
    </div>
  )
}
