// クエスト計算の編成欄：6 枠の表と、選択中の騎の詳細（育成・礼装）。
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import starOn from '../../assets/star-on.png'
import type { BasicServant } from '../../data/atlasTypes'
import { formOf } from '../../data/skillForms'
import type { EquipSummary, MysticCodeSummary } from '../../data/slim'
import { defaultCeState } from '../../engine/parse/ce'
import { VIRTUAL_ATK } from '../../search/virtualCe'
import { defaultNpLevel } from '../../state/seed'
import { newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import { CePickerBody } from '../ces/CePickerModal'
import { SlotPicker, type PickSource } from '../servants/SlotPicker'
import { Face } from '../shared/common'
import { useSlotDrag, type DragKind } from './dnd'
import { McPickerModal } from './McPickerModal'
import { diffOfMember } from './MemberDiffNotice'
import { MemberEditor } from './MemberEditor'
import { bySlot, dropUnit, MAX_MEMBERS, SLOT_LABEL, supportsOf, swappedSupports, movedSupport, toggledSupport, type Saved, type SavedCe, type SavedMember } from './saved'
import { VIRTUAL_LABEL } from './virtualCe'

type PartyData = {
  basics: Map<number, BasicServant>
  mcs: MysticCodeSummary[]
  equips: Map<number, EquipSummary>
}

export function Party({
  state,
  update,
  saved,
  setSaved,
  data,
  side,
  beside,
  cost,
  alwaysBulk,
}: {
  /** 一括編成だけにする（切り替えを出さない） */
  alwaysBulk: boolean
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  data?: PartyData
  /** PC の右の列。ここに選択中の詳細を出す（null = 編成欄の下に出す） */
  side: HTMLElement | null
  /** 編成の表の右に置くもの */
  beside: ReactNode
  /** 編成コスト（読み込み中は null） */
  cost: number | null
}) {
  const [open, setOpen] = useState<string | null>(null)
  /** 編成を選ぶポップアップ（開いたときに選んでいる枠とタブ） */
  const [picking, setPicking] = useState<{ slot: number; tab: 'svt' | 'ce'; bulk: boolean } | null>(null)
  /** 選び方：one = 1 騎選んだら閉じる、all = 続けて次の枠を選ぶ */
  const [pickMode, setPickMode] = useState<'one' | 'all'>('one')
  /** 前衛に空きがあるうちは、いつも一括編成（開いたときに決め、閉じるまで変えない） */
  const bulkOnly = alwaysBulk || [0, 1, 2].some((i) => !saved.members.some((m) => m.slot === i))
  const pickOne = (slot: number, tab: 'svt' | 'ce' = 'svt') => {
    setPickMode('one')
    setPicking({ slot, tab, bulk: bulkOnly })
  }
  const pickAll = () => {
    setPickMode('all')
    setPicking({ slot: [...SLOT_LABEL.keys()].find((i) => !saved.members.some((m) => m.slot === i)) ?? 0, tab: 'svt', bulk: bulkOnly })
  }
  const [mcPicking, setMcPicking] = useState(false)
  const supports = supportsOf(saved)
  const isSupport = (m: SavedMember) => supports.includes(m.slot)
  const moveSupport = (from: number, to: number) => setSaved((s) => ({ ...s, supports: movedSupport(supportsOf(s), from, to) }))
  const patchMember = (uid: string, fn: (m: SavedMember) => SavedMember) => setSaved((s) => ({ ...s, members: s.members.map((m) => (m.entry.uid === uid ? fn(m) : m)) }))

  const pick = (slot: number, b: BasicServant, source: PickSource, registered?: ServantEntry) => {
    const uid = `q-${b.id}-${Math.random().toString(36).slice(2, 8)}`
    // 登録している内容は写して使う（ここでの変更は登録に影響しない）
    const entry = registered ? { ...registered, uid } : { ...newServantEntry(b.id, false, defaultNpLevel(b, state.addDefaults), b.rarity), uid }
    const supportCe = source === 'supports' && registered?.ceId ? { equipId: registered.ceId, mlb: true } : null
    const old = saved.members.find((m) => m.slot === slot)
    setSaved((s) => {
      const prev = s.members.find((m) => m.slot === slot)
      const member = { slot, entry, ce: supportCe ?? prev?.ce ?? null }
      return {
        ...s,
        turns: prev ? dropUnit(s.turns, prev.entry.uid) : s.turns,
        members: bySlot([...s.members.filter((m) => m.slot !== slot), member]),
      }
    })
    // 詳細を開いている騎を選び直したら、そのまま新しい騎の詳細にする
    if (old && open === old.entry.uid) setOpen(uid)
  }
  /** 選ぶポップアップの中で、枠どうしを入れ替える */
  const swapSlots = (from: number, to: number) =>
    setSaved((s) => ({ ...s, supports: swappedSupports(supportsOf(s), from, to), members: bySlot(s.members.map((m) => (m.slot === from ? { ...m, slot: to } : m.slot === to ? { ...m, slot: from } : m))) }))
  const removeMember = (uid: string) => {
    setSaved((s) => {
      // サポートの指定が 1 つも無いときは、空いた枠をサポートの枠にする
      const slot = s.members.find((x) => x.entry.uid === uid)?.slot
      return { ...s, supports: !supportsOf(s).length && slot !== undefined ? [slot] : s.supports, turns: dropUnit(s.turns, uid), members: s.members.filter((x) => x.entry.uid !== uid) }
    })
    setOpen(null)
  }
  const removeCe = (uid: string) => {
    patchMember(uid, (x) => ({ ...x, ce: null }))
  }
  /** ドラッグで入れ替える（from / to は枠の番号）：顔は騎ごと（礼装も一緒に動く）、礼装は礼装だけ */
  const drop = (kind: DragKind, from: number, to: number, copy: boolean) => {
    if (kind === 'sup') return moveSupport(from, to)
    return setSaved((s) => {
      const a = s.members.find((m) => m.slot === from)
      const b = s.members.find((m) => m.slot === to)
      if (from === to || !a) return s
      const members = s.members.map((m) => {
        // Ctrl / Alt / Shift を押したまま礼装をドロップすると、複製（元の礼装は残る）
        if (kind === 'ce' && copy) return b && m === b ? { ...m, ce: a!.ce && { ...a!.ce, virtual: a!.ce.virtual && { ...a!.ce.virtual } } } : m
        if (kind === 'ce') return b && m === a ? { ...m, ce: b.ce } : b && m === b ? { ...m, ce: a!.ce } : m
        return m === a ? { ...m, slot: to } : m === b ? { ...m, slot: from } : m
      })
      return { ...s, supports: kind === 'svt' ? swappedSupports(supportsOf(s), from, to) : s.supports, members: bySlot(members) }
    })
  }
  const { drag, handlers, moved } = useSlotDrag(drop)
  const current = saved.members.find((m) => m.entry.uid === open)
  const basic = (id: number) => data?.basics.get(id)
  const diffOf = (m: SavedMember) => diffOfMember(state, m, isSupport(m))
  const patchOf = (m: SavedMember) => (fn: (m: SavedMember) => SavedMember) => patchMember(m.entry.uid, fn)
  const equip = (ce: SavedCe | null) => (ce ? data?.equips.get(ce.equipId) : undefined)
  const mc = data?.mcs.find((m) => m.id === saved.mc?.mcId)
  const maxCost = state.settings.maxCost > 0 ? state.settings.maxCost : Infinity
  const editor = (m: SavedMember) => (
    <MemberEditor
      member={m}
      support={isSupport(m)}
      others={saved.members.filter((x) => x.entry.uid !== m.entry.uid && !isSupport(x))}
      state={state}
      update={update}
      basics={data?.basics}
      equip={equip(m.ce)}
      wide={!!side}
      onSupport={(on) => setSaved((s) => ({ ...s, supports: toggledSupport(supportsOf(s), m.slot, on) }))}
      onPatch={patchOf(m)}
      onClose={() => setOpen(null)}
      onReselect={() => pickOne(m.slot)}
      onCeTap={() => pickOne(m.slot, 'ce')}
      onCeRemove={() => removeCe(m.entry.uid)}
      onRemove={() => removeMember(m.entry.uid)}
    />
  )

  const mcCell = (
    <td key="mc" className="mc-cell">
      <button className="qc-mc" data-tip={mc?.name ?? 'マスター礼装を選ぶ'} onClick={() => setMcPicking(true)}>
        {mc?.icon ? <img className="mc-icon" src={mc.icon} alt={mc.name} width={36} height={36} /> : <small>{mc ? mc.name : 'なし'}</small>}
      </button>
      {saved.mc && (
        <select className="mc-level" aria-label="マスター礼装のレベル" value={saved.mc.level} onChange={(ev) => setSaved((s) => ({ ...s, mc: s.mc && { ...s.mc, level: Number(ev.target.value) } }))}>
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i} value={i + 1}>
              Lv{i + 1}
            </option>
          ))}
        </select>
      )}
    </td>
  )

  return (
    <>
      <div className="qc-party-row">
      {!bulkOnly && (
        <button className="qc-bulk" onClick={pickAll}>
          一括
          <br />
          編成
        </button>
      )}
      <div className="qc-party-box">
      <div className="result-scroll">
        <table className="result-table qc-party">
          <thead>
            <tr>
              {[...SLOT_LABEL, 'マスター'].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {Array.from({ length: MAX_MEMBERS }, (_, i) => {
                const m = saved.members.find((x) => x.slot === i)
                const e = equip(m?.ce ?? null)
                const cell = (
                  <td key={i} data-slot={i} className={`slot-cell ${drag && drag.over === i && drag.from !== i ? 'qc-over' : ''} ${drag?.from === i ? `qc-src-${drag.kind}` : ''}`}>
                    {m ? (
                      <div className={`slot-face ${open === m.entry.uid ? 'on' : ''}`}>
                        <button
                          className="qc-face"
                          data-tip={basic(m.entry.svtId)?.name}
                          {...handlers('svt', i, formOf(m.entry.svtId, m.entry.skillIds)?.face ?? basic(m.entry.svtId)?.face)}
                          onClick={() => !moved() && pickOne(m.slot)}
                        >
                          <Face src={formOf(m.entry.svtId, m.entry.skillIds)?.face ?? basic(m.entry.svtId)?.face} size={52} />
                        </button>
                        {isSupport(m) && (
                          <span className="tag sup-tag" title="ドラッグで別の枠へ移せます" {...handlers('sup', i)}>
                            サポ
                          </span>
                        )}
                        {diffOf(m) && <span className="diff-mark" title="所持サーヴァントの登録と一部違います">⚠</span>}
                        <button className="qc-remove" aria-label={`${SLOT_LABEL[i]}を外す`} onClick={() => removeMember(m.entry.uid)}>
                          ×
                        </button>
                        <div className="ce-wrap">
                          <button className="qc-ce" data-tip={e?.name ?? (m.ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[m.ce.virtual.kind]}）` : '概念礼装を選ぶ')} {...handlers('ce', i, e?.face)} onClick={() => !moved() && pickOne(m.slot, 'ce')}>
                            {e?.face ? <img className="ce-img" src={e.face} alt={e.name} draggable={false} /> : <span className="ce-img ce-none">{m.ce?.virtual ? '仮想' : m.ce ? '礼装' : '礼装なし'}</span>}
                          </button>
                          {m.ce?.mlb && <img className="ce-star" src={starOn} alt="限凸" />}
                          {m.ce && (
                            <button
                              className="qc-remove qc-remove-ce"
                              aria-label={`${SLOT_LABEL[i]}の概念礼装を外す`}
                              onClick={() => removeCe(m.entry.uid)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        {!side && (
                          <button className={`mini qc-detail ${open === m.entry.uid ? 'active' : ''}`} onClick={() => setOpen((o) => (o === m.entry.uid ? null : m.entry.uid))}>
                            詳細
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        className={`qc-empty ${supports.includes(i) ? 'qc-empty-support' : ''}`}
                        aria-label={`${SLOT_LABEL[i]}に${supports.includes(i) ? 'サポート' : 'サーヴァント'}を追加`}
                        {...(supports.includes(i) ? handlers('sup', i) : {})}
                        onClick={() => !moved() && pickOne(i)}
                      >
                        ＋{supports.includes(i) && <small>サポ</small>}
                      </button>
                    )}
                  </td>
                )
                return cell
              })}
              {mcCell}
            </tr>
          </tbody>
        </table>
      </div>
      {cost !== null && (
        <small className={`qc-cost ${cost > maxCost ? 'over' : ''}`} title="サポートとその概念礼装は数えません。上限は「設定」で変えられます">
          コスト {cost}
          {maxCost !== Infinity && ` / ${maxCost}`}
        </small>
      )}
      </div>
      {beside}
      </div>
      {drag &&
        createPortal(
          <div className={`qc-ghost ${drag.kind}`} style={{ left: drag.x, top: drag.y }}>
            {drag.image ? <img src={drag.image} alt="" /> : drag.kind === 'ce' ? '礼装' : drag.kind === 'sup' ? 'サポ' : '騎'}
          </div>,
          document.body,
        )}

      {!side && current && editor(current)}
      {side &&
        createPortal(
          SLOT_LABEL.map((label, i) => {
            const m = saved.members.find((x) => x.slot === i)
            return (
              <div key={m?.entry.uid ?? label} id={m && `qc-panel-${m.entry.uid}`} className={`qc-panel ${m && open === m.entry.uid ? 'on' : ''}`}>
                <h5>
                  {label}
                  {supports.includes(i) && '（サポート）'}
                </h5>
                {m ? (
                  editor(m)
                ) : (
                  <button className="qc-add" onClick={() => pickOne(i)}>
                    ＋ {supports.includes(i) ? 'サポート' : 'サーヴァント'}を追加
                  </button>
                )}
              </div>
            )
          }),
          side,
        )}

      {picking !== null && (
        <SlotPicker
          initial={picking.slot}
          initialTab={picking.tab}
          mode={picking.bulk ? 'all' : pickMode}
          onMode={picking.bulk ? undefined : setPickMode}
          ce={{
            slots: SLOT_LABEL.map((_, i) => {
              const c = saved.members.find((x) => x.slot === i)?.ce
              if (!c) return null
              const e = equip(c)
              return { face: e?.face, name: e?.name ?? (c.virtual ? `仮想礼装（${VIRTUAL_LABEL[c.virtual.kind]}）` : '概念礼装') }
            }),
            onRemove: (slot) => {
              const m = saved.members.find((x) => x.slot === slot)
              if (m) removeCe(m.entry.uid)
            },
            body: (slot, picked, filter) => {
              const m = saved.members.find((x) => x.slot === slot)
              if (!m) return null
              const setCe = (ce: SavedCe | null) => {
                patchMember(m.entry.uid, (x) => ({ ...x, ce }))
                picked()
              }
              return (
                <CePickerBody
                  {...filter}
                  current={m.ce?.equipId}
                  favorites={state.favorites?.ces ?? []}
                  owned={state.ces}
                  ownedSvts={new Set(state.owned.map((e) => e.svtId))}
                  onPick={(equipId) => {
                    const e = data?.equips.get(equipId)
                    const d = e && defaultCeState(e, state.addDefaults)
                    setCe(d ? { equipId, mlb: d.limit === 4, limit: d.limit, level: d.level } : { equipId, mlb: true })
                  }}
                  defaults={state.addDefaults}
                  onDefaults={(d) => update((s) => ({ ...s, addDefaults: d }))}
                  onPickOwned={(c) => setCe({ equipId: c.equipId, mlb: c.mlb, limit: c.limit, level: c.level })}
                  onNone={() => setCe(null)}
                  onPickVirtual={(kind) => setCe({ equipId: 0, mlb: true, virtual: { kind, atk: kind === 'np' ? 0 : VIRTUAL_ATK, np: kind === 'atk' ? 0 : 100 } })}
                />
              )
            },
          }}
          slots={SLOT_LABEL.map((_, i) => {
            const m = saved.members.find((x) => x.slot === i)
            return m ? { svtId: m.entry.svtId } : null
          })}
          supportSlots={supports}
          onMoveSupport={moveSupport}
          labels={SLOT_LABEL}
          onRemove={(slot) => {
            const m = saved.members.find((x) => x.slot === slot)
            if (m) removeMember(m.entry.uid)
          }}
          onSwap={swapSlots}
          owned={state.owned}
          supports={state.supports}
          onPick={pick}
          onClose={() => setPicking(null)}
          defaults={state.addDefaults}
          onDefaults={(d) => update((s) => ({ ...s, addDefaults: d }))}
        />
      )}
      {mcPicking && (
        <McPickerModal
          mcs={data?.mcs ?? []}
          selected={saved.mc}
          defaultLevel={(id) => state.mcs.find((x) => x.mcId === id)?.level ?? 10}
          onSelect={(mc) => setSaved((s) => ({ ...s, mc }))}
          onClose={() => setMcPicking(false)}
        />
      )}
    </>
  )
}

