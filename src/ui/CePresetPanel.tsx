// 概念礼装のプリセット（名前つきの礼装リスト）の編集と、仮想礼装の説明。
import { useState } from 'react'
import { getEquips } from '../data/atlas'
import type { EquipSummary } from '../data/atlas'
import { ceAtk, ceLevelCaps } from '../engine/parse'
import { VIRTUAL_ATK, VIRTUAL_NP } from '../engine/search'
import { ceLevel, newDefaultCe, withLevel, withLimit } from '../ceEntries'
import { newPresetId } from '../presets'
import type { AppState, CeEntry, CePreset } from '../store'
import { CePickerModal } from './CePickerModal'
import { Face, NumberInput, Section, useAsync } from './common'
import { LimitStars } from './LimitStars'

export function CePresetPanel({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data } = useAsync(getEquips, [])
  const equipMap = new Map((data ?? []).map((e): [number, EquipSummary] => [e.id, e]))
  const presets = state.cePresets ?? []
  const [curId, setCurId] = useState<string | null>(presets[0]?.id ?? null)
  const [picking, setPicking] = useState(false)
  const cur = presets.find((p) => p.id === curId)
  const setPresets = (fn: (l: CePreset[]) => CePreset[]) => update((s) => ({ ...s, cePresets: fn(s.cePresets ?? []) }))
  const patch = (fn: (p: CePreset) => CePreset) => cur && setPresets((l) => l.map((p) => (p.id === cur.id ? fn(p) : p)))
  const patchItem = (uid: string, fn: (c: CeEntry) => CeEntry) => patch((p) => ({ ...p, items: p.items.map((c) => (c.uid === uid ? fn(c) : c)) }))
  return (
    <>
      <Section title="礼装プリセット">
        <p className="muted">
          名前をつけた礼装のリストです。サーヴァントの詳細で「おまかせ」にしたうえで選ぶと、探索がそのリストの中から礼装を選びます（複数の騎で使い回せます）。所持していない礼装も入れられます。
        </p>
        <div className="row wrap">
          <select value={curId ?? ''} onChange={(e) => setCurId(e.target.value || null)}>
            <option value="">（プリセットを選ぶ）</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}（{p.items.length}）
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const id = newPresetId()
              setPresets((l) => [...l, { id, name: `礼装プリセット${l.length + 1}`, items: [] }])
              setCurId(id)
            }}
          >
            ＋ 新しいプリセット
          </button>
          {cur && (
            <>
              <input value={cur.name} onChange={(e) => patch((p) => ({ ...p, name: e.target.value }))} aria-label="プリセット名" />
              <button onClick={() => setPicking(true)}>礼装を追加</button>
              <button onClick={() => patch((p) => ({ ...p, items: [...p.items, ...state.ces.filter((c) => !p.items.some((x) => x.equipId === c.equipId && x.limit === c.limit)).map((c) => ({ ...c, uid: `${c.uid}-p${Math.random().toString(36).slice(2, 5)}` }))] }))}>
                所持礼装をコピー
              </button>
              <button
                onClick={() => {
                  if (!confirm(`礼装プリセット「${cur.name}」を削除します。よろしいですか？`)) return
                  setPresets((l) => l.filter((p) => p.id !== cur.id))
                  update((s) => ({ ...s, owned: s.owned.map((e) => (e.cePresetId === cur.id ? { ...e, cePresetId: undefined } : e)), supports: s.supports.map((e) => (e.cePresetId === cur.id ? { ...e, cePresetId: undefined } : e)) }))
                  setCurId(null)
                }}
              >
                削除
              </button>
            </>
          )}
        </div>
        {cur?.items.length === 0 && <p className="muted">礼装が入っていません。</p>}
        {cur?.items.map((c) => {
          const e = equipMap.get(c.equipId)
          const own = state.ces.some((x) => x.equipId === c.equipId)
          return (
            <div key={c.uid} className="svt-row">
              <div className="svt-name">
                <Face src={e?.face} />
                <div>
                  <div>{e?.name ?? c.equipId}</div>
                  {!own && <small className="error">所持外</small>}
                </div>
              </div>
              <div className="svt-fields">
                {e && ceLevelCaps(e) && <LimitStars value={c.limit} onChange={(n) => patchItem(c.uid, (x) => withLimit(x, e, n))} />}
                {e && (
                  <span className="field">
                    Lv
                    <NumberInput value={ceLevel(c, e)} min={1} max={e.lvMax ?? 100} width={56} onChange={(v) => patchItem(c.uid, (x) => withLevel(x, e, v))} />
                    <small className="muted">ATK {ceAtk(e, c.mlb, c.level)}</small>
                  </span>
                )}
                <label>
                  枚数
                  <NumberInput value={c.count} min={1} max={99} width={48} onChange={(v) => patchItem(c.uid, (x) => ({ ...x, count: v }))} />
                </label>
                <button className="danger" onClick={() => patch((p) => ({ ...p, items: p.items.filter((x) => x.uid !== c.uid) }))}>
                  外す
                </button>
              </div>
            </div>
          )
        })}
        {picking && (
          <CePickerModal
            favorites={state.favorites?.ces ?? []}
            onPick={(id) => {
              const e = equipMap.get(id)
              if (e) patch((p) => ({ ...p, items: [...p.items, newDefaultCe(e, state.addDefaults)] }))
              setPicking(false)
            }}
            onClose={() => setPicking(false)}
          />
        )}
      </Section>
      <Section title="仮想礼装（探索が自動で使う）">
        <p className="muted">
          礼装なしで足りないとき、探索は所持礼装を調べる前に、次の仮想礼装で解けるかを試します。実在しない礼装で、必要な最小の値を結果に出します（条件を満たす所持礼装も併記します）。設定で切れます。
        </p>
        <ul className="muted">
          <li>仮想礼装（ATK）：ATK だけが要る（上限 {VIRTUAL_ATK}）。効果は戦闘と無関係で自由</li>
          <li>仮想礼装（NP）：開始時 NP だけが要る（上限 {VIRTUAL_NP / 100}%）。効果は自由</li>
          <li>仮想礼装（ATK＋NP）：両方が要る。効果は自由</li>
          <li>礼装がまったく要らないとき：結果の礼装欄は「自由」（ATK 0・効果も戦闘向きでなくてよい）</li>
        </ul>
      </Section>
    </>
  )
}
