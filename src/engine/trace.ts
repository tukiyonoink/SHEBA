// 探索木の記録（デバッグ用）。設定の `trace` が ON のときだけ、探索が調べた編成とビームサーチの経過を残す。
// 編成ごとの結果（足切りの理由、解けたか）と、ビームサーチで残った手の木を、画面で見られる形にする。
import type { Plan, SimResult } from './battle'
import { isCarry } from './types'
import type { QuestSpec } from './types'

export type TraceStatus = 'cost' | 'damage' | 'supply' | 'viable'

/** ビームサーチの 1 手（残ったもの・成功したもの。落とした手は親の `dropped` に数だけ持つ） */
/** 足した手の中身（画面で画像にするための情報。説明文は move） */
export interface MoveInfo {
  /** 通算の経過ターン（スキルの手のみ） */
  turn?: number
  /** スキルを使った騎の key。マスター礼装は 'mc' */
  actor?: string
  /** マスター礼装のアイコン */
  actorIcon?: string
  /** スキル番号（0 始まり） */
  slot?: number
  skillIcon?: string
  /** 対象の騎の key */
  target?: string
  /** オーダーチェンジで入る騎の key */
  swap?: string
  /** 礼装を付ける手のとき、礼装の名前と付ける騎の key */
  ce?: { name: string; unit: string }
}

export interface TraceNode {
  id: number
  /** 親の id（根は -1） */
  parent: number
  /** ビームの反復（根は 0） */
  iter: number
  /** 足した手（根は「出発点」） */
  move: string
  info?: MoveInfo
  /** ウェーブごとの火力の達成度（0〜1。そのウェーブの敵を全部倒せたら 1）。ウェーブごとに 100% になる */
  waves?: number[]
  /** 進み具合（0〜1。倒せた wave の割合） */
  progress: number
  /** 失敗の種類（成功なら空） */
  fail: string
  success: boolean
  /** この手から足した候補のうち、残さなかった数 */
  dropped: number
}

/** 1 つの宝具担当の並びに対するビームサーチ */
export interface TraceSolve {
  /** 宝具担当の並び（例: 「A / A + B」） */
  label: string
  /** 宝具担当の並び（ウェーブごとの騎の key。撃たないウェーブは空） */
  order?: string[][]
  /** ターンごとの、宝具を撃たずに通常カードで殴る騎の key（無ければ空文字） */
  cards?: string[]
  nodes: TraceNode[]
  /** 記録の上限で、木の一部が省かれている */
  truncated: boolean
  /** 解が見つかったか */
  ok: boolean
}

export interface TraceParty {
  id: number
  /** 前衛 → 控えの順の UnitSpec.key */
  units: string[]
  /** オーダーチェンジ・自爆の穴埋めなどの補足 */
  note?: string
  status: TraceStatus
  solves: TraceSolve[]
}

export interface TraceBatch {
  parties: TraceParty[]
  /** 記録の上限で捨てた編成の数（それまでの合計） */
  overflow: number
}

const MAX_PARTIES = 300000
const MAX_NODES_TOTAL = 400000
const MAX_NODES_PER_SOLVE = 2500
const BATCH = 200

export const FAIL_LABEL: Record<string, string> = {
  gauge: 'NP 不足',
  damage: '火力不足',
  cooldown: '再使用待ち',
  invalid: '不正',
}

/** 親のプランから子のプランで足された手の説明 */
export function moveLabel(parent: Plan, child: Plan): string {
  if (child.skillUses.length > parent.skillUses.length) {
    const u = child.skillUses[child.skillUses.length - 1]
    if (u.actor === 'mc') {
      const sk = child.mc?.skills[u.slot]
      const to = u.target !== undefined ? `→${child.units[u.target]?.name ?? ''}` : ''
      return `T${u.turn} ${child.mc?.name ?? 'マスター'}「${sk?.name ?? `S${u.slot + 1}`}」${to}`
    }
    const unit = child.units[u.actor]
    const sk = unit?.skills[u.slot]
    const to = u.target !== undefined ? `→${child.units[u.target]?.name ?? ''}` : ''
    const swap = u.swapIn !== undefined ? `⇄${child.units[u.swapIn]?.name ?? ''}` : ''
    return `T${u.turn} ${unit?.name ?? ''}「${sk?.name ?? `S${u.slot + 1}`}」${to}${swap}`
  }
  for (let i = 0; i < child.ces.length; i++) {
    if (child.ces[i] !== parent.ces[i]) return `礼装「${child.ces[i]?.name ?? ''}」→${child.units[i]?.name ?? ''}`
  }
  if (child.mc !== parent.mc) return `マスター礼装 ${child.mc?.name ?? ''}`
  return '?'
}

/**
 * ウェーブごとの火力の達成度（0〜1）。そのウェーブの敵それぞれについて「与えたダメージ / HP」（倒したら 1）の最小値。
 * 失敗より前のターンのウェーブは倒せているので 1。最後の Wave を複数ターンで戦うときは、続きのターンまで合算して 1 つのウェーブにする。
 */
export function waveRatios(res: SimResult, quest: QuestSpec): number[] {
  const out: number[] = []
  let dealt = new Map<string, number>()
  quest.waves.forEach((enemies, i) => {
    const carry = isCarry(quest, i)
    if (!carry) dealt = new Map()
    for (const np of res.turns[i]?.nps ?? []) for (const x of np.targets) dealt.set(x.name, (dealt.get(x.name) ?? 0) + (x.killed ? Infinity : x.damage))
    let r = 1
    for (const e of enemies) if (e.hp > 0) r = Math.min(r, (dealt.get(e.name) ?? 0) / e.hp)
    const cleared = res.ok || (res.failTurn !== undefined && i + 1 < res.failTurn)
    const v = cleared ? 1 : Math.min(1, r)
    if (carry && out.length) out[out.length - 1] = v
    else out.push(v)
  })
  return out
}

/** 親のプランから子のプランで足された手の、画像用の情報 */
export function moveInfo(parent: Plan, child: Plan): MoveInfo | undefined {
  if (child.skillUses.length > parent.skillUses.length) {
    const u = child.skillUses[child.skillUses.length - 1]
    const target = u.target !== undefined ? child.units[u.target]?.key : undefined
    const swap = u.swapIn !== undefined ? child.units[u.swapIn]?.key : undefined
    if (u.actor === 'mc')
      return { turn: u.turn, actor: 'mc', actorIcon: child.mc?.icon, slot: u.slot, skillIcon: child.mc?.skills[u.slot]?.icon, ...(target ? { target } : {}), ...(swap ? { swap } : {}) }
    const unit = child.units[u.actor]
    return { turn: u.turn, actor: unit?.key, slot: u.slot, skillIcon: unit?.skills[u.slot]?.icon, ...(target ? { target } : {}), ...(swap ? { swap } : {}) }
  }
  for (let i = 0; i < child.ces.length; i++)
    if (child.ces[i] !== parent.ces[i]) return { ce: { name: child.ces[i]?.name ?? '', unit: child.units[i]?.key ?? '' } }
  return undefined
}

export class Tracer {
  private out: TraceParty[] = []
  private nextParty = 0
  private nodeTotal = 0
  private overflow = 0
  private sink: (b: TraceBatch) => void
  /** いま記録中のビームサーチ */
  private cur: TraceSolve | null = null

  constructor(sink: (b: TraceBatch) => void) {
    this.sink = sink
  }

  /** 編成を記録する前の入れ物（解く編成は、あとで solves を足してから push する） */
  party(units: string[], status: TraceStatus, note?: string): TraceParty {
    return { id: this.nextParty++, units, status, solves: [], ...(note ? { note } : {}) }
  }

  push(p: TraceParty) {
    if (this.nextParty > MAX_PARTIES) {
      this.overflow++
      return
    }
    this.out.push(p)
    if (this.out.length >= BATCH) this.flush()
  }

  /** 足切りで落とした編成を記録する */
  cut(units: string[], status: Exclude<TraceStatus, 'viable'>, note?: string) {
    this.push(this.party(units, status, note))
  }

  flush() {
    if (!this.out.length && !this.overflow) return
    this.sink({ parties: this.out, overflow: this.overflow })
    this.out = []
  }

  // ---- ビームサーチの記録 ----

  begin(party: TraceParty, label: string, order?: string[][], cards?: string[]): TraceSolve {
    const s: TraceSolve = { label, ...(order ? { order } : {}), ...(cards ? { cards } : {}), nodes: [], truncated: false, ok: false }
    party.solves.push(s)
    this.cur = s
    return s
  }

  end() {
    this.cur = null
  }

  /** ノードを足す。上限を超えたら足さず、truncated を立てる。足したノードの id（足さなければ -1）を返す */
  node(n: Omit<TraceNode, 'id' | 'dropped'>): number {
    const s = this.cur
    if (!s) return -1
    if (s.nodes.length >= MAX_NODES_PER_SOLVE || this.nodeTotal >= MAX_NODES_TOTAL) {
      s.truncated = true
      return -1
    }
    this.nodeTotal++
    const id = s.nodes.length
    s.nodes.push({ ...n, id, dropped: 0 })
    if (n.success) s.ok = true
    return id
  }

  /** 残さなかった手を、親に数える */
  drop(parent: number) {
    const s = this.cur
    if (!s || parent < 0) return
    s.nodes[parent].dropped++
  }
}
