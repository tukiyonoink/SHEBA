// クエスト計算の編成で使う、サーヴァントと概念礼装を選ぶポップアップ。上に 6 枠を並べ、まとめて選べる。
// タップで選択中の枠に入り（次の空き枠へ進む）、ドラッグで好きな枠に入れる。枠どうしのドラッグは入れ替え。
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { BasicServant } from '../../data/atlasTypes'
import { DEFAULT_ADD, type AddDefaults, type ServantEntry } from '../../state/store'
import { ClassIcon, FilterChips } from './ServantGrid'
import { NO_NP_FILTER, NpFilters, matchesNp } from './NpFilters'
import { CLASS_LABEL, CLASS_ORDER, classKey, Face, useBasicServants } from '../shared/common'
import { useKept } from '../shared/useKept'
import { useMemberDrag } from '../shared/useMemberDrag'

export type PickSource = 'free' | 'owned' | 'supports'

interface Item {
  key: string
  b: BasicServant
  source: PickSource
  entry?: ServantEntry
}

export function SlotPicker({
  slots,
  supportSlots,
  onMoveSupport,
  labels,
  initial,
  mode,
  onMode,
  ce,
  initialTab = 'svt',
  owned,
  supports,
  onPick,
  onRemove,
  onSwap,
  onClose,
  defaults = DEFAULT_ADD,
  onDefaults,
  duplicates = false,
  columns,
}: {
  /** 同じサーヴァントを何騎でも入れられる */
  duplicates?: boolean
  /** 枠を 1 行にいくつ並べるか（指定したときは行ごとに区切る） */
  columns?: number
  /** 編成の枠の中身 */
  slots: ({ svtId: number } | null)[]
  /** サポートの枠の番号 */
  supportSlots: number[]
  /** サポートの文字を別の枠へ移す */
  onMoveSupport: (from: number, to: number) => void
  labels: string[]
  /** 開いたときに選んでいる枠 */
  initial: number
  /** one = 1 騎選んだら閉じる、all = 続けて次の枠を選ぶ */
  mode: 'one' | 'all'
  /** 渡さなければ個別と一括の切り替えを出さない */
  onMode?: (m: 'one' | 'all') => void
  /** 枠の下の概念礼装と、「概念礼装を選ぶ」タブの中身 */
  ce: {
    slots: ({ face?: string; name: string } | null)[]
    body: (slot: number, picked: () => void, filter: { single: boolean; above: ReactNode }) => ReactNode
    onRemove: (slot: number) => void
  }
  initialTab?: 'svt' | 'ce'
  defaults?: AddDefaults
  /** 渡すと、選んだときの宝具レベルの既定を変えられる */
  onDefaults?: (d: AddDefaults) => void
  owned: ServantEntry[]
  supports: ServantEntry[]
  /** entry は登録から選んだときだけ */
  onPick: (slot: number, b: BasicServant, source: PickSource, entry?: ServantEntry) => void
  onRemove: (slot: number) => void
  onSwap: (from: number, to: number) => void
  onClose: () => void
}) {
  const { data, loading, error } = useBasicServants()
  const [active, setActive] = useState(initial)
  const [tab, setTab] = useState(initialTab)
  /** 礼装を持たせる枠を選ぶ（騎がいない枠なら、礼装のまだ無い騎の枠） */
  const ceSlot = slots[active] ? active : ([...slots.keys()].find((i) => slots[i] && !ce.slots[i]) ?? slots.findIndex((m) => m))
  const openCe = (i: number) => {
    setActive(i)
    setTab('ce')
  }
  /** 礼装を選んだ後。一括のときは、次の礼装の無い騎の枠へ進む */
  const cePicked = () => {
    if (mode === 'one') return onClose()
    const bare = (i: number) => i !== ceSlot && !!slots[i] && !ce.slots[i]
    setActive([...slots.keys()].find((i) => i > ceSlot && bare(i)) ?? [...slots.keys()].find(bare) ?? ceSlot)
  }
  const [rarities, setRarities] = useKept<number[]>('slot:rarities', [])
  const [classes, setClasses] = useKept<string[]>('slot:classes', [])
  const [np, setNp] = useKept('slot:np', NO_NP_FILTER)
  const [q, setQ] = useKept('slot:q', '')
  /** 下に出す一覧（所持かサーヴァント一覧のどちらか） */
  const [listed, setListed] = useKept<'all' | 'owned'>('slot:list', 'all')
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const byId = new Map((data ?? []).map((b) => [b.id, b]))
  const registered = (list: ServantEntry[], source: PickSource): Item[] =>
    list.flatMap((entry) => {
      const b = byId.get(entry.svtId)
      return b ? [{ key: `${source}:${entry.uid}`, b, source, entry }] : []
    })
  const query = q.trim()
  const narrow = (list: Item[]) =>
    list
      .filter(({ b }) => !rarities.length || rarities.includes(b.rarity))
      .filter(({ b }) => !classes.length || classes.includes(classKey(b.className)))
      .filter(({ b }) => matchesNp(b, np))
      .filter(({ b }) => !query || b.name.includes(query) || String(b.collectionNo) === query)
      .sort((x, y) => x.b.collectionNo - y.b.collectionNo)

  /** 絞り込みのボタンを 1 つだけ選ぶか、いくつも選ぶか */
  const [multi, setMulti] = useKept('slot:multi', false)
  const changeMulti = (v: boolean) => {
    setMulti(v)
    if (v) return
    setRarities((x) => x.slice(0, 1))
    setClasses((x) => x.slice(0, 1))
    setNp((x) => ({ cards: x.cards.slice(0, 1), targets: x.targets.slice(0, 1) }))
  }
  const selectMode = (
    <div className="row wrap slot-mode slot-select" role="radiogroup" aria-label="絞り込みの項目">
      <span className="muted">項目</span>
      {([[false, '単一選択'], [true, '複数選択']] as const).map(([v, l]) => (
        <label key={l}>
          <input type="radio" name="slot-select" checked={multi === v} onChange={() => changeMulti(v)} />
          {l}
        </label>
      ))}
    </div>
  )
  /** 自分の騎は同じサーヴァントを 2 騎入れられない（サポートは自由）。入っている枠を返す */
  const isSupport = (i: number) => supportSlots.includes(i)
  const ownSlot = (svtId: number) => (duplicates ? -1 : slots.findIndex((m, i) => !isSupport(i) && m?.svtId === svtId))
  /** サポート候補は、サポートの枠（選んでいる枠がそうでなければ、空いているサポートの枠）へ */
  const targetOf = (it: Item, to: number) => (it.source !== 'supports' || isSupport(to) ? to : (supportSlots.find((i) => !slots[i]) ?? supportSlots[0] ?? to))

  /** 枠に入れる（サポート候補はサポート枠へ）。一括のときは、次に後ろの空き枠（無ければ前の空き枠）へ進む */
  const put = (to: number, it: Item) => {
    const slot = targetOf(it, to)
    const own = ownSlot(it.b.id)
    if (!isSupport(slot) && own >= 0 && own !== slot) return
    onPick(slot, it.b, it.source, it.entry)
    if (mode === 'one') return onClose()
    const free = (i: number) => i !== slot && !slots[i]
    // サポート候補を別の枠を選んだまま入れたときは、選んでいた枠に戻る
    const next = slot !== to && free(to) ? to : ([...slots.keys()].find((i) => i > slot && free(i)) ?? [...slots.keys()].find(free))
    setActive(next ?? slot)
  }
  /** ドラッグ中の候補（枠からのドラッグは入れ替え） */
  const held = useRef<Item | null>(null)
  /** ドラッグしているのがサポートの文字か */
  const tagHeld = useRef(false)
  const { drag, start, moved } = useMemberDrag((_, from, to) => {
    if (from !== null && tagHeld.current) onMoveSupport(from, to)
    else if (from !== null) {
      if (from !== to) onSwap(from, to)
      setActive(to)
    } else if (held.current) put(to, held.current)
  })

  /** 一覧を押した：編成に入っている騎は外す（サポート枠を選んでいるときは、サポートとして入れる） */
  const tap = (it: Item) => {
    const own = ownSlot(it.b.id)
    if (own >= 0 && !isSupport(targetOf(it, active))) {
      onRemove(own)
      setActive(own)
    } else put(active, it)
  }

  const tile = (it: Item) => (
    <button
      key={it.key}
      className={`svt-tile on picker-tile party-member ${it.source !== 'supports' && ownSlot(it.b.id) >= 0 ? 'chosen' : ''}`}
      aria-pressed={it.source !== 'supports' && ownSlot(it.b.id) >= 0}
      title={`No.${it.b.collectionNo} ${it.b.name}（${CLASS_LABEL[it.b.className] ?? it.b.className}）`}
      onPointerDown={(ev) => {
        held.current = it
        tagHeld.current = false
        start(ev, it.b.id, null, it.b.face)
      }}
      onClick={() => !moved() && tap(it)}
    >
      <Face src={it.b.face} size={52} />
      {it.entry && <span className="np-badge">宝{it.entry.npLevel}</span>}
    </button>
  )

  /** レアリティごと（★4・★5 はクラスごとに行を分ける） */
  const rarityGroups = (list: Item[]) =>
    [...new Set(list.map((x) => x.b.rarity))]
      .sort((a, b) => b - a)
      .map((r) => {
        const items = list.filter((x) => x.b.rarity === r)
        return (
          <div key={r} className="rarity-group">
            <h3>{r > 0 ? '★'.repeat(r) : '★0'}</h3>
            {r >= 4 ? (
              <div className="class-rows">
                {[...CLASS_ORDER, 'other']
                  .map((c) => [c, items.filter((x) => classKey(x.b.className) === c)] as const)
                  .filter(([, l]) => l.length)
                  .map(([c, l]) => (
                    <div key={c} className="class-row picker-row">
                      <div className="class-cell">
                        <ClassIcon className={c} size={28} />
                      </div>
                      <div className="svt-grid">{l.map(tile)}</div>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="svt-grid">{items.map(tile)}</div>
            )}
          </div>
        )
      })

  const sections: [string, Item[]][] = [
    ['サポート候補', narrow(registered(supports, 'supports'))],
    listed === 'owned'
      ? ['所持サーヴァント', narrow(registered(owned, 'owned'))]
      : ['サーヴァント一覧', narrow((data ?? []).map((b) => ({ key: String(b.id), b, source: 'free' as const })))],
  ]

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="編成を選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head sticky slot-picker-head">
          <div className="slot-picker-title">
            <span className="slot-tabs" role="tablist">
              {([['svt', 'サーヴァントを選ぶ'], ['ce', '概念礼装を選ぶ']] as const).map(([v, l]) => (
                <button key={v} role="tab" aria-selected={tab === v} className={tab === v ? 'on' : ''} onClick={() => setTab(v)}>
                  {l}
                </button>
              ))}
            </span>
            <button onClick={onClose}>完了</button>
          </div>
          {onMode && (
            <span className="slot-mode" role="radiogroup" aria-label="選び方">
              {([['one', '個別編成'], ['all', '一括編成']] as const).map(([v, l]) => (
                <label key={v}>
                  <input type="radio" name="slot-mode" checked={mode === v} onChange={() => onMode(v)} />
                  {l}
                </label>
              ))}
            </span>
          )}
          <div className="party-slots" style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 72px))` } : undefined}>
            {slots.map((m, i) => {
              const b = m && byId.get(m.svtId)
              /** サポの文字は、顔の左上に重ねる（ドラッグで移せる） */
              const supTag = isSupport(i) && (
                <b
                  className="tag sup-tag"
                  title="ドラッグで別の枠へ移せます"
                  onPointerDown={(ev) => {
                    tagHeld.current = true
                    start(ev, -1, i)
                  }}
                >
                  サポ
                </b>
              )
              return (
                <div key={i} data-party-slot={i} className={`party-slot ${!columns && i === 3 ? 'back-start' : ''} ${active === i ? 'active' : ''} ${drag?.over === i ? 'over' : ''}`}>
                  <small>{labels[i]}</small>
                  {m ? (
                    <span className="slot-pick">
                      <button
                        className="svt-tile on picker-tile party-member"
                        title={b?.name}
                        onPointerDown={(ev) => {
                          tagHeld.current = false
                          start(ev, m.svtId, i, b?.face)
                        }}
                        onClick={() => {
                          if (moved()) return
                          setActive(i)
                          setTab('svt')
                        }}
                      >
                        <Face src={b?.face} size={52} />
                      </button>
                      {supTag}
                      <button
                        className="slot-remove"
                        aria-label={`${labels[i]}を外す`}
                        onClick={() => {
                          onRemove(i)
                          setActive(i)
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ) : (
                    <span className="slot-pick">
                    <button
                      className="slot-empty"
                      aria-label={`${labels[i]}を選ぶ`}
                      onClick={() => {
                        setActive(i)
                        setTab('svt')
                      }}
                    >
                      ＋
                    </button>
                      {supTag}
                    </span>
                  )}
                  <span className={`slot-ce ${tab === 'ce' && ceSlot === i ? 'current' : ''}`}>
                    <button disabled={!m} aria-label={`${labels[i]}の概念礼装を選ぶ`} title={ce.slots[i]?.name} onClick={() => openCe(i)}>
                      {ce.slots[i]?.face ? <img src={ce.slots[i].face} alt={ce.slots[i].name} /> : <small>{ce.slots[i] ? '礼装' : '礼装なし'}</small>}
                    </button>
                    {ce.slots[i] && (
                      <button className="slot-remove" aria-label={`${labels[i]}の概念礼装を外す`} onClick={() => ce.onRemove(i)}>
                        ×
                      </button>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        {tab === 'ce' ? (
          slots[ceSlot] ? (
            ce.body(ceSlot, cePicked, { single: !multi, above: selectMode })
          ) : (
            <div className="svt-grid-wrap">
              <p className="muted">先にサーヴァントを選んでください。</p>
            </div>
          )
        ) : (
        <div className="svt-grid-wrap">
          {onDefaults && (
            <div className="row wrap add-defaults">
              <span className="muted">一覧から選んだときの宝具レベル</span>
              {(
                [
                  ['np5', '★5'],
                  ['np4', '★4'],
                  ['npJunrei', '巡霊の祝祭'],
                  ['npLow', '★3以下の恒常・フレポ'],
                ] as const
              ).map(([k, l]) => (
                <label key={k}>
                  {l}
                  <select value={defaults[k]} onChange={(ev) => onDefaults({ ...defaults, [k]: Number(ev.target.value) })}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {selectMode}
          <div className="row wrap">
            <FilterChips single={!multi} options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
          </div>
          <div className="picker-classes">
            <FilterChips single={!multi} options={CLASS_ORDER.map((c) => [c, <ClassIcon className={c} />])} value={classes} onChange={setClasses} />
          </div>
          <NpFilters single={!multi} value={np} onChange={setNp} />
          <div className="row wrap">
            <input placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <span className="calc-seg qc-rate slot-list-seg">
            {([['all', 'サーヴァント一覧'], ['owned', '所持サーヴァント']] as const).map(([v, l]) => (
              <button key={v} className={listed === v ? 'on' : ''} onClick={() => setListed(v)}>
                {l}
              </button>
            ))}
          </span>
          {loading && <p className="muted">読み込み中…</p>}
          {error && <p className="error">読み込み失敗: {error}</p>}
          {sections.map(
            ([title, list]) =>
              list.length > 0 && (
                <div key={title}>
                  <h2 className="split-head">{title}</h2>
                  {rarityGroups(list)}
                </div>
              ),
          )}
          {!loading && !sections.some(([, l]) => l.length) && <p className="muted">該当するサーヴァントがいません。</p>}
        </div>
        )}
      </div>
      {drag &&
        createPortal(
          <div className="qc-ghost" style={{ left: drag.x, top: drag.y }}>
            {drag.image ? <img src={drag.image} alt="" /> : drag.svtId < 0 ? 'サポ' : '騎'}
          </div>,
          document.body,
        )}
    </div>
  )
}
