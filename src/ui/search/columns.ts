// 結果の表の列と並べ替え。
import { planCost } from '../../search/plan'
import type { Solution } from '../../search/types'

export type Grouped = Solution & { altMcs: { name: string; icon?: string }[]} 

export type SortKey = 'seconds' | 'cost' | 'orderChange' | 'skills' | 'turns' | 'npCount' | 'freeCe'

export const COLUMNS: { key: SortKey; label: string; value: (s: Solution) => number; desc?: boolean }[] = [
  { key: 'seconds', label: '秒数', value: (s) => s.metrics.seconds },
  { key: 'cost', label: 'コスト', value: (s) => planCost(s.plan) },
  { key: 'orderChange', label: 'オダチェン回数', value: (s) => s.metrics.orderChange },
  { key: 'skills', label: 'スキル回数', value: (s) => s.metrics.skills },
  { key: 'turns', label: '必要ターン数', value: (s) => s.metrics.turns },
  { key: 'npCount', label: '宝具回数', value: (s) => s.metrics.npCount },
  { key: 'freeCe', label: '礼装自由枠数', value: (s) => s.metrics.freeCe, desc: true },
]

export const FACE = 52

export type Sort = { key: SortKey; reverse: boolean } | null

/** 秒数などの表示用。浮動小数の誤差（57.900000000000006）を丸める */
export const fmt = (n: number) => String(Math.round(n * 100) / 100)
