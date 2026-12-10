// Atlas Academy API からゲームデータを取得し、計算に必要な項目だけにして public/data/ に保存する。
// ビルド前に実行する（npm run data）。生成物は .gitignore 済み。
// 実行: node scripts/fetch-data.ts   （Node 22.18 以上。プロキシ環境では NODE_USE_ENV_PROXY=1）
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { NiceWarFull } from '../src/data/slim.ts'
import { buildFaceRefs, equipFaces, servantFaces, writeIcons } from './face-refs.ts'
import type { BasicServant, NiceClassBoard, NiceEquip, NiceMysticCode, NiceServant } from '../src/data/atlasTypes.ts'
import {
  slimEventWars,
  slimFreeQuestWars,
  isPlayableServant,
  slimBasicServant,
  slimClassBoard,
  slimEquip,
  slimMysticCode,
  slimServant,
} from '../src/data/slim.ts'

const REGION = 'JP'
const API = 'https://api.atlasacademy.io'
const OUT = join(import.meta.dirname, '..', 'public', 'data', REGION)

async function fetchJson<T>(path: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${API}${path}`)
      if (!res.ok) throw new Error(`${res.status} ${path}`)
      return (await res.json()) as T
    } catch (e) {
      if (attempt >= 4) throw e
      console.warn(`retry ${attempt}: ${path}`)
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

async function save(name: string, data: unknown) {
  const file = join(OUT, name)
  const json = JSON.stringify(data)
  await writeFile(file, json)
  return json.length
}

async function main() {
  await rm(OUT, { recursive: true, force: true })
  await mkdir(join(OUT, 'servants'), { recursive: true })
  const info = await fetchJson<Record<string, { hash: string; timestamp: number }>>('/info')
  let total = 0

  console.log('servants…')
  const servants = await fetchJson<NiceServant[]>(`/export/${REGION}/nice_servant.json`)
  const basics = await fetchJson<BasicServant[]>(`/export/${REGION}/basic_servant.json`)
  const playable = basics.filter(isPlayableServant)
  const ids = new Set(playable.map((b) => b.id))
  const niceById = new Map(servants.map((s) => [s.id, s]))
  total += await save('basic_servant.json', playable.map((b) => slimBasicServant(b, niceById.get(b.id))))
  for (const s of servants) {
    if (!ids.has(s.id)) continue
    total += await save(`servants/${s.id}.json`, slimServant(s))
  }

  console.log('faces…')
  total += await buildFaceRefs(servantFaces(servants.filter((s) => ids.has(s.id))), OUT, 'faces')

  console.log('equips…')
  const equips = await fetchJson<NiceEquip[]>(`/export/${REGION}/nice_equip.json`)
  // 礼装の ATK の表は 20 種類ほどしかないので、共通の表にして番号だけを持たせる
  const tables: number[][] = []
  const tableIndex = new Map<string, number>()
  // 礼装のアイコンは数が多く外部から読むと表示が遅いので、縮小してサイトに同梱する（ce/<id>.jpg）
  const ceSources = equipFaces(equips.filter((e) => e.collectionNo > 0))
  total += await buildFaceRefs(ceSources, OUT, 'ce_faces')
  const icons = await writeIcons(ceSources, join(OUT, 'ce'))
  total += icons.bytes
  console.log(`CE icons: ${icons.ids.size}（${(icons.bytes / 1e6).toFixed(1)} MB）`)
  const slimEquips = equips
    .filter((e) => e.collectionNo > 0)
    .map(slimEquip)
    .map((e) => (icons.ids.has(e.id) ? { ...e, localIcon: true } : e))
    .map(({ atkGrowth, ...e }) => {
      if (!atkGrowth) return e
      const key = atkGrowth.join(',')
      let i = tableIndex.get(key)
      if (i === undefined) {
        i = tables.length
        tables.push(atkGrowth)
        tableIndex.set(key, i)
      }
      return { ...e, atkTable: i }
    })
  total += await save('equips.json', slimEquips)
  total += await save('ce_atk_tables.json', tables)
  console.log(`CE ATK tables: ${tables.length}`)

  console.log('mystic codes, class boards, relations…')
  const mcs = await fetchJson<NiceMysticCode[]>(`/export/${REGION}/nice_mystic_code.json`)
  total += await save('mystic_codes.json', mcs.map(slimMysticCode))
  const boards = await fetchJson<NiceClassBoard[]>(`/export/${REGION}/nice_class_board.json`)
  total += await save('class_boards.json', boards.map(slimClassBoard))
  const [classAttackRate, classRelation, attributeRelation] = await Promise.all([
    fetchJson(`/export/${REGION}/NiceClassAttackRate.json`),
    fetchJson(`/export/${REGION}/NiceClassRelation.json`),
    fetchJson(`/export/${REGION}/NiceAttributeRelation.json`),
  ])
  total += await save('relations.json', { classAttackRate, classRelation, attributeRelation })

  console.log('free quests…')
  const wars = await fetchJson<NiceWarFull[]>(`/export/${REGION}/nice_war.json`)
  total += await save('free_quest_wars.json', slimFreeQuestWars(wars))
  const events = await fetchJson<{ id: number; startedAt: number }[]>(`/export/${REGION}/basic_event.json`)
  total += await save('event_wars.json', slimEventWars(wars, events))

  const meta = {
    region: REGION,
    generatedAt: new Date().toISOString(),
    atlas: info[REGION] ?? null,
    servants: playable.length,
  }
  await save('meta.json', meta)
  console.log(`done: ${(total / 1024 / 1024).toFixed(1)} MB`, meta)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
