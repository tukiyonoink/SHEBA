// クエストの一覧と選択欄で共通の、並べ方と名前。
import { isRetryQuest } from '../../data/slim'

export interface ListedQuest {
  id: number
  name: string
  spotName: string
  type?: string
  phases: number[]
  phasesWithEnemies?: number[]
  recommendLv?: string
  image?: string
}

/** 「地点 / クエスト名」。地点名の無いクエストは名前だけ */
export const questTitle = (q: { spotName: string; name: string }) => (q.spotName ? `${q.spotName} / ${q.name}` : q.name)

/** 難易度の順番："90" < "90+" < "90++" < "90★" < "90★★" < "100" */
export const levelOrder = (lv = '') => (parseInt(lv, 10) || 0) * 100 + (lv.match(/\+/g)?.length ?? 0) + (lv.match(/★/g)?.length ?? 0) * 10

/** 再挑戦用のクエストを除く。keep は選んでいるクエスト（除かない） */
export const withoutRetry = <T extends { id: number; name: string }>(list: T[], keep?: number) => list.filter((q) => q.id === keep || !isRetryQuest(q.name))

export interface QuestGroup<T> {
  title?: string
  quests: T[]
}

/** 奏章の並び：難易度の高い順に分け、高難易度とオルガマリークエストは分けて下に置く */
export function ordealGroups<T extends ListedQuest>(quests: T[]): QuestGroup<T>[] {
  const special = [
    ['高難易度', (q: T) => q.name.includes('【高難易度】')],
    ['オルガマリークエスト', (q: T) => q.name.includes('オルガマリー')],
  ] as const
  const normal = quests.filter((q) => !special.some(([, test]) => test(q)))
  const sorted = (list: T[]) => [...list].sort((a, b) => levelOrder(b.recommendLv) - levelOrder(a.recommendLv))
  const levels = [...new Set(sorted(normal).map((q) => q.recommendLv ?? ''))]
  return [
    ...levels.map((lv) => ({ title: lv ? `Lv${lv}` : undefined, quests: normal.filter((q) => (q.recommendLv ?? '') === lv) })),
    ...special.map(([title, test]) => ({ title, quests: sorted(quests.filter(test)) })),
  ].filter((g) => g.quests.length)
}
