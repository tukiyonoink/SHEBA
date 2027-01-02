import type { CardSetting } from '../../calc/cardMod'
import type { ManualValues, QcCard, QcTurn } from '../../calc/questCalc'
import type { EnemySpec } from '../../engine/types'
import type { QuestRef, ServantEntry } from '../../state/store'

export interface SavedCe {
  /** 0 = 仮想礼装（virtual を見る） */
  equipId: number
  /** 仮想礼装：NP だけ・ATK だけ・両方・自由（ATK・開始時 NP・主な強化を自分で入れる） */
  virtual?: VirtualCe
  mlb: boolean
  /** 凸数（仮想礼装には無い） */
  limit?: number
  level?: number
}
export interface VirtualCe {
  kind: 'np' | 'atk' | 'both' | 'free'
  atk: number
  /** 開始時 NP（%） */
  np: number
  /** 自由：攻撃力アップ・カード性能アップ（全色）・宝具威力アップ（%） */
  atkUp?: number
  cardUp?: number
  npUp?: number
}
export const BOOSTS = [['flat', 'カード強化']] as const
/** 手順のカードの「同じ色の何枚目か」。番号の無いものは、空いている番号を前から使う */
export function effectiveKs(cards: QcCard[]): number[] {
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
export interface SavedMember {
  /** 札ごとのコマンドコード・カード強化（キーは「色＋何枚目」。例 buster0） */
  cardSettings?: Record<string, CardSetting>
  /** 編成の枠（0〜2 = 前衛、3〜5 = 控え）。空きは詰めない */
  slot: number
  entry: ServantEntry
  ce: SavedCe | null
  /** 全部のターンに手で足すバフ・デバフ */
  manual?: ManualValues
  /** 読み込んだ編成の ID */
  fromParty?: string
  /** 「この値のまま保存」を選んだときの違いの内容（また値を変えたら聞き直す） */
  kept?: string
}
export interface Saved {
  /** このタブで選んでいるクエストと、手入力の敵編成（questRef より優先） */
  questRef?: QuestRef | null
  customWaves?: EnemySpec[][] | null
  /** 手順を作ったクエスト。別のクエストになったら手順だけ作り直す */
  quest: string
  members: SavedMember[]
  /** サポートの枠の番号（中の騎がサポート。何枠でも指定できる。無ければ既定の 1 枠） */
  supports?: number[]
  mc: { mcId: number; level: number } | null
  turns: QcTurn[]
  /** 乱数（無ければ全タブ共通の既定） */
  rate?: number
  /** NP が足りなくても宝具を撃てる */
  ignoreNp: boolean
  /** 拡張モード：控えも含めた 6 騎のスキルを使える（既定 OFF） */
  extended?: boolean
  /** スター発生率の数え方（無ければ全タブ共通の既定） */
  starMode?: 'sure' | 'expected' | 'max'
  /** このタブだけ一時的に解放するクラススコアのマス（登録済みの分に足す） */
  classExtra?: number[]
  /** 一度に出現するエネミーの上限（既定 3） */
  fieldLimit?: number
}
export const DEFAULT_FIELD_LIMIT = 3
export const MAX_MEMBERS = 6
export const SLOT_LABEL = ['前衛1', '前衛2', '前衛3', '控え1', '控え2', '控え3']
const DEFAULT_SUPPORT_SLOT = 2
export const supportsOf = (s: Pick<Saved, 'supports'>) => s.supports ?? [DEFAULT_SUPPORT_SLOT]
/** 枠 a と b の中身を入れ替えた後の、サポートの枠（指定は中身と一緒に動く） */
export const swappedSupports = (list: number[], a: number, b: number) => list.map((f) => (f === a ? b : f === b ? a : f))
/** サポートの指定を枠 from から to へ移す */
export const movedSupport = (list: number[], from: number, to: number) => (from === to ? list : [...list.filter((f) => f !== from && f !== to), to])
/** 枠 slot のサポートの指定を付ける・外す */
export const toggledSupport = (list: number[], slot: number, on: boolean) => [...list.filter((f) => f !== slot), ...(on ? [slot] : [])]
export const bySlot = (list: SavedMember[]) => [...list].sort((a, b) => a.slot - b.slot)
export const CARD_NAME = { np: '宝具', buster: 'B', arts: 'A', quick: 'Q', extra: 'EX' } as const
export const emptySaved = (): Saved => ({ quest: '', members: [], mc: null, turns: [], ignoreNp: true })

/** どの wave にも 1 ターン以上ある、wave 順の手順にする */
export function normalizeTurns(turns: QcTurn[], waves: number): QcTurn[] {
  return Array.from({ length: waves }, (_, w) => {
    const own = turns.filter((t) => t.wave === w)
    return own.length ? own.map((t, k) => (t.id ? t : { ...t, id: `w${w}-${k}` })) : [{ id: `w${w}`, wave: w, skills: [], cards: [], target: 0 }]
  }).flat()
}
export const TABS_KEY = 'sheba:qcalc:tabs:v3'
export interface Tabs {
  list: Saved[]
  idx: number
}
export function loadTabs(): Tabs {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY) ?? 'null') as Tabs | null
    if (raw?.list.length) return { list: raw.list, idx: Math.min(Math.max(0, raw.idx), raw.list.length - 1) }
  } catch {
    /* 壊れていたら初期値 */
  }
  return { list: [emptySaved()], idx: 0 }
}

/** 手順から、いなくなった騎のスキル・カードを消す */
export function dropUnit(turns: QcTurn[], uid: string): QcTurn[] {
  return turns.map((t) => ({
    ...t,
    skills: t.skills.filter((s) => s.actor !== uid && s.target !== uid && s.swapIn !== uid),
    cards: t.cards.filter((c) => c.actor !== uid),
    ...(t.enemyActions ? { enemyActions: t.enemyActions.map((a) => (a.target === uid ? { ...a, target: undefined } : a)) } : {}),
  }))
}
