// 宝具演出の秒数の表（図鑑番号ごと）。手で集めたものを同梱している。
// n = 表での名前、s = 宝具の演出秒数、a / c = 条件つきで変わるときの秒数と条件（「3」= スキル 3 を使った後など）。
import table from './npSeconds.json'

export interface NpSecondsInfo {
  n: string
  s: number
  a?: number
  c?: string
}

const TABLE = table as unknown as Record<string, NpSecondsInfo>

export function npSecondsInfo(collectionNo: number | undefined): NpSecondsInfo | undefined {
  return collectionNo === undefined ? undefined : TABLE[String(collectionNo)]
}

/** 表にある宝具演出の秒数（無ければ undefined） */
export function npSecondsOf(collectionNo: number | undefined): number | undefined {
  return npSecondsInfo(collectionNo)?.s
}

/** 条件つきで秒数が変わるときの説明（「11.6 秒（3）」など） */
export function npSecondsNote(collectionNo: number | undefined): string | undefined {
  const i = npSecondsInfo(collectionNo)
  return i?.a === undefined ? undefined : `${i.a} 秒${i.c ? `（${i.c}）` : ''}`
}
