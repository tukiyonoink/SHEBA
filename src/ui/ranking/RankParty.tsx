// ランキングの味方の編成（共通の 1 行か、宝具の色ごとの 3 行）：味方 5 枠・マスター礼装・ランキングする騎の礼装。
// 味方の顔の右クリック（指は長押し）で詳細を開く。選ぶポップアップは全部の行の枠をまとめて扱う。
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
import { useManualMenu } from '../questCalc/useManualMenu'
import { VIRTUAL_LABEL } from '../questCalc/virtualCe'
import { SlotPicker, type PickSource } from '../servants/SlotPicker'
import { Face } from '../shared/common'
import { HELPER_LABEL, PARTY_COLORS, type PartyKey, type RankParty as Party, type RankTab } from './saved'
import { SkillToggles } from './SkillToggles'

type PartyData = { basics: Map<number, BasicServant>; mcs: MysticCodeSummary[]; equips: Map<number, EquipSummary> }
type Parties = RankTab['parties']
/** 1 行の枠の数 */
const SIZE = HELPER_LABEL.length

export function RankParty({
  state,
  update,
  keys,
  parties,
  setParties,
  data,
  built,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  /** 出す編成（共通か 3 色。分けるときは宝具とクリ殴りの両方） */
  keys: PartyKey[]
  parties: Parties
  setParties: (fn: (p: Parties) => Parties) => void
  data?: PartyData
  /** 計算用の形にした味方とマスター礼装（読み込み中は null） */
  built: Partial<Record<PartyKey, { helpers: QcMember[]; mc: { skills: SkillSpec[] } | null }>> | null
}) {
  const [picking, setPicking] = useState<{ slot: number; tab: 'svt' | 'ce' } | null>(null)
  const [pickMode, setPickMode] = useState<'one' | 'all'>('all')
  const [mcPicking, setMcPicking] = useState<PartyKey | null>(null)
  const [cePicking, setCePicking] = useState<PartyKey | null>(null)
  const { manualMenu: detail, setManualMenu: setDetail, manualHandlers, press } = useManualMenu()

  // 枠は、行をまたいで通しの番号で扱う
  const keyOf = (g: number) => keys[Math.floor(g / SIZE)]
  const globals = keys.flatMap((_, row) => HELPER_LABEL.map((_, i) => row * SIZE + i))
  const colorOf = (key: PartyKey) => key.replace('hit:', '')
  const colorName = (key: PartyKey) => PARTY_COLORS.find(([c]) => c === colorOf(key))?.[1] ?? ''
  const groupName = (key: PartyKey) => (key.startsWith('hit:') ? 'クリ殴り' : keys.some((k) => k.startsWith('hit:')) ? '宝具' : '')
  const labels = globals.map((g) => `${groupName(keyOf(g)).slice(0, 1)}${colorName(keyOf(g)).slice(0, 1)}${HELPER_LABEL[g % SIZE]}`)
  const partyOf = (key: PartyKey) => parties[key]!
  const at = (g: number) => partyOf(keyOf(g)).members.find((m) => m.slot === g % SIZE)
  const equip = (ce: SavedCe | null) => (ce ? data?.equips.get(ce.equipId) : undefined)
  const ceName = (ce: SavedCe | null) => equip(ce)?.name ?? (ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[ce.virtual.kind]}）` : '概念礼装')
  const setParty = (key: PartyKey, fn: (p: Party) => Party) => setParties((all) => ({ ...all, [key]: fn(all[key]!) }))
  const patchMember = (key: PartyKey, uid: string, fn: (m: SavedMember) => SavedMember) => setParty(key, (p) => ({ ...p, members: p.members.map((m) => (m.entry.uid === uid ? fn(m) : m)) }))
  const remove = (g: number) => {
    const uid = at(g)?.entry.uid
    if (!uid) return
    setParty(keyOf(g), (p) => {
      const sel = { ...p.sel }
      delete sel[uid]
      return { ...p, sel, supports: p.supports.filter((x) => x !== g % SIZE), members: p.members.filter((m) => m.entry.uid !== uid) }
    })
    setDetail(null)
  }
  // 入れた騎のスキルは、すべて使う状態で登録する
  const pick = (g: number, b: BasicServant, source: PickSource, registered?: ServantEntry) => {
    const slot = g % SIZE
    const uid = `r-${b.id}-${Math.random().toString(36).slice(2, 8)}`
    const entry = registered ? { ...registered, uid } : { ...newServantEntry(b.id, false, defaultNpLevel(b, state.addDefaults), b.rarity), uid }
    const supportCe = source === 'supports' && registered?.ceId ? { equipId: registered.ceId, mlb: true } : null
    setParty(keyOf(g), (p) => {
      const prev = p.members.find((m) => m.slot === slot)
      const sel = { ...p.sel, [uid]: {} }
      if (prev) delete sel[prev.entry.uid]
      const rest = p.supports.filter((x) => x !== slot)
      return { ...p, sel, supports: source === 'supports' ? [...rest, slot] : rest, members: bySlot([...p.members.filter((m) => m.slot !== slot), { slot, entry, ce: supportCe ?? prev?.ce ?? null }]) }
    })
  }
  /** 2 つの枠の中身を入れ替える（行をまたぐときは、使うスキルとサポートの指定も移す） */
  const swap = (from: number, to: number) => {
    const [ka, kb, a, b] = [keyOf(from), keyOf(to), from % SIZE, to % SIZE]
    setParties((all) => {
      const next = { ...all }
      const take = (key: PartyKey, slot: number) => {
        const p = all[key]!
        const m = p.members.find((x) => x.slot === slot)
        return { m, sel: m && p.sel[m.entry.uid], support: p.supports.includes(slot) }
      }
      const put = (key: PartyKey, slot: number, v: ReturnType<typeof take>, out: ReturnType<typeof take>) => {
        const p = next[key]!
        const sel = { ...p.sel }
        if (out.m) delete sel[out.m.entry.uid]
        if (v.m) sel[v.m.entry.uid] = v.sel ?? {}
        next[key] = {
          ...p,
          sel,
          supports: [...p.supports.filter((x) => x !== slot), ...(v.support ? [slot] : [])],
          members: bySlot([...p.members.filter((x) => x.slot !== slot && x.entry.uid !== out.m?.entry.uid), ...(v.m ? [{ ...v.m, slot }] : [])]),
        }
      }
      const va = take(ka, a)
      const vb = take(kb, b)
      if (ka === kb) {
        const swapped = (x: number) => (x === a ? b : x === b ? a : x)
        next[ka] = { ...all[ka]!, supports: all[ka]!.supports.map(swapped), members: bySlot(all[ka]!.members.map((m) => ({ ...m, slot: swapped(m.slot) }))) }
      } else {
        put(ka, a, vb, va)
        put(kb, b, va, vb)
      }
      return next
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

  const detailAt = detail ? globals.find((g) => at(g)?.entry.uid === detail.key) : undefined
  const current = detailAt === undefined ? undefined : at(detailAt)

  return (
    <div className="rank-party">
      {keys.map((key, row) => {
        const party = partyOf(key)
        const mc = data?.mcs.find((x) => x.id === party.mc?.mcId)
        const ce = equip(party.ce)
        return (
          <div key={key} className="rank-line">
            {groupName(key) && (row === 0 || groupName(keys[row - 1]) !== groupName(key)) && <strong className="rank-group">{groupName(key)}の編成</strong>}
            {colorOf(key) !== 'all' && <strong className={`rank-color c-${colorOf(key)[0]}`}>{colorName(key)}</strong>}
            <div className="rank-slots">
              {HELPER_LABEL.map((label, i) => {
                const g = row * SIZE + i
                const m = at(g)
                const unit = built?.[key]?.helpers.find((h) => h.uid === m?.entry.uid)
                const b = m && data?.basics.get(m.entry.svtId)
                const e = equip(m?.ce ?? null)
                return (
                  <div key={label} className="rank-slot">
                    {row === 0 && <small className="muted">{label}</small>}
                    {m ? (
                      <>
                        <span className="rank-face">
                          <button
                            type="button"
                            className="qc-face"
                            title={`${b?.name ?? ''}（右クリックで詳細）`}
                            {...manualHandlers(m.entry.uid)}
                            onClick={() => !press.current.fired && setPicking({ slot: g, tab: 'svt' })}
                          >
                            <Face src={formOf(m.entry.svtId, m.entry.skillIds)?.face ?? b?.face} size={56} />
                          </button>
                          <button type="button" className="rank-face-ce" aria-label={`${labels[g]}の概念礼装を選ぶ`} title={m.ce ? ceName(m.ce) : '概念礼装を選ぶ'} onClick={() => setPicking({ slot: g, tab: 'ce' })}>
                            {e?.face ? <img src={e.face} alt={e.name} /> : <span>{m.ce ? '仮想' : '礼装なし'}</span>}
                          </button>
                          {party.supports.includes(i) && <span className="tag rank-sup">サポ</span>}
                          <button type="button" className="qc-remove" aria-label={`${labels[g]}を外す`} onClick={() => remove(g)}>
                            ×
                          </button>
                        </span>
                        {unit && <SkillToggles skills={unit.spec.skills} sel={party.sel[m.entry.uid] ?? {}} onChange={(sel) => setParty(key, (p) => ({ ...p, sel: { ...p.sel, [m.entry.uid]: sel } }))} />}
                      </>
                    ) : (
                      <button type="button" className="qc-empty" aria-label={`${labels[g]}にサーヴァントを追加`} onClick={() => setPicking({ slot: g, tab: 'svt' })}>
                        ＋
                      </button>
                    )}
                  </div>
                )
              })}
              <div className="rank-slot">
                {row === 0 && <small className="muted">マスター</small>}
                <button type="button" className="qc-mc" title={mc?.name ?? 'マスター礼装を選ぶ'} onClick={() => setMcPicking(key)}>
                  {mc?.icon ? <img className="mc-icon" src={mc.icon} alt={mc.name} width={36} height={36} /> : <small>{mc?.name ?? 'なし'}</small>}
                </button>
                {party.mc && <SkillToggles skills={built?.[key]?.mc?.skills ?? []} sel={party.mcSel} onChange={(mcSel) => setParty(key, (p) => ({ ...p, mcSel }))} />}
              </div>
            </div>
            <div className="rank-ce">
              <small className="muted">対象の礼装</small>
              <button type="button" className="qc-ce" aria-label={`${groupName(key)}${colorName(key)}ランキングする騎の概念礼装を選ぶ`} title={party.ce ? ceName(party.ce) : '概念礼装を選ぶ'} onClick={() => setCePicking(key)}>
                {ce?.face ? <img className="ce-img" src={ce.face} alt={ce.name} /> : <span className="ce-img ce-none">{party.ce?.virtual ? '仮想' : party.ce ? '礼装' : '礼装なし'}</span>}
              </button>
              <span>{party.ce ? ceName(party.ce) : 'なし'}</span>
              <CeInputs ce={party.ce} equip={ce} onChange={(next) => setParty(key, (p) => ({ ...p, ce: next }))} />
            </div>
          </div>
        )
      })}
      {current && detailAt !== undefined && (
        <MemberEditor
          key={current.entry.uid}
          member={current}
          support={partyOf(keyOf(detailAt)).supports.includes(current.slot)}
          others={partyOf(keyOf(detailAt)).members.filter((x) => x.entry.uid !== current.entry.uid && !partyOf(keyOf(detailAt)).supports.includes(x.slot))}
          state={state}
          update={update}
          basics={data?.basics}
          equip={equip(current.ce)}
          wide={false}
          onSupport={(on) => setParty(keyOf(detailAt), (p) => ({ ...p, supports: on ? [...p.supports, current.slot] : p.supports.filter((x) => x !== current.slot) }))}
          onPatch={(fn) => patchMember(keyOf(detailAt), current.entry.uid, fn)}
          onClose={() => setDetail(null)}
          onReselect={() => setPicking({ slot: detailAt, tab: 'svt' })}
          onCeTap={() => setPicking({ slot: detailAt, tab: 'ce' })}
          onCeRemove={() => patchMember(keyOf(detailAt), current.entry.uid, (x) => ({ ...x, ce: null }))}
          onRemove={() => remove(detailAt)}
        />
      )}
      {picking && (
        <SlotPicker
          duplicates
          columns={SIZE}
          initial={picking.slot}
          initialTab={picking.tab}
          mode={pickMode}
          onMode={setPickMode}
          slots={globals.map((g) => {
            const m = at(g)
            return m ? { svtId: m.entry.svtId } : null
          })}
          supportSlots={globals.filter((g) => partyOf(keyOf(g)).supports.includes(g % SIZE))}
          onMoveSupport={(from, to) => {
            setParty(keyOf(from), (p) => ({ ...p, supports: p.supports.filter((x) => x !== from % SIZE) }))
            setParty(keyOf(to), (p) => ({ ...p, supports: [...p.supports.filter((x) => x !== to % SIZE), to % SIZE] }))
          }}
          labels={labels}
          onRemove={remove}
          onSwap={swap}
          ce={{
            slots: globals.map((g) => {
              const c = at(g)?.ce
              return c ? { face: equip(c)?.face, name: ceName(c) } : null
            }),
            onRemove: (g) => {
              const m = at(g)
              if (m) patchMember(keyOf(g), m.entry.uid, (x) => ({ ...x, ce: null }))
            },
            body: (g, picked, filter) => {
              const m = at(g)
              if (!m) return null
              return (
                <CePickerBody
                  {...filter}
                  {...cePickProps((ce) => {
                    patchMember(keyOf(g), m.entry.uid, (x) => ({ ...x, ce }))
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
            setParty(cePicking, (p) => ({ ...p, ce }))
            setCePicking(null)
          }, partyOf(cePicking).ce)}
          onClose={() => setCePicking(null)}
        />
      )}
      {mcPicking && (
        <McPickerModal
          mcs={data?.mcs ?? []}
          selected={partyOf(mcPicking).mc}
          defaultLevel={(id) => state.mcs.find((x) => x.mcId === id)?.level ?? 10}
          onSelect={(mc) => setParty(mcPicking, (p) => ({ ...p, mc, mcSel: mc?.mcId === p.mc?.mcId ? p.mcSel : {} }))}
          onClose={() => setMcPicking(null)}
        />
      )}
    </div>
  )
}
