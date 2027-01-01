// クラススコア：クラス → 項目の順に分け、マスをカードで並べる。押すと解放する。
import { useState } from 'react'
import { openSquares, setSquares, squareKey, type ClassPick } from '../../state/classScore'
import { getClassBoards, type ClassBoardSummary } from '../../data/atlas'
import { buffValue } from '../../engine/describe'
import type { AppState } from '../../state/store'
import { Section } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { CLASS_ICON_ID } from '../../data/assets'
import { ClassIcon } from '../servants/ServantGrid'

/** 項目の並び順（ここに無い名前は後ろに付ける） */
const ITEM_ORDER = [
  'Busterカード威力アップ',
  'Artsカード威力アップ',
  'Quickカード威力アップ',
  'Extra Attackカード性能アップ',
  '宝具威力アップ',
  'クリティカル威力アップ',
  'Busterクリティカル威力アップ',
  'Artsクリティカル威力アップ',
  'Quickクリティカル威力アップ',
  'スター発生アップ',
]
const order = (name: string) => (ITEM_ORDER.indexOf(name) + 1 || ITEM_ORDER.length + 1)

type Square = ClassBoardSummary['squares'][number]
const valueOf = (s: Square) => s.targetSkill.functions[0]?.svals[0]?.Value ?? 0
const typeOf = (s: Square) => s.targetSkill.functions[0]?.buffs[0]?.type ?? ''

function itemsOf(board: ClassBoardSummary): [string, Square[]][] {
  const by = new Map<string, Square[]>()
  for (const s of board.squares) by.set(s.targetSkill.name, [...(by.get(s.targetSkill.name) ?? []), s])
  return [...by].sort((a, b) => order(a[0]) - order(b[0]))
}

export function ClassScoreBoards({
  boards,
  open,
  fixed,
  onSet,
}: {
  boards: ClassBoardSummary[]
  /** 効果が出ているマス（`squareKey` の通し番号） */
  open: Set<number>
  /** 外せないマス（クエスト計算では登録済みの分） */
  fixed?: Set<number>
  onSet: (board: ClassBoardSummary, ids: number[], on: boolean) => void
}) {
  const list = boards.filter((b) => b.id < 10000)
  const [boardId, setBoardId] = useState<number | null>(null)
  const board = list.find((b) => b.id === boardId) ?? list[0]
  if (!board) return null
  const isOpen = (s: Square, b = board) => open.has(squareKey(b.id, s.id))
  const isFixed = (s: Square) => !!fixed?.has(squareKey(board.id, s.id))
  const count = (b: ClassBoardSummary) => b.squares.filter((s) => isOpen(s, b)).length
  /** 外せないマスを除いた全部を入れる／外す */
  const bulk = (squares: Square[]) => {
    const free = squares.filter((s) => !isFixed(s))
    const ids = free.map((s) => s.id)
    const all = free.length > 0 && free.every((s) => isOpen(s))
    return (
      <button className="mini" disabled={!ids.length} onClick={() => onSet(board, ids, !all)}>
        {all ? 'すべて解除' : 'すべて解放'}
      </button>
    )
  }
  return (
    <div className="score">
      <div className="score-tabs" role="tablist" aria-label="クラス">
        {list.map((b) => (
          <button key={b.id} role="tab" aria-selected={b.id === board.id} className={`score-tab ${b.id === board.id ? 'on' : ''}`} onClick={() => setBoardId(b.id)}>
            <span className="board-icons">
              {b.classes
                .filter((c) => CLASS_ICON_ID[c.className])
                .map((c) => (
                  <ClassIcon key={c.className} className={c.className} size={b.classes.length > 1 ? 18 : 28} />
                ))}
            </span>
            <span>{b.name}</span>
            <small className="muted">
              {count(b)}/{b.squares.length}
            </small>
          </button>
        ))}
      </div>
      <div className="row wrap">
        <strong>{board.name}</strong>
        {bulk(board.squares)}
      </div>
      {itemsOf(board).map(([name, squares]) => {
        const type = typeOf(squares[0])
        const total = squares.filter((s) => isOpen(s)).reduce((n, s) => n + valueOf(s), 0)
        const icon = squares[0].targetSkill.icon
        return (
          <div key={name} className="score-item">
            <h3 className="score-head">
              {icon && <img src={icon} alt="" width={26} height={26} />}
              {name}
              <span className="score-total">{total ? `+${buffValue(type, total)}` : '—'}</span>
              {bulk(squares)}
            </h3>
            <div className="score-cards">
              {squares.map((s) => (
                <button
                  key={s.id}
                  className={`score-card ${isOpen(s) ? 'on' : ''}`}
                  aria-pressed={isOpen(s)}
                  disabled={isFixed(s)}
                  title={`${name} +${buffValue(type, valueOf(s))}`}
                  onClick={() => onSet(board, [s.id], !isOpen(s))}
                >
                  {icon && <img src={icon} alt="" width={28} height={28} />}
                  <span>+{buffValue(type, valueOf(s))}</span>
                  {isFixed(s) && <small>登録済</small>}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ClassScoreTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const boards = useAsync(getClassBoards, [])
  const pick: ClassPick = state
  return (
    <Section title="クラススコア">
      <p className="muted">解放しているマスを押してください。ここで登録した内容は、クエスト計算と探索に最初から反映されます。</p>
      {boards.loading && <p className="muted">読み込み中…</p>}
      {boards.error && <p className="error">{boards.error}</p>}
      {boards.data && (
        <ClassScoreBoards boards={boards.data} open={openSquares(pick, boards.data)} onSet={(b, ids, on) => update((s) => ({ ...s, ...setSquares(s, b, ids, on) }))} />
      )}
    </Section>
  )
}
