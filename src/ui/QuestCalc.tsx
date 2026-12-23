// 手動のクエスト計算：選んでいるクエストの全 Wave を並べて、スキル（順番・対象）とカード 3 枚を手で組み、敵の残り HP をその場で見る。
import { useEffect, useMemo, useState } from 'react'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getRelations, getServant } from '../data/atlas'
import type { BasicServant } from '../data/atlasTypes'
import { buildCe, buildMc, buildUnit } from '../engine/parse'
import { classBoardInputs, loadQuest, toBuild } from '../prepare'
import { defaultNpLevel } from '../seed'
import { newServantEntry } from '../store'
import type { AppState, ServantEntry } from '../store'
import { runQuestCalc } from '../questCalc'
import type { QcCard, QcMember, QcSkill, QcTurn, QcTurnResult } from '../questCalc'
import type { QuestSpec, SkillSpec } from '../engine/types'
import { CePickerModal } from './CePickerModal'
import { ServantFields } from './ServantFields'
import { ServantPicker } from './ServantPicker'
import { CLASS_LABEL, Face, useAsync } from './common'

interface SavedCe {
  equipId: number
  mlb: boolean
  level?: number
}
interface SavedMember {
  entry: ServantEntry
  support: boolean
  ce: SavedCe | null
}
interface Saved {
  /** 手順を作ったクエスト。別のクエストになったら手順だけ作り直す */
  quest: string
  members: SavedMember[]
  mc: { mcId: number; level: number } | null
  turns: QcTurn[]
  rate: number
}

const KEY = 'sheba:qcalc:v1'
const MAX_MEMBERS = 6
const CARD_NAME = { np: '宝具', buster: 'B', arts: 'A', quick: 'Q', extra: 'EX' } as const

function load(): Saved {
  const empty: Saved = { quest: '', members: [], mc: null, turns: [], rate: 0.9 }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return raw ? { ...empty, ...raw } : empty
  } catch {
    return empty
  }
}

/** どの wave にも 1 ターン以上ある、wave 順の手順にする */
function normalizeTurns(turns: QcTurn[], waves: number): QcTurn[] {
  return Array.from({ length: waves }, (_, w) => {
    const own = turns.filter((t) => t.wave === w)
    return own.length ? own : [{ wave: w, skills: [], cards: [], target: 0 }]
  }).flat()
}

const pct = (g: number) => `${Math.floor(g / 100)}%`

export function QuestCalc({ state }: { state: AppState }) {
  const [saved, setSaved] = useState<Saved>(load)
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(saved)), [saved])

  const questKey = state.customWaves?.length ? `custom:${JSON.stringify(state.customWaves)}` : state.quest ? `${state.quest.questId}:${state.quest.phase}` : ''
  const quest = useAsync(async () => ({ key: questKey, quest: await loadQuest(state) }), [questKey])
  const q: QuestSpec | null = quest.data?.key === questKey ? quest.data.quest : null

  const base = useAsync(async () => {
    const [rel, basics, boards, mcs, equips] = await Promise.all([getRelations(), getBasicServants(), getClassBoards(), getMysticCodes(), getEquips()])
    return { rel, basics: new Map(basics.map((b) => [b.id, b])), boards, mcs, equips: new Map(equips.map((e) => [e.id, e])) }
  }, [])
  const svtIds = saved.members.map((m) => m.entry.svtId).join(',')
  const svts = useAsync(async () => new Map((await Promise.all(saved.members.map((m) => getServant(m.entry.svtId)))).map((s) => [s.id, s])), [svtIds])

  // 編成を計算用の形にする（サーヴァントのデータが揃うまでは null）
  const members = useMemo((): QcMember[] | null => {
    const d = base.data
    if (!d || !svts.data || saved.members.some((m) => !svts.data!.has(m.entry.svtId))) return null
    const boards = classBoardInputs(state, d.boards)
    return saved.members.map((m) => {
      const b = d.basics.get(m.entry.svtId)
      const spec = buildUnit(m.entry.uid, svts.data!.get(m.entry.svtId)!, toBuild(m.entry, state, b?.collectionNo), m.support, boards, b?.face)
      const equip = m.ce ? d.equips.get(m.ce.equipId) : undefined
      return { uid: m.entry.uid, spec, ce: equip ? buildCe(equip, m.ce!.mlb, m.ce!.level) : null }
    })
  }, [base.data, svts.data, saved.members, state])

  const mc = useMemo(() => {
    const found = saved.mc && base.data?.mcs.find((m) => m.id === saved.mc!.mcId)
    return found ? buildMc(found, saved.mc!.level) : null
  }, [base.data, saved.mc])

  const turns = useMemo(() => normalizeTurns(saved.quest === questKey ? saved.turns : [], q?.waves.length ?? 0), [saved.turns, saved.quest, questKey, q])

  const results = useMemo(() => {
    if (!q || !members?.length || !base.data) return null
    const opts = {
      allowPunch: false,
      allowCrit: true,
      allowStar: true,
      allowInstantDeath: true,
      overkillOnKillingHit: state.settings.overkillOnKillingHit,
      randomRate: saved.rate,
    }
    return runQuestCalc(members, mc, q, base.data.rel, opts, turns)
  }, [q, members, mc, base.data, turns, saved.rate, state.settings.overkillOnKillingHit])

  const setTurns = (fn: (t: QcTurn[]) => QcTurn[]) => setSaved((s) => ({ ...s, quest: questKey, turns: fn(turns) }))

  if (!questKey) return <p className="muted">クエストタブでクエストを選ぶ（または敵編成を手入力する）と、ここで手順を組めます。</p>

  const error = quest.error ?? base.error ?? svts.error
  return (
    <section className="section">
      <div className="row wrap">
        <strong>{q?.name ?? '読み込み中…'}</strong>
      </div>
      <div className="row wrap">
        <span className="muted">乱数</span>
        <span className="calc-seg qc-rate">
          {[[0.9, '最低 0.9'], [1, '平均 1.0'], [1.1, '最大 1.1']].map(([v, l]) => (
            <button key={v} className={saved.rate === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, rate: v as number }))}>
              {l}
            </button>
          ))}
        </span>
        <button className="danger mini" onClick={() => setTurns((t) => normalizeTurns([], q?.waves.length ?? t.length))}>
          手順をクリア
        </button>
      </div>
      {error && <p className="error">読み込み失敗: {error}</p>}

      <Party state={state} saved={saved} setSaved={setSaved} data={base.data} />

      {!saved.members.length && <p className="muted">「＋」でサーヴァントを編成すると、手順を組めます。先頭の 3 騎が前衛です。</p>}
      {q &&
        members &&
        results &&
        results.map((r, i) => (
          <TurnView
            key={i}
            quest={q}
            turn={turns[i]}
            no={turns.slice(0, i).filter((t) => t.wave === turns[i].wave).length + 1}
            count={turns.filter((t) => t.wave === turns[i].wave).length}
            result={r}
            members={members}
            saved={saved.members}
            mcSkills={mc?.skills ?? []}
            onChange={(fn) => setTurns((list) => list.map((t, k) => (k === i ? fn(t) : t)))}
            onAdd={() => setTurns((list) => [...list.slice(0, i + 1), { wave: turns[i].wave, skills: [], cards: [], target: r.target }, ...list.slice(i + 1)])}
            onRemove={() => setTurns((list) => list.filter((_, k) => k !== i))}
          />
        ))}
      <p className="muted">
        配られるカードは考えず、前衛の宝具と持っているカードから自由に選びます。敵の攻撃やスキルはありません。スターは数だけを表示し、クリティカルは手で指定します。
      </p>
    </section>
  )
}

function Party({
  state,
  saved,
  setSaved,
  data,
}: {
  state: AppState
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  data?: { basics: Map<number, BasicServant>; mcs: { id: number; name: string }[]; equips: Map<number, { id: number; name: string; face?: string }> }
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [picking, setPicking] = useState(false)
  const [cePicking, setCePicking] = useState(false)
  const patchMember = (uid: string, fn: (m: SavedMember) => SavedMember) => setSaved((s) => ({ ...s, members: s.members.map((m) => (m.entry.uid === uid ? fn(m) : m)) }))
  const add = (m: SavedMember) => {
    setSaved((s) => ({ ...s, members: [...s.members, m].slice(0, MAX_MEMBERS) }))
    setAdding(false)
    setPicking(false)
  }
  /** 登録している内容を写して編成に入れる（ここでの変更は登録に影響しない） */
  const addRegistered = (e: ServantEntry, support: boolean) => {
    const equipId = support && e.ceId ? e.ceId : undefined
    add({ entry: { ...e, uid: `q-${e.uid}-${Math.random().toString(36).slice(2, 6)}` }, support, ce: equipId ? { equipId, mlb: true } : null })
  }
  const move = (uid: string, d: number) =>
    setSaved((s) => {
      const list = [...s.members]
      const i = list.findIndex((m) => m.entry.uid === uid)
      const j = i + d
      if (i < 0 || j < 0 || j >= list.length) return s
      ;[list[i], list[j]] = [list[j], list[i]]
      return { ...s, members: list }
    })
  const current = saved.members.find((m) => m.entry.uid === open)
  const basic = (id: number) => data?.basics.get(id)
  const ceName = (ce: SavedCe) => data?.equips.get(ce.equipId)?.name ?? String(ce.equipId)
  const ceValue = (ce: SavedCe | null) => (ce ? `${ce.equipId}:${ce.mlb ? 1 : 0}:${ce.level ?? ''}` : '')
  const ownedCes = [...new Map(state.ces.map((c) => [ceValue(c), c])).values()]

  return (
    <>
      <div className="qc-party">
        {Array.from({ length: MAX_MEMBERS }, (_, i) => {
          const m = saved.members[i]
          return (
            <button
              key={i}
              className={`qc-slot ${i >= 3 ? 'sub' : ''} ${m && m.entry.uid === open ? 'on' : ''}`}
              onClick={() => {
                if (m) setOpen((o) => (o === m.entry.uid ? null : m.entry.uid))
                else setAdding((v) => !v)
              }}
            >
              {m ? <Face src={basic(m.entry.svtId)?.face} size={44} /> : <span>＋</span>}
              <small>
                {i < 3 ? '前衛' : '控え'}
                {m?.support ? '・サポ' : ''}
              </small>
              {m?.ce && <Face src={data?.equips.get(m.ce.equipId)?.face} size={22} />}
            </button>
          )
        })}
      </div>

      {adding && saved.members.length < MAX_MEMBERS && (
        <div className="qc-editor">
          {(
            [
              ['所持サーヴァント', state.owned, false],
              ['サポート候補', state.supports, true],
            ] as const
          ).map(([title, list, support]) => (
            <div key={title}>
              <small className="muted">{title}</small>
              <div className="qc-row">
                {list.map((e) => (
                  <button key={e.uid} title={basic(e.svtId)?.name} onClick={() => addRegistered(e, support)}>
                    <Face src={basic(e.svtId)?.face} size={40} />
                  </button>
                ))}
                {!list.length && <small className="muted">登録なし</small>}
              </div>
            </div>
          ))}
          <button onClick={() => setPicking(true)}>ほかから選ぶ…</button>
        </div>
      )}
      {picking && (
        <ServantPicker
          onPick={(b) => add({ entry: newServantEntry(b.id, false, defaultNpLevel(b), b.rarity), support: false, ce: null })}
          onClose={() => setPicking(false)}
        />
      )}

      {current && (
        <div className="qc-editor">
          <div className="qc-row">
            <button className="mini" onClick={() => move(current.entry.uid, -1)}>
              ← 前へ
            </button>
            <button className="mini" onClick={() => move(current.entry.uid, 1)}>
              後ろへ →
            </button>
            <label>
              <input type="checkbox" checked={current.support} onChange={(ev) => patchMember(current.entry.uid, (m) => ({ ...m, support: ev.target.checked }))} />
              サポート
            </label>
            <button className="mini" onClick={() => setOpen(null)}>
              閉じる
            </button>
          </div>
          <ServantFields
            entry={current.entry}
            servant={basic(current.entry.svtId)}
            defaultNpSeconds={state.settings.defaultNpSeconds}
            showVariants
            onPatch={(p) => patchMember(current.entry.uid, (m) => ({ ...m, entry: { ...m.entry, ...p } }))}
            onDelete={() => {
              setSaved((s) => ({ ...s, members: s.members.filter((m) => m.entry.uid !== current.entry.uid) }))
              setOpen(null)
            }}
            ceRow={
              <div className="qc-row">
                <strong>概念礼装</strong>
                <select
                  value={ceValue(current.ce)}
                  onChange={(ev) => {
                    const c = ownedCes.find((x) => ceValue(x) === ev.target.value)
                    patchMember(current.entry.uid, (m) => ({ ...m, ce: c ? { equipId: c.equipId, mlb: c.mlb, level: c.level } : null }))
                  }}
                >
                  <option value="">なし</option>
                  {current.ce && !ownedCes.some((c) => ceValue(c) === ceValue(current.ce)) && <option value={ceValue(current.ce)}>{ceName(current.ce)}</option>}
                  {ownedCes.map((c) => (
                    <option key={ceValue(c)} value={ceValue(c)}>
                      {ceName(c)}（{c.mlb ? '完凸' : `${c.limit}凸`}
                      {c.level ? ` Lv${c.level}` : ''}）
                    </option>
                  ))}
                </select>
                <button className="mini" onClick={() => setCePicking(true)}>
                  ほかの礼装…
                </button>
              </div>
            }
          />
        </div>
      )}
      {cePicking && current && (
        <CePickerModal
          current={current.ce?.equipId}
          favorites={state.favorites?.ces ?? []}
          onPick={(equipId) => {
            patchMember(current.entry.uid, (m) => ({ ...m, ce: { equipId, mlb: true } }))
            setCePicking(false)
          }}
          onClose={() => setCePicking(false)}
        />
      )}

      <div className="qc-row">
        <strong>マスター礼装</strong>
        <select
          value={saved.mc?.mcId ?? ''}
          onChange={(ev) => {
            const mcId = Number(ev.target.value)
            setSaved((s) => ({ ...s, mc: mcId ? { mcId, level: state.mcs.find((m) => m.mcId === mcId)?.level ?? 10 } : null }))
          }}
        >
          <option value="">なし</option>
          {data?.mcs.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {saved.mc && (
          <select value={saved.mc.level} onChange={(ev) => setSaved((s) => ({ ...s, mc: s.mc && { ...s.mc, level: Number(ev.target.value) } }))}>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                Lv{i + 1}
              </option>
            ))}
          </select>
        )}
      </div>
    </>
  )
}

interface Choosing {
  actor: string | 'mc'
  slot: number
  orderChange: boolean
  /** オーダーチェンジで下げる前衛（選んだあと） */
  out?: string
}

function TurnView({
  quest,
  turn,
  no,
  count,
  result: r,
  members,
  saved,
  mcSkills,
  onChange,
  onAdd,
  onRemove,
}: {
  quest: QuestSpec
  turn: QcTurn
  no: number
  count: number
  result: QcTurnResult
  members: QcMember[]
  saved: SavedMember[]
  mcSkills: SkillSpec[]
  onChange: (fn: (t: QcTurn) => QcTurn) => void
  onAdd: () => void
  onRemove: () => void
}) {
  const [choosing, setChoosing] = useState<Choosing | null>(null)
  const enemies = quest.waves[turn.wave]
  const byUid = new Map(members.map((m) => [m.uid, m]))
  const face = (uid: string, size = 28) => <Face src={byUid.get(uid)?.spec.face} size={size} />
  const skillOf = (actor: string | 'mc', slot: number) => (actor === 'mc' ? mcSkills[slot] : byUid.get(actor)?.spec.skills[slot])
  const left = enemies.length - r.enemies.filter((e) => e.hpAfter <= 0).length
  const remain = r.enemies.reduce((s, e) => s + e.hpAfter, 0)

  const addSkill = (s: Omit<QcSkill, 'enemy'>) => {
    onChange((t) => ({ ...t, skills: [...t.skills, { ...s, enemy: r.target }] }))
    setChoosing(null)
  }
  const tapSkill = (actor: string | 'mc', slot: number) => {
    const sk = skillOf(actor, slot)
    if (!sk) return
    if (sk.orderChange || sk.needsTarget) setChoosing({ actor, slot, orderChange: !!sk.orderChange })
    else addSkill({ actor, slot })
  }
  const tapTarget = (uid: string) => {
    if (!choosing) return
    const { actor, slot, orderChange, out } = choosing
    if (!orderChange) addSkill({ actor, slot, target: uid })
    else if (!out) setChoosing({ ...choosing, out: uid })
    else addSkill({ actor, slot, target: out, swapIn: uid })
  }
  const subs = members.filter((m) => !r.front.includes(m.uid) && !m.spec.isSupport)

  const skillButton = (actor: string | 'mc', slot: number, sk: SkillSpec, ct: number, locked: boolean) => (
    <button key={slot} className="qc-skill" title={sk.name} disabled={ct > 0 || locked || r.skipped} onClick={() => tapSkill(actor, slot)}>
      {sk.icon && <img src={sk.icon} alt="" loading="lazy" />}
      {ct > 0 && !locked ? `CT${ct}` : `S${slot + 1}`}
    </button>
  )

  const addCard = (c: QcCard) => onChange((t) => (t.cards.length >= 3 ? t : { ...t, cards: [...t.cards, c] }))
  const cardButtons = (uid: string) => {
    const u = byUid.get(uid)!.spec
    const full = turn.cards.length >= 3 || r.skipped || r.stunned.includes(uid)
    const used = (card: QcCard['card']) => turn.cards.filter((c) => c.actor === uid && c.card === card).length
    return (
      <>
        <button className={`qc-card ${u.np.card}`} title={u.np.name} disabled={full || r.gauges[uid] < 10000 || used('np') > 0} onClick={() => addCard({ actor: uid, card: 'np' })}>
          宝具{CARD_NAME[u.np.card]}
        </button>
        {(['buster', 'arts', 'quick'] as const).map((card) => {
          const rest = u.cards.filter((x) => x === card).length - used(card)
          return (
            <button key={card} className={`qc-card ${card}`} disabled={full || rest <= 0} onClick={() => addCard({ actor: uid, card })}>
              {CARD_NAME[card]}
              <small>×{Math.max(rest, 0)}</small>
            </button>
          )
        })}
      </>
    )
  }

  // 実行できたカードと r.attacks は順に対応する（実行できなかったカードは飛ばす）
  const picked = turn.cards.map((c, i) => ({
    c,
    error: r.cardErrors[i],
    attack: r.cardErrors[i] || r.skipped ? undefined : r.attacks[r.cardErrors.slice(0, i).filter((e) => !e).length],
  }))
  const extra = r.attacks.find((a) => a.card === 'extra')
  const total = (a: QcTurnResult['attacks'][number]) => a.targets.reduce((s, t) => s + t.damage, 0).toLocaleString()

  return (
    <div className={`qc-turn ${r.skipped ? 'skipped' : ''}`}>
      <h4>
        Wave {turn.wave + 1}
        {count > 1 && ` - ${no} ターン目`}
        <small className={r.cleared ? 'muted' : 'error'}>{r.skipped ? '撃破済み' : r.cleared ? '全て撃破' : `残り ${left} 体・HP ${remain.toLocaleString()}`}</small>
        <small className="muted">★{r.stars}</small>
        {count > 1 && (
          <button className="mini danger" onClick={onRemove}>
            このターンを削除
          </button>
        )}
      </h4>

      <div className="qc-enemies">
        {enemies.map((e, i) => {
          const s = r.enemies[i]
          return (
            <button key={i} className={`qc-enemy ${r.target === i ? 'on' : ''} ${s.active ? '' : 'reserve'}`} onClick={() => onChange((t) => ({ ...t, target: i }))}>
              <Face src={e.face} size={32} />
              <span className="qc-name">{e.name}</span>
              <small className="muted">
                {CLASS_LABEL[e.className] ?? e.className}
                {s.active ? '' : '・控え'}
              </small>
              {s.hpAfter <= 0 ? <b className="dead">撃破</b> : <b>{s.hpAfter.toLocaleString()}</b>}
              <span className="qc-bar">
                <i className="was" style={{ width: `${(s.hp / e.hp) * 100}%` }} />
                <i className="now" style={{ width: `${(s.hpAfter / e.hp) * 100}%` }} />
              </span>
              <small className="muted">/ {e.hp.toLocaleString()}</small>
            </button>
          )
        })}
      </div>

      {r.front.map((uid) => {
        const m = byUid.get(uid)!
        const entry = saved.find((s) => s.entry.uid === uid)?.entry
        return (
          <div key={uid} className="qc-row">
            {face(uid, 36)}
            <span className={`qc-gauge ${r.gauges[uid] >= 10000 ? 'full' : ''}`}>{pct(r.gauges[uid])}</span>
            {m.spec.skills.map((sk, k) => skillButton(uid, k, sk, r.cooldowns[uid][k], entry?.skills[k] === 0))}
          </div>
        )
      })}
      {mcSkills.length > 0 && (
        <div className="qc-row">
          <span className="step-mc">マスター</span>
          {mcSkills.map((sk, k) => skillButton('mc', k, sk, r.mcCooldowns[k], false))}
        </div>
      )}

      {choosing && (
        <div className="qc-choose">
          <div className="qc-row">
            <small>
              {skillOf(choosing.actor, choosing.slot)?.name}：
              {!choosing.orderChange ? '対象を選ぶ' : choosing.out ? '前衛に出す控えを選ぶ' : '控えに下げる前衛を選ぶ'}
            </small>
            <button className="mini" onClick={() => setChoosing(null)}>
              やめる
            </button>
          </div>
          <div className="qc-row">
            {(choosing.orderChange && choosing.out ? subs.map((m) => m.uid) : r.front).map((uid) => (
              <button key={uid} onClick={() => tapTarget(uid)}>
                {face(uid, 40)}
              </button>
            ))}
          </div>
        </div>
      )}

      {turn.skills.length > 0 && (
        <div className="qc-seq">
          {turn.skills.map((s, i) => {
            const sk = skillOf(s.actor, s.slot)
            const optional = sk?.effects.some((e) => e.kind === 'leave' && e.optional)
            return (
              <span key={i} className={`qc-step ${r.skillErrors[i] ? 'bad' : ''}`} title={sk?.name}>
                {i + 1}.{s.actor === 'mc' ? <span className="step-mc">マスター</span> : face(s.actor, 24)}S{s.slot + 1}
                {s.target !== undefined && <>→{face(s.target, 24)}</>}
                {s.swapIn !== undefined && <>⇄{face(s.swapIn, 24)}</>}
                {optional && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!s.choose}
                      onChange={(ev) => onChange((t) => ({ ...t, skills: t.skills.map((x, k) => (k === i ? { ...x, choose: ev.target.checked } : x)) }))}
                    />
                    任意効果
                  </label>
                )}
                {r.skillErrors[i] && <small className="error">{r.skillErrors[i]}</small>}
                <button className="mini" aria-label="このスキルを取り消す" onClick={() => onChange((t) => ({ ...t, skills: t.skills.filter((_, k) => k !== i) }))}>
                  ×
                </button>
              </span>
            )
          })}
        </div>
      )}

      {r.front.map((uid) => (
        <div key={uid} className="qc-row">
          {face(uid, 36)}
          {cardButtons(uid)}
        </div>
      ))}

      <div className="qc-picks">
        {[0, 1, 2].map((i) => {
          const p = picked[i]
          if (!p)
            return (
              <div key={i} className="qc-pick empty">
                {i + 1} 枚目
              </div>
            )
          const color = p.c.card === 'np' ? (byUid.get(p.c.actor)?.spec.np.card ?? 'arts') : p.c.card
          return (
            <div key={i} className={`qc-pick ${color}`}>
              <span className="qc-pick-head">
                {face(p.c.actor, 24)}
                <b>
                  {CARD_NAME[p.c.card]}
                  {p.attack?.oc ? ` OC${p.attack.oc * 100}%` : ''}
                </b>
                <button className="mini" aria-label="このカードを外す" onClick={() => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))}>
                  ×
                </button>
              </span>
              {p.error ? <small className="error">{p.error}</small> : p.attack && <span>{total(p.attack)}</span>}
              {p.c.card !== 'np' && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!p.c.crit}
                    onChange={(ev) => onChange((t) => ({ ...t, cards: t.cards.map((x, k) => (k === i ? { ...x, crit: ev.target.checked } : x)) }))}
                  />
                  クリ
                </label>
              )}
            </div>
          )
        })}
      </div>

      {r.attacks.length > 0 && (
        <ul className="qc-result">
          {r.attacks.map((a, i) => (
            <li key={i}>
              {byUid.get(a.actor)?.spec.name}の{a.card === 'extra' ? 'Extra Attack' : CARD_NAME[a.card]}
              {a.crit ? '（クリティカル）' : ''}
              {a.targets.map((t) => ` → ${enemies[t.index]?.name} ${t.damage.toLocaleString()}${t.damage >= t.hp ? '（撃破）' : ''}`).join('')}
            </li>
          ))}
        </ul>
      )}
      {extra && <small className="muted">同じ騎の 3 枚なので Extra Attack が付きます。</small>}
      {r.attacks.length > 0 && (
        <div className="qc-row">
          <small className="muted">攻撃後の NP：</small>
          {r.front.map((uid) => (
            <span key={uid} className="qc-row">
              {face(uid, 20)}
              <small>{pct(r.gaugesAfter[uid])}</small>
            </span>
          ))}
        </div>
      )}
      <button className="mini" onClick={onAdd}>
        ＋この Wave にターンを追加
      </button>
    </div>
  )
}
