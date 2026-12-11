// 画面の入力（AppState）から、探索エンジンに渡す SearchInput を組み立てる。
import {
  getBasicServants,
  getClassBoards,
  getEquips,
  getMysticCodes,
  getQuestPhase,
  getRelations,
  getServant,
} from './data/atlas'
import { buildCe, buildMc, buildUnit } from './engine/parse'
import type { ClassBoardInput } from './engine/parse'
import { questFromPhase } from './engine/quest'
import type { SearchInput } from './engine/search'
import type { CeSpec, QuestSpec, UnitSpec } from './engine/types'
import { GRAND_ATK } from './store'
import type { AppState, ServantEntry } from './store'

export async function loadQuest(state: AppState): Promise<QuestSpec | null> {
  if (state.customWaves && state.customWaves.length)
    return { name: '手入力の敵編成', fieldTraits: [], waves: state.customWaves }
  if (!state.quest) return null
  return questFromPhase(await getQuestPhase(state.quest.questId, state.quest.phase))
}

export async function prepareSearch(state: AppState, onProgress: (msg: string) => void): Promise<SearchInput> {
  const quest = await loadQuest(state)
  if (!quest) throw new Error('クエストが選ばれていません')
  onProgress('基本データを取得中…')
  const [rel, basics, boards, mcs] = await Promise.all([
    getRelations(),
    getBasicServants(),
    getClassBoards(),
    getMysticCodes(),
  ])
  const faces = new Map(basics.map((b) => [b.id, b.face]))
  const boardInputs: ClassBoardInput[] = boards
    .filter((b) => state.classBoards.includes(b.id))
    .map((b) => ({ classes: b.classes.map((c) => c.className), skills: b.squares.map((s) => s.targetSkill!) }))

  const entries = [
    ...state.owned.map((e) => ({ e, support: false })),
    ...state.supports.map((e) => ({ e, support: true })),
  ]
  const units: { unit: UnitSpec; support: boolean }[] = []
  let i = 0
  for (const { e, support } of entries) {
    i++
    onProgress(`サーヴァントのデータを取得中… (${i}/${entries.length})`)
    const svt = await getServant(e.svtId)
    units.push({ unit: buildUnit(e.uid, svt, toBuild(e, state), support, boardInputs, faces.get(e.svtId)), support })
  }

  onProgress('概念礼装のデータを取得中…（初回は少し時間がかかります）')
  const equips = state.ces.length ? await getEquips() : []
  const equipMap = new Map(equips.map((e) => [e.id, e]))
  // 礼装は 1 枚ずつ（凸・レベルごと）に管理しているので、同じ内容（spec.key が同じ）のものは枚数をまとめる
  const ceByKey = new Map<string, { spec: CeSpec; count: number }>()
  for (const c of state.ces) {
    const e = equipMap.get(c.equipId)
    if (!e) continue
    const spec = buildCe(e, c.mlb, c.level)
    const cur = ceByKey.get(spec.key)
    if (cur) cur.count += Math.max(1, c.count)
    else ceByKey.set(spec.key, { spec, count: Math.max(1, c.count) })
  }
  const ces = [...ceByKey.values()]
  const supportCes = state.settings.supportCeFromOwned
    ? [...new Set(state.ces.map((c) => c.equipId))].filter((id) => equipMap.has(id)).map((id) => buildCe(equipMap.get(id)!, true))
    : []
  const mcMap = new Map(mcs.map((m) => [m.id, m]))
  const mcSpecs = state.mcs.filter((m) => mcMap.has(m.mcId)).map((m) => buildMc(mcMap.get(m.mcId)!, m.level))

  return {
    quest,
    rel,
    owned: units.filter((u) => !u.support).map((u) => u.unit),
    supports: units.filter((u) => u.support).map((u) => u.unit),
    ces,
    supportCes,
    mcs: mcSpecs,
    settings: {
      allowPunch: state.settings.allowPunch,
      allowCrit: state.settings.allowCrit,
      overkillOnKillingHit: state.settings.overkillOnKillingHit,
      randomRate: state.settings.randomRate ?? 0.9,
      maxNpPerWave: state.settings.maxNpPerWave,
      skillSeconds: state.settings.skillSeconds,
      punchSeconds: state.settings.punchSeconds,
      timeLimitMs: state.settings.timeLimitSec * 1000,
      maxResults: state.settings.maxResults,
      criteria: state.settings.criteria,
      allowOrderChange: state.settings.allowOrderChange,
      maxCost: state.settings.maxCost,
    },
  }
}

function toBuild(e: ServantEntry, state: AppState) {
  return {
    level: e.level,
    npLevel: e.npLevel,
    skillLevels: e.skills,
    appendLevels: e.appends,
    fouAtk: e.fou + (e.grand ? GRAND_ATK : 0),
    npSeconds: e.npSeconds ?? state.settings.defaultNpSeconds,
  }
}
