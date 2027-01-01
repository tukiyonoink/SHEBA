// 宝具の色と範囲の絞り込みの条件。
import type { BasicServant } from '../../data/atlasTypes'

export interface NpFilter {
  cards: string[]
  targets: string[]
}

export const NO_NP_FILTER: NpFilter = { cards: [], targets: [] }

export const matchesNp = (s: BasicServant, f: NpFilter) =>
  (!f.cards.length || (!!s.npCard && f.cards.includes(s.npCard))) && (!f.targets.length || (!!s.npTarget && f.targets.includes(s.npTarget)))
