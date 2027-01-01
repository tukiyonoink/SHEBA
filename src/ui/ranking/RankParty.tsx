// ランキングの味方の編成（共通か色ごと）：5 枠とマスター礼装、ランキングする騎の礼装（凸・レベル）。枠の下で使うスキルを選ぶ。
import { useState } from 'react'
import type { QcMember } from '../../calc/questCalc'
import type { BasicServant } from '../../data/atlasTypes'
import { formOf } from '../../data/skillForms'
import type { EquipSummary, MysticCodeSummary } from '../../data/slim'
import { defaultCeState } from '../../engine/parse/ce'
import type { SkillSpec } from '../../engine/types'
import { VIRTUAL_ATK } from '../../search/virtualCe'
import { defaultNpLevel } from '../../state/seed'
import { newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import { CePickerBody, CePickerModal } from '../ces/CePickerModal'
import { CeInputs } from '../questCalc/CeControls'
import { McPickerModal } from '../questCalc/McPickerModal'
import { MemberEditor } from '../questCalc/MemberEditor'
import { bySlot, type SavedCe, type SavedMember } from '../questCalc/saved'
import { VIRTUAL_LABEL } from '../questCalc/virtualCe'
import { SlotPicker, type PickSource } from '../servants/SlotPicker'
import { Face } from '../shared/common'
import { HELPER_LABEL, type RankParty as Party } from './saved'
import { SkillToggles } from './SkillToggles'

type PartyData = { basics: Map<number, BasicServant>; mcs: MysticCodeSummary[]; equips: Map<number, EquipSummary> }

export function RankParty({
  state,
  update,
  saved,
  setSaved,
  data,
  helpers,
  mcSkills,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  saved: Party
  setSaved: (fn: (s: Party) => Party) => void
  data?: PartyData
  /** 計算用の形にした味方（読み込み中は null） */
  helpers: QcMember[] | null
  mcSkills: SkillSpec[]
}) {
  const [picking, setPicking] = useState<{ slot: number; tab: 'svt' | 'ce' } | null>(null)
  const [pickMode, setPickMode] = useState<'one' | 'all'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [mcPicking, setMcPicking] = useState(false)
  const [cePicking, setCePicking] = useState(false)

  const at = (slot: number) => saved.members.find((m) => m.slot === slot)
  const equip = (ce: SavedCe | null) => (ce ? data?.equips.get(ce.equipId) : undefined)
  const ceName = (ce: SavedCe | null) => equip(ce)?.name ?? (ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[ce.virtual.kind]}）` : '概念礼装')
  const patchMember = (uid: string, fn: (m: SavedMember) => SavedMember) => setSaved((s) => ({ ...s, members: s.members.map((m) => (m.entry.uid === uid ? fn(m) : m)) }))
  const remove = (uid: string) => {
    setSaved((s) => {
      const slot = s.members.find((m) => m.entry.uid === uid)?.slot
      const sel = { ...s.sel }
      delete sel[uid]
      return { ...s, sel, supports: s.supports.filter((x) => x !== slot), members: s.members.filter((m) => m.entry.uid !== uid) }
    })
    setOpen(null)
  }
  // 入れた騎のスキルは、すべて使う状態で登録する
  const pick = (slot: number, b: BasicServant, source: PickSource, registered?: ServantEntry) => {
    const uid = `r-${b.id}-${Math.random().toString(36).slice(2, 8)}`
    const entry = registered ? { ...registered, uid } : { ...newServantEntry(b.id, false, defaultNpLevel(b, state.addDefaults), b.rarity), uid }
    const supportCe = source === 'supports' && registered?.ceId ? { equipId: registered.ceId, mlb: true } : null
    setSaved((s) => {
      const prev = s.members.find((m) => m.slot === slot)
      const sel = { ...s.sel, [uid]: {} }
      if (prev) delete sel[prev.entry.uid]
      const rest = s.supports.filter((x) => x !== slot)
      return { ...s, sel, supports: source === 'supports' ? [...rest, slot] : rest, members: bySlot([...s.members.filter((m) => m.slot !== slot), { slot, entry, ce: supportCe ?? prev?.ce ?? null }]) }
    })
  }
  const cePickProps = (setCe: (ce: SavedCe | null) => void, current: SavedCe | null) => ({
    current: current?.equipId,
    favorites: state.favorites?.ces ?? [],
    owned: state.ces,
    ownedSvts: new Set(state.owned.map((e) => e.svtId)),
    onPick: (equipId: number) => {
      const e = data?.equips.get(equipId)
      const d = e && defaultCeState(e, state.addDefaults)
      setCe(d ? { equipId, mlb: d.limit === 4, limit: d.limit, level: d.level } : { equipId, mlb: true })
    },
    defaults: state.addDefaults,
    onDefaults: (d: AppState['addDefaults']) => update((s) => ({ ...s, addDefaults: d })),
    onPickOwned: (c: { equipId: number; mlb: boolean; limit?: number; level?: number }) => setCe({ equipId: c.equipId, mlb: c.mlb, limit: c.limit, level: c.level }),
    onNone: () => setCe(null),
    onPickVirtual: (kind: 'np' | 'atk' | 'both' | 'free') => setCe({ equipId: 0, mlb: true, virtual: { kind, atk: kind === 'np' ? 0 : VIRTUAL_ATK, np: kind === 'atk' ? 0 : 100 } }),
  })

  const current = saved.members.find((m) => m.entry.uid === open)
  const ceButton = (ce: SavedCe | null, label: string, onClick: () => void) => {
    const e = equip(ce)
    return (
      <button type="button" className="qc-ce" aria-label={label} title={ce ? ceName(ce) : label} onClick={onClick}>
        {e?.face ? <img className="ce-img" src={e.face} alt={e.name} /> : <span className="ce-img ce-none">{ce?.virtual ? '仮想' : ce ? '礼装' : '礼装なし'}</span>}
      </button>
    )
  }

  return (
    <div className="rank-party">
      <div className="rank-slots">
        {HELPER_LABEL.map((label, i) => {
          const m = at(i)
          const built = helpers?.find((h) => h.uid === m?.entry.uid)
          const b = m && data?.basics.get(m.entry.svtId)
          return (
            <div key={label} className="rank-slot">
              <small className="muted">{label}</small>
              {m ? (
                <>
                  <span className="rank-face">
                    <button type="button" className="qc-face" title={b?.name} onClick={() => setPicking({ slot: i, tab: 'svt' })}>
                      <Face src={formOf(m.entry.svtId, m.entry.skillIds)?.face ?? b?.face} size={48} />
                    </button>
                    <button type="button" className="qc-remove" aria-label={`${label}を外す`} onClick={() => remove(m.entry.uid)}>
                      ×
                    </button>
                  </span>
                  {ceButton(m.ce, `${label}の概念礼装を選ぶ`, () => setPicking({ slot: i, tab: 'ce' }))}
                  <button type="button" className={`mini ${open === m.entry.uid ? 'active' : ''}`} onClick={() => setOpen((o) => (o === m.entry.uid ? null : m.entry.uid))}>
                    詳細
                  </button>
                  {built && <SkillToggles skills={built.spec.skills} sel={saved.sel[m.entry.uid] ?? {}} onChange={(sel) => setSaved((s) => ({ ...s, sel: { ...s.sel, [m.entry.uid]: sel } }))} />}
                </>
              ) : (
                <button type="button" className="qc-empty" aria-label={`${label}にサーヴァントを追加`} onClick={() => setPicking({ slot: i, tab: 'svt' })}>
                  ＋
                </button>
              )}
            </div>
          )
        })}
        <div className="rank-slot">
          <small className="muted">マスター</small>
          <button type="button" className="qc-mc" title="マスター礼装を選ぶ" onClick={() => setMcPicking(true)}>
            {(() => {
              const mc = data?.mcs.find((x) => x.id === saved.mc?.mcId)
              return mc?.icon ? <img className="mc-icon" src={mc.icon} alt={mc.name} width={36} height={36} /> : <small>{mc?.name ?? 'なし'}</small>
            })()}
          </button>
          {saved.mc && <SkillToggles skills={mcSkills} sel={saved.mcSel} onChange={(mcSel) => setSaved((s) => ({ ...s, mcSel }))} />}
        </div>
      </div>
      <div className="rank-ce">
        <small className="muted">対象の礼装</small>
        {ceButton(saved.ce, 'ランキングする騎の概念礼装を選ぶ', () => setCePicking(true))}
        <span className="rank-ce-name">{saved.ce ? ceName(saved.ce) : 'なし'}</span>
        <CeInputs ce={saved.ce} equip={equip(saved.ce)} onChange={(ce) => setSaved((s) => ({ ...s, ce }))} />
      </div>
      {current && (
        <MemberEditor
          member={current}
          support={saved.supports.includes(current.slot)}
          others={saved.members.filter((x) => x.entry.uid !== current.entry.uid && !saved.supports.includes(x.slot))}
          state={state}
          update={update}
          basics={data?.basics}
          equip={equip(current.ce)}
          wide={false}
          onSupport={(on) => setSaved((s) => ({ ...s, supports: on ? [...s.supports, current.slot] : s.supports.filter((x) => x !== current.slot) }))}
          onPatch={(fn) => patchMember(current.entry.uid, fn)}
          onClose={() => setOpen(null)}
          onReselect={() => setPicking({ slot: current.slot, tab: 'svt' })}
          onCeTap={() => setPicking({ slot: current.slot, tab: 'ce' })}
          onCeRemove={() => patchMember(current.entry.uid, (x) => ({ ...x, ce: null }))}
          onRemove={() => remove(current.entry.uid)}
        />
      )}
      {picking && (
        <SlotPicker
          duplicates
          initial={picking.slot}
          initialTab={picking.tab}
          mode={pickMode}
          onMode={setPickMode}
          slots={HELPER_LABEL.map((_, i) => {
            const m = at(i)
            return m ? { svtId: m.entry.svtId } : null
          })}
          supportSlots={saved.supports}
          onMoveSupport={(from, to) => setSaved((s) => ({ ...s, supports: [...s.supports.filter((x) => x !== from && x !== to), to] }))}
          labels={HELPER_LABEL}
          onRemove={(slot) => {
            const m = at(slot)
            if (m) remove(m.entry.uid)
          }}
          onSwap={(from, to) => {
            const swap = (x: number) => (x === from ? to : x === to ? from : x)
            setSaved((s) => ({ ...s, supports: s.supports.map(swap), members: bySlot(s.members.map((m) => ({ ...m, slot: swap(m.slot) }))) }))
          }}
          ce={{
            slots: HELPER_LABEL.map((_, i) => {
              const c = at(i)?.ce
              return c ? { face: equip(c)?.face, name: ceName(c) } : null
            }),
            onRemove: (slot) => {
              const m = at(slot)
              if (m) patchMember(m.entry.uid, (x) => ({ ...x, ce: null }))
            },
            body: (slot, picked, filter) => {
              const m = at(slot)
              if (!m) return null
              return (
                <CePickerBody
                  {...filter}
                  {...cePickProps((ce) => {
                    patchMember(m.entry.uid, (x) => ({ ...x, ce }))
                    picked()
                  }, m.ce)}
                />
              )
            },
          }}
          owned={state.owned}
          supports={state.supports}
          onPick={pick}
          onClose={() => setPicking(null)}
          defaults={state.addDefaults}
          onDefaults={(d) => update((s) => ({ ...s, addDefaults: d }))}
        />
      )}
      {cePicking && (
        <CePickerModal
          {...cePickProps((ce) => {
            setSaved((s) => ({ ...s, ce }))
            setCePicking(false)
          }, saved.ce)}
          onClose={() => setCePicking(false)}
        />
      )}
      {mcPicking && (
        <McPickerModal
          mcs={data?.mcs ?? []}
          selected={saved.mc}
          defaultLevel={(id) => state.mcs.find((x) => x.mcId === id)?.level ?? 10}
          onSelect={(mc) => setSaved((s) => ({ ...s, mc, mcSel: mc?.mcId === s.mc?.mcId ? s.mcSel : {} }))}
          onClose={() => setMcPicking(false)}
        />
      )}
    </div>
  )
}
