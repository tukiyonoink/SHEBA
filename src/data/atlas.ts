// Atlas Academy API からのデータ取得とキャッシュ。
// ブラウザでは IndexedDB (idb-keyval) に保存し、テスト等で使えない場合はメモリのみ。
import { clear, get, set } from 'idb-keyval'
import type {
  BasicServant,
  BasicWar,
  NiceClassBoard,
  NiceEquip,
  NiceMysticCode,
  NiceQuestPhase,
  NiceServant,
  NiceSkill,
  NiceWarQuest,
} from './atlasTypes'

export const REGION = 'JP'
const API = 'https://api.atlasacademy.io'
const TTL_MS = 3 * 24 * 60 * 60 * 1000
const CACHE_VERSION = 1

const memory = new Map<string, unknown>()
const hasIdb = typeof indexedDB !== 'undefined'

interface Cached<T> {
  v: number
  at: number
  data: T
}

async function cached<T>(key: string, loader: () => Promise<T>, ttl = TTL_MS): Promise<T> {
  if (memory.has(key)) return memory.get(key) as T
  if (hasIdb) {
    try {
      const c = (await get(key)) as Cached<T> | undefined
      if (c && c.v === CACHE_VERSION && Date.now() - c.at < ttl) {
        memory.set(key, c.data)
        return c.data
      }
    } catch {
      /* キャッシュ読み込み失敗は無視して取り直す */
    }
  }
  const data = await loader()
  memory.set(key, data)
  if (hasIdb) {
    try {
      await set(key, { v: CACHE_VERSION, at: Date.now(), data } satisfies Cached<T>)
    } catch {
      /* 容量不足などは無視 */
    }
  }
  return data
}

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`)
  if (!res.ok) throw new Error(`Atlas API ${res.status}: ${path}`)
  return (await res.json()) as T
}

export async function clearCache(): Promise<void> {
  memory.clear()
  if (hasIdb) await clear()
}

export const getBasicServants = () =>
  cached('basic_servant', async () => {
    const all = await fetchJson<BasicServant[]>(`/export/${REGION}/basic_servant.json`)
    return all.filter((s) => s.collectionNo > 0 && (s.type === 'normal' || s.type === 'heroine'))
  })

export const getServant = (id: number) =>
  cached(`servant_${id}`, async () => {
    const s = await fetchJson<NiceServant>(`/nice/${REGION}/servant/${id}?lore=false`)
    return slimServant(s)
  })

/** 不要なフィールドを落としてキャッシュを軽くする */
function slimServant(s: NiceServant): NiceServant {
  return {
    id: s.id,
    collectionNo: s.collectionNo,
    name: s.name,
    className: s.className,
    rarity: s.rarity,
    attribute: s.attribute,
    traits: s.traits,
    cards: s.cards,
    hitsDistribution: s.hitsDistribution,
    atkGrowth: s.atkGrowth,
    lvMax: s.lvMax,
    skills: s.skills.map(slimSkill),
    classPassive: s.classPassive.map(slimSkill),
    appendPassive: s.appendPassive.map((a) => ({ num: a.num, skill: slimSkill(a.skill) })),
    noblePhantasms: s.noblePhantasms.map((np) => ({
      id: np.id,
      num: np.num,
      name: np.name,
      card: np.card,
      priority: np.priority,
      npDistribution: np.npDistribution,
      npGain: np.npGain,
      functions: np.functions.map(slimFunc),
      effectFlags: np.effectFlags,
    })),
  }
}

function slimFunc(f: NiceSkill['functions'][number]): NiceSkill['functions'][number] {
  return {
    funcId: f.funcId,
    funcType: f.funcType,
    funcTargetType: f.funcTargetType,
    funcTargetTeam: f.funcTargetTeam,
    functvals: f.functvals,
    funcquestTvals: f.funcquestTvals,
    buffs: f.buffs.map((b) => ({
      id: b.id,
      name: b.name,
      type: b.type,
      ckSelfIndv: b.ckSelfIndv,
      ckOpIndv: b.ckOpIndv,
      script: b.script,
    })),
    svals: f.svals,
    svals2: f.svals2,
    svals3: f.svals3,
    svals4: f.svals4,
    svals5: f.svals5,
  }
}

function slimSkill(s: NiceSkill): NiceSkill {
  return {
    id: s.id,
    num: s.num,
    name: s.name,
    priority: s.priority,
    condQuestId: s.condQuestId,
    condLimitCount: s.condLimitCount,
    coolDown: s.coolDown,
    functions: s.functions.map(slimFunc),
    icon: s.icon,
  }
}

export interface EquipSummary {
  id: number
  collectionNo: number
  name: string
  rarity: number
  atkBase: number
  atkMax: number
  skills: NiceSkill[]
  face?: string
}

/** 概念礼装は全件をまとめて取得し、軽量化して保存する（初回のみ 20MB 程度のダウンロード）。 */
export const getEquips = () =>
  cached('equips', async () => {
    const all = await fetchJson<NiceEquip[]>(`/export/${REGION}/nice_equip.json`)
    return all
      .filter((e) => e.collectionNo > 0)
      .map(
        (e): EquipSummary => ({
          id: e.id,
          collectionNo: e.collectionNo,
          name: e.name,
          rarity: e.rarity,
          atkBase: e.atkBase,
          atkMax: e.atkMax,
          skills: e.skills.map(slimSkill),
          face: e.extraAssets?.faces?.equip ? Object.values(e.extraAssets.faces.equip)[0] : undefined,
        }),
      )
  })

export const getMysticCodes = () =>
  cached('mystic_codes', async () => {
    const all = await fetchJson<NiceMysticCode[]>(`/export/${REGION}/nice_mystic_code.json`)
    return all.map((m) => ({ id: m.id, name: m.name, maxLv: m.maxLv, skills: m.skills.map(slimSkill) }))
  })

export const getClassBoards = () =>
  cached('class_boards', async () => {
    const all = await fetchJson<NiceClassBoard[]>(`/export/${REGION}/nice_class_board.json`)
    return all.map((b) => ({
      id: b.id,
      name: b.name,
      classes: b.classes.map((c) => ({ classId: c.classId, className: c.className })),
      squares: b.squares
        .filter((sq) => sq.skillType === 'passive' && sq.targetSkill)
        .map((sq) => ({ id: sq.id, skillType: sq.skillType, targetSkill: slimSkill(sq.targetSkill!) })),
    }))
  })

export interface Relations {
  classAttackRate: Record<string, number>
  classRelation: Record<string, Record<string, number>>
  attributeRelation: Record<string, Record<string, number>>
}

export const getRelations = () =>
  cached('relations', async (): Promise<Relations> => {
    const [classAttackRate, classRelation, attributeRelation] = await Promise.all([
      fetchJson<Record<string, number>>(`/export/${REGION}/NiceClassAttackRate.json`),
      fetchJson<Record<string, Record<string, number>>>(`/export/${REGION}/NiceClassRelation.json`),
      fetchJson<Record<string, Record<string, number>>>(`/export/${REGION}/NiceAttributeRelation.json`),
    ])
    return { classAttackRate, classRelation, attributeRelation }
  })

export const getWars = () =>
  cached('wars', async () => {
    const all = await fetchJson<BasicWar[]>(`/export/${REGION}/basic_war.json`)
    return all.map((w) => ({ id: w.id, name: w.name, longName: w.longName, eventId: w.eventId, eventName: w.eventName }))
  })

/** 指定した章・イベントのクエスト（フリークエスト等）一覧 */
export const getWarQuests = (warId: number) =>
  cached(`war_${warId}`, async () => {
    const war = await fetchJson<{ spots: { name: string; quests: NiceWarQuest[] }[] }>(`/nice/${REGION}/war/${warId}`)
    const out: NiceWarQuest[] = []
    for (const spot of war.spots)
      for (const q of spot.quests)
        out.push({
          id: q.id,
          name: q.name,
          type: q.type,
          afterClear: q.afterClear,
          phases: q.phases,
          phasesWithEnemies: q.phasesWithEnemies,
          spotName: spot.name,
        })
    return out
  })

export const getQuestPhase = (questId: number, phase: number) =>
  cached(`quest_${questId}_${phase}`, async () => {
    const q = await fetchJson<NiceQuestPhase>(`/nice/${REGION}/quest/${questId}/${phase}`)
    return {
      id: q.id,
      name: q.name,
      phase: q.phase,
      warLongName: q.warLongName,
      spotName: q.spotName,
      individuality: q.individuality,
      stages: q.stages.map((st) => ({
        wave: st.wave,
        enemies: st.enemies.map((e) => ({
          deck: e.deck,
          deckId: e.deckId,
          name: e.name,
          hp: e.hp,
          lv: e.lv,
          svt: { id: e.svt.id, name: e.svt.name, className: e.svt.className, attribute: e.svt.attribute, face: e.svt.face },
          traits: e.traits,
          serverMod: e.serverMod,
        })),
      })),
    } satisfies NiceQuestPhase
  })
