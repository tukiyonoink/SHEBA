// 探索木（デバッグ用）：探索に使ったサーヴァントを 1 騎選ぶと、その騎を含む編成と、ビームサーチの手の木を見られる。
// 木は左から右へ広がる。ノードを押すと子を開閉する。
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { FAIL_LABEL } from '../engine/trace'
import type { TraceNode, TraceParty, TraceSolve } from '../engine/trace'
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
  sub?: string
  tone: Tone
  /** 進み具合（0〜1）。あればノードの背景に帯で出す */
  progress?: number
  /** 子を作る関数（あれば開閉できる） */
  kids?: () => TNode[]
  open?: boolean
}

const STATUS_LABEL = { cost: 'コスト超過', damage: '火力不足', supply: 'NP 不足' } as const
const PAGE = 30

function Branch({ node }: { node: TNode }) {
  const [open, setOpen] = useState(!!node.open)
  const kids = open && node.kids ? node.kids() : []
  const style = node.progress !== undefined ? ({ '--p': `${Math.round(node.progress * 100)}%` } as React.CSSProperties) : undefined
  return (
    <div className="tree-branch">
      <button className={`tree-node tone-${node.tone} ${node.progress !== undefined ? 'has-progress' : ''}`} style={style} onClick={() => node.kids && setOpen((o) => !o)}>
        <span className="tree-label">{node.label}</span>
        {node.sub && <span className="tree-sub">{node.sub}</span>}
        {node.kids && <span className="tree-caret">{open ? '◀' : '▶'}</span>}
      </button>
      {kids.length > 0 && (
        <div className="tree-kids">
          {kids.map((k) => (
            <div className="tree-kid" key={k.key}>
              <Branch node={k} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** ビームサーチの木を TNode にする。成功があれば成功までの道を、なければ一番進んだ手までの道を、最初から開く */
function beamTree(solve: TraceSolve, keyPrefix: string): TNode | null {
  const nodes = solve.nodes
  if (!nodes.length) return null
  const kids = new Map<number, TraceNode[]>()
  for (const n of nodes) if (n.parent >= 0) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)!).push(n)
  const target = nodes.find((n) => n.success) ?? nodes.reduce((b, n) => (n.progress > b.progress ? n : b), nodes[0])
  const path = new Set<number>()
  for (let c: TraceNode | undefined = target; c; c = c.parent >= 0 ? nodes[c.parent] : undefined) path.add(c.id)
  const make = (n: TraceNode): TNode => {
    const children = kids.get(n.id) ?? []
    const sub = n.success ? '成功' : `${Math.round(n.progress * 100)}%${n.fail ? ` ${FAIL_LABEL[n.fail] ?? n.fail}` : ''}`
    const dropped = n.dropped ? ` ・他 ${n.dropped} 手は残らず` : ''
    return {
      key: `${keyPrefix}:${n.id}`,
      label: n.move,
      sub: sub + dropped,
      tone: n.success ? 'ok' : 'step',
      progress: n.success ? 1 : n.progress,
      kids: children.length ? () => children.map(make) : undefined,
      open: path.has(n.id),
    }
  }
  return make(nodes[0])
}

function solveNode(s: TraceSolve, key: string): TNode {
  const tree = beamTree(s, key)
  const sub = s.ok
    ? tree
      ? `成功（手 ${s.nodes.length}${s.truncated ? '＋省略' : ''}）`
      : '成功（最大限の支援で解決。ビームなし）'
    : tree
      ? `解なし（手 ${s.nodes.length}${s.truncated ? '＋省略' : ''}）`
      : '解なし（最大限の支援で届かず）'
  return {
    key,
    label: `宝具担当 ${s.label}`,
    sub,
    tone: s.ok ? 'ok' : 'warn',
    kids: tree ? () => [tree] : undefined,
    open: s.ok && !!tree,
  }
}

export function SearchTree({ parties, units, overflow, version }: { parties: TraceParty[]; units: TraceUnit[]; overflow: number; version: number }) {
  const [sel, setSel] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const byKey = useMemo(() => new Map(units.map((u) => [u.key, u])), [units])

  // 各騎が入った編成の数
  const counts = useMemo(() => {
    void version
    const m = new Map<string, number>()
    for (const p of parties) for (const k of new Set(p.units)) m.set(k, (m.get(k) ?? 0) + 1)
    return m
  }, [parties, version])
  const options = useMemo(() => units.filter((u) => counts.has(u.key)).sort((a, b) => (counts.get(b.key) ?? 0) - (counts.get(a.key) ?? 0)), [units, counts])

  const mine = useMemo(() => {
    void version
    return sel ? parties.filter((p) => p.units.includes(sel)) : []
  }, [parties, sel, version])

  const tree = useMemo((): TNode | null => {
    if (!sel) return null
    const u = byKey.get(sel)
    const cut = { cost: [] as TraceParty[], damage: [] as TraceParty[], supply: [] as TraceParty[] }
    const through: TraceParty[] = []
    for (const p of mine) {
      if (p.status === 'viable') through.push(p)
      else cut[p.status].push(p)
    }
    const solved = (p: TraceParty) => p.solves.some((s) => s.ok)
    const best = (p: TraceParty) => Math.max(0, ...p.solves.flatMap((s) => s.nodes.map((n) => n.progress)))
    through.sort((a, b) => Number(solved(b)) - Number(solved(a)) || best(b) - best(a))
    const name = (k: string) => byKey.get(k)?.name ?? k
    const partyLabel = (p: TraceParty) => {
      const front = p.units.slice(0, 3).map(name).join(' ＋ ')
      const bench = p.units.slice(3).map(name).join('・')
      return `${front}${bench ? ` ｜控え ${bench}` : ''}`
    }
    const groups: TNode[] = []
    for (const st of ['cost', 'damage', 'supply'] as const) {
      const list = cut[st]
      if (!list.length) continue
      groups.push({
        key: `cut:${st}`,
        label: `足切り：${STATUS_LABEL[st]}`,
        sub: `${list.length.toLocaleString()} 件`,
        tone: 'bad',
        kids: () => [
          ...list.slice(0, PAGE).map((p) => ({ key: `cut:${st}:${p.id}`, label: partyLabel(p), sub: p.note, tone: 'mute' as const })),
          ...(list.length > PAGE ? [{ key: `cut:${st}:more`, label: `他 ${(list.length - PAGE).toLocaleString()} 件`, tone: 'mute' as const }] : []),
        ],
      })
    }
    if (through.length) {
      const shownList = through.slice(0, limit)
      groups.unshift({
        key: 'through',
        label: '足切りを通った編成',
        sub: `${through.length.toLocaleString()} 件（解あり ${through.filter(solved).length.toLocaleString()}）`,
        tone: 'ok',
        open: true,
        kids: () => [
          ...shownList.map((p, i) => ({
            key: `p:${p.id}`,
            label: partyLabel(p),
            sub: `${solved(p) ? '解あり' : '解なし'}${p.note ? `・${p.note}` : ''}`,
            tone: solved(p) ? ('ok' as const) : ('warn' as const),
            open: i === 0 && solved(p),
            kids: () => p.solves.map((s, j) => solveNode(s, `p:${p.id}:${j}`)),
          })),
          ...(through.length > limit ? [{ key: 'through:more', label: `他 ${(through.length - limit).toLocaleString()} 件`, tone: 'mute' as const }] : []),
        ],
      })
    }
    return {
      key: `root:${sel}`,
      label: (
        <span className="tree-root-label">
          <Face src={u?.face} size={28} />
          {u?.name ?? sel}
        </span>
      ),
      sub: `編成 ${mine.length.toLocaleString()} 件`,
      tone: 'root',
      open: true,
      kids: () => groups,
    }
  }, [sel, mine, byKey, limit])

  return (
    <div className="search-tree">
      <div className="row wrap">
        <label>
          サーヴァント
          <select
            value={sel}
            onChange={(e) => {
              setSel(e.target.value)
              setLimit(PAGE)
            }}
          >
            <option value="">選んでください</option>
            {options.map((u) => (
              <option key={u.key} value={u.key}>
                {u.name}
                {u.support ? '（サポート）' : ''}・編成 {(counts.get(u.key) ?? 0).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        {tree && mine.filter((p) => p.status === 'viable').length > limit && <button onClick={() => setLimit((n) => n + PAGE)}>通った編成をさらに表示</button>}
        <span className="muted">記録した編成 {parties.length.toLocaleString()} 件{overflow ? `（上限で ${overflow.toLocaleString()} 件は省略）` : ''}</span>
      </div>
      {tree ? (
        <div className="tree-scroll">
          <Branch key={tree.key} node={tree} />
        </div>
      ) : (
        <p className="muted">サーヴァントを選ぶと、その騎を含む編成の探索結果と、ビームサーチの手の木が出ます。ノードを押すと開閉します。</p>
      )}
    </div>
  )
}
