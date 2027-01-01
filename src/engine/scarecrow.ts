// 案山子：ダメージを比べるための、倒れないシールダー 3 体のクエスト。
import type { EnemySpec, QuestSpec } from './types'

/** クエストの ID（本物のクエストと重ならないように負の値） */
export const SCARECROW = { all: -2, plain: -1 }
export const SCARECROW_NAME: Record<number, string> = { [SCARECROW.all]: '案山子（全特性）', [SCARECROW.plain]: '案山子（特性なし）' }
/** 実質の無限 */
export const SCARECROW_HP = 999_999_999

/** 特攻の条件に使われる特性（状態を除く。Atlas のサーヴァントと礼装の効果から集めた） */
const ALL_TRAITS = [
  1, 2, 3, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 113,
  114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 129, 132, 135,
  136, 137, 200, 201, 202, 203, 204, 300, 301, 302, 303, 304, 305, 306, 308, 1000,
  1001, 1002, 1003, 1004, 1100, 1101, 1102, 1103, 1104, 1105, 1106, 1107, 1108, 1110, 1111, 1112,
  1113, 1117, 1118, 1119, 1120, 1121, 1122, 1132, 1172, 1177, 2000, 2001, 2002, 2003, 2004, 2005,
  2006, 2007, 2008, 2009, 2010, 2011, 2012, 2018, 2019, 2037, 2040, 2074, 2075, 2076, 2113, 2114,
  2355, 2466, 2467, 2631, 2632, 2654, 2666, 2667, 2721, 2729, 2731, 2734, 2735, 2759, 2781, 2795,
  2797, 2801, 2810, 2821, 2827, 2828, 2837, 2838, 2839, 2840, 2847, 2858, 2872, 2880, 2883, 2922,
  2924, 2925, 3103, 4001, 4002, 4003, 4100, 10039, 10051, 10052, 10062,
]

export function scarecrowQuest(id: number): QuestSpec | null {
  const name = SCARECROW_NAME[id]
  if (!name) return null
  const all = id === SCARECROW.all
  const enemies = ['Ａ', 'Ｂ', 'Ｃ'].map(
    (n): EnemySpec => ({
      name: `案山子${n}`,
      className: 'shielder',
      // 天地人の相性が付かない属性
      attribute: 'void',
      traits: all ? ALL_TRAITS : [],
      ...(all ? { allTraits: true } : {}),
      hp: SCARECROW_HP,
      deathRate: 0,
      tdRate: 1000,
    }),
  )
  return { id, phase: 1, name, fieldTraits: [], waves: [enemies], fieldSizes: [3] }
}
