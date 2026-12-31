// ゲームデータの取得とキャッシュ。
// サーヴァント・礼装などは、ビルド時に生成した同じサイト内の data/ を優先して読み、
// 無い場合（開発中やテスト）は Atlas Academy API から直接取得する。
// クエスト（敵編成）は種類が多く更新も頻繁なので、常に API から取得する。
// ブラウザでは IndexedDB (idb-keyval) に保存し、使えない環境ではメモリのみ。
import { clear, get, set } from 'idb-keyval'
import type {
  BasicServant,
  BasicWar,
  NiceClassBoard,
  NiceEquip,
  NiceMysticCode,
  NiceQuestPhase,
  NiceServant,
  NiceWarQuest,
} from './atlasTypes'
import { type EffectRow, buildEffectIndex } from './effectIndex'
import {
  isPlayableServant,
  slimBasicServant,
  slimClassBoard,
  slimEquip,
  slimEventWars,
  slimGrandWars,
  type GrandWar,
  type DropItem,
  type QuestInfo,
  slimCommandCode,
  slimMysticCode,
  slimServant,
  slimSkill,
  type CommandCodeSummary,
  type ClassBoardSummary,
  type EquipSummary,
  type EventWar,
  type FreeQuestWar,
  type MysticCodeSummary,
} from './slim'

export type { DropItem, QuestInfo, GrandWar, CommandCodeSummary, ClassBoardSummary, EquipSummary, EventWar, FreeQuestWar, MysticCodeSummary } from './slim'

export const REGION = 'JP'
const API = 'https://api.atlasacademy.io'
const TTL_MS = 3 * 24 * 60 * 60 * 1000
const CACHE_VERSION = 37

const memory = new Map<string, unknown>()
const hasIdb = typeof indexedDB !== 'undefined'

interface Cached<T> {
  v: number
  /** 同梱データのバージョン（変わったらキャッシュを捨てる） */
  dataVersion: string
  at: number
  data: T
}

export interface DataMeta {
  region: string
  generatedAt: string
  atlas: { hash: string; timestamp: number } | null
}

/** 同梱データの場所（ブラウザで Vite から配信されている場合のみ） */
function staticBase(): string | null {
  if (typeof window === 'undefined' && typeof self === 'undefined') return null
  const base = import.meta.env?.BASE_URL
  if (typeof base !== 'string' || typeof location === 'undefined') return null
  return new URL(`${base}data/${REGION}/`, location.href).href
}

let metaPromise: Promise<DataMeta | null> | null = null

/** 同梱データの情報。無ければ null（API から直接取得するモード） */
export function getDataMeta(): Promise<DataMeta | null> {
  metaPromise ??= (async () => {
    const base = staticBase()
    if (!base) return null
    try {
      const res = await fetch(`${base}meta.json`, { cache: 'no-cache' })
      if (!res.ok) return null
      return (await res.json()) as DataMeta
    } catch {
      return null
    }
  })()
  return metaPromise
}

async function dataVersion(): Promise<string> {
  const meta = await getDataMeta()
  return meta ? `static:${meta.atlas?.hash ?? meta.generatedAt}` : 'api'
}

async function cached<T>(key: string, loader: () => Promise<T>, ttl = TTL_MS): Promise<T> {
  if (memory.has(key)) return memory.get(key) as T
  const version = await dataVersion()
  // 同梱データは版が変わるまで有効、API 直接取得は期限つき
  const valid = (c: Cached<T>) =>
    c.v === CACHE_VERSION && c.dataVersion === version && (version !== 'api' || Date.now() - c.at < ttl)
  if (hasIdb) {
    try {
      const c = (await get(key)) as Cached<T> | undefined
      if (c && valid(c)) {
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
      await set(key, { v: CACHE_VERSION, dataVersion: version, at: Date.now(), data } satisfies Cached<T>)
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

/** 同梱データがあればそれを、無ければ API から取得して変換したものを返す */
async function staticOrApi<T>(file: string, fromApi: () => Promise<T>): Promise<T> {
  const meta = await getDataMeta()
  const base = staticBase()
  if (meta && base) {
    const res = await fetch(`${base}${file}`)
    if (res.ok) return (await res.json()) as T
  }
  return fromApi()
}

/** スクショ取り込み用の顔アイコンの特徴量（同梱データのみ。生成は scripts/face-refs.ts） */
export interface FaceRefsData {
  /** サーヴァント ID（礼装の場合は礼装 ID） */
  ids: number[]
  names: string[]
  feats: Uint8Array
}

export function getFaceRefs(kind: 'servant' | 'ce' = 'servant'): Promise<FaceRefsData> {
  const prefix = kind === 'ce' ? 'ce_faces' : 'faces'
  return cached(prefix, async () => {
    const meta = await getDataMeta()
    const base = staticBase()
    if (!meta || !base) throw new Error('取り込み用のデータがありません（npm run data で生成してください）')
    const [idx, bin] = await Promise.all([fetch(`${base}${prefix}.json`), fetch(`${base}${prefix}.bin`)])
    if (!idx.ok || !bin.ok) throw new Error('取り込み用のデータを読み込めませんでした')
    const { ids, names } = (await idx.json()) as { ids: number[]; names: string[] }
    return { ids, names, feats: new Uint8Array(await bin.arrayBuffer()) }
  })
}

export async function clearCache(): Promise<void> {
  memory.clear()
  metaPromise = null
  if (hasIdb) await clear()
}

export const getBasicServants = () =>
  cached('basic_servant', () =>
    staticOrApi('basic_servant.json', async () => {
      const all = await fetchJson<BasicServant[]>(`/export/${REGION}/basic_servant.json`)
      return all.filter(isPlayableServant).map((b) => slimBasicServant(b))
    }),
  )

export const getServant = (id: number) =>
  cached(`servant_${id}`, () =>
    staticOrApi(`servants/${id}.json`, async () => {
      const svt = await fetchJson<NiceServant>(`/nice/${REGION}/servant/${id}?lore=false`)
      const to = [...svt.skills, ...svt.noblePhantasms].flatMap((x) => x.functions).find((f) => f.funcType === 'transformServant')?.svals[0]?.Value
      if (typeof to === 'number' && to !== id) svt.transform = await fetchJson<NiceServant>(`/nice/${REGION}/servant/${to}?lore=false`)
      return slimServant(svt)
    }),
  )

/** 概念礼装は全件まとめて取得する（同梱データなら約 200KB、API 直接なら約 20MB） */
export const getEquips = (): Promise<EquipSummary[]> =>
  cached('equips', async () => {
    const list = await staticOrApi('equips.json', async () => {
      const all = await fetchJson<NiceEquip[]>(`/export/${REGION}/nice_equip.json`)
      return all.filter((e) => e.collectionNo > 0).map(slimEquip)
    })
    // 同梱データは ATK の表を番号で持っているので、共通の表から付け直す
    if (list.some((e) => e.atkTable !== undefined && !e.atkGrowth)) {
      const tables = await staticOrApi<number[][]>('ce_atk_tables.json', async () => [])
      for (const e of list) if (e.atkTable !== undefined) e.atkGrowth = tables[e.atkTable]
    }
    // 同梱しているアイコンはサイト内のものを使う
    const base = staticBase()
    if (base) for (const e of list) if (e.localIcon) e.face = `${base}ce/${e.id}.jpg`
    return list
  })

export const getCommandCodes = (): Promise<CommandCodeSummary[]> =>
  cached('command_codes', () =>
    staticOrApi('command_codes.json', async () =>
      (await fetchJson<Parameters<typeof slimCommandCode>[0][]>(`/export/${REGION}/nice_command_code.json`)).map(slimCommandCode).filter((c) => c.buffs.length || c.pierce),
    ),
  )

export const getMysticCodes = (): Promise<MysticCodeSummary[]> =>
  cached('mystic_codes', () =>
    staticOrApi('mystic_codes.json', async () =>
      (await fetchJson<NiceMysticCode[]>(`/export/${REGION}/nice_mystic_code.json`)).map(slimMysticCode),
    ),
  )

export const getClassBoards = (): Promise<ClassBoardSummary[]> =>
  cached('class_boards', () =>
    staticOrApi('class_boards.json', async () =>
      (await fetchJson<NiceClassBoard[]>(`/export/${REGION}/nice_class_board.json`)).map(slimClassBoard),
    ),
  )

export interface Relations {
  classAttackRate: Record<string, number>
  classRelation: Record<string, Record<string, number>>
  attributeRelation: Record<string, Record<string, number>>
}

export const getRelations = () =>
  cached('relations', () =>
    staticOrApi('relations.json', async (): Promise<Relations> => {
      const [classAttackRate, classRelation, attributeRelation] = await Promise.all([
        fetchJson<Record<string, number>>(`/export/${REGION}/NiceClassAttackRate.json`),
        fetchJson<Record<string, Record<string, number>>>(`/export/${REGION}/NiceClassRelation.json`),
        fetchJson<Record<string, Record<string, number>>>(`/export/${REGION}/NiceAttributeRelation.json`),
      ])
      return { classAttackRate, classRelation, attributeRelation }
    }),
  )

/** フリークエストのある章（同梱データのみ。無ければ null） */
export const getFreeQuestWars = (): Promise<FreeQuestWar[] | null> =>
  cached('free_quest_wars', () => staticOrApi<FreeQuestWar[] | null>('free_quest_wars.json', async () => null))

/** イベントの章（バナーつき、新しい順）。同梱データが無いときはバナー無しで API から作る */
export const getEventWars = (): Promise<EventWar[]> =>
  cached('event_wars', () =>
    staticOrApi('event_wars.json', async () => {
      const [wars, events] = await Promise.all([
        fetchJson<BasicWar[]>(`/export/${REGION}/basic_war.json`),
        fetchJson<{ id: number; startedAt: number }[]>(`/export/${REGION}/basic_event.json`),
      ])
      return slimEventWars(wars, events)
    }),
  )

/** 冠位戴冠戦の章。同梱データが無いときはバナー無しで API から作る */
export const getGrandWars = (): Promise<GrandWar[]> =>
  cached('grand_wars', () => staticOrApi('grand_wars.json', async () => slimGrandWars(await fetchJson<BasicWar[]>(`/export/${REGION}/basic_war.json`))))

/** クエストを選ぶ画面で出す報酬と敵の画像（同梱データのみ） */
export const getQuestInfo = (): Promise<Record<number, QuestInfo>> =>
  cached('quest_info', () => staticOrApi('quest_info.json', async (): Promise<Record<number, QuestInfo>> => ({})))

/** ドロップする物の名前と画像（同梱データのみ） */
export const getDropItems = (): Promise<Record<number, DropItem>> =>
  cached('items', () => staticOrApi('items.json', async (): Promise<Record<number, DropItem>> => ({})))

export const getWars = () =>
  cached('wars', async () => {
    const all = await fetchJson<BasicWar[]>(`/export/${REGION}/basic_war.json`)
    return all.map((w) => ({ id: w.id, name: w.name, longName: w.longName, eventId: w.eventId, eventName: w.eventName }))
  })

/** 指定した章・イベントのクエスト（フリークエスト等）一覧 */
export const getWarQuests = (warId: number) =>
  cached(`war2_${warId}`, async () => {
    const war = await fetchJson<{ spots: { name: string; image?: string; quests: NiceWarQuest[] }[] }>(`/nice/${REGION}/war/${warId}`)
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
          image: spot.image,
          recommendLv: q.recommendLv,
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
      warId: q.warId,
      recommendLv: q.recommendLv,
      consumeType: q.consumeType,
      consume: q.consume,
      consumeItem: q.consumeItem?.map((c) => ({ item: { id: c.item.id, name: c.item.name, icon: c.item.icon }, amount: c.amount })),
      bond: q.bond,
      exp: q.exp,
      gifts: q.gifts?.map((g) => ({ type: g.type, objectId: g.objectId, num: g.num })),
      drops: q.drops?.map((d) => ({ type: d.type, objectId: d.objectId, num: d.num, dropExpected: d.dropExpected, runs: d.runs })),
      spotName: q.spotName,
      individuality: q.individuality,
      phaseIndividuality: q.phaseIndividuality,
      stages: q.stages.map((st) => ({
        wave: st.wave,
        enemyFieldPosCount: st.enemyFieldPosCount,
        enemies: st.enemies.map((e) => ({
          deck: e.deck,
          deckId: e.deckId,
          name: e.name,
          hp: e.hp,
          deathRate: e.deathRate,
          lv: e.lv,
          roleType: e.roleType,
          svt: { id: e.svt.id, name: e.svt.name, className: e.svt.className, attribute: e.svt.attribute, face: e.svt.face },
          traits: e.traits,
          serverMod: e.serverMod,
          classPassive: {
            classPassive: (e.classPassive?.classPassive ?? []).map((s) => slimSkill(s)),
            addPassive: (e.classPassive?.addPassive ?? []).map((s) => slimSkill(s)),
          },
        })),
      })),
    } satisfies NiceQuestPhase
  })

/** 「検索」タブの索引（同梱データ。無いとき＝開発中は API の全サーヴァントから作る） */
export function getEffectIndex(): Promise<EffectRow[]> {
  return cached('effects', () =>
    staticOrApi('effects.json', async () => {
      const all = await fetchJson<NiceServant[]>(`/export/${REGION}/nice_servant.json`)
      return buildEffectIndex(all.filter((s) => s.collectionNo > 0).map(slimServant))
    }),
  )
}
