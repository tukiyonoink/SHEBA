// 探索木（デバッグ用）：探索に使ったサーヴァントを 1 騎選ぶと、その騎を含む編成と、ビームサーチの手の木を見られる。
// 木は左から右へ広がる。ノードを押すと子を開閉する。ノードの位置は自前で計算し、辺は SVG の曲線で描く（ライブラリなし）。
// 「T」は通算の経過ターン、ウェーブは敵の波。ビームの手はウェーブごとに色を変える。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { FAIL_LABEL } from '../engine/trace'
import type { MoveInfo, TraceNode, TraceParty, TraceSolve } from '../engine/trace'
import { Face } from './common'

export interface TraceUnit {
  key: string
  name: string
  face?: string
  support?: boolean
}

type Tone = 'root' | 'ok' | 'warn' | 'bad' | 'mute' | 'step'

interface TNode {
  key: string
  label: ReactNode
  /** ホバーで出す全文 */
  text?: string
  /** ノードの上に出す小さな見出し（「T1・Wave 1」など） */
  badge?: string
  /** ウェーブ（1 始まり）。あればそのウェーブの色になる */
  wave?: number
  sub?: string
  tone: Tone
  /** そのノード（手）のウェーブだけの火力の達成度（0〜1。そのウェーブで 100%）。あればノードの下に帯で出す */
  wavePct?: { wave: number; v: number }
  /** 成功までの道の上にある（強調する） */
  hot?: boolean
  /** ノードの高さ（px。省略は NODE_H）。同じターンのスキルをまとめたノードは、スキルの数だけ高くなる */
  h?: number
  /** 子を作る関数（あれば開閉できる） */
  kids?: () => TNode[]
  open?: boolean
}

const STATUS_LABEL = { cost: 'コスト超過', damage: '火力不足', supply: 'NP 不足' } as const
const PICK_PAGE = 48
type PickFilter = 'all' | 'viable' | 'solved'
const partySolved = (p: TraceParty) => p.solves.some((s) => s.ok)
const partyBest = (p: TraceParty) => Math.max(0, ...p.solves.flatMap((s) => s.nodes.map((n) => n.progress)))
/** まとめたスキルの 1 行（顔 26px・スキル画像 30px）の高さ */
const MOVE_ROW_H = 39

/** 騎の key → 顔画像・名前の引き当て（画面の部品に渡す） */
type Lookup = Map<string, TraceUnit>

function Who({ k, lookup, size = 24 }: { k: string; lookup: Lookup; size?: number }) {
  const u = lookup.get(k)
  return (
    <span className="tn-who" title={u?.name ?? k}>
      <Face src={u?.face} size={size} />
    </span>
  )
}

/** 編成：前衛 3 騎の顔と、控えの顔（「｜」の右） */
/** 宝具担当の並び：ターンごとに、宝具を撃つ騎の顔。宝具を撃たず殴るターンは殴る騎の顔と「殴」 */
function OrderFaces({ s, lookup }: { s: TraceSolve; lookup: Lookup }) {
  const n = Math.max(s.order?.length ?? 0, s.cards?.length ?? 0)
  return (
    <span className="order-faces">
      {Array.from({ length: n }, (_, i) => {
        const np = s.order?.[i] ?? []
        const card = s.cards?.[i] ?? ''
        return (
          <span key={i} className="order-turn">
            {i > 0 && <span className="order-sep">›</span>}
            {np.length ? np.map((k, j) => <Who key={`${k}${j}`} k={k} lookup={lookup} size={24} />) : card ? <><Who k={card} lookup={lookup} size={24} /><b className="order-punch">殴</b></> : <span className="order-sep">－</span>}
          </span>
        )
      })}
    </span>
  )
}

function PartyFaces({ keys, lookup, size = 28 }: { keys: string[]; lookup: Lookup; size?: number }) {
  return (
    <span className="tn-faces">
      {keys.map((k, i) => (
        <span key={`${k}${i}`} className="tn-face-wrap">
          {i === 3 && <span className="tn-sep">｜</span>}
          <Who k={k} lookup={lookup} size={size} />
        </span>
      ))}
    </span>
  )
}

/** 足した手：[動かす騎の顔] [スキル画像] S1 →[対象の顔]。スキル画像が無ければ S1 だけ */
function MoveView({ info, lookup }: { info: MoveInfo; lookup: Lookup }) {
  if (info.ce) {
    return (
      <span className="tn-move">
        <span className="tn-skill-name">{info.ce.name}</span>
        <span className="tn-sep">→</span>
        <Who k={info.ce.unit} lookup={lookup} />
      </span>
    )
  }
  return (
    <span className="tn-move">
      {info.actor === 'mc' ? <Face src={info.actorIcon} size={26} /> : info.actor && <Who k={info.actor} lookup={lookup} size={26} />}
      {info.skillIcon ? (
        <span className="tn-skill-box">
          <img className="tn-skill-ico" src={info.skillIcon} width={30} height={30} loading="lazy" alt="" />
          <span className="tn-skill-no">S{(info.slot ?? 0) + 1}</span>
        </span>
      ) : (
        <span className="tn-skill">S{(info.slot ?? 0) + 1}</span>
      )}
      {info.target && (
        <>
          <span className="tn-sep">→</span>
          <Who k={info.target} lookup={lookup} />
        </>
      )}
      {info.swap && (
        <>
          <span className="tn-sep">⇄</span>
          <Who k={info.swap} lookup={lookup} />
        </>
      )}
    </span>
  )
}

/** ウェーブの色（色相）。ウェーブ番号から決める */
const WAVE_HUES = [212, 28, 150, 285, 345, 55]
const waveColor = (w: number) => `hsl(${WAVE_HUES[(w - 1) % WAVE_HUES.length]} 72% 52%)`
const waveColor2 = (w: number) => `hsl(${(WAVE_HUES[(w - 1) % WAVE_HUES.length] + 40) % 360} 78% 58%)`

/** あるターンの攻撃ノード（宝具を撃つ騎の顔＋「宝具」、宝具を撃たないターンは殴る騎の顔＋「カード」）。無ければ null */
function attackNode(s: TraceSolve, turn: number, key: string, turnWaves: number[], lookup: Lookup): TNode | null {
  const np = s.order?.[turn - 1] ?? []
  const card = s.cards?.[turn - 1] ?? ''
  if (!np.length && !card) return null
  const who = np.length ? np : [card]
  const wave = turnWaves[turn - 1] ?? turn
  return {
    key: `${key}:atk${turn}`,
    badge: `T${turn}・Wave ${wave}`,
    wave,
    label: (
      <span className="tn-move">
        {who.map((k, j) => (
          <Who key={`${k}${j}`} k={k} lookup={lookup} size={26} />
        ))}
        <span className="tn-skill">{np.length ? '宝具' : 'カード'}</span>
      </span>
    ),
    text: `T${turn} ${who.map((k) => lookup.get(k)?.name ?? k).join('+')} ${np.length ? '宝具' : 'カード'}`,
    tone: 'step',
  } as TNode
}

/** ターン from〜to の攻撃ノードを鎖にして、最後に kids をつなぐ。攻撃が無ければ kids をそのまま返す */
function attackChain(s: TraceSolve, from: number, to: number, key: string, turnWaves: number[], lookup: Lookup, hot: boolean, open: boolean, kids?: () => TNode[]): TNode[] {
  const chain: TNode[] = []
  for (let t = from; t <= to; t++) {
    const a = attackNode(s, t, key, turnWaves, lookup)
    if (a) chain.push({ ...a, hot, open })
  }
  if (!chain.length) return kids ? kids() : []
  chain.forEach((n, i) => {
    const next = chain[i + 1]
    if (next) n.kids = () => [next]
    else if (kids) n.kids = kids
  })
  return [chain[0]]
}

/**
 * ビームサーチの木を TNode にする。成功があれば成功までの道を、なければ一番進んだ手までの道を、最初から開く。
 * 各ターンのスキルを使い終えたところに、そのターンの攻撃（宝具・カード）ノードを挟む。
 */
function beamTree(solve: TraceSolve, keyPrefix: string, turnWaves: number[], lookup: Lookup): TNode[] | null {
  const nodes = solve.nodes
  if (!nodes.length) return null
  const lastTurn = solve.order?.length ?? 0
  const kids = new Map<number, TraceNode[]>()
  for (const n of nodes) if (n.parent >= 0) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)!).push(n)
  const target = nodes.find((n) => n.success) ?? nodes.reduce((b, n) => (n.progress > b.progress ? n : b), nodes[0])
  const path = new Set<number>()
  for (let c: TraceNode | undefined = target; c; c = c.parent >= 0 ? nodes[c.parent] : undefined) path.add(c.id)
  // 成功までの道（成功したノードと、その祖先）。強調する
  const hot = new Set<number>()
  for (const n of nodes)
    if (n.success) for (let c: TraceNode | undefined = n; c && !hot.has(c.id); c = c.parent >= 0 ? nodes[c.parent] : undefined) hot.add(c.id)
  const turnOf = (n: TraceNode): number | undefined => {
    const m = /^T(\d+) /.exec(n.move)
    return n.info?.turn ?? (m ? Number(m[1]) : undefined)
  }
  const make = (head: TraceNode): TNode => {
    // 同じターンのスキルが 1 手ずつ続くところ（途中で枝分かれしない）は、順不同の組として 1 ノードにまとめる
    const chain = [head]
    for (let tail = head; ; ) {
      const next = kids.get(tail.id) ?? []
      const t0 = turnOf(tail)
      if (next.length !== 1 || t0 === undefined || turnOf(next[0]) !== t0 || !tail.info?.actor || !next[0].info?.actor) break
      chain.push(next[0])
      tail = next[0]
    }
    const n = chain[chain.length - 1]
    const merged = chain.length > 1
    const children = kids.get(n.id) ?? []
    const sub = n.success ? '成功' : n.fail ? (FAIL_LABEL[n.fail] ?? n.fail) : ''
    const droppedN = chain.reduce((a, c) => a + (c.dropped ?? 0), 0)
    const dropped = droppedN ? ` ・他 ${droppedN} 手は残らず` : ''
    // 手の先頭の「T3 」は通算の経過ターン。ターン → ウェーブは turnWaves で引く
    const m = /^T(\d+) (.*)$/.exec(n.move)
    const turn = turnOf(n)
    const wave = turn !== undefined ? (turnWaves[turn - 1] ?? turn) : undefined
    const cur = turn ?? 1 // 今いるターン（出発点は 1 ターン目の前）
    // 子を「どのターンの手か」でまとめる。次のターンの手の前には、このターンの攻撃を挟む
    const groups = new Map<number, TraceNode[]>()
    for (const c of children) {
      const t = turnOf(c) ?? cur
      ;(groups.get(t) ?? groups.set(t, []).get(t)!).push(c)
    }
    const makeKids = (): TNode[] => {
      const out: TNode[] = []
      for (const [t, cs] of groups) {
        const gHot = cs.some((c) => hot.has(c.id))
        const gOpen = cs.some((c) => path.has(c.id))
        if (t <= cur) out.push(...cs.map(make))
        else out.push(...attackChain(solve, cur, t - 1, `${keyPrefix}:${n.id}>${t}`, turnWaves, lookup, gHot, gOpen, () => cs.map(make)))
      }
      return out
    }
    let kidsFn: (() => TNode[]) | undefined = children.length ? makeKids : undefined
    // 成功した手の後ろは、残りのターンの攻撃までつなぐ
    if (n.success && !children.length && lastTurn >= cur) {
      kidsFn = () => attackChain(solve, cur, lastTurn, `${keyPrefix}:${n.id}`, turnWaves, lookup, true, true)
    }
    // まとめたスキルは、順を問わない組なので、騎・スキル番号の順に並べて出す
    const infos = merged ? chain.map((c) => c.info!).sort((x, y) => (x.actor === 'mc' ? 1 : 0) - (y.actor === 'mc' ? 1 : 0) || (x.actor ?? '').localeCompare(y.actor ?? '') || (x.slot ?? 0) - (y.slot ?? 0) || (x.target ?? '').localeCompare(y.target ?? '')) : []
    return {
      key: `${keyPrefix}:${head.id}`,
      label: merged ? (
        <span className="tn-moves">
          {infos.map((info, i) => (
            <MoveView key={i} info={info} lookup={lookup} />
          ))}
        </span>
      ) : n.info ? (
        <MoveView info={n.info} lookup={lookup} />
      ) : m ? (
        m[2]
      ) : (
        n.move
      ),
      h: merged ? NODE_H + (chain.length - 1) * MOVE_ROW_H : undefined,
      text: `${chain.map((c) => c.move).join('\n')}\n${sub}${dropped}`,
      badge: turn !== undefined ? `T${turn}・Wave ${wave}` : undefined,
      wave,
      sub: sub + dropped,
      tone: n.success ? 'ok' : 'step',
      wavePct: wave !== undefined && n.waves ? { wave, v: n.success ? 1 : (n.waves[wave - 1] ?? 0) } : undefined,
      hot: chain.some((c) => hot.has(c.id)),
      kids: kidsFn,
      open: chain.some((c) => path.has(c.id)),
    }
  }
  // 出発点のノードは出さず、その子（最初の手）を並べる
  const rootKids = make(nodes[0]).kids
  return rootKids ? rootKids() : []
}

/** 宝具担当の並び 1 つ分の根。ビームの木があればそれを、無ければ（最大限の支援で解決）ターンごとの攻撃の鎖をつなぐ */
function solveNode(s: TraceSolve, key: string, turnWaves: number[], lookup: Lookup): TNode {
  const tree = beamTree(s, key, turnWaves, lookup)
  const sub = s.ok
    ? tree
      ? `成功（手 ${s.nodes.length}${s.truncated ? '＋省略' : ''}）`
      : '成功（最大限の支援で解決。ビームなし）'
    : tree
      ? `解なし（手 ${s.nodes.length}${s.truncated ? '＋省略' : ''}）`
      : '解なし（最大限の支援で届かず）'
  const kids = tree?.length ? () => tree : s.ok ? () => attackChain(s, 1, s.order?.length ?? 0, `${key}:all`, turnWaves, lookup, true, true) : undefined
  return { key, badge: '宝具担当', label: s.label, text: `宝具担当 ${s.label}`, sub, tone: s.ok ? 'ok' : 'warn', hot: s.ok, kids, open: s.ok && !!kids }
}

/** 全部のノードを開く指定（key → true）。多すぎると描画が重いので上限まで */
const EXPAND_MAX = 4000
function expandAll(root: TNode): { map: Map<string, boolean>; capped: boolean } {
  const map = new Map<string, boolean>()
  let capped = false
  const walk = (n: TNode) => {
    if (!n.kids) return
    if (map.size >= EXPAND_MAX) {
      capped = true
      return
    }
    map.set(n.key, true)
    for (const c of n.kids()) walk(c)
  }
  walk(root)
  return { map, capped }
}

// ---- 配置と描画 ----
const NODE_W = 172
const NODE_H = 86
const GAP_X = 44
const GAP_Y = 12
/** 縦に流すとき（上から下）の、深さ方向の間隔と、同じ深さの横の間隔 */
const GAP_DOWN = 40
const GAP_SIDE = 14
const ZOOM_MIN = 0.25
const ZOOM_MAX = 2.5
const PAD = 14

interface Laid {
  node: TNode
  depth: number
  /** 深さに直交する方向の中心の位置（横に流すときは y、縦に流すときは x） */
  c: number
  /** ノードの高さ */
  h: number
  kids: Laid[]
}

/** gap = 同じ深さのノードの間隔。ノードの高さが違うので、位置は中心で持つ（横に流すときは高さ、縦に流すときは幅 NODE_W で並べる） */
function layout(node: TNode, depth: number, isOpen: (n: TNode) => boolean, cursor: { y: number }, gap: number, down: boolean): Laid {
  const h = node.h ?? NODE_H
  const kids = isOpen(node) && node.kids ? node.kids() : []
  if (!kids.length) {
    const size = down ? NODE_W : h
    const c = cursor.y + size / 2
    cursor.y += size + gap
    return { node, depth, c, h, kids: [] }
  }
  const ks = kids.map((k) => layout(k, depth + 1, isOpen, cursor, gap, down))
  return { node, depth, c: (ks[0].c + ks[ks.length - 1].c) / 2, h, kids: ks }
}

const TONE_COLOR: Record<Exclude<Tone, 'step'>, [string, string]> = {
  root: ['var(--accent)', 'var(--accent)'],
  ok: ['#2e9e5b', '#5fd08a'],
  warn: ['#c98a1b', '#f0b74a'],
  bad: ['var(--danger)', '#ff9a9a'],
  mute: ['var(--line)', 'var(--line)'],
}
function colorsOf(n: TNode): [string, string] {
  if (n.tone === 'ok' && n.wave === undefined) return TONE_COLOR.ok
  if (n.wave !== undefined) return n.tone === 'ok' ? [TONE_COLOR.ok[0], waveColor(n.wave)] : [waveColor(n.wave), waveColor2(n.wave)]
  if (n.tone === 'step') return ['var(--accent)', '#a78bfa']
  return TONE_COLOR[n.tone]
}

function flatten(l: Laid, out: Laid[] = []): Laid[] {
  out.push(l)
  for (const k of l.kids) flatten(k, out)
  return out
}

function Canvas({ root, over, onToggle, down, zoom }: { root: TNode; over: Map<string, boolean>; onToggle: (n: TNode, open: boolean) => void; down: boolean; zoom: number }) {
  const isOpen = (n: TNode) => over.get(n.key) ?? !!n.open
  const laid = layout(root, 0, isOpen, { y: 0 }, down ? GAP_SIDE : GAP_Y, down)
  const all = flatten(laid)
  // 深さに直交する方向のノードの大きさ。親の高さが子の並びより大きいと上にはみ出すので、全体を寄せる
  const size = (l: Laid) => (down ? NODE_W : l.h)
  const shift = Math.min(...all.map((l) => l.c - size(l) / 2))
  const bTop = (l: Laid) => l.c - size(l) / 2 - shift
  const maxB = Math.max(...all.map((l) => bTop(l) + size(l)))
  // 縦に流すときの、深さごとの上端（その深さの一番高いノードに合わせる）
  const levelH: number[] = []
  for (const l of all) levelH[l.depth] = Math.max(levelH[l.depth] ?? 0, l.h)
  const levelTop: number[] = []
  let acc = 0
  levelH.forEach((hh, d) => {
    levelTop[d] = acc
    acc += hh + GAP_DOWN
  })
  // 選んだときに、根のノードが見える位置までスクロールしておく（木が長いと、根が画面の外になるため）。縦横を切り替えたときも
  const ref = useRef<HTMLDivElement>(null)
  const rootC = laid.c - shift
  useLayoutEffect(() => {
    const box = ref.current?.parentElement?.parentElement
    if (!box) return
    if (down) {
      box.scrollLeft = Math.max(0, rootC * zoom - box.clientWidth / 2)
      box.scrollTop = 0
    } else {
      box.scrollTop = Math.max(0, rootC * zoom - box.clientHeight / 2)
      box.scrollLeft = 0
    }
    // 選び直したとき（key が変わって作り直されたとき）と、縦横の切り替えだけ。開閉・拡大では動かさない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [down])
  const anyHot = all.some((l) => l.node.hot)
  const maxDepth = Math.max(...all.map((l) => l.depth))
  // 横に流す：深さ = x、幅方向 = y。縦に流す：深さ = y、幅方向 = x
  const width = down ? maxB : (maxDepth + 1) * (NODE_W + GAP_X) - GAP_X
  const height = down ? acc - GAP_DOWN : maxB
  const pos = (l: Laid) => (down ? { x: bTop(l), y: levelTop[l.depth] } : { x: l.depth * (NODE_W + GAP_X), y: bTop(l) })
  const edges: { id: string; d: string; x1: number; y1: number; x2: number; y2: number; c1: string; c2: string; hot: boolean }[] = []
  for (const l of all)
    for (const k of l.kids) {
      const a = pos(l)
      const b = pos(k)
      const x1 = down ? a.x + NODE_W / 2 : a.x + NODE_W
      const y1 = down ? a.y + l.h : a.y + l.h / 2
      const x2 = down ? b.x + NODE_W / 2 : b.x
      const y2 = down ? b.y : b.y + k.h / 2
      const d = down ? `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}` : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`
      edges.push({ id: `${l.node.key}>${k.node.key}`, d, x1, y1, x2, y2, c1: colorsOf(l.node)[0], c2: colorsOf(k.node)[0], hot: !!l.node.hot && !!k.node.hot })
    }
  return (
    // 外側は拡大後の大きさ（スクロール範囲のため）、内側は拡大前の大きさを scale で拡大する
    <div style={{ width: width * zoom, height: height * zoom }}>
    <div ref={ref} className="tree-canvas" style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
      <svg className="tree-edges" width={width} height={height}>
        <defs>
          {edges.map((e, i) => (
            <linearGradient key={e.id} id={`tg${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2}>
              <stop offset="0" style={{ stopColor: e.c1 }} />
              <stop offset="1" style={{ stopColor: e.c2 }} />
            </linearGradient>
          ))}
        </defs>
        {edges.map((e, i) => (
          <path key={e.id} d={e.d} stroke={`url(#tg${i})`} className={anyHot ? (e.hot ? 'hot' : 'dim') : undefined} />
        ))}
      </svg>
      {all.map((l) => {
        const n = l.node
        const [c1, c2] = colorsOf(n)
        const open = isOpen(n)
        const p = pos(l)
        const style = { left: p.x, top: p.y, width: NODE_W, height: l.h, '--c1': c1, '--c2': c2 } as CSSProperties
        return (
          <button key={n.key} className={`tn ${n.kids ? 'has-kids' : ''} ${n.tone === 'mute' ? 'is-mute' : ''} ${anyHot ? (n.hot ? 'hot' : 'dim') : ''}`} style={style} title={n.text ?? (typeof n.label === 'string' ? n.label : undefined)} onClick={() => n.kids && onToggle(n, !open)}>
            {n.badge && <span className="tn-badge">{n.badge}</span>}
            <span className="tn-label">{n.label}</span>
            {n.sub && <span className="tn-sub">{n.sub}</span>}
            {n.kids && <span className={`tn-caret ${open ? 'open' : ''}`}>›</span>}
            {n.wavePct && (
              <span className="tn-waves">
                <span className="tn-wave" style={{ '--wc': waveColor(n.wavePct.wave), '--p': `${Math.floor(n.wavePct.v * 100)}%` } as CSSProperties} title={`Wave ${n.wavePct.wave}：${Math.floor(n.wavePct.v * 100)}%`}>
                  <span className="tn-wave-fill" />
                  <span className="tn-wave-text">{Math.floor(n.wavePct.v * 100)}%</span>
                </span>
              </span>
            )}
          </button>
        )
      })}
    </div>
    </div>
  )
}

export function SearchTree({
  parties,
  units,
  overflow,
  version,
  turnWaves,
}: {
  parties: TraceParty[]
  units: TraceUnit[]
  overflow: number
  version: number
  /** 通算の経過ターン（1 始まり）→ ウェーブ（1 始まり）の対応。ターン t のウェーブは turnWaves[t - 1] */
  turnWaves: number[]
}) {
  // 選んだ編成（前衛 → 控えの並びを `,` でつないだもの）と、選択欄の絞り込み・表示数
  const [sel, setSel] = useState('')
  const [optSel, setOptSel] = useState('')
  const [capped, setCapped] = useState(false)
  const [filter, setFilter] = useState<PickFilter>('all')
  const [pick, setPick] = useState(PICK_PAGE)
  const [over, setOver] = useState<Map<string, boolean>>(new Map())
  const [full, setFull] = useState(false)
  // 縦横の向き（down = 上から下へ流す）と拡大率
  const [down, setDown] = useState(false)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const pendingScroll = useRef<{ left: number; top: number } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)

  // 全画面表示：Esc で戻る。表示中は後ろのページを動かさない
  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [full])

  // 拡大・縮小：(px, py) = スクロール枠の左上からの位置（省略は枠の中央）を中心にして、その点の下の内容が動かないようにする
  const zoomBy = (factor: number, px?: number, py?: number) => {
    const box = scrollRef.current
    const z0 = zoomRef.current
    const z1 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z0 * factor))
    if (!box || z1 === z0) return
    const cx = px ?? box.clientWidth / 2
    const cy = py ?? box.clientHeight / 2
    pendingScroll.current = { left: ((box.scrollLeft + cx - PAD) / z0) * z1 - cx + PAD, top: ((box.scrollTop + cy - PAD) / z0) * z1 - cy + PAD }
    zoomRef.current = z1
    setZoom(z1)
  }
  const zoomReset = () => {
    zoomRef.current = 1
    setZoom(1)
  }
  useLayoutEffect(() => {
    const box = scrollRef.current
    const p = pendingScroll.current
    pendingScroll.current = null
    if (box && p) {
      box.scrollLeft = Math.max(0, p.left)
      box.scrollTop = Math.max(0, p.top)
    }
  }, [zoom])
  // Ctrl + スクロール（トラックパッドのピンチも同じ）で拡大・縮小。ふつうのスクロールはそのまま
  const hasBox = !!sel
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const r = box.getBoundingClientRect()
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasBox])

  // マウスの左ボタンのドラッグで移動する（動かしたあとのクリックは、ノードの開閉にしない）
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = scrollRef.current
    if (!box || e.button !== 0 || e.pointerType !== 'mouse') return
    const x0 = e.clientX
    const y0 = e.clientY
    const l0 = box.scrollLeft
    const t0 = box.scrollTop
    dragged.current = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0
      const dy = ev.clientY - y0
      if (!dragged.current && Math.abs(dx) + Math.abs(dy) < 5) return
      dragged.current = true
      box.classList.add('dragging')
      box.scrollLeft = l0 - dx
      box.scrollTop = t0 - dy
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      box.classList.remove('dragging')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const byKey = useMemo(() => new Map(units.map((u) => [u.key, u])), [units])
  const waveList = useMemo(() => [...new Set(turnWaves)], [turnWaves])

  // 編成（前衛 → 控えの並びが同じもの）ごとにまとめる。解のある編成 → 通過した編成（進んだ順）→ 足切りの順
  const groups = useMemo(() => {
    void version
    const m = new Map<string, TraceParty[]>()
    for (const p of parties) {
      const k = p.units.join(',')
      const g = m.get(k)
      if (g) g.push(p)
      else m.set(k, [p])
    }
    const list = [...m.entries()].map(([key, records]) => {
      const solved = records.some(partySolved)
      const viable = records.some((p) => p.status === 'viable')
      return { key, units: records[0].units, records, solved, viable, rank: solved ? 0 : viable ? 1 : 2, best: viable ? Math.max(...records.map(partyBest)) : 0 }
    })
    list.sort((a, b) => a.rank - b.rank || b.best - a.best)
    return list
  }, [parties, version])
  const filtered = useMemo(() => groups.filter((g) => (filter === 'solved' ? g.solved : filter === 'viable' ? g.viable : true)), [groups, filter])

  // 選んだ編成（未選択・見えなくなったときは一番左）
  const group = useMemo(() => groups.find((g) => g.key === sel) ?? filtered[0], [groups, filtered, sel])
  // 宝具担当の並び（編成の記録 × 解決ごと）。一番左が既定
  const options = useMemo(
    () =>
      (group?.records ?? [])
        .filter((p) => p.status === 'viable')
        .flatMap((p) => p.solves.map((s, j) => ({ id: `p:${p.id}:${j}`, p, s })))
        .sort((a, b) => Number(b.s.ok) - Number(a.s.ok)),
    [group],
  )
  const opt = options.find((o) => o.id === optSel) ?? options[0]

  const tree = useMemo((): TNode | null => {
    if (!group) return null
    const name = (k: string) => byKey.get(k)?.name ?? k
    const first = group.records[0]
    const status = group.solved ? '解あり' : group.viable ? '解なし' : (first.status === 'viable' ? '' : STATUS_LABEL[first.status])
    return {
      key: `root:${group.key}`,
      label: <PartyFaces keys={group.units} lookup={byKey} size={20} />,
      text: group.units.map(name).join(' ＋ '),
      sub: status,
      tone: 'root',
      hot: group.solved,
      open: true,
      kids: opt ? () => [solveNode(opt.s, opt.id, turnWaves, byKey)] : undefined,
    }
  }, [group, opt, byKey, turnWaves])

  return (
    <div className={`search-tree ${full ? 'tree-full' : ''}`}>
      <div className="row wrap">
        <label>
          表示
          <select value={filter} onChange={(e) => { setFilter(e.target.value as PickFilter); setPick(PICK_PAGE) }}>
            <option value="all">すべての編成</option>
            <option value="viable">足切りを通った編成</option>
            <option value="solved">解のある編成</option>
          </select>
        </label>
        <span className="muted">記録した編成 {parties.length.toLocaleString()} 件{overflow ? `（上限で ${overflow.toLocaleString()} 件は省略）` : ''}</span>
        <span className="tree-tools">
          <button onClick={() => setDown((d) => !d)} title="木を流す向きを、左から右・上から下で切り替えます">
            {down ? '横に流す（左→右）' : '縦に流す（上→下）'}
          </button>
          <button
            disabled={!tree}
            onClick={() => {
              if (!tree) return
              const r = expandAll(tree)
              setOver(r.map)
              setCapped(r.capped)
            }}
            title="いま出ている木のノードを全部開きます（多いときは先頭の 4000 個まで）"
          >
            全展開
          </button>
          <button
            disabled={!tree}
            onClick={() => {
              setOver(new Map())
              setCapped(false)
            }}
            title="開閉を最初の状態に戻します"
          >
            初期表示
          </button>
          <button onClick={() => zoomBy(1 / 1.25)} disabled={zoom <= ZOOM_MIN} title="縮小（Ctrl + スクロールでも）">
            −
          </button>
          <button onClick={zoomReset} title="拡大率を 100% に戻します">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => zoomBy(1.25)} disabled={zoom >= ZOOM_MAX} title="拡大（Ctrl + スクロールでも）">
            ＋
          </button>
        </span>
        <button className="tree-full-btn" onClick={() => setFull((f) => !f)}>
          {full ? '元に戻す' : '全画面表示'}
        </button>
      </div>
      {waveList.length > 0 && (
        <div className="tree-legend">
          <span className="muted">T は通算の経過ターン</span>
          {waveList.map((w) => (
            <span key={w} className="tree-chip" style={{ '--c1': waveColor(w), '--c2': waveColor2(w) } as CSSProperties}>
              Wave {w}
            </span>
          ))}
        </div>
      )}
      <div className="party-pick">
        {filtered.slice(0, pick).map((g) => (
          <button
            key={g.key}
            className={`party-chip ${g.solved ? 'solved' : g.viable ? 'viable' : 'cut'} ${g.key === group?.key ? 'sel' : ''}`}
            title={g.units.map((k) => byKey.get(k)?.name ?? k).join('・')}
            onClick={() => {
              setSel(g.key)
              setOptSel('')
              setOver(new Map())
            }}
          >
            <PartyFaces keys={g.units} lookup={byKey} size={24} />
          </button>
        ))}
        {filtered.length > pick && <button onClick={() => setPick((n) => n + PICK_PAGE)}>＋{Math.min(PICK_PAGE, filtered.length - pick)}</button>}
      </div>
      {options.length > 0 && (
        <div className="party-pick order-pick">
          {options.map((o) => (
            <button
              key={o.id}
              className={`party-chip ${o.s.ok ? 'solved' : 'viable'} ${o.id === opt?.id ? 'sel' : ''}`}
              title={`${o.s.label}${o.p.note ? `（${o.p.note}）` : ''}`}
              onClick={() => {
                setOptSel(o.id)
                setOver(new Map())
              }}
            >
              <OrderFaces s={o.s} lookup={byKey} />
            </button>
          ))}
        </div>
      )}
      {capped && <div className="muted">ノードが多いので、全展開は先頭の {EXPAND_MAX} 個までです。</div>}
      {tree ? (
        <div
          className="tree-scroll"
          ref={scrollRef}
          onPointerDown={onPointerDown}
          onClickCapture={(e) => {
            if (dragged.current) {
              e.stopPropagation()
              e.preventDefault()
              dragged.current = false
            }
          }}
        >
          <Canvas key={tree.key} root={tree} over={over} down={down} zoom={zoom} onToggle={(n, open) => setOver((m) => new Map(m).set(n.key, open))} />
        </div>
      ) : (
        <p className="muted">編成の顔を選ぶと、その編成の探索結果と、ビームサーチの手の木が出ます。ノードを押すと開閉します。</p>
      )}
    </div>
  )
}
