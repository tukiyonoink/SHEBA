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

/** 「地点 / クエスト名」。地点名の無いクエストは名前だけ。short は地点の「エリア」を省く（奏章） */
export const questTitle = (q: { spotName: string; name: string }, short = false) => {
  const spot = short ? q.spotName.replace(/エリア$/, '') : q.spotName
  return spot ? `${spot} / ${q.name}` : q.name
}

/** クエストの区分：選ぶ画面の奏章と、選択欄はこの区分で分ける */
export const questKind = (name: string) => (name.includes('オルガマリー') ? 'olga' : name.includes('【高難易度】') ? 'high' : 'free')

/** 難易度の順番："90" < "90+" < "90++" < "90★" < "90★★" < "100" */
export const levelOrder = (lv = '') => (parseInt(lv, 10) || 0) * 100 + (lv.match(/\+/g)?.length ?? 0) + (lv.match(/★/g)?.length ?? 0) * 10

/** 再挑戦用のクエストを除く。keep は選んでいるクエスト（除かない） */
export const withoutRetry = <T extends { id: number; name: string }>(list: T[], keep?: number) => list.filter((q) => q.id === keep || !isRetryQuest(q.name))

export interface QuestGroup<T> {
  title?: string
  quests: T[]
}

/** 難易度の高い順に並べ、難易度ごとに分ける */
export function levelGroups<T extends ListedQuest>(quests: T[]): QuestGroup<T>[] {
  const sorted = [...quests].sort((a, b) => levelOrder(b.recommendLv) - levelOrder(a.recommendLv))
  const levels = [...new Set(sorted.map((q) => q.recommendLv ?? ''))]
  return levels.map((lv) => ({ title: lv ? `Lv${lv}` : undefined, quests: sorted.filter((q) => (q.recommendLv ?? '') === lv) }))
}
