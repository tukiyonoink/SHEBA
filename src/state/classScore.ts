// クラススコアの解放状態。保存の形は「使うボード（classBoards）」と「解放していないマス（classLocked）」。
import type { ClassBoardSummary } from '../data/slim'

export interface ClassPick {
  classBoards: number[]
  classLocked?: number[]
}

/** マスの通し番号（マスの ID はボードごとに 1 から振られているので、ボードと組にする） */
export const squareKey = (boardId: number, squareId: number) => boardId * 1000 + squareId

/**
 * 解放していないマス（通し番号）。以前はマスの ID だけ（1000 未満）で保存していて、
 * 使っているすべてのボードに効いていたので、そのまま各ボードの番号に読み替える
 */
export function lockedKeys(p: ClassPick): Set<number> {
  return new Set((p.classLocked ?? []).flatMap((x) => (x < 1000 ? p.classBoards.map((b) => squareKey(b, x)) : [x])))
}

/** 解放しているマス（通し番号） */
export function openSquares(p: ClassPick, boards: ClassBoardSummary[]): Set<number> {
  const locked = lockedKeys(p)
  return new Set(boards.filter((b) => p.classBoards.includes(b.id)).flatMap((b) => b.squares.map((s) => squareKey(b.id, s.id)).filter((k) => !locked.has(k))))
}

/** ボードのマス（マスの ID）をまとめて解放／解除する */
export function setSquares(p: ClassPick, board: ClassBoardSummary, ids: number[], on: boolean): Required<ClassPick> {
  const open = openSquares(p, [board])
  for (const id of ids) {
    if (on) open.add(squareKey(board.id, id))
    else open.delete(squareKey(board.id, id))
  }
  const mine = board.squares.map((s) => squareKey(board.id, s.id))
  const rest = p.classBoards.filter((x) => x !== board.id)
  const others = [...lockedKeys(p)].filter((k) => Math.floor(k / 1000) !== board.id)
  return {
    classBoards: open.size ? [...rest, board.id] : rest,
    classLocked: [...others, ...(open.size ? mine.filter((k) => !open.has(k)) : [])],
  }
}

/** 登録内容に、一時的に解放するマスを足す（クエスト計算の上書き） */
export function withExtra(p: ClassPick, boards: ClassBoardSummary[], extra: number[]): Required<ClassPick> {
  let out: Required<ClassPick> = { classBoards: p.classBoards, classLocked: p.classLocked ?? [] }
  for (const b of boards) {
    const ids = b.squares.map((s) => s.id).filter((id) => extra.includes(squareKey(b.id, id)))
    if (ids.length) out = setSquares(out, b, ids, true)
  }
  return out
}
