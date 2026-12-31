import { describe, expect, it } from 'vitest'
import { openSquares, setSquares, withExtra } from '../classScore'
import type { ClassBoardSummary } from '../../data/slim'

const board = (id: number, ids: number[]) => ({ id, squares: ids.map((x) => ({ id: x })) }) as unknown as ClassBoardSummary
const b = board(1, [1, 2, 3])
const none = { classBoards: [] as number[] }

describe('クラススコアの解放', () => {
  it('1 マスだけ解放すると、ほかのマスは未解放のまま。全部外すとボードごと外れる', () => {
    const one = setSquares(none, b, [2], true)
    expect([...openSquares(one, [b])]).toEqual([1002])
    expect(setSquares(one, b, [2], false)).toEqual({ classBoards: [], classLocked: [] })
  })
  it('同じマス ID でも、ほかのクラスには影響しない。以前の保存は全ボードに効く', () => {
    const c = board(2, [1, 2, 3])
    const all = setSquares(setSquares(none, b, [1, 2, 3], true), c, [1, 2, 3], true)
    expect([...openSquares(setSquares(all, b, [1], false), [c])]).toEqual([2001, 2002, 2003])
    expect([...openSquares({ classBoards: [1, 2], classLocked: [2] }, [b, c])]).toEqual([1001, 1003, 2001, 2003])
  })
  it('一時的な追加は登録内容に足すだけで、ほかのボードは変えない', () => {
    const base = setSquares(setSquares(none, b, [1], true), board(2, [4, 5]), [4], true)
    const out = withExtra(base, [b, board(2, [4, 5])], [1003])
    expect([...openSquares(out, [b, board(2, [4, 5])])].sort()).toEqual([1001, 1003, 2004])
    expect(withExtra(base, [b], [])).toEqual(base)
  })
})
