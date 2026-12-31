// 手動のクエスト計算：選んでいるクエストの全 Wave を並べて、スキル（順番・対象）とカード 3 枚を手で組み、敵の残り HP をその場で見る。
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { getCommandCodes, getBasicServants, getClassBoards, getEquips, getMysticCodes, getRelations, getServant } from '../data/atlas'
import type { BasicServant } from '../data/atlasTypes'
import type { CommandCodeSummary } from '../data/slim'
import type { CardMod, CardType } from '../engine/types'
import type { EquipSummary, MysticCodeSummary } from '../data/slim'
import { buildCe, buildMc, buildUnit, ceLevelCaps, ceLimitForLevel, defaultCeLevel, defaultCeState, ceAtk } from '../engine/parse'
import { classBoardInputs, loadQuest, toBuild } from '../prepare'
import { openSquares, squareKey, withExtra } from '../classScore'
import { ClassScoreBoards } from './ClassScore'
import { defaultNpLevel } from '../seed'
import { grandRival, newServantEntry } from '../store'
import type { AppState, ServantEntry } from '../store'
import { MANUAL_ALLY, MANUAL_ENEMY, runQuestCalc } from '../questCalc'
import type { ManualValues } from '../questCalc'
import { ManualBuffs } from './ManualBuffs'
import { fieldLabels, traitLabels } from './traitNames'
import { AffinityPanel } from './AffinityPanel'
import { DigitLevel } from './WheelNumber'
import type { QcBuff, QcCard, QcMember, QcSkill, QcTurn, QcTurnResult } from '../questCalc'
import { buffValue } from '../engine/describe'
import { ClassIcon } from './ServantGrid'
import type { QuestSpec, SkillSpec, UnitSpec } from '../engine/types'
import { CalcTabBar } from './CalcTabBar'
import { CePickerModal } from './CePickerModal'
import { VIRTUAL_ATK, planCost, virtualCeSpec } from '../engine/search'
import type { CeSpec, Effect } from '../engine/types'
import { McSkills } from './McSkills'
import { LimitStars } from './LimitStars'
import starOn from '../assets/star-on.png'
import { Tips } from './Tips'
import { ServantInfo } from './ServantInfo'
import { ServantFields } from './ServantFields'
import { QuestTab } from './QuestTab'
import { changedValues, diffFromOwned, resetToOwned, updateOwned } from '../ownedDiff'
import { slotEntries, slotsOf } from '../presets'
import { OwnedDiffNotice } from './OwnedDiffNotice'
import { SlotPicker } from './SlotPicker'
import type { PickSource } from './SlotPicker'
import { CLASS_LABEL, Face, useAsync, NumberInput } from './common'

interface SavedCe {
  /** 0 = 仮想礼装（virtual を見る） */
  equipId: number
  /** 仮想礼装：NP だけ・ATK だけ・両方・自由（ATK・開始時 NP・主な強化を自分で入れる） */
  virtual?: VirtualCe
  mlb: boolean
  /** 凸数。無い保存分は mlb なら 4、そうでなければ 0 */
  limit?: number
  level?: number
}
interface VirtualCe {
  kind: 'np' | 'atk' | 'both' | 'free'
  atk: number
  /** 開始時 NP（%） */
  np: number
  /** 自由：攻撃力アップ・カード性能アップ（全色）・宝具威力アップ（%） */
  atkUp?: number
  cardUp?: number
  npUp?: number
}
/** 札 1 枚への強化：コマンドコードと、手入力のカード強化（％。固定ダメージだけ数値） */
interface CardSetting {
  code?: number
  /** カード強化（与ダメージ加算。0〜500、既定 0） */
  flat?: number
}
const BOOSTS = [['flat', 'カード強化']] as const

/** 手順のカードの「同じ色の何枚目か」。番号の無いものは、空いている番号を前から使う */
function effectiveKs(cards: QcCard[]): number[] {
  const used = new Map<string, Set<number>>()
  const key = (c: QcCard) => `${c.actor}:${c.card}`
  for (const c of cards) if (c.k !== undefined) used.set(key(c), (used.get(key(c)) ?? new Set()).add(c.k))
  return cards.map((c) => {
    if (c.k !== undefined) return c.k
    const set = used.get(key(c)) ?? new Set<number>()
    let k = 0
    while (set.has(k)) k++
    used.set(key(c), set.add(k))
    return k
  })
}

/** 札の設定を、戦闘に渡す形にする */
function cardModOf(st: CardSetting | undefined, codes: CommandCodeSummary[]): CardMod | undefined {
  if (!st) return undefined
  const code = st.code ? codes.find((c) => c.id === st.code) : undefined
  const buffs: CardMod['buffs'] = (code?.buffs ?? []).map((b) => ({ ...b }))
  const add = (buffType: string, value: number | undefined, mul = 10) => value && buffs.push({ buffType, value: value * mul, op: [], self: [] })
  add('addDamage', Math.min(500, st.flat ?? 0), 1)
  return buffs.length || code?.pierce ? { buffs, pierce: code?.pierce } : undefined
}

interface SavedMember {
  /** 札ごとのコマンドコード・カード強化（キーは「色＋何枚目」。例 buster0） */
  cardSettings?: Record<string, CardSetting>
  /** 編成の枠（0〜2 = 前衛、3〜5 = 控え）。空きは詰めない */
  slot: number
  entry: ServantEntry
  support: boolean
  ce: SavedCe | null
  /** 全部のターンに手で足すバフ・デバフ */
  manual?: ManualValues
  /** 読み込んだ編成の ID */
  fromParty?: string
  /** 「この値のまま保存」を選んだときの違いの内容（また値を変えたら聞き直す） */
  kept?: string
}
interface Saved {
  /** 手順を作ったクエスト。別のクエストになったら手順だけ作り直す */
  quest: string
  members: SavedMember[]
  mc: { mcId: number; level: number } | null
  turns: QcTurn[]
  rate: number
  /** NP が足りなくても宝具を撃てる */
  ignoreNp: boolean
  /** 味方のバフをカードの下に出す（既定 ON。デバフは常に出す） */
  showBuffs?: boolean
  /** 説明のチップ：すぐ（既定）・少し遅れて・出さない */
  tip?: 'now' | 'slow' | 'off'
  /** 後のターンで使うスキルを、前のターンに「〇W 使用」と出す（既定 ON） */
  reserve?: boolean
  /** 拡張モード：控えも含めた 6 騎のスキルを使える（既定 OFF） */
  extended?: boolean
  /** ほかのターンで使った（CT中の）スキルを押したとき：このターンで使い直す（既定）・取り消す・使った Wave の枠でだけ取り消す */
  reuse?: 'move' | 'undo' | 'undoSameWave'
  /** スター発生の数え方（既定は期待値） */
  starMode?: 'sure' | 'expected' | 'max'
  /** スターが 50 個以上なら手順の通常カードをクリティカルにする（既定 ON） */
  autoCrit?: boolean
  /** カードの説明チップにヒット数を出す（既定 ON） */
  hitTip?: boolean
  /** 手順の全体宝具に、敵全体の合計ダメージも出す（既定 ON） */
  showAoeTotal?: boolean
  /** このタブだけ一時的に解放するクラススコアのマス（登録済みの分に足す） */
  classExtra?: number[]
}

const KEY = 'sheba:qcalc:v1' // 旧：タブ導入前の保存（読み込みだけ）
const MAX_MEMBERS = 6
const SLOT_LABEL = ['前衛1', '前衛2', '前衛3', '控え1', '控え2', '控え3']
const bySlot = (list: SavedMember[]) => [...list].sort((a, b) => a.slot - b.slot)
const CARD_NAME = { np: '宝具', buster: 'B', arts: 'A', quick: 'Q', extra: 'EX' } as const

function load(): Saved {
  const empty: Saved = { quest: '', members: [], mc: null, turns: [], rate: 0.9, ignoreNp: true }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!raw) return empty
    // 以前の保存分は枠の番号が無いので、並びのとおりに割り当てる
    const members = bySlot(((raw.members ?? []) as SavedMember[]).map((m, i) => ({ ...m, slot: m.slot ?? i })))
    return { ...empty, ...raw, members }
  } catch {
    return empty
  }
}

/** どの wave にも 1 ターン以上ある、wave 順の手順にする */
function normalizeTurns(turns: QcTurn[], waves: number): QcTurn[] {
  return Array.from({ length: waves }, (_, w) => {
    const own = turns.filter((t) => t.wave === w)
    return own.length ? own.map((t, k) => (t.id ? t : { ...t, id: `w${w}-${k}` })) : [{ id: `w${w}`, wave: w, skills: [], cards: [], target: 0 }]
  }).flat()
}

const BOOST_LABEL: Record<string, string> = { upAtk: '攻撃力アップ', upCommandall: 'カード性能アップ', upNpdamage: '宝具威力アップ' }
const VIRTUAL_LABEL = { np: 'NPのみ', atk: 'ATKのみ', both: 'NPとATKのみ', free: '自由' } as const

/** 仮想礼装を計算用の礼装にする（自由は、ATK・開始時 NP に加えて攻撃力・カード性能・宝具威力アップを持つ） */
function virtualToSpec(v: VirtualCe): CeSpec {
  const base = virtualCeSpec(v.kind === 'free' ? 'both' : v.kind, v.kind === 'np' ? 0 : v.atk, v.kind === 'atk' ? 0 : Math.round(v.np * 100))
  if (v.kind !== 'free') return base
  const buff = (buffType: string, pct?: number): Effect[] =>
    pct
      ? [{ kind: 'buff', target: 'self', buffType, label: BOOST_LABEL[buffType], passive: { kind: 'ce' }, value: Math.round(pct * 10), turn: -1, count: -1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [] }]
      : []
  return {
    ...base,
    key: `${base.key}:${v.atkUp ?? 0}:${v.cardUp ?? 0}:${v.npUp ?? 0}`,
    name: '仮想礼装（自由）',
    effects: [...base.effects, ...buff('upAtk', v.atkUp), ...buff('upCommandall', v.cardUp), ...buff('upNpdamage', v.npUp)],
  }
}

const pct = (g: number) => `${Math.floor(g / 100)}%`

/** 左に敵、右に詳細を並べられる幅（PC） */
const WIDE = '(min-width: 1280px)'
function useWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(WIDE)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => window.matchMedia(WIDE).matches,
  )
}

const TABS_KEY = 'sheba:qcalc:tabs:v1'
interface Tabs {
  list: Saved[]
  idx: number
}
function loadTabs(): Tabs {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY) ?? 'null')
    if (raw && Array.isArray(raw.list) && raw.list.length) {
      const list = (raw.list as Saved[]).map((r) => {
        const members = bySlot(((r.members ?? []) as SavedMember[]).map((m, i) => ({ ...m, slot: m.slot ?? i })))
        return { ...r, members } as Saved
      })
      return { list, idx: Math.min(Math.max(0, raw.idx ?? 0), list.length - 1) }
    }
  } catch {
    /* 壊れていたら初期値 */
  }
  return { list: [load()], idx: 0 }
}

/** クエスト計算：タブごとに編成と手順を持つ */
export function QuestCalc({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [tabs, setTabs] = useState<Tabs>(loadTabs)
  useEffect(() => localStorage.setItem(TABS_KEY, JSON.stringify(tabs)), [tabs])
  const idx = Math.min(tabs.idx, tabs.list.length - 1)
  const setSaved = (fn: (s: Saved) => Saved) =>
    setTabs((t) => {
      const i = Math.min(t.idx, t.list.length - 1)
      return { ...t, list: t.list.map((x, k) => (k === i ? fn(x) : x)) }
    })
  const empty = (): Saved => ({ quest: '', members: [], mc: null, turns: [], rate: 0.9, ignoreNp: true })
  return (
    <div>
      <CalcTabBar
        labels={tabs.list.map((_, i) => `タブ${i + 1}`)}
        idx={idx}
        onSelect={(i) => setTabs((t) => ({ ...t, idx: i }))}
        onAdd={() => setTabs((t) => ({ list: [...t.list, empty()], idx: t.list.length }))}
        // 複製は元のタブのすぐ右に入れて、そちらを開く
        onDuplicate={() => setTabs((t) => ({ list: [...t.list.slice(0, idx + 1), structuredClone(t.list[idx]), ...t.list.slice(idx + 1)], idx: idx + 1 }))}
        onRemove={
          tabs.list.length > 1
            ? () => window.confirm(`タブ${idx + 1}（編成と手順）を削除しますか？`) && setTabs((t) => ({ list: t.list.filter((_, k) => k !== idx), idx: Math.max(0, Math.min(idx, t.list.length - 2)) }))
            : undefined
        }
      />
      <QuestCalcTab key={idx} saved={tabs.list[idx]} setSaved={setSaved} state={state} update={update} />
    </div>
  )
}

function QuestCalcTab({
  saved,
  setSaved,
  state,
  update,
}: {
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
}) {
  /** クエストを選ぶポップアップ（開いたときのクエストを覚えておき、別のを選んだら閉じる） */
  const [questPicking, setQuestPicking] = useState<string | null>(null)
  const questRef = state.quest ? `${state.quest.questId}:${state.quest.phase}` : ''
  if (questPicking !== null && questPicking !== questRef) setQuestPicking(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const questKey = state.customWaves?.length ? `custom:${JSON.stringify(state.customWaves)}` : state.quest ? `${state.quest.questId}:${state.quest.phase}` : ''
  const quest = useAsync(async () => ({ key: questKey, quest: await loadQuest(state) }), [questKey])
  const q: QuestSpec | null = quest.data?.key === questKey ? quest.data.quest : null

  const base = useAsync(async () => {
    const [rel, basics, boards, mcs, equips] = await Promise.all([getRelations(), getBasicServants(), getClassBoards(), getMysticCodes(), getEquips()])
    return { rel, basics: new Map(basics.map((b) => [b.id, b])), boards, mcs, equips: new Map(equips.map((e) => [e.id, e])) }
  }, [])
  const codes = useAsync(getCommandCodes, [])
  const codeList = useMemo(() => codes.data ?? [], [codes.data])
  /** 手順のカードに、騎の札ごとのコマンドコード・カード強化を入れる */
  const withMods = (list: QcTurn[]): QcTurn[] =>
    list.map((t) => {
      const ks = effectiveKs(t.cards)
      return {
        ...t,
        cards: t.cards.map((c, i) => {
          if (c.card === 'np') return c
          const st = saved.members.find((m) => m.entry.uid === c.actor)?.cardSettings?.[`${c.card}${ks[i]}`]
          return { ...c, mod: cardModOf(st, codeList) }
        }),
      }
    })
  const svtIds = saved.members.map((m) => m.entry.svtId).join(',')
  const svts = useAsync(async () => new Map((await Promise.all(saved.members.map((m) => getServant(m.entry.svtId)))).map((s) => [s.id, s])), [svtIds])

  // 編成を計算用の形にする（サーヴァントのデータが揃うまでは null）
  const members = useMemo((): QcMember[] | null => {
    const d = base.data
    if (!d || !svts.data || saved.members.some((m) => !svts.data!.has(m.entry.svtId))) return null
    // クラススコアは登録した内容に、このタブで足したマスを重ねる
    const boards = classBoardInputs({ ...state, ...withExtra(state, d.boards, saved.classExtra ?? []) }, d.boards)
    return saved.members.map((m) => {
      const b = d.basics.get(m.entry.svtId)
      const spec = buildUnit(m.entry.uid, svts.data!.get(m.entry.svtId)!, toBuild(m.entry, state, b?.collectionNo), m.support, boards, b?.face)
      const equip = m.ce && !m.ce.virtual ? d.equips.get(m.ce.equipId) : undefined
      const ce = m.ce?.virtual ? virtualToSpec(m.ce.virtual) : equip ? buildCe(equip, m.ce!.mlb, m.ce!.level) : null
      return { uid: m.entry.uid, spec, ce, front: m.slot < 3, manual: m.manual }
    })
  }, [base.data, svts.data, saved.members, state, saved.classExtra])

  const mc = useMemo(() => {
    const found = saved.mc && base.data?.mcs.find((m) => m.id === saved.mc!.mcId)
    return found ? buildMc(found, saved.mc!.level) : null
  }, [base.data, saved.mc])

  const turns = useMemo(() => normalizeTurns(saved.quest === questKey ? saved.turns : [], q?.waves.length ?? 0), [saved.turns, saved.quest, questKey, q])

  const calcOptions = () => ({
    allowPunch: false,
    allowCrit: true,
    allowStar: true,
    starMode: saved.starMode ?? 'expected',
    allowInstantDeath: true,
    allowSupportSwapIn: true,
    allowBenchSkills: !!saved.extended,
    overkillOnKillingHit: state.settings.overkillOnKillingHit,
    randomRate: saved.rate,
  })

  const results = useMemo(() => {
    if (!q || !members?.length || !base.data) return null
    return runQuestCalc(members, mc, q, base.data.rel, calcOptions(), withMods(turns), saved.ignoreNp, saved.autoCrit !== false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, members, mc, base.data, turns, codeList, saved.members, saved.rate, saved.ignoreNp, saved.extended, state.settings.overkillOnKillingHit, saved.starMode, saved.autoCrit])

  /** 追加したばかりのターン（開くアニメーションを出す） */
  const [added, setAdded] = useState<string | null>(null)
  const wide = useWide()
  /** PC で右に詳細を出す場所 */
  const [side, setSide] = useState<HTMLElement | null>(null)
  const setTurns = (fn: (t: QcTurn[]) => QcTurn[]) => setSaved((s) => ({ ...s, quest: questKey, turns: fn(turns) }))

  const questModal = questPicking !== null && (
    <div className="modal-back" onClick={() => setQuestPicking(null)}>
      <div className="modal quest-modal" role="dialog" aria-label="クエストを選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>クエストを選ぶ</strong>
          <button onClick={() => setQuestPicking(null)}>閉じる</button>
        </div>
        <QuestTab state={state} update={update} startOpen />
      </div>
    </div>
  )

  if (!questKey)
    return (
      <>
        <p className="muted">クエストを選ぶ（または敵編成を手入力する）と、ここで手順を組めます。</p>
        <button onClick={() => setQuestPicking(questRef)}>クエストを選ぶ</button>
        {questModal}
      </>
    )

  const error = quest.error ?? base.error ?? svts.error
  /** 編成の枠どおりに並べる。枠が空いている場所のサポートは残す */
  const loadParty = (id: string) => {
    const preset = state.svtPresets?.find((p) => p.id === id)
    if (!preset || !base.data) return
    const loaded = slotEntries(state, preset, base.data.basics)
    if (saved.members.some((m) => !m.support) && !window.confirm(`編成「${preset.name}」を読み込みます。今の編成と手順は置き換わります。よろしいですか？`)) return
    setSaved((s) => {
      const supports = s.members.filter((m) => m.support && !loaded.some((x) => x.slot === m.slot))
      // 登録している内容は写して使う（ここでの変更は登録に影響しない）
      const members = loaded.map(({ slot, entry }): SavedMember => ({ slot, entry: { ...entry, uid: `q-${entry.svtId}-${Math.random().toString(36).slice(2, 8)}` }, support: false, ce: null, fromParty: preset.id }))
      return { ...s, turns: [], members: bySlot([...members, ...supports]) }
    })
  }
  /** このターン以前で、そのスキルを最後に使った手順（取り消せなければ null） */
  const findUse = (turn: number, actor: string | 'mc', slot: number): { turn: number; skill: number } | null => {
    for (let k = turn; k >= 0; k--) {
      const skill = turns[k].skills.findLastIndex((s) => s.actor === actor && s.slot === slot)
      if (skill >= 0) return saved.reuse === 'undoSameWave' && turns[k].wave !== turns[turn].wave ? null : { turn: k, skill }
    }
    return null
  }

  /**
   * i ターン目にスキルを足す。「使い直す」のときは、CT で使えなくなる分の使用（前のターン）と、
   * これを足したことで使えなくなる使用（後のターン）を手順から消す
   */
  const addSkill = (i: number, apply: (t: QcTurn) => QcTurn, actor: string | 'mc', slot: number) => {
    const before = turns[i].skills
    const withNew = apply(turns[i])
    let list = turns.map((t, k) => (k === i ? withNew : t))
    const added = withNew.skills.find((s) => !before.includes(s))
    if ((saved.reuse ?? 'move') === 'move' && added && q && members && base.data) {
      const run = (l: QcTurn[]) => runQuestCalc(members, mc, q, base.data!.rel, calcOptions(), withMods(l), saved.ignoreNp, saved.autoCrit !== false)
      const same = (s: QcSkill) => s.actor === actor && s.slot === slot
      const without = () => list.map((t, k) => (k === i ? { ...t, skills: t.skills.filter((s) => s !== added) } : t))
      const drop = (k: number, gone: QcSkill) => (list = list.map((t, n) => (n === k ? { ...t, skills: t.skills.filter((s) => s !== gone) } : t)))
      // CT が残っていれば、直前の使用を消す
      for (;;) {
        const r = run(without())[i]
        if (!((actor === 'mc' ? r.mcCooldowns[slot] : r.cooldowns[actor]?.[slot]) > 0)) break
        const k = list.findLastIndex((t, n) => n < i && t.skills.some(same))
        if (k < 0) break
        drop(k, list[k].skills.findLast(same)!)
      }
      // 後のターンで、この使用のせいで使えなくなったものを消す
      for (;;) {
        const old = without()
        const failed = new Set(run(old).flatMap((r, k) => old[k].skills.filter((_, n) => r.skillErrors[n])))
        const result = run(list)
        const k = list.findIndex((t, n) => n > i && t.skills.some((s, m) => same(s) && result[n].skillErrors[m] && !failed.has(s)))
        if (k < 0) break
        drop(k, list[k].skills.find((s, m) => same(s) && result[k].skillErrors[m] && !failed.has(s))!)
      }
    }
    setTurns(() => list)
  }

  return (
    <section className={`section ${wide ? 'qc-wide' : ''} ${saved.extended ? 'qc-ext' : ''}`}>
      <div className="qc-main">
      <div className="qc-top">
      {wide && <AffinityPanel field={q ? fieldLabels(q.fieldTraits) : []} />}
      <div className="qc-head">
      <div className="row wrap">
        <strong>{q?.name ?? '読み込み中…'}</strong>
        {!wide && !!q && fieldLabels(q.fieldTraits).length > 0 && <span className="qc-field">フィールド：{fieldLabels(q.fieldTraits).join('・')}</span>}
        <button className="mini" onClick={() => setQuestPicking(questRef)}>
          クエストを選ぶ
        </button>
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
      </div>
      <div className="row wrap">
        <span className="muted">スター発生</span>
        <span className="calc-seg qc-rate">
          {([['sure', '確定'], ['expected', '期待値'], ['max', '最大']] as const).map(([v, l]) => (
            <button key={v} className={(saved.starMode ?? 'expected') === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, starMode: v }))}>
              {l}
            </button>
          ))}
        </span>
      </div>
      <div className="row wrap">
        <button className="danger mini" onClick={() => setTurns((t) => normalizeTurns([], q?.waves.length ?? t.length))}>
          手順をすべてクリア
        </button>
        {!!state.svtPresets?.length && (
          <select aria-label="編成を読み込む" value="" onChange={(ev) => loadParty(ev.target.value)} disabled={!base.data}>
            <option value="">編成を読み込む…</option>
            {state.svtPresets.map((p) => {
              const n = slotsOf(p).filter((x) => x !== null).length
              return (
                <option key={p.id} value={p.id} disabled={!n}>
                  {p.name}（{n ? `枠 ${n} 騎` : '枠が空'}）
                </option>
              )
            })}
          </select>
        )}
        <button
          className="danger mini"
          disabled={!saved.members.length}
          onClick={() => window.confirm('編成と手順をすべて消しますか？') && setSaved((s) => ({ ...s, members: [], turns: [] }))}
        >
          編成をクリア
        </button>
        <button className="mini" onClick={() => setSettingsOpen(true)}>
          クエスト計算設定
        </button>
      </div>
      {error && <p className="error">読み込み失敗: {error}</p>}

      <Party state={state} update={update} saved={saved} setSaved={setSaved} data={base.data}
        cost={members && planCost({ units: members.map((m) => m.spec), ces: members.map((m) => m.ce) })}
        side={wide ? side : null}
        beside={
          <div className="qc-options">
            <label className="qc-ignore">
              <input type="checkbox" checked={saved.ignoreNp} onChange={(ev) => setSaved((s) => ({ ...s, ignoreNp: ev.target.checked }))} />
              NPを無視して宝具を打てるようにする
            </label>
            <label className="qc-ignore">
              <input type="checkbox" checked={saved.showBuffs !== false} onChange={(ev) => setSaved((s) => ({ ...s, showBuffs: ev.target.checked }))} />
              バフを表示
            </label>
            <label className="qc-ignore">
              <input type="checkbox" checked={saved.reserve !== false} onChange={(ev) => setSaved((s) => ({ ...s, reserve: ev.target.checked }))} />
              スキル使用予約
            </label>
            <label className="qc-ignore" title="控えも含めた 6 騎のスキルを使える（ゲームには無い使い方）">
              <input type="checkbox" checked={!!saved.extended} onChange={(ev) => setSaved((s) => ({ ...s, extended: ev.target.checked }))} />
              拡張モード
            </label>
            <label className="qc-ignore">
              説明の表示
              <select value={saved.tip ?? 'now'} onChange={(ev) => setSaved((s) => ({ ...s, tip: ev.target.value as Saved['tip'] }))}>
                <option value="now">即</option>
                <option value="slow">少し遅れて</option>
                <option value="off">なし</option>
              </select>
            </label>
          </div>
        }
      />

      {!saved.members.length && <p className="muted">「＋」をタップしてサーヴァントを編成すると、手順を組めます。</p>}
      </div>
      </div>
      {q &&
        members &&
        results &&
        results.map((r, i) => (
          <TurnView
            key={turns[i].id}
            wide={wide}
            ignoreNp={saved.ignoreNp}
            extended={!!saved.extended}
            showBuffs={saved.showBuffs !== false}
            showAoeTotal={saved.showAoeTotal !== false}
            autoCrit={saved.autoCrit !== false}
            hitTip={saved.hitTip !== false}
            moveUsed={(saved.reuse ?? 'move') === 'move'}
            reservedAt={(actor, slot) => {
              if (saved.reserve === false) return null
              const later = turns.slice(i + 1).find((t) => t.skills.some((s) => s.actor === actor && s.slot === slot))
              return later ? later.wave + 1 : null
            }}
            onUse={(apply, actor, slot) => addSkill(i, apply, actor, slot)}
            fresh={added === turns[i].id}
            onShown={() => setAdded(null)}
            quest={q}
            turn={turns[i]}
            no={turns.slice(0, i).filter((t) => t.wave === turns[i].wave).length + 1}
            count={turns.filter((t) => t.wave === turns[i].wave).length}
            result={r}
            members={members}
            saved={saved.members}
            mcSkills={mc?.skills ?? []}
            mcIcon={mc?.icon}
            onChange={(fn) => setTurns((list) => list.map((t, k) => (k === i ? fn(t) : t)))}
            onAdd={() => {
              const id = `t${Date.now().toString(36)}`
              setAdded(id)
              setTurns((list) => [...list.slice(0, i + 1), { id, wave: turns[i].wave, skills: [], cards: [], target: r.target }, ...list.slice(i + 1)])
            }}
            onRemove={() => setTurns((list) => list.filter((_, k) => k !== i))}
            canUndo={(actor, slot) => findUse(i, actor, slot) !== null}
            codes={codeList}
            onCardSetting={(uid, key, setting) =>
              setSaved((sv) => ({
                ...sv,
                members: sv.members.map((m) => {
                  if (m.entry.uid !== uid) return m
                  const rest = { ...m.cardSettings }
                  if (setting) rest[key] = setting
                  else delete rest[key]
                  return { ...m, cardSettings: rest }
                }),
              }))
            }
            onMoveStep={(kind, index, toId) =>
              setTurns((list) => {
                const to = list.find((t) => t.id === toId)
                const from = list[i]
                if (!to) return list
                if (kind === 'cards') {
                  if (to.cards.length >= 3) return list
                  const card = from.cards[index]
                  return list.map((t) => (t === from ? { ...t, cards: t.cards.filter((_, k) => k !== index) } : t === to ? { ...t, cards: [...t.cards, card] } : t))
                }
                const skill = { ...from.skills[index], enemy: to.target }
                return list.map((t) => (t === from ? { ...t, skills: t.skills.filter((_, k) => k !== index) } : t === to ? { ...t, skills: [...t.skills, skill] } : t))
              })
            }
            onUndo={(actor, slot) => {
              const at = findUse(i, actor, slot)
              if (at) setTurns((list) => list.map((t, k) => (k === at.turn ? { ...t, skills: t.skills.filter((_, j) => j !== at.skill) } : t)))
            }}
          />
        ))}
      <p className="muted">
        配られるカードは考えず、前衛の宝具と持っているカードから自由に選びます。敵の攻撃やスキルはありません。スターの配られ方（誰のカードに集まるか）は考えません。
      </p>
      </div>
      {wide && <aside className="qc-side" ref={setSide} />}
      {questModal}
      {saved.tip !== 'off' && <Tips delay={saved.tip === 'slow' ? 600 : 0} />}
      {settingsOpen && (
        <div className="modal-back" onClick={() => setSettingsOpen(false)}>
          <div className="modal" role="dialog" aria-label="クエスト計算設定" onClick={(ev) => ev.stopPropagation()}>
            <div className="modal-head">
              <strong>クエスト計算設定</strong>
              <button onClick={() => setSettingsOpen(false)}>閉じる</button>
            </div>
            <label className="qc-setting">
              <span>
                <b>ほかのターンで使ったスキルを押したとき</b>
                <select value={saved.reuse ?? 'move'} onChange={(ev) => setSaved((s) => ({ ...s, reuse: ev.target.value as Saved['reuse'] }))}>
                  <option value="move">このターンで使う（前の使用は手順から自動で削除）</option>
                  <option value="undo">前の使用を取り消す</option>
                  <option value="undoSameWave">前の使用を取り消す（使ったWaveの枠でだけ）</option>
                </select>
                <small className="muted">後のターンで使う予定（薄い表示）のスキルを押したときも、「このターンで使う」なら CT が足りない方の使用を削除します。</small>
              </span>
            </label>
            <label className="qc-check">
              <input type="checkbox" checked={saved.showAoeTotal !== false} onChange={(ev) => setSaved((s) => ({ ...s, showAoeTotal: ev.target.checked }))} />
              全体宝具の全体ダメージも表示する
            </label>
            <label className="qc-check">
              <input type="checkbox" checked={saved.autoCrit !== false} onChange={(ev) => setSaved((s) => ({ ...s, autoCrit: ev.target.checked }))} />
              星の数が 50 以上（端数切捨て）のとき、手順のクリ殴りにチェックを入れる
            </label>
            <label className="qc-check">
              <input type="checkbox" checked={saved.hitTip !== false} onChange={(ev) => setSaved((s) => ({ ...s, hitTip: ev.target.checked }))} />
              カードの説明チップにヒット数を記載
            </label>
            <div className="qc-class-score">
              <b>クラススコア（このタブだけ追加）</b>
              <small className="muted">「クラススコア」タブで登録したマスは最初から反映されています。一時的に伸ばしたいマスを押してください。</small>
              {!!saved.classExtra?.length && (
                <button className="mini" onClick={() => setSaved((s) => ({ ...s, classExtra: undefined }))}>
                  追加した {saved.classExtra.length} マスを戻す
                </button>
              )}
              {base.data && (
                <ClassScoreBoards
                  boards={base.data.boards}
                  open={new Set([...openSquares(state, base.data.boards), ...(saved.classExtra ?? [])])}
                  fixed={openSquares(state, base.data.boards)}
                  onSet={(b, ids, on) => {
                    const keys = ids.map((id) => squareKey(b.id, id))
                    setSaved((s) => ({ ...s, classExtra: on ? [...new Set([...(s.classExtra ?? []), ...keys])] : (s.classExtra ?? []).filter((x) => !keys.includes(x)) }))
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

type PartyData = {
  basics: Map<number, BasicServant>
  mcs: MysticCodeSummary[]
  equips: Map<number, EquipSummary>
}

/** 手順から、いなくなった騎のスキル・カードを消す */
function dropUnit(turns: QcTurn[], uid: string): QcTurn[] {
  return turns.map((t) => ({
    ...t,
    skills: t.skills.filter((s) => s.actor !== uid && s.target !== uid && s.swapIn !== uid),
    cards: t.cards.filter((c) => c.actor !== uid),
  }))
}

function Party({
  state,
  update,
  saved,
  setSaved,
  data,
  side,
  beside,
  cost,
}: {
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
  /** サーヴァントを選ぶポップアップ（開いたときに選んでいる枠の番号） */
  const [picking, setPicking] = useState<number | null>(null)
  const [cePicking, setCePicking] = useState<string | null>(null)
  const [mcPicking, setMcPicking] = useState(false)
  /** 礼装の複製元（複製先の礼装枠をタップする待ち） */
  const [copyFrom, setCopyFrom] = useState<string | null>(null)
  /** 礼装枠のタップ：複製待ちなら複製、そうでなければ礼装を選ぶ */
  const ceTap = (m: SavedMember) => {
    const src = copyFrom ? saved.members.find((x) => x.entry.uid === copyFrom) : undefined
    if (src && src.entry.uid !== m.entry.uid) {
      patchMember(m.entry.uid, (x) => ({ ...x, ce: src.ce && { ...src.ce, virtual: src.ce.virtual && { ...src.ce.virtual } } }))
      setCopyFrom(null)
    } else {
      setCopyFrom(null)
      setCePicking(m.entry.uid)
    }
  }
  const patchMember = (uid: string, fn: (m: SavedMember) => SavedMember) => setSaved((s) => ({ ...s, members: s.members.map((m) => (m.entry.uid === uid ? fn(m) : m)) }))

  const pick = (slot: number, b: BasicServant, source: PickSource, registered?: ServantEntry) => {
    const uid = `q-${b.id}-${Math.random().toString(36).slice(2, 8)}`
    // 登録している内容は写して使う（ここでの変更は登録に影響しない）
    const entry = registered ? { ...registered, uid } : { ...newServantEntry(b.id, false, defaultNpLevel(b, state.addDefaults), b.rarity), uid }
    const support = source === 'supports'
    const supportCe = support && registered?.ceId ? { equipId: registered.ceId, mlb: true } : null
    const old = saved.members.find((m) => m.slot === slot)
    setSaved((s) => {
      const prev = s.members.find((m) => m.slot === slot)
      const member = { slot, entry, support, ce: supportCe ?? prev?.ce ?? null }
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
  const swapSlots = (from: number, to: number) => setSaved((s) => ({ ...s, members: bySlot(s.members.map((m) => (m.slot === from ? { ...m, slot: to } : m.slot === to ? { ...m, slot: from } : m))) }))
  const removeMember = (uid: string) => {
    setSaved((s) => ({ ...s, turns: dropUnit(s.turns, uid), members: s.members.filter((x) => x.entry.uid !== uid) }))
    setOpen(null)
  }
  const setCe = (ce: SavedCe | null) => {
    if (cePicking) patchMember(cePicking, (m) => ({ ...m, ce }))
    setCePicking(null)
  }
  /** ドラッグで入れ替える（from / to は枠の番号）：顔は騎ごと（礼装も一緒に動く）、礼装は礼装だけ */
  const drop = (kind: DragKind, from: number, to: number, copy: boolean) =>
    setSaved((s) => {
      const a = s.members.find((m) => m.slot === from)
      const b = s.members.find((m) => m.slot === to)
      if (!a || from === to) return s
      const members = s.members.map((m) => {
        // Ctrl / Alt / Shift を押したまま礼装をドロップすると、複製（元の礼装は残る）
        if (kind === 'ce' && copy) return b && m === b ? { ...m, ce: a.ce && { ...a.ce, virtual: a.ce.virtual && { ...a.ce.virtual } } } : m
        if (kind === 'ce') return b && m === a ? { ...m, ce: b.ce } : b && m === b ? { ...m, ce: a.ce } : m
        return m === a ? { ...m, slot: to } : m === b ? { ...m, slot: from } : m
      })
      return { ...s, members: bySlot(members) }
    })
  const { drag, handlers, moved } = useSlotDrag(drop)
  const current = saved.members.find((m) => m.entry.uid === open)
  const basic = (id: number) => data?.basics.get(id)
  /** 所持の登録との違い（サポートは対象外） */
  const diffOf = (m: SavedMember) => (m.support ? null : diffFromOwned(state.owned, m.entry))
  const diffNotice = (m: SavedMember) => {
    const diff = diffOf(m)
    if (!diff) return null
    const name = basic(m.entry.svtId)?.name ?? String(m.entry.svtId)
    const kept = m.kept === diff.sig
    /** 読み込み元の編成に、この値（null なら所持の値）を覚えさせる */
    const saveToParty = (override: Partial<ServantEntry> | null) =>
      update((s) => ({
        ...s,
        svtPresets: s.svtPresets?.map((p) =>
          p.id === m.fromParty
            ? { ...p, members: p.members.map((x) => (x.svtId !== m.entry.svtId ? x : override ? { ...x, override: { ...x.override, ...override } } : { svtId: x.svtId })) }
            : p,
        ),
      }))
    return (
      <OwnedDiffNotice
        key={m.entry.uid}
        name={name}
        diff={diff}
        onReset={() => patchMember(m.entry.uid, (x) => ({ ...x, entry: resetToOwned(x.entry, diff), kept: undefined }))}
        onUpdate={() => {
          update((s) => updateOwned(s, m.entry, diff, data?.basics))
          if (m.fromParty) saveToParty(null)
        }}
        onKeep={
          kept
            ? undefined
            : () => {
                if (m.fromParty) saveToParty(changedValues(m.entry, diff))
                patchMember(m.entry.uid, (x) => ({ ...x, kept: diff.sig }))
              }
        }
      />
    )
  }
  const equip = (ce: SavedCe | null) => (ce ? data?.equips.get(ce.equipId) : undefined)
  const mc = data?.mcs.find((m) => m.id === saved.mc?.mcId)
  const maxCost = state.settings.maxCost > 0 ? state.settings.maxCost : Infinity
  /** 礼装に重ねると出る「1」「上限」（上限は今の凸数の上限） */
  const ceLevelPop = (m: SavedMember) => {
    const e = equip(m.ce)
    const caps = e && ceLevelCaps(e)
    if (!e || !caps || !m.ce) return null
    const limit = m.ce.limit ?? (m.ce.mlb ? 4 : 0)
    const level = m.ce.level ?? defaultCeLevel(e, m.ce.mlb)
    return (
      <span className="ce-pop">
        <span>
          {([['1', 1], [`上限${caps[limit]}`, caps[limit]]] as const).map(([l, lv]) => (
            <button key={l} type="button" className={`mini ${level === lv ? 'active' : ''}`} onClick={() => patchMember(m.entry.uid, (x) => ({ ...x, ce: x.ce && { ...x.ce, level: lv } }))}>
              {l}
            </button>
          ))}
        </span>
      </span>
    )
  }
  /** 装備中の礼装の凸数とレベル */
  const ceInputs = (m: SavedMember) => {
    const v = m.ce?.virtual
    if (v) {
      const set = (p: Partial<VirtualCe>) => patchMember(m.entry.uid, (x) => ({ ...x, ce: x.ce && { ...x.ce, virtual: { ...v, ...p } } }))
      return (
        <div className="qc-ce-row">
          <span className="muted">仮想礼装（{VIRTUAL_LABEL[v.kind]}）</span>
          {v.kind !== 'np' && (
            <label>
              ATK
              <NumberInput value={v.atk} min={0} max={VIRTUAL_ATK} width={60} title="仮想礼装の ATK" onChange={(n) => set({ atk: n })} />
            </label>
          )}
          {v.kind !== 'atk' && (
            <label>
              開始NP
              <NumberInput value={v.np} min={0} max={100} width={52} title="開始時の NP（%）" onChange={(n) => set({ np: n })} />%
            </label>
          )}
          {v.kind === 'free' &&
            ([['atkUp', '攻撃力'], ['cardUp', 'カード性能'], ['npUp', '宝具威力']] as const).map(([k, l]) => (
              <label key={k}>
                {l}
                <NumberInput value={v[k] ?? 0} min={0} max={400} width={52} title={`${l}アップ（%）`} onChange={(n) => set({ [k]: n })} />%
              </label>
            ))}
        </div>
      )
    }
    const e = equip(m.ce)
    if (!m.ce || !e) return null
    const caps = ceLevelCaps(e)
    const limit = m.ce.limit ?? (m.ce.mlb ? 4 : 0)
    const level = m.ce.level ?? defaultCeLevel(e, m.ce.mlb)
    const set = (n: number, lv: number) => patchMember(m.entry.uid, (x) => ({ ...x, ce: x.ce && { ...x.ce, limit: n, mlb: n === 4, level: lv } }))
    const setLevel = (v: number) => set(Math.max(limit, ceLimitForLevel(e, v)), v)
    return (
      <div className="qc-ce-row">
        <span className="muted">礼装</span>
        {caps && (
          <>
            <LimitStars value={limit} onChange={(n) => set(n, Math.min(level, caps[n]))} />
            <span className="ce-level">
              Lv
              <DigitLevel value={level} min={1} max={caps[4]} title="概念礼装のレベル" onChange={setLevel} />
              {ceLevelPop(m)}
            </span>
          </>
        )}
        <span className="qc-atk">ATK {ceAtk(e, limit === 4, level).toLocaleString()}</span>
      </div>
    )
  }
  const editor = (m: SavedMember) => (
    <div className="qc-editor">
      <div className="qc-row">
        <label>
          <input type="checkbox" checked={m.support} onChange={(ev) => patchMember(m.entry.uid, (x) => ({ ...x, support: ev.target.checked }))} />
          サポート
        </label>
        <label title="グランドサーヴァントに指定している（ATK +1000。自分の騎はクラス枠ごとに 1 騎）">
          <input type="checkbox" checked={!!m.entry.grand} onChange={(ev) => patchMember(m.entry.uid, (x) => ({ ...x, entry: { ...x.entry, grand: ev.target.checked } }))} />
          グランド
        </label>
        {m.ce && (
          <button className={`mini ${copyFrom === m.entry.uid ? 'active' : ''}`} data-tip="この礼装を別の騎にも付ける（複製先の礼装枠をタップ。礼装をドラッグするとき Ctrl / Alt / Shift を押しても複製）" onClick={() => setCopyFrom((c) => (c === m.entry.uid ? null : m.entry.uid))}>
            礼装を複製
          </button>
        )}
        {!side && (
          <button className="mini" onClick={() => setOpen(null)}>
            閉じる
          </button>
        )}
      </div>
      {m.kept !== undefined && m.kept === diffOf(m)?.sig && diffNotice(m)}
      {copyFrom === m.entry.uid && <small className="muted">複製先の礼装枠をタップしてください（もう一度「礼装を複製」で中止）。</small>}
      <ServantFields
        entry={m.entry}
        servant={basic(m.entry.svtId)}
        defaultNpSeconds={state.settings.defaultNpSeconds}
        showVariants
        icons
        otherGrand={
          m.support
            ? undefined
            : grandRival(saved.members.filter((x) => !x.support && x.entry.uid !== m.entry.uid).map((x) => x.entry), basic(m.entry.svtId), data?.basics)
        }
        ceRow={ceInputs(m)}
        onFaceClick={() => setPicking(m.slot)}
        underFace={
          <span className="ce-wrap">
            {/* 「1・上限」が出る礼装には説明チップを出さない（重なるため） */}
            <button className="qc-ce" data-tip={equip(m.ce) ? undefined : m.ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[m.ce.virtual.kind]}）` : '概念礼装を選ぶ'} aria-label={equip(m.ce)?.name ?? '概念礼装を選ぶ'} onClick={() => ceTap(m)}>
              {equip(m.ce)?.face ? <img className="ce-img" src={equip(m.ce)!.face} alt={equip(m.ce)!.name} /> : <span className="ce-img ce-none">{m.ce?.virtual ? '仮想' : m.ce ? '礼装' : '礼装なし'}</span>}
            </button>
            {m.ce?.mlb && <img className="ce-star" src={starOn} alt="限凸" />}
            {ceLevelPop(m)}
          </span>
        }
        belowAppends={
          <details className="manual-all">
            <summary>手動のバフ・デバフ（全Wave）{m.manual && <small>（{Object.keys(m.manual).length} 件）</small>}</summary>
            <ManualBuffs items={MANUAL_ALLY} values={m.manual} onChange={(v) => patchMember(m.entry.uid, (x) => ({ ...x, manual: v }))} />
          </details>
        }
        onPatch={(p) => patchMember(m.entry.uid, (x) => ({ ...x, entry: { ...x.entry, ...p } }))}
        onDelete={() => removeMember(m.entry.uid)}
      />
      {side && <ServantInfo key={m.entry.uid} svtId={m.entry.svtId} entry={m.entry} />}
    </div>
  )

  const mcCell = (
    <td key="mc" className="mc-cell">
      <button className="qc-mc" data-tip={mc?.name ?? 'マスター礼装を選ぶ'} onClick={() => setMcPicking(true)}>
        {mc?.icon ? <img className="mc-icon" src={mc.icon} alt={mc.name} width={36} height={36} /> : <small>{mc ? mc.name : 'なし'}</small>}
      </button>
      {saved.mc && <small className="muted">Lv{saved.mc.level}</small>}
    </td>
  )

  return (
    <>
      <div className="qc-party-row">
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
                          {...handlers('svt', i, basic(m.entry.svtId)?.face)}
                          onClick={() => !moved() && setPicking(m.slot)}
                        >
                          <Face src={basic(m.entry.svtId)?.face} size={52} />
                        </button>
                        {m.support && <span className="tag">サポ</span>}
                        {diffOf(m) && <span className="diff-mark" title="所持サーヴァントの登録と一部違います">⚠</span>}
                        <button className="qc-remove" aria-label={`${SLOT_LABEL[i]}を外す`} onClick={() => removeMember(m.entry.uid)}>
                          ×
                        </button>
                        <div className="ce-wrap">
                          <button className="qc-ce" data-tip={e?.name ?? (m.ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[m.ce.virtual.kind]}）` : '概念礼装を選ぶ')} {...handlers('ce', i, e?.face)} onClick={() => !moved() && ceTap(m)}>
                            {e?.face ? <img className="ce-img" src={e.face} alt={e.name} draggable={false} /> : <span className="ce-img ce-none">{m.ce?.virtual ? '仮想' : m.ce ? '礼装' : '礼装なし'}</span>}
                          </button>
                          {m.ce?.mlb && <img className="ce-star" src={starOn} alt="限凸" />}
                          {m.ce && (
                            <button
                              className="qc-remove qc-remove-ce"
                              aria-label={`${SLOT_LABEL[i]}の概念礼装を外す`}
                              onClick={() => {
                                if (copyFrom === m.entry.uid) setCopyFrom(null)
                                patchMember(m.entry.uid, (x) => ({ ...x, ce: null }))
                              }}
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
                      <button className="qc-empty" aria-label={`${SLOT_LABEL[i]}にサーヴァントを追加`} onClick={() => setPicking(i)}>
                        ＋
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
      {saved.members.filter((m) => diffOf(m) && m.kept !== diffOf(m)!.sig).map(diffNotice)}
      {saved.members.some((m) => diffOf(m) && m.kept === diffOf(m)!.sig) && (
        <p className="error small">
          ⚠ 所持サーヴァントの登録と一部違う値で計算しています（
          {saved.members
            .filter((m) => diffOf(m) && m.kept === diffOf(m)!.sig)
            .map((m) => basic(m.entry.svtId)?.name ?? m.entry.svtId)
            .join('・')}
          ）。戻すときは、その騎の詳細を開いてください。
        </p>
      )}

      {drag &&
        createPortal(
          <div className={`qc-ghost ${drag.kind}`} style={{ left: drag.x, top: drag.y }}>
            {drag.image ? <img src={drag.image} alt="" /> : drag.kind === 'ce' ? '礼装' : '騎'}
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
                <h5>{label}</h5>
                {m ? (
                  editor(m)
                ) : (
                  <button className="qc-add" onClick={() => setPicking(i)}>
                    ＋ サーヴァントを追加
                  </button>
                )}
              </div>
            )
          }),
          side,
        )}

      {picking !== null && (
        <SlotPicker
          initial={picking}
          slots={SLOT_LABEL.map((_, i) => {
            const m = saved.members.find((x) => x.slot === i)
            return m ? { svtId: m.entry.svtId, support: m.support } : null
          })}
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
      {cePicking && (
        <CePickerModal
          current={saved.members.find((m) => m.entry.uid === cePicking)?.ce?.equipId}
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
          onClose={() => setCePicking(null)}
        />
      )}
      {mcPicking && (
        <div className="modal-back" onClick={() => setMcPicking(false)}>
          <div className="modal" role="dialog" aria-label="マスター礼装を選ぶ" onClick={(ev) => ev.stopPropagation()}>
            <div className="modal-head">
              <strong>マスター礼装を選ぶ</strong>
              <button onClick={() => setMcPicking(false)}>閉じる</button>
            </div>
            {saved.mc && (
              <label className="qc-row">
                レベル
                <select value={saved.mc.level} onChange={(ev) => setSaved((s) => ({ ...s, mc: s.mc && { ...s.mc, level: Number(ev.target.value) } }))}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      Lv{i + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="qc-mc-list">
              <button
                onClick={() => {
                  setSaved((s) => ({ ...s, mc: null }))
                  setMcPicking(false)
                }}
              >
                なし
              </button>
              {data?.mcs.map((m) => (
                <button
                  key={m.id}
                  className={saved.mc?.mcId === m.id ? 'on' : ''}
                  onClick={() => {
                    setSaved((s) => ({ ...s, mc: { mcId: m.id, level: s.mc?.level ?? state.mcs.find((x) => x.mcId === m.id)?.level ?? 10 } }))
                    setMcPicking(false)
                  }}
                >
                  <span className="qc-mc-name">
                    {m.icon && <img src={m.icon} alt="" width={36} height={36} loading="lazy" />}
                    <b>{m.name}</b>
                  </span>
                  <McSkills skills={m.skills} level={saved.mc?.level ?? state.mcs.find((x) => x.mcId === m.id)?.level ?? 10} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

type DragKind = 'svt' | 'ce'
interface Drag {
  kind: DragKind
  from: number
  over: number | null
  image?: string
  x: number
  y: number
}

/** 指・マウスのドラッグで枠を入れ替える。少し動かすまではドラッグにせず、タップはそのまま押せる */
function useSlotDrag(onDrop: (kind: DragKind, from: number, to: number, copy: boolean) => void) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const start = useRef<{ x: number; y: number; dragging: boolean; over: number | null } | null>(null)
  const dragged = useRef(false)
  const slotAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-slot]')
    return el ? Number(el.getAttribute('data-slot')) : null
  }
  const end = () => {
    start.current = null
    setDrag(null)
  }
  const handlers = (kind: DragKind, from: number, image?: string) => ({
    onPointerDown: (ev: PointerEvent<HTMLElement>) => {
      if (ev.button !== 0) return
      dragged.current = false
      start.current = { x: ev.clientX, y: ev.clientY, dragging: false, over: null }
      ev.currentTarget.setPointerCapture(ev.pointerId)
    },
    onPointerMove: (ev: PointerEvent<HTMLElement>) => {
      const p = start.current
      if (!p) return
      if (!p.dragging && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 8) return
      p.dragging = true
      dragged.current = true
      p.over = slotAt(ev.clientX, ev.clientY)
      setDrag({ kind, from, over: p.over, image, x: ev.clientX, y: ev.clientY })
    },
    onPointerUp: (ev: PointerEvent<HTMLElement>) => {
      const p = start.current
      if (p?.dragging && p.over !== null) onDrop(kind, from, p.over, ev.ctrlKey || ev.altKey || ev.shiftKey)
      end()
    },
    onPointerCancel: end,
  })
  /** 直前の操作がドラッグだったか（ドラッグの後の click は無視する） */
  const moved = () => dragged.current
  return { drag, handlers, moved }
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** 手順の行をドラッグして並べ替える。ボタンやチェックの上からは始めない */
function useListDrag(onMove: (from: number, to: number) => void, onOutside?: (from: number, x: number, y: number) => boolean) {
  const [state, setState] = useState<{ from: number; over: number; dx: number; dy: number; shift: number; settle?: boolean } | null>(null)
  const start = useRef<{ from: number; x: number; y: number; over: number; dragging: boolean; rects: DOMRect[] } | null>(null)
  const busy = useRef(false)
  const list = useId()
  const item = (i: number, className: string) => {
    let move: string | undefined
    if (state) {
      const { from, over, shift } = state
      if (i === from) move = `translate(${state.dx}px, ${state.dy}px)`
      // つかんだ行が入る場所を空けるように、間の行をずらす
      else if (i > from && i <= over) move = `translateY(${-shift}px)`
      else if (i < from && i >= over) move = `translateY(${shift}px)`
      else move = 'translateY(0)'
    }
    return {
      className: `${className} ${state && (i !== state.from || state.settle) ? 'qc-shift' : ''}`,
      style: move ? { transform: move } : undefined,
      'data-list': list,
      'data-held': state?.from === i ? true : undefined,
      onPointerDown: (ev: PointerEvent<HTMLElement>) => {
        if (busy.current || ev.button !== 0 || (ev.target as Element).closest('button, input, label')) return
        const rows = ev.currentTarget.parentElement!.querySelectorAll(`[data-list="${list}"]`)
        start.current = { from: i, x: ev.clientX, y: ev.clientY, over: i, dragging: false, rects: [...rows].map((e) => e.getBoundingClientRect()) }
        ev.currentTarget.setPointerCapture(ev.pointerId)
      },
      onPointerMove: (ev: PointerEvent<HTMLElement>) => {
        const p = start.current
        if (!p || (!p.dragging && Math.abs(ev.clientY - p.y) < 6)) return
        p.dragging = true
        const me = p.rects[p.from]
        const dy = ev.clientY - p.y
        const center = me.top + me.height / 2 + dy
        p.over = p.rects.filter((r, j) => j !== p.from && r.top + r.height / 2 < center).length
        const gap = p.rects.length > 1 ? p.rects[1].top - p.rects[0].bottom : 0
        const z = me.height / ev.currentTarget.offsetHeight || 1
        setState({ from: p.from, over: p.over, dx: (ev.clientX - p.x) / z, dy: dy / z, shift: (me.height + gap) / z })
      },
      onPointerUp: (ev: PointerEvent<HTMLElement>) => {
        const p = start.current
        start.current = null
        if (!p?.dragging) return setState(null)
        // 別のターンの手順の上で離したら、そのターンへ移す
        if (onOutside?.(p.from, ev.clientX, ev.clientY)) return setState(null)
        const z = p.rects[p.from].height / ev.currentTarget.offsetHeight || 1
        // 空けた場所へ滑り込ませてから、並びを入れ替える
        const me = p.rects[p.from]
        const to = p.rects[p.over]
        busy.current = true
        setState((s) => s && { ...s, dx: 0, dy: (p.over > p.from ? to.bottom - me.bottom : to.top - me.top) / z, settle: true })
        window.setTimeout(() => {
          busy.current = false
          if (p.over !== p.from) onMove(p.from, p.over)
          setState(null)
        }, 180)
      },
      onPointerCancel: () => {
        start.current = null
        setState(null)
      },
    }
  }
  return { item }
}

interface Choosing {
  actor: string | 'mc'
  slot: number
  orderChange: boolean
  /** 選択式のスキル：まず効果を選ぶ */
  choice?: boolean
  /** 選んだ効果（対象を選ぶ前） */
  pick?: number
  /** 手順の何番目の選択を変えるか（新しく使うときは無し） */
  edit?: number
  /** 交代で下がった騎のスキル（交代より前に入れる） */
  before?: boolean
  /** オーダーチェンジで下げる前衛と、出す控え */
  out?: string
  sub?: string
}

/** 1 行に収まらない文は、収まる大きさまで文字を小さくする */
function FitLine({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      // 文字の大きさ（高さ）はそろえ、1 行に収まらない行は横幅だけ詰める
      el.style.width = el.style.transform = ''
      let scale = 1
      // 丸めで少しはみ出すことがあるので、収まるまで繰り返す
      for (let i = 0; i < 4 && el.clientWidth > 0 && el.scrollWidth > el.clientWidth; i++) {
        scale *= (el.clientWidth / el.scrollWidth) * (i ? 0.99 : 1)
        el.style.width = `${100 / scale}%`
        el.style.transform = `scaleX(${scale})`
      }
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el.parentElement!)
    return () => watch.disconnect()
  })
  return (
    <span ref={ref} className={className}>
      {children}
    </span>
  )
}

/** スターの数（期待値は小数 1 桁まで） */
const starText = (n: number) => String(Math.floor(n * 10 + 1e-6) / 10)

/** 宝具の範囲（手順に出す） */
function npKind(u: UnitSpec | undefined): string {
  if (!u?.np.damaging) return '補助'
  return u.np.aoe ? '全体' : '単体'
}

function TurnView({
  wide,
  ignoreNp,
  extended,
  showBuffs,
  showAoeTotal,
  autoCrit,
  hitTip,
  moveUsed,
  reservedAt,
  onUse,
  fresh,
  onShown,
  quest,
  turn,
  no,
  count,
  result: r,
  members,
  saved,
  mcSkills,
  mcIcon,
  onChange,
  onAdd,
  onRemove,
  canUndo,
  onUndo,
  onMoveStep,
  codes,
  onCardSetting,
}: {
  codes: CommandCodeSummary[]
  /** 騎の札ごとのコマンドコード・カード強化を変える（null で消す） */
  onCardSetting: (uid: string, key: string, setting: CardSetting | null) => void
  /** 手順の行を別のターンへ移す（kind = スキル / カード、index = そのターンでの位置、toId = 移し先のターン） */
  onMoveStep: (kind: 'skills' | 'cards', index: number, toId: string) => void
  wide: boolean
  ignoreNp: boolean
  /** 控えのスキルも使える */
  extended: boolean
  showBuffs: boolean
  showAoeTotal: boolean
  autoCrit: boolean
  hitTip: boolean
  /** 使ったスキルを押すと、このターンで使い直す */
  moveUsed: boolean
  /** 後のターンで使う予定なら、その Wave の番号 */
  reservedAt: (actor: string | 'mc', slot: number) => number | null
  onUse: (apply: (t: QcTurn) => QcTurn, actor: string | 'mc', slot: number) => void
  fresh: boolean
  onShown: () => void
  quest: QuestSpec
  turn: QcTurn
  no: number
  count: number
  result: QcTurnResult
  members: QcMember[]
  saved: SavedMember[]
  mcSkills: SkillSpec[]
  mcIcon?: string
  onChange: (fn: (t: QcTurn) => QcTurn) => void
  onAdd: () => void
  onRemove: () => void
  canUndo: (actor: string | 'mc', slot: number) => boolean
  onUndo: (actor: string | 'mc', slot: number) => void
}) {
  const [choosing, setChoosing] = useState<Choosing | null>(null)
  // 選択欄の外を押したら、やめる
  const chooser = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!choosing) return
    const down = (e: globalThis.PointerEvent) => !chooser.current?.contains(e.target as Node) && setChoosing(null)
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [choosing])
  /** カードの右クリックメニュー：その騎のその札（uid・色・何枚目）のコマンドコード・カード強化 */
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; uid: string; card: CardType; k: number; filter: string } | null>(null)
  useEffect(() => {
    if (!cardMenu) return
    const close = () => setCardMenu(null)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', key)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', close)
    }
  }, [cardMenu])
  /** 味方・敵の右クリック（指は長押し）：このターンだけのバフ・デバフを手で足す。key は騎の uid か `e敵の番号` */
  const [manualMenu, setManualMenu] = useState<{ x: number; y: number; key: string } | null>(null)
  useEffect(() => {
    if (!manualMenu) return
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setManualMenu(null)
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [manualMenu])
  const press = useRef<{ timer?: number; fired: boolean }>({ fired: false })
  const cancelPress = () => window.clearTimeout(press.current.timer)
  const manualHandlers = (key: string) => ({
    onContextMenu: (ev: { preventDefault: () => void; clientX: number; clientY: number }) => {
      ev.preventDefault()
      cancelPress()
      setManualMenu({ x: ev.clientX, y: ev.clientY, key })
    },
    // 右クリックの無い端末（iOS）は長押しで開く
    onPointerDown: (ev: PointerEvent<HTMLElement>) => {
      press.current.fired = false
      if (ev.pointerType !== 'touch') return
      const { clientX: x, clientY: y } = ev
      cancelPress()
      press.current.timer = window.setTimeout(() => {
        press.current.fired = true
        setManualMenu({ x, y, key })
      }, 500)
    },
    onPointerUp: cancelPress,
    onPointerLeave: cancelPress,
    onPointerCancel: cancelPress,
  })
  const setManual = (key: string, values: ManualValues | undefined) =>
    onChange((t) => {
      const next = { ...t.manual }
      if (values) next[key] = values
      else delete next[key]
      return { ...t, manual: Object.keys(next).length ? next : undefined }
    })
  const openCardMenu = (ev: { preventDefault: () => void; clientX: number; clientY: number }, uid: string, card: CardType, k: number) => {
    ev.preventDefault()
    setCardMenu({ x: ev.clientX, y: ev.clientY, uid, card, k, filter: '' })
  }
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = row.current
    if (!fresh || !el) return
    // 高さ 0 からゆっくり開いて、どこに増えたかを分かるようにする
    el.animate(
      [
        { height: '0px', opacity: 0, overflow: 'hidden' },
        { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' },
      ],
      { duration: 600, easing: 'ease-out' },
    ).onfinish = () => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    onShown()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh])
  const leaving = useRef(false)
  /** 高さ 0 まで閉じてから消す */
  const remove = () => {
    const el = row.current
    if (leaving.current) return
    if (!el) return onRemove()
    leaving.current = true
    el.animate(
      [
        { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' },
        { height: '0px', opacity: 0, overflow: 'hidden' },
      ],
      { duration: 450, easing: 'ease-in', fill: 'forwards' },
    ).onfinish = onRemove
  }
  const enemies = quest.waves[turn.wave]
  const byUid = new Map(members.map((m) => [m.uid, m]))
  /** このターンの姿（変身後は顔・スキル・宝具・カードが変わる） */
  const specOf = (uid: string) => r.specs[uid] ?? byUid.get(uid)?.spec
  const face = (uid: string, size = 28) => <Face src={specOf(uid)?.face} size={size} />
  const skillOf = (actor: string | 'mc', slot: number) => (actor === 'mc' ? mcSkills[slot] : specOf(actor)?.skills[slot])

  const addSkill = (s: Omit<QcSkill, 'enemy'>, before = false) => {
    onUse((t) => {
      const skill = { ...s, enemy: r.target }
      // 交代で下がった騎のスキルは、その交代より前に入れる
      const at = before ? t.skills.findIndex((x) => x.swapIn !== undefined && x.target === s.actor) : -1
      return { ...t, skills: at < 0 ? [...t.skills, skill] : [...t.skills.slice(0, at), skill, ...t.skills.slice(at)] }
    }, s.actor, s.slot)
    setChoosing(null)
  }
  /** このターンのオーダーチェンジで下がった騎（交代の前に使うスキルをまだ押せるようにする） */
  const swapped = turn.skills.filter((s, i) => s.swapIn !== undefined && !r.skillErrors[i] && s.target !== undefined && byUid.has(s.target) && !r.front.includes(s.target))
  /** 交代する前の前衛（下がった騎のスキルの対象） */
  const frontBefore = (out: string) => r.front.map((u) => (swapped.some((s) => s.target === out && s.swapIn === u) ? out : u))
  const tapSkill = (actor: string | 'mc', slot: number, before = false) => {
    const sk = skillOf(actor, slot)
    if (!sk) return
    if (sk.choices || sk.orderChange || sk.needsTarget) setChoosing({ actor, slot, orderChange: !!sk.orderChange, choice: !!sk.choices, before })
    else addSkill({ actor, slot }, before)
  }
  const tapTarget = (uid: string) => {
    if (!choosing) return
    addSkill({ actor: choosing.actor, slot: choosing.slot, target: uid, pick: choosing.pick }, choosing.before)
  }
  const tapChoice = (pick: number) => {
    if (!choosing) return
    const { actor, slot, edit, before } = choosing
    if (edit !== undefined) {
      onChange((t) => ({ ...t, skills: t.skills.map((x, k) => (k === edit ? { ...x, pick } : x)) }))
      setChoosing(null)
    } else if (skillOf(actor, slot)?.needsTarget) setChoosing({ ...choosing, choice: false, pick })
    else addSkill({ actor, slot, pick }, before)
  }
  const subs = members.filter((m) => !r.front.includes(m.uid))

  // CT中（使用済み）のスキルは、このターンで使っていれば取り消し、ほかのターンなら設定に従う
  const skillButton = (actor: string | 'mc', slot: number, sk: SkillSpec, ct: number, locked: boolean, before = false) => {
    const used = ct > 0 && !locked
    const move = used && moveUsed && !turn.skills.some((s) => s.actor === actor && s.slot === slot)
    const undo = used && !move && canUndo(actor, slot)
    const later = used || locked ? null : reservedAt(actor, slot)
    return (
      <button
        key={slot}
        className={`qc-skill ${used ? 'used' : ''} ${later ? 'reserved' : ''}`}
        aria-label={sk.name}
        data-tip={sk.tip}
        disabled={locked || r.skipped || (used && !move && !undo)}
        onClick={() => (used && !move ? onUndo(actor, slot) : tapSkill(actor, slot, before))}
      >
        {sk.icon ? <img src={sk.icon} alt="" loading="lazy" /> : `S${slot + 1}`}
        {used && <span className="qc-ct">CT{ct}</span>}
        {later && (
          <span className="qc-resv">
            {later}W
            <br />
            使用
          </span>
        )}
      </button>
    )
  }

  const ks = effectiveKs(turn.cards)
  const settingOf = (uid: string, card: CardType, k: number) => saved.find((m) => m.entry.uid === uid)?.cardSettings?.[`${card}${k}`]
  const hasSetting = (uid: string, card: CardType, k: number) => !!settingOf(uid, card, k)
  const codeOf = (uid: string, card: CardType, k: number) => {
    const st = settingOf(uid, card, k)
    return st?.code ? codes.find((c) => c.id === st.code) : undefined
  }
  const codeName = (uid: string, card: CardType, k: number) => codeOf(uid, card, k)?.name
  /** 刻んだコマンドコード：画像があれば画像、無ければ名前 */
  const codeMark = (uid: string, card: CardType, k: number, size: number) => {
    const code = codeOf(uid, card, k)
    if (!code) return null
    return code.face ? <img className="qc-code" src={code.face} alt={code.name} width={size} height={size} /> : <small className="muted">{code.name}</small>
  }
  const settingTip = (uid: string, card: CardType, k: number) => {
    const st = settingOf(uid, card, k)
    if (!st) return undefined
    const parts = [codeName(uid, card, k), ...BOOSTS.filter(([f]) => st[f]).map(([f, l]) => `${l}+${st[f]}`)].filter(Boolean)
    return parts.join('／')
  }
  /** その札のヒット数（説明チップの 1 行） */
  const hitText = (uid: string, card: QcCard['card'] | 'extra') => {
    const u = specOf(uid)
    if (!hitTip || !u) return undefined
    const hits = card === 'np' ? (u.np.damaging ? u.np.hits : undefined) : card === 'extra' ? (u.exHits ?? [100]) : u.cardHits[r.cardAs[uid] ?? card]
    return hits && `${hits.length}ヒット`
  }
  const tip = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('\n') || undefined
  const removeCard = (i: number) => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))
  const addCard = (c: QcCard) => onChange((t) => (t.cards.length >= 3 ? t : { ...t, cards: [...t.cards, c] }))
  const cardButtons = (uid: string) => {
    const u = specOf(uid)!
    const full = turn.cards.length >= 3 || r.skipped || r.stunned.includes(uid)
    const used = (card: QcCard['card']) => turn.cards.filter((c) => c.actor === uid && c.card === card).length
    // 使った札の番号。番号の無い手順（以前の保存分）は、空いている番号を前から使う
    const taken = (card: QcCard['card']) => {
      const own = turn.cards.filter((c) => c.actor === uid && c.card === card)
      const set = new Set(own.flatMap((c) => (c.k === undefined ? [] : [c.k])))
      for (let k = 0; set.size < own.length; k++) set.add(k)
      return set
    }
    const deck = (['buster', 'arts', 'quick'] as const).flatMap((card) => Array.from({ length: u.cards.filter((x) => x === card).length }, (_, k) => ({ card, k })))
    return (
      <span className="qc-deck">
        <button
          className={`qc-card np ${u.np.card} ${used('np') ? 'used' : ''}`}
          aria-label={`宝具${CARD_NAME[u.np.card]}`}
          data-tip={tip(u.np.tip, hitText(uid, 'np'))}
          aria-pressed={used('np') > 0}
          disabled={!used('np') && (full || (!ignoreNp && r.gauges[uid] < 10000))}
          onClick={() => (used('np') ? removeCard(turn.cards.findIndex((c) => c.actor === uid && c.card === 'np')) : addCard({ actor: uid, card: 'np' }))}
          onContextMenu={(ev) => ev.preventDefault()}
        >
          宝
        </button>
        {deck.map(({ card, k }) => (
          <button
            key={`${card}${k}`}
            className={`qc-card ${r.cardAs[uid] ?? card} ${taken(card).has(k) ? 'used' : ''} ${hasSetting(uid, card, k) ? 'has-code' : ''}`}
            data-tip={tip(hitText(uid, card), settingTip(uid, card, k))}
            aria-pressed={taken(card).has(k)}
            disabled={!taken(card).has(k) && full}
            onClick={() => (taken(card).has(k) ? removeCard(turn.cards.findIndex((c, i) => c.actor === uid && c.card === card && ks[i] === k)) : addCard({ actor: uid, card, k }))}
            onContextMenu={(ev) => openCardMenu(ev, uid, card, k)}
          >
            {CARD_NAME[r.cardAs[uid] ?? card]}
            {codeOf(uid, card, k)?.face && <img className="qc-code-mini" src={codeOf(uid, card, k)!.face} alt="" />}
          </button>
        ))}
      </span>
    )
  }

  // 実行できたカードと r.attacks は順に対応する（実行できなかったカードは飛ばす）
  const picked = turn.cards.map((c, i) => ({
    c,
    error: r.cardErrors[i],
    attack: r.cardErrors[i] || r.skipped ? undefined : r.attacks[r.cardErrors.slice(0, i).filter((e) => !e).length],
  }))
  const extra = r.attacks.find((a) => a.card === 'extra')
  const autoOn = autoCrit && r.stars >= 50
  /** ここから先のカードは出ない（敵がいない） */
  const stop = picked.findIndex((p) => p.attack?.skipped)
  /** そのカードで出るスターと、全滅させたときの一言 */
  const outcome = (a: QcTurnResult['attacks'][number] | undefined, attacks: boolean) =>
    a &&
    !a.skipped && (
      <>
        {attacks && <small className="qc-stars">★+{starText(a.stars)}</small>}
        {a.cleared && <small className="qc-wipe">全エネミー撃破</small>}
      </>
    )
  const nextTurn = <div className="qc-next">次ターンへ</div>
  const total = (a: QcTurnResult['attacks'][number]) => a.targets.reduce((s, t) => s + t.damage, 0).toLocaleString()
  /** 宝具は敵 1 体へのダメージ（全体宝具は狙っている敵）。全体宝具は合計も添える */
  const npDamage = (a: QcTurnResult['attacks'][number]) => {
    const one = a.targets.find((t) => t.index === r.target) ?? a.targets[0]
    if (!one) return null
    return (
      <span>
        {one.damage.toLocaleString()}
        {showAoeTotal && specOf(a.actor)?.np.aoe && <small className="muted">（合計 {total(a)}）</small>}
      </span>
    )
  }

  /** 離した位置にある別ターンの手順欄（data-seq-turn）を探す */
  const turnAt = (x: number, y: number) => {
    const el = document.elementsFromPoint(x, y).find((e) => e.closest('[data-seq-turn]'))?.closest('[data-seq-turn]')
    const id = el?.getAttribute('data-seq-turn')
    return id && id !== turn.id ? id : null
  }
  const outside = (kind: 'skills' | 'cards') => (from: number, x: number, y: number) => {
    const id = turnAt(x, y)
    if (!id) return false
    onMoveStep(kind, from, id)
    return true
  }
  const sortSkills = useListDrag((from, to) => onChange((t) => ({ ...t, skills: moveItem(t.skills, from, to) })), outside('skills'))
  const sortCards = useListDrag((from, to) => onChange((t) => ({ ...t, cards: moveItem(t.cards, from, to) })), outside('cards'))
  const steps = (
    <div className="qc-seq" data-seq-turn={turn.id}>
      <span className="qc-seq-head">
        <small className="muted">手順</small>
        <button className="mini danger" disabled={!turn.skills.length && !turn.cards.length} onClick={() => onChange((t) => ({ ...t, skills: [], cards: [] }))}>
          手順をクリア
        </button>
      </span>
      {!turn.skills.length && !turn.cards.length && (
        <small className="muted qc-none">
          スキルやカードを押すと、ここに並びます。
          <br />
          （ドラッグで並べ替え）
        </small>
      )}
      {turn.skills.map((s, i) => {
        const sk = skillOf(s.actor, s.slot)
        const optional = sk?.effects.some((e) => e.kind === 'leave' && e.optional)
        return (
          <div key={`s${i}`} {...sortSkills.item(i, `qc-step ${s.swapIn !== undefined ? 'swap' : ''} ${r.skillErrors[i] ? 'bad' : ''}`)} data-tip={sk?.tip}>
            <span className="qc-no">{i + 1}</span>
            {s.actor !== 'mc' ? face(s.actor, 28) : mcIcon ? <img className="step-mc-icon" src={mcIcon} alt="マスター礼装" width={28} height={28} /> : <span className="step-mc">マスター</span>}
            {sk?.icon && <img className="qc-step-skill" src={sk.icon} alt="" width={28} height={28} />}
            {!sk?.icon && `S${s.slot + 1}`}
            {/* オーダーチェンジは「下がる騎 ⇄ 出る騎」だけにして 1 行に収める */}
            {s.target !== undefined && <>{s.swapIn === undefined && '→'}{face(s.target, 28)}</>}
            {s.swapIn !== undefined && <>⇄{face(s.swapIn, 28)}</>}
            {sk?.choices && (
              <button className="qc-pick" aria-label={`${sk.name} の選択を変える`} onClick={() => setChoosing({ actor: s.actor, slot: s.slot, orderChange: false, choice: true, edit: i })}>
                {sk.choices[s.pick ?? sk.defaultPick ?? 0]?.label}
              </button>
            )}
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
            <button className="mini" aria-label="このスキルを取り消す" onClick={() => onChange((t) => ({ ...t, skills: t.skills.filter((_, k) => k !== i) }))}>
              ×
            </button>
            {r.skillErrors[i] && <small className="error">{r.skillErrors[i]}</small>}
          </div>
        )
      })}
      {picked.map((p, i) => {
        const color = p.c.card === 'np' ? (specOf(p.c.actor)?.np.card ?? 'arts') : (r.cardAs[p.c.actor] ?? p.c.card)
        return (
          <Fragment key={`c${i}`}>
          {i === stop && nextTurn}
          <div {...sortCards.item(i, `qc-step card ${color} ${p.attack?.skipped ? 'dim' : ''}`)} onContextMenu={(ev) => (p.c.card === 'np' ? ev.preventDefault() : openCardMenu(ev, p.c.actor, p.c.card as CardType, ks[i]))} data-tip={tip(hitText(p.c.actor, p.c.card), p.c.card === 'np' ? undefined : (settingTip(p.c.actor, p.c.card as CardType, ks[i]) ?? '右クリックでコマンドコード・カード強化'))}>
            <span className="qc-no">{turn.skills.length + i + 1}</span>
            {face(p.c.actor, 28)}
            <b>
              {p.c.card === 'np' && <small className="qc-np-kind">{npKind(specOf(p.c.actor))}</small>}
              {p.c.card === 'np' ? '宝具' : ''}
              {CARD_NAME[color as 'arts']}
              {p.attack?.oc ? ` OC${p.attack.oc * 100}%` : ''}
            </b>
            {p.attack && !p.attack.skipped && (p.c.card === 'np' ? npDamage(p.attack) : <span>{total(p.attack)}</span>)}
            {outcome(p.attack, p.c.card !== 'np' || !!specOf(p.c.actor)?.np.damaging)}
            {p.c.card !== 'np' && codeMark(p.c.actor, p.c.card as CardType, ks[i], 24)}
            {p.c.card !== 'np' && (
              <label>
                <input
                  type="checkbox"
                  checked={p.c.crit ?? autoOn}
                  onChange={(ev) => onChange((t) => ({ ...t, cards: t.cards.map((x, k) => (k === i ? { ...x, crit: ev.target.checked } : x)) }))}
                />
                クリ
              </label>
            )}
            <button className="mini" aria-label="このカードを外す" onClick={() => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))}>
              ×
            </button>
            {p.error && <small className="error">{p.error}</small>}
          </div>
          </Fragment>
        )
      })}
      {extra && (
        <>
          {extra.skipped && stop < 0 && nextTurn}
          <div className={`qc-step card ex ${extra.skipped ? 'dim' : ''}`} data-tip={hitText(extra.actor, 'extra')}>
            <span className="qc-no">{turn.skills.length + picked.length + 1}</span>
            {face(extra.actor, 28)}
            <b>EX</b>
            {!extra.skipped && <span>{total(extra)}</span>}
            {outcome(extra, true)}
          </div>
        </>
      )}
    </div>
  )

  const isDebuff = (b: QcBuff) => /^(down|sub)|donot|reduceHp/.test(b.type)
  /** 同じスキル（宝具）で付いたものを 1 つの枠にまとめ、左にアイコン、右に効果を並べる（敵の枠は効果で色を分けない） */
  const buffList = (list: QcBuff[], enemy = false) => {
    const groups = new Map<string, QcBuff[]>()
    for (const b of list) {
      const key = b.manual ? 'manual' : b.passive ? `${b.passive}:${b.actor}:${b.icon}` : `${b.actor}:${b.np ? 'np' : b.slot}`
      groups.set(key, [...(groups.get(key) ?? []), b])
    }
    if (!groups.size) return null
    // アペンドとクラススコアは数が多いので、まとめて折りたたむ
    const isLong = ([, [first]]: [string, QcBuff[]]) => first.passive === 'append' || first.passive === 'score'
    const long = [...groups].filter(isLong)
    const group = ([key, items]: [string, QcBuff[]]) => {
          const [first] = items
          return (
            <span key={key} className="qc-buff-group">
              <span className="qc-buff-src">
                {first.manual && <span className="qc-buff-np">手</span>}
                {first.passive === 'ce' && !first.icon && <span className="qc-buff-np">礼</span>}
                {first.passive === 'append' && <span className="qc-buff-np">ア</span>}
                {first.passive === 'score' && <span className="qc-buff-np">ス</span>}
                {first.actor === 'mc' ? <span className="step-mc">マ</span> : first.actor && face(first.actor, 16)}
                {first.np ? <span className="qc-buff-np">宝</span> : first.icon && <img src={first.icon} alt="" width={16} height={16} />}
              </span>
              <span className={`qc-buff-list ${enemy ? 'foe' : ''}`}>
                {items.map((b, i) => {
                  const left = [b.count && `${b.count}回`, b.turns && `${b.turns}T`].filter(Boolean).join('・')
                  const body = (
                    <>
                      {b.label.replace('オーバーチャージ段階UP', 'OCアップ')} {buffValue(b.type, b.value)}
                      {left && <small>（{left}）</small>}
                    </>
                  )
                  return enemy ? (
                    <span key={i}>{body}</span>
                  ) : (
                    <FitLine key={i} className={isDebuff(b) ? 'down' : ''}>
                      {body}
                    </FitLine>
                  )
                })}
              </span>
            </span>
          )
    }
    return (
      <span className="qc-buffs">
        {[...groups].filter((g) => !isLong(g)).map(group)}
        {long.length > 0 && (
          <details className="qc-buff-more">
            <summary>アペンド・クラススコア</summary>
            {long.map(group)}
          </details>
        )}
      </span>
    )
  }

  // 敵の表示はゲームの画面に合わせる：クラスアイコン・名前・HP バー
  const enemyList = (
    <div className="qc-enemy-area">
      <div className="qc-enemies">
        {enemies.map((e, i) => {
          const s = r.enemies[i]
          const target = r.target === i
          const dead = s.hpAfter <= 0
          return (
            <button
              key={i}
              className={`qc-enemy ${target ? 'on' : ''} ${s.active ? '' : 'reserve'} ${dead ? 'down' : ''}`}
              aria-pressed={target}
              {...manualHandlers(`e${i}`)}
              onClick={() => !press.current.fired && onChange((t) => ({ ...t, target: i }))}
            >
              <span className="qc-enemy-mark">
                <ClassIcon className={e.className} size={26} />
                {e.servant && <span className="qc-servant">SERVANT</span>}
                {target && <span className="qc-target">TARGET</span>}
              </span>
              <span className="qc-enemy-body">
                <span className="qc-enemy-head">
                  <FitLine className="qc-name">{e.name}</FitLine>
                </span>
                <span className="qc-hp">
                  {/* 左の丸は枠の飾り。ゲージは内側のとがった形いっぱいに入り、減った端はまっすぐ */}
                  <span className="qc-knob" />
                  <span className="qc-bar">
                    <span className="qc-hpfill">
                      <i className="was" style={{ width: `${(s.hp / e.hp) * 100}%` }} />
                      <i className="now" style={{ width: `${(s.hpAfter / e.hp) * 100}%` }} />
                    </span>
                  </span>
                  {/* 現在 HP と最大 HP を 1 行で、バーの下線に重ねる */}
                  <FitLine className="qc-hpnum">
                    <b>{dead ? '撃破' : s.hpAfter.toLocaleString()}</b>
                    <small>/ {e.hp.toLocaleString()}</small>
                  </FitLine>
                </span>
                <span className="qc-enemy-sub">
                  {!s.active && <small>控え</small>}
                  <Face src={e.face} size={96} />
                </span>
                <span className="qc-traits">
                  {(e.passives ?? []).flatMap((p) => p.relations ?? []).map((x) => (
                    <b key={`${x.atkClass}${x.defClass}`}>
                      {CLASS_LABEL[x.atkClass] ?? x.atkClass}相性×{x.rate / 1000}
                    </b>
                  ))}
                  {traitLabels(e.traits).map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </span>
              </span>
              {buffList((r.enemyBuffs[i] ?? []).filter((b) => showBuffs || !b.passive), true)}
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="qc-turnrow" ref={row}>
      {wide && (
        <div className="qc-foes">
          <small className="muted">
            Wave {turn.wave + 1}
            {count > 1 && ` - ${no} ターン目`}
          </small>
          {enemyList}
        </div>
      )}
      {wide && steps}
    <div className={`qc-turn ${r.skipped ? 'skipped' : ''} ${extended ? 'ext' : ''}`}>
      <h4>
        Wave {turn.wave + 1}
        {count > 1 && ` - ${no} ターン目`}
        {(r.skipped || r.cleared) && <small className="muted">{r.skipped ? '撃破済み' : '全て撃破'}</small>}
        {/* スキルでフィールドが変わったターンだけ出す */}
        {fieldLabels(r.field).join() !== fieldLabels(quest.fieldTraits).join() && <small className="qc-field">フィールド：{fieldLabels(r.field).join('・')}</small>}
        <span className="qc-head-right">
          <button className="mini" onClick={onAdd}>
            ＋このWaveにターンを追加
          </button>
          {count > 1 && (
            <button className="mini danger" onClick={remove}>
              このターンを削除
            </button>
          )}
          <small className="muted">★{starText(r.stars)}</small>
        </span>
      </h4>

      <div className={`qc-board ${mcSkills.length ? 'with-mc' : ''}`}>
        {r.front.map((uid) => {
          const entry = saved.find((s) => s.entry.uid === uid)?.entry
          return (
            <div key={uid} className="qc-column">
              <span className="qc-owner qc-manual-target" data-tip="右クリックでバフ・デバフを手で追加（このターンのみ）" {...manualHandlers(uid)}>
                {face(uid, 36)}
              </span>
              <span className={`qc-np oc${Math.min(3, Math.floor(r.gauges[uid] / 10000))}`} role="meter" aria-label="NP" aria-valuenow={Math.floor(r.gauges[uid] / 100)} aria-valuemax={300}>
                <i style={{ width: `${Math.min(100, r.gauges[uid] / 100)}%` }} />
                <b>NP {pct(r.gauges[uid])}</b>
              </span>
              <span className="qc-skills">{specOf(uid)!.skills.map((sk, k) => skillButton(uid, k, sk, r.cooldowns[uid][k], entry?.skills[k] === 0))}</span>
              {cardButtons(uid)}
              {buffList((r.buffs[uid] ?? []).filter((b) => showBuffs || (isDebuff(b) && !b.passive)))}
            </div>
          )
        })}
        {mcSkills.length > 0 && (
          <div className="qc-column qc-mccol">
            <span className="qc-owner">
              <span className="step-mc">マスター</span>
            </span>
            <span className="qc-skills">{mcSkills.map((sk, k) => skillButton('mc', k, sk, r.mcCooldowns[k], false))}</span>
          </div>
        )}
        {extended &&
          subs.map((m) => {
            const entry = saved.find((s) => s.entry.uid === m.uid)?.entry
            const dead = r.dead.includes(m.uid)
            return (
              <div key={m.uid} className="qc-column qc-bench">
                <span className="qc-owner qc-manual-target" {...manualHandlers(m.uid)}>
                  {face(m.uid, 36)}
                  <small className="muted">{dead ? '戦闘不能' : '控え'}</small>
                </span>
                <span className="qc-np" role="meter" aria-label="NP" aria-valuenow={Math.floor(r.gauges[m.uid] / 100)} aria-valuemax={300}>
                  <i style={{ width: `${Math.min(100, r.gauges[m.uid] / 100)}%` }} />
                  <b>NP {pct(r.gauges[m.uid])}</b>
                </span>
                <span className="qc-skills">{specOf(m.uid)!.skills.map((sk, k) => skillButton(m.uid, k, sk, r.cooldowns[m.uid][k], dead || entry?.skills[k] === 0))}</span>
                {buffList((r.buffs[m.uid] ?? []).filter((b) => showBuffs || (isDebuff(b) && !b.passive)))}
              </div>
            )
          })}
        {choosing && (
          <div className="qc-choose" ref={chooser}>
            <div className="qc-row">
              <small>
                {skillOf(choosing.actor, choosing.slot)?.name}：{choosing.choice ? '効果を選ぶ' : choosing.orderChange ? '交代する前衛と控えを 1 騎ずつ選ぶ' : '対象を選ぶ'}
              </small>
              <button className="mini" onClick={() => setChoosing(null)}>
                やめる
              </button>
            </div>
            {choosing.choice ? (
              <div className="qc-row">
                {skillOf(choosing.actor, choosing.slot)?.choices?.map((c, k) => (
                  <button key={k} onClick={() => tapChoice(k)}>
                    {c.label}
                  </button>
                ))}
              </div>
            ) : choosing.orderChange ? (
              <>
                <div className="qc-swap">
                  <div>
                    <small className="muted">前衛</small>
                    <div className="qc-row">
                      {r.front.map((uid) => (
                        <button key={uid} className={choosing.out === uid ? 'on' : ''} aria-pressed={choosing.out === uid} onClick={() => setChoosing({ ...choosing, out: uid })}>
                          {face(uid, 40)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <small className="muted">控え</small>
                    <div className="qc-row">
                      {subs.map((m) => (
                        <button
                          key={m.uid}
                          className={choosing.sub === m.uid ? 'on' : ''}
                          aria-pressed={choosing.sub === m.uid}
                          data-tip={m.spec.name}
                          onClick={() => setChoosing({ ...choosing, sub: m.uid })}
                        >
                          {face(m.uid, 40)}
                        </button>
                      ))}
                      {!subs.length && <small className="muted">控えがいません</small>}
                    </div>
                  </div>
                </div>
                <button
                  disabled={!choosing.out || !choosing.sub}
                  onClick={() => addSkill({ actor: choosing.actor, slot: choosing.slot, target: choosing.out, swapIn: choosing.sub })}
                >
                  交代する
                </button>
              </>
            ) : (
              <div className="qc-row">
                {(choosing.before && choosing.actor !== 'mc' ? frontBefore(choosing.actor) : r.front).map((uid) => (
                  <button key={uid} onClick={() => tapTarget(uid)}>
                    {face(uid, 40)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {swapped.map(({ target: out }) => {
        const entry = saved.find((s) => s.entry.uid === out)?.entry
        return (
          <div key={out} className="qc-out">
            <small className="muted">交代前</small>
            {face(out!, 28)}
            <span className="qc-skills">{specOf(out!)!.skills.map((sk, k) => skillButton(out!, k, sk, r.cooldowns[out!][k], entry?.skills[k] === 0, true))}</span>
          </div>
        )
      })}

      {!wide && steps}

      {!wide && enemyList}

      {manualMenu &&
        createPortal(
          <>
            <div className="qc-menu-back" onClick={() => setManualMenu(null)} onContextMenu={(ev) => { ev.preventDefault(); setManualMenu(null) }} />
            {(() => {
              const foe = byUid.has(manualMenu.key) ? undefined : enemies[Number(manualMenu.key.slice(1))]
              const values = turn.manual?.[manualMenu.key]
              return (
                <div className="qc-card-menu qc-manual-menu" role="dialog" aria-label="バフ・デバフを手で追加" style={{ left: Math.max(4, Math.min(manualMenu.x, window.innerWidth - 260)), top: Math.max(4, Math.min(manualMenu.y, window.innerHeight - 480)) }}>
                  <div className="qc-row">
                    {foe ? <Face src={foe.face} size={32} /> : face(manualMenu.key, 32)}
                    <b>{foe ? foe.name : byUid.get(manualMenu.key)?.spec.name}</b>
                    <button className="mini" onClick={() => setManualMenu(null)}>閉じる</button>
                  </div>
                  <small className="muted">
                    このターン（Wave {turn.wave + 1}
                    {count > 1 && ` - ${no} ターン目`}）だけに付きます
                  </small>
                  <ManualBuffs key={manualMenu.key} items={foe ? MANUAL_ENEMY : MANUAL_ALLY} values={values} onChange={(v) => setManual(manualMenu.key, v)} />
                  <button
                    className="mini danger"
                    disabled={!values}
                    onClick={() => {
                      setManual(manualMenu.key, undefined)
                      setManualMenu(null)
                    }}
                  >
                    クリア
                  </button>
                </div>
              )
            })()}
          </>,
          document.body,
        )}

      {cardMenu &&
        createPortal(
          <>
            <div className="qc-menu-back" onClick={() => setCardMenu(null)} onContextMenu={(ev) => { ev.preventDefault(); setCardMenu(null) }} />
            {(() => {
              const key = `${cardMenu.card}${cardMenu.k}`
              const st: CardSetting = settingOf(cardMenu.uid, cardMenu.card, cardMenu.k) ?? {}
              const put = (p: Partial<CardSetting>) => {
                const next: CardSetting = { ...st, ...p }
                for (const f of Object.keys(next) as (keyof CardSetting)[]) if (!next[f]) delete next[f]
                onCardSetting(cardMenu.uid, key, Object.keys(next).length ? next : null)
              }
              const q = cardMenu.filter.trim()
              const list = codes.filter((c) => !q || c.name.includes(q) || c.detail.includes(q)).sort((a, b) => b.collectionNo - a.collectionNo)
              const chosen = codes.find((c) => c.id === st.code)
              return (
                <div className="qc-card-menu" role="menu" style={{ left: Math.max(4, Math.min(cardMenu.x, window.innerWidth - 330)), top: Math.max(4, Math.min(cardMenu.y, window.innerHeight - 420)) }}>
                  <div className="qc-row">
                    {face(cardMenu.uid, 32)}
                    <b>
                      {CARD_NAME[cardMenu.card]} {cardMenu.k + 1} 枚目
                    </b>
                    <button className="mini" onClick={() => setCardMenu(null)}>閉じる</button>
                  </div>
                  <b>コマンドコード</b>
                  <input placeholder="名前・効果で絞り込み" value={cardMenu.filter} onChange={(ev) => setCardMenu({ ...cardMenu, filter: ev.target.value })} />
                  <div className="qc-code-list" role="listbox" aria-label="コマンドコード">
                    <button role="option" aria-selected={!st.code} className={st.code ? '' : 'on'} onClick={() => put({ code: undefined })}>
                      なし
                    </button>
                    {list.map((c) => (
                      <button key={c.id} role="option" aria-selected={st.code === c.id} className={st.code === c.id ? 'on' : ''} onClick={() => put({ code: c.id })}>
                        {c.face && <img src={c.face} alt="" width={32} height={32} loading="lazy" />}
                        <span>
                          ★{c.rarity} {c.name}
                          <small className="muted">{c.detail}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                  {chosen && <small className="muted">{chosen.detail}</small>}
                  <b>カード強化</b>
                  <div className="qc-boosts">
                    {BOOSTS.map(([f, l]) => (
                      <label key={f}>
                        {l}
                        <NumberInput value={st[f] ?? 0} min={0} max={500} width={60} title={l} onChange={(v) => put({ [f]: v })} />
                        <small className="muted">（最大 +500・与ダメージ加算）</small>
                      </label>
                    ))}
                  </div>
                  <button className="mini danger" disabled={!Object.keys(st).length} onClick={() => onCardSetting(cardMenu.uid, key, null)}>
                    この札の設定をクリア
                  </button>
                </div>
              )
            })()}
          </>,
          document.body,
        )}


      {r.attacks.length > 0 && (
        <div className="qc-row">
          <small className="muted">攻撃後の NP：</small>
          {r.front.map((uid) => (
            <span key={uid} className="qc-row">
              <Face src={(r.specsAfter[uid] ?? byUid.get(uid)?.spec)?.face} size={20} />
              <small>{pct(r.gaugesAfter[uid])}</small>
            </span>
          ))}
        </div>
      )}
    </div>
    </div>
  )
}
