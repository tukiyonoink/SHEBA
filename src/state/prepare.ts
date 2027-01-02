// 画面の入力（AppState）から、探索エンジンに渡す SearchInput を組み立てる。
import { searchOwned } from './presets'
import {
  getBasicServants,
  getClassBoards,
  getEquips,
  getMysticCodes,
  getQuestPhase,
  getRelations,
  getServant,
} from '../data/atlas'
import { buildUnit, type ClassBoardInput } from '../engine/parse/unit'
import { buildMc, buildCe } from '../engine/parse/ce'
import { lockedKeys, squareKey } from './classScore'
import { questFromPhase, withFinalWaveTurns } from '../engine/quest'
import { scarecrowQuest } from '../engine/scarecrow'
import type { UnitUpgrade, SearchInput } from '../search/types'
import type { CeSpec, QuestSpec, UnitSpec } from '../engine/types'
import { npSecondsOf } from '../data/npSeconds'
import { GRAND_ATK, type AppState, type ServantEntry, type QuestRef } from './store'

export async function loadQuest(state: AppState): Promise<QuestSpec | null> {
  if (state.customWaves && state.customWaves.length)
    return { name: '手入力の敵編成', fieldTraits: [], waves: state.customWaves }
  if (!state.quest) return null
  return questByRef(state.quest)
}

/** 選んだクエスト（案山子は作り、ほかは取ってくる） */
export async function questByRef(ref: QuestRef): Promise<QuestSpec> {
  return scarecrowQuest(ref.questId) ?? questFromPhase(await getQuestPhase(ref.questId, ref.phase))
}

/** チェックしたクラススコアを、騎の計算に渡す形にする */
export function classBoardInputs(state: AppState, boards: Awaited<ReturnType<typeof getClassBoards>>): ClassBoardInput[] {
  const locked = lockedKeys(state)
  return boards
    .filter((b) => state.classBoards.includes(b.id))
    .map((b) => ({ grand: b.id >= 10000, classes: b.classes.map((c) => c.className), skills: b.squares.filter((s) => !locked.has(squareKey(b.id, s.id))).map((s) => s.targetSkill!) }))
}

export async function prepareSearch(state: AppState, onProgress: (msg: string) => void): Promise<SearchInput> {
  const baseQuest = await loadQuest(state)
  const quest = baseQuest && withFinalWaveTurns(baseQuest, state.settings.finalWaveTurns ?? 1)
  if (!quest) throw new Error('クエストが選ばれていません')
  onProgress('基本データを取得中…')
  const [rel, basics, boards, mcs] = await Promise.all([
    getRelations(),
    getBasicServants(),
    getClassBoards(),
    getMysticCodes(),
  ])
  const faces = new Map(basics.map((b) => [b.id, b.face]))
  const collectionNos = new Map(basics.map((b) => [b.id, b.collectionNo]))
  const boardInputs = classBoardInputs(state, boards)

  const entries = [
    ...searchOwned(state, new Map(basics.map((b) => [b.id, b]))).map((e) => ({ e, support: false })),
    ...state.supports.map((e) => ({ e, support: true })),
  ]
  const units: { unit: UnitSpec; support: boolean }[] = []
  const upgrades: Record<string, UnitUpgrade[]> = {}
  let i = 0
  for (const { e, support } of entries) {
    i++
    onProgress(`サーヴァントのデータを取得中… (${i}/${entries.length})`)
    const svt = await getServant(e.svtId)
    units.push({ unit: buildUnit(e.uid, svt, toBuild(e, state, collectionNos.get(e.svtId)), support, boardInputs, faces.get(e.svtId)), support })
    if (!support) {
      const list: UnitUpgrade[] = []
      for (const v of upgradeVariants(e, state))
        list.push({ label: v.label, unit: buildUnit(e.uid, svt, toBuild(v.entry, state, collectionNos.get(e.svtId)), false, boardInputs, faces.get(e.svtId)) })
      if (list.length) upgrades[e.uid] = list
    }
  }

  onProgress('概念礼装のデータを取得中…（初回は少し時間がかかります）')
  const usedPresetIds = new Set(units.map((_, idx) => entries[idx].e.cePresetId).filter((x): x is string => !!x))
  const presetsUsed = (state.cePresets ?? []).filter((p) => usedPresetIds.has(p.id))
  const equips = state.ces.length || state.supports.some((e) => e.ceId) || presetsUsed.length ? await getEquips() : []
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
  // 概念礼装グループの礼装も、探索の礼装プールに入れる（所持と同じ礼装は、多いほうの枚数）
  for (const pr of presetsUsed)
    for (const c of pr.items) {
      const e = equipMap.get(c.equipId)
      if (!e) continue
      const spec = buildCe(e, c.mlb, c.level)
      const cur = ceByKey.get(spec.key)
      if (cur) cur.count = Math.max(cur.count, Math.max(1, c.count))
      else ceByKey.set(spec.key, { spec, count: Math.max(1, c.count) })
    }
  const ces = [...ceByKey.values()]
  const supportIds = new Set<number>(state.settings.supportCeFromOwned ? state.ces.map((c) => c.equipId) : [])
  for (const pr of presetsUsed) for (const c of pr.items) supportIds.add(c.equipId)
  const supportCes = [...supportIds].filter((id) => equipMap.has(id)).map((id) => buildCe(equipMap.get(id)!, true))
  // 概念礼装グループを選んでいる騎は、そのリストの礼装だけを足せる
  units.forEach((u, idx) => {
    const e = entries[idx].e
    if (e.ceId !== undefined || !e.cePresetId) return
    const pr = presetsUsed.find((p) => p.id === e.cePresetId)
    if (pr) u.unit = { ...u.unit, allowedCes: pr.items.map((c) => c.equipId) }
  })
  // サポートに礼装を指定しているもの（完凸・最大レベル）：礼装の ATK と効果を騎に取り込み、探索では礼装を足さない（0 = なし）
  units.forEach((u, idx) => {
    const e = entries[idx].e
    if (!u.support || e.ceId === undefined) return
    const eq = e.ceId ? equipMap.get(e.ceId) : undefined
    const ce = eq ? buildCe(eq, true) : null
    const withCe = (x: typeof u.unit): typeof u.unit => ({ ...x, fixedCe: true, ...(ce ? { atk: x.atk + ce.atk, passives: [...x.passives, ...ce.effects] } : {}) })
    // 変身後の姿にも同じ礼装を付ける
    u.unit = { ...withCe(u.unit), ...(u.unit.transform ? { transform: withCe(u.unit.transform) } : {}) }
  })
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
    upgrades,
    settings: {
      allowPunch: state.settings.allowPunch,
      allowCrit: state.settings.allowCrit,
      allowStar: !!state.settings.allowStar,
      virtualCe: state.settings.virtualCe !== false,
      ceOverCount: !!state.settings.ceOverCount,
      overkillOnKillingHit: state.settings.overkillOnKillingHit,
      autoExtra: !!state.settings.autoExtra,
      extraTryMaxRate: !!state.settings.extraTryMaxRate,
      allowBrave: !!state.settings.allowBrave,
      allowCardWave: !!state.settings.allowCardWave,
      allowInstantDeath: !!state.settings.allowInstantDeath,
      randomRate: state.settings.randomRate ?? 0.9,
      maxNpPerWave: state.settings.maxNpPerWave,
      skillSeconds: state.settings.skillSeconds,
      punchSeconds: state.settings.punchSeconds,
      timeLimitMs: state.settings.timeLimitSec * 1000,
      exhaustiveLimitMs: (state.settings.exhaustiveLimitMin ?? 10) * 60_000,
      v2NpTop: state.settings.v2NpTop ?? 30,
      v2CardTop: state.settings.v2CardTop ?? 30,
      maxResults: state.settings.maxResults,
      criteria: state.settings.criteria,
      allowOrderChange: state.settings.allowOrderChange,
      maxCost: state.settings.maxCost,
    },
  }
}

export function toBuild(e: ServantEntry, state: AppState, collectionNo: number | undefined) {
  return {
    level: e.level,
    npLevel: e.npLevel,
    skillLevels: e.skills,
    appendLevels: e.appends,
    fouAtk: e.fou + (e.grand ? GRAND_ATK : 0),
    // フォウくんの HP は ATK と同じ量を入れている扱い
    fouHp: e.fou,
    grand: !!e.grand,
    bond: e.bond,
    npId: e.npId,
    skillIds: e.skillIds,
    random: e.random,
    // 手入力 → 同梱の表 → 設定の既定値の順
    npSeconds: e.npSeconds ?? npSecondsOf(collectionNo) ?? state.settings.defaultNpSeconds,
  }
}

/** 「少しの強化」の候補：宝具 Lv・スキル Lv・フォウ・アペンド・Lv を 1 項目ずつ上げたもの（変更の少ない順。最後に全部まとめて） */
function upgradeVariants(e: ServantEntry, state: AppState): { label: string; entry: ServantEntry }[] {
  const out: { label: string; entry: ServantEntry; patch: Partial<ServantEntry> }[] = []
  const add = (label: string, patch: Partial<ServantEntry>) => out.push({ label, entry: { ...e, ...patch }, patch })
  if (e.npLevel < 5) add('宝具 Lv5', { npLevel: 5 })
  if (e.skills.some((s) => s > 0 && s < 10)) add('スキル Lv10', { skills: e.skills.map((s) => (s > 0 ? 10 : 0)) as ServantEntry['skills'] })
  const fouMax = e.grand ? 3000 : 2000
  if (e.fou < fouMax) add(`フォウ +${fouMax}`, { fou: fouMax })
  if (e.appends.some((a) => a < 10)) add('アペンド Lv10', { appends: [10, 10, 10, 10, 10] })
  for (const lv of [90, 100, 120]) if (e.level < lv) add(`Lv${lv}`, { level: lv })
  if (out.length >= 2) {
    // まとめて：Lv は最初の 1 段階だけ
    const firstLv = out.find((o) => 'level' in o.patch)
    const parts = out.filter((o) => !('level' in o.patch) || o === firstLv)
    if (parts.length >= 2) add(parts.map((o) => o.label).join('・'), Object.assign({}, ...parts.map((o) => o.patch)))
  }
  void state
  return out.map(({ label, entry }) => ({ label, entry }))
}
