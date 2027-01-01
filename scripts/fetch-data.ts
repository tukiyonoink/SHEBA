// Atlas Academy API からゲームデータを取得し、計算に必要な項目だけにして public/data/ に保存する。
// ビルド前に実行する（npm run data）。生成物は .gitignore 済み。
// 実行: node scripts/fetch-data.ts   （Node 22.18 以上。プロキシ環境では NODE_USE_ENV_PROXY=1）
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { NiceWarFull } from '../src/data/slim.ts'
import { buildEffectIndex, EFFECT_CATEGORIES } from '../src/data/effectIndex.ts'
import { buildFaceRefs, assetStore, equipFaces, servantFaces, writeIcons } from './face-refs.ts'
import type {
  BasicServant,
  NiceClassBoard,
  NiceEquip,
  NiceMysticCode,
  NiceQuestPhase,
  NiceServant,
  NiceFunction,
  NiceSkill,
  SkillBranch,
} from '../src/data/atlasTypes.ts'
import {
  slimEventWars,
  slimFreeQuestWars,
  slimGrandWars,
  isGrandWar,
  isOrdealCall,
  strongestFace,
  slimItems,
  mainDrops,
  type DropItem,
  type QuestInfo,
  type FreeQuestWar,
  type EventWar,
  isPlayableServant,
  slimBasicServant,
  slimClassBoard,
  slimEquip,
  slimFunc,
  slimCommandCode,
  slimMysticCode,
  slimQuestPhase,
  slimWarQuests,
  slimServant,
} from '../src/data/slim.ts'

import { ATK_FOU_IMAGE, CLASS_ICON_ID, classIconUrl, skillIconUrl } from '../src/data/assets.ts'

const REGION = 'JP'
const API = 'https://api.atlasacademy.io'
const OUT = join(import.meta.dirname, '..', 'public', 'data', REGION)

async function fetchJson<T>(path: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(path.startsWith('https://') ? path : `${API}${path}`)
      if (!res.ok) throw new Error(`${res.status} ${path}`)
      return (await res.json()) as T
    } catch (e) {
      if (attempt >= 4) throw e
      console.warn(`retry ${attempt}: ${path}`)
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

/**
 * 普通の召喚（恒常・フレンドポイント）で出るサーヴァントの図鑑番号。Atlas に入手方法が無いので Chaldea のデータを使う。
 * 取れなくてもデータ生成は止めない（★1〜3 の既定登録が働かないだけ）
 */
async function summonPool(): Promise<{ pool: Set<number>; fp: Set<number> }> {
  const BASE = 'https://data.chaldea.center/'
  try {
    const ver = await fetchJson<{ files: Record<string, { key: string; filename: string }> }>(`${BASE}version.json`)
    const files = Object.values(ver.files).filter((f) => f.key === 'wiki.servants')
    const pool = new Set<number>()
    const fp = new Set<number>()
    for (const f of files) {
      const list = await fetchJson<{ collectionNo: number; obtains?: string[] }[]>(BASE + f.filename)
      for (const x of list) {
        const o = x.obtains ?? []
        if (!o.includes('story') && (o.includes('permanent') || o.includes('friendPoint'))) pool.add(x.collectionNo)
        if (!o.includes('story') && o.includes('friendPoint')) fp.add(x.collectionNo)
      }
    }
    return { pool, fp }
  } catch (e) {
    console.warn('summon pool: skipped', e)
    return { pool: new Set(), fp: new Set() }
  }
}

/** 「巡霊の祝祭」（第 1〜14 弾…）の関連サーヴァント（サーヴァント ID）。経験値 2 倍のキャンペーンの対象から集める。取れなくても生成は続ける */
async function junreiServants(): Promise<Set<number>> {
  try {
    const events = await fetchJson<{ id: number; name: string; type: string }[]>(`/export/${REGION}/basic_event.json`)
    const camp = events.filter((e) => e.type === 'combineCampaign' && /^「巡霊の祝祭.*関連サーヴァント 獲得経験値2倍/.test(e.name))
    const out = new Set<number>()
    for (const c of camp) {
      const ev = await fetchJson<{ campaigns: { target: string; targetIds: number[] }[] }>(`/nice/${REGION}/event/${c.id}`)
      for (const x of ev.campaigns) if (x.target === 'combineExp') for (const id of x.targetIds) out.add(id)
    }
    return out
  } catch (e) {
    console.warn('junrei: skipped', e)
    return new Set()
  }
}

/** 別のスキルを呼ぶ効果（ターン終了時に NP 減少など）に、呼び先の効果を付ける（説明チップの数値用） */
async function attachSubSkills(servants: NiceServant[]) {
  const calls = new Map<number, NiceFunction[]>()
  for (const s of servants.flatMap((x) => (x.transform ? [x, x.transform] : [x])))
    for (const skill of [...s.skills, ...s.noblePhantasms, ...s.classPassive])
      for (const f of [...skill.functions, ...(('ranks' in skill && skill.ranks) || []).flat(), ...(('branches' in skill && skill.branches) || []).flatMap((b) => b.functions)]) {
        // 呼び先は Value。宝具の前に発動するもの（npattackPrevBuff）は SkillID
        const type = f.buffs[0]?.type ?? ''
        const id = type === 'npattackPrevBuff' ? f.svals[0]?.SkillID : f.svals[0]?.Value
        if (!(/Function/.test(type) || type === 'npattackPrevBuff') || typeof id !== 'number') continue
        calls.set(id, [...(calls.get(id) ?? []), f])
      }
  const queue = [...calls]
  const worker = async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [id, funcs] = next
      try {
        const sub = (await fetchJson<NiceSkill>(`/nice/${REGION}/skill/${id}`)).functions.map(slimFunc)
        for (const f of funcs) f.sub = sub
      } catch (e) {
        console.warn(`sub skill ${id}: ${e}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  console.log(`sub skills: ${calls.size}`)
}

/** 対象で内容が変わるスキル（script.condBranchSkillInfo）に、分岐ごとの呼び先の効果を付ける */
async function attachBranches(source: NiceServant[], servants: NiceServant[]) {
  type Info = { condType: string; condValue?: number[]; skillId: number }
  const infos = new Map<number, Info[]>()
  for (const skill of source.flatMap((s) => s.skills)) {
    const list = (skill.script as { condBranchSkillInfo?: Info[] } | undefined)?.condBranchSkillInfo
    if (list?.length) infos.set(skill.id, list)
  }
  for (const skill of servants.flatMap((x) => x.skills)) {
    const list = infos.get(skill.id)
    if (!list) continue
    try {
      const branches: SkillBranch[] = []
      for (const info of list) {
        // condType3 は対象の宝具が攻撃（1）か補助（0）か
        const yes = info.condValue?.[0] === 1
        const when = info.condType === 'isSelfTarget' ? (yes ? 'self' : 'other') : info.condType === 'condType3' ? (yes ? 'attacker' : 'support') : info.condType === 'none' ? 'always' : undefined
        if (!when) throw new Error(`unknown condType ${info.condType}`)
        branches.push({ when, functions: (await fetchJson<NiceSkill>(`/nice/${REGION}/skill/${info.skillId}`)).functions.map(slimFunc) })
      }
      skill.branches = branches
    } catch (e) {
      console.warn(`branch skill ${skill.id}: ${e}`)
    }
  }
  console.log(`branch skills: ${infos.size}`)
}

/** スキルランクアップ後のスキル（サーヴァントの script.SkillRankUp）を、元のスキルに付ける */
async function attachRankUps(source: NiceServant[], servants: NiceServant[]) {
  const lists = new Map<number, number[]>()
  for (const s of source)
    for (const [id, ranks] of Object.entries((s as { script?: { SkillRankUp?: Record<string, number[]> } }).script?.SkillRankUp ?? {}))
      if (ranks.length) lists.set(Number(id), ranks)
  const cache = new Map<number, NiceFunction[]>()
  for (const skill of servants.flatMap((x) => (x.transform ? [x, x.transform] : [x])).flatMap((x) => x.skills)) {
    const ids = lists.get(skill.id)
    if (!ids) continue
    try {
      const ranks: NiceFunction[][] = []
      for (const id of ids) {
        if (!cache.has(id)) cache.set(id, (await fetchJson<NiceSkill>(`/nice/${REGION}/skill/${id}`)).functions.map(slimFunc))
        ranks.push(cache.get(id)!)
      }
      skill.ranks = ranks
    } catch (e) {
      console.warn(`rank up ${skill.id}: ${e}`)
    }
  }
  console.log(`rank up skills: ${cache.size}`)
}

/** 変身するサーヴァント（ジキル＆ハイド・蒼崎青子）に、変身後の姿を付ける */
const TRANSFORM_FACE: Record<number, string> = { 2501500: '3' }

async function attachTransforms(servants: NiceServant[]) {
  for (const s of servants) {
    const f = [...s.skills, ...s.noblePhantasms].flatMap((x) => x.functions).find((x) => x.funcType === 'transformServant')
    const id = f?.svals[0]?.Value
    if (typeof id !== 'number' || id === s.id) continue
    try {
      const to = await fetchJson<NiceServant>(`/nice/${REGION}/servant/${id}`)
      // 変身後の顔（第 1 再臨。青子は第 1 再臨の絵が変身前と同じなので第 3）。画面の顔画像を切り替える
      s.transform = { ...slimServant(to), face: to.extraAssets?.faces?.ascension?.[TRANSFORM_FACE[to.id] ?? '1'] }
      console.log(`transform: ${s.id} -> ${id}`)
    } catch (e) {
      console.warn(`transform ${id}: ${e}`)
    }
  }
}

/** ドロップと画像を調べるイベントの数（新しい順）。古いイベントは選ぶ画面に報酬を出さない */
const RECENT_EVENTS = 6

/** クエストを選ぶ画面で出す情報（報酬と、奏章の敵の画像）。取れないクエストは飛ばす */
async function questInfo(
  wars: NiceWarFull[],
  free: FreeQuestWar[],
  events: EventWar[],
  items: Record<number, DropItem>,
  localFace: (url: string) => Promise<string>,
): Promise<{ info: Record<number, QuestInfo>; bytes: number }> {
  const targets = new Map<number, number>()
  const recent = new Set(events.filter((w) => !isGrandWar(w.name)).slice(0, RECENT_EVENTS).map((w) => w.id))
  const grand = new Set(slimGrandWars(wars).map((w) => w.id))
  for (const q of free.flatMap((w) => w.quests)) targets.set(q.id, Math.max(...q.phases))
  for (const w of wars)
    if (isOrdealCall(w.id) || recent.has(w.id) || grand.has(w.id))
      for (const q of w.spots.flatMap((s) => s.quests)) if ((q.type === 'free' || q.type === 'event') && q.phases.length) targets.set(q.id, Math.max(...q.phases))
  // 敵の情報を同梱するもの：メインのフリクエ（期間限定の章は ID 1000 以上）と奏章。進行度は画面の既定に合わせる
  const bundle = new Set(free.filter((w) => w.id < 1000).flatMap((w) => w.quests.map((q) => q.id)))
  for (const w of wars)
    if (isOrdealCall(w.id))
      for (const q of slimWarQuests(w)) {
        if (q.type !== 'free' && q.type !== 'event') continue
        const phases = q.phasesWithEnemies?.length ? q.phasesWithEnemies : q.phases
        if (!phases.length) continue
        targets.set(q.id, Math.max(...phases))
        bundle.add(q.id)
      }
  await mkdir(join(OUT, 'quests'), { recursive: true })
  let bytes = 0
  let saved = 0
  const ordeal = new Set(wars.filter((w) => isOrdealCall(w.id)).flatMap((w) => w.spots.flatMap((s) => s.quests.map((q) => q.id))))
  const queue = [...targets]
  const out: Record<number, QuestInfo> = {}
  const worker = async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [id, phaseNo] = next
      try {
        const phase = await fetchJson<NiceQuestPhase>(`/nice/${REGION}/quest/${id}/${phaseNo}`)
        if (bundle.has(id)) {
          const quest = slimQuestPhase(phase)
          for (const e of quest.stages.flatMap((s) => s.enemies)) if (e.svt.face) e.svt.face = await localFace(e.svt.face)
          bytes += await save(`quests/${id}_${phaseNo}.json`, quest)
          saved++
        }
        const strongest = ordeal.has(id) ? strongestFace(phase.stages) : undefined
        const face = strongest && (await localFace(strongest))
        const drops = mainDrops(phase.drops ?? [], items)
        if (face || drops.length) out[id] = { ...(face ? { face } : {}), ...(drops.length ? { drops } : {}) }
      } catch (e) {
        console.warn(`quest ${id}: ${e}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  console.log(`quest info: ${Object.keys(out).length} / ${targets.size}、敵の情報 ${saved} / ${bundle.size}`)
  return { info: out, bytes }
}

const images = assetStore(OUT)

async function save(name: string, data: unknown) {
  const file = join(OUT, name)
  const json = await images.icons(JSON.stringify(data))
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
  const { pool, fp } = await summonPool()
  const junrei = await junreiServants()
  console.log(`summon pool: ${pool.size} (フレポ ${fp.size}) / 巡霊の祝祭: ${junrei.size}`)
  const localFace = images.face
  const basicOut = playable.map((b) => slimBasicServant(b, niceById.get(b.id), pool.has(b.collectionNo), { fp: fp.has(b.collectionNo), junrei: junrei.has(b.id) }))
  await Promise.all(basicOut.map(async (b) => void (b.face = await localFace(b.face))))
  total += await save('basic_servant.json', basicOut)
  const released = servants.filter((s) => ids.has(s.id))
  await attachTransforms(released)
  const slimmed = released.map(slimServant)
  await attachRankUps(released, slimmed)
  await attachBranches(released, slimmed)
  await attachSubSkills(slimmed)
  for (const s of slimmed) {
    for (const x of [s, s.transform]) if (x?.face) x.face = await localFace(x.face)
    total += await save(`servants/${s.id}.json`, s)
  }
  total += await save('effects.json', buildEffectIndex(slimmed))

  console.log('faces…')
  const svtFaces = servantFaces(servants.filter((s) => ids.has(s.id)))
  total += await buildFaceRefs(svtFaces, OUT, 'faces')
  await Promise.all(svtFaces.map((f) => localFace(f.url)))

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
  const codes = await fetchJson<Parameters<typeof slimCommandCode>[0][]>(`/export/${REGION}/nice_command_code.json`)
  const slimCodes = await Promise.all(
    codes.map(async (code) => {
      const out = slimCommandCode(code)
      // 「攻撃時」に発動する効果は、呼び先のスキルに入っている
      for (const f of code.skills[0]?.functions ?? []) {
        const type = f.buffs?.[0]?.type ?? ''
        const id = (f.svals?.[0] as { Value?: number } | undefined)?.Value
        if (!/^commandcodeattack(Before|After)Function/.test(type) || typeof id !== 'number') continue
        const skill = await fetchJson<NiceSkill>(`/nice/${REGION}/skill/${id}`)
        out.onAttack = [...(out.onAttack ?? []), { phase: type.includes('Before') ? 'before' : 'after', functions: skill.functions.map(slimFunc) }]
      }
      return out
    }),
  )
  total += await save('command_codes.json', slimCodes.filter((c) => c.buffs.length || c.pierce || c.onAttack))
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
  const freeWars = slimFreeQuestWars(wars)
  // メインストーリーの章（期間限定の章は ID 1000 以上）のバナーは同梱する
  await Promise.all(freeWars.filter((w) => w.id < 1000).map(async (w) => void (w.banner &&= await images.asset(w.banner))))
  total += await save('free_quest_wars.json', freeWars)
  // 奏章の一覧は API から取るので、落ちているときの控えを同梱する
  await mkdir(join(OUT, 'wars'), { recursive: true })
  for (const w of wars) if (isOrdealCall(w.id)) total += await save(`wars/${w.id}.json`, slimWarQuests(w))
  total += await save('grand_wars.json', slimGrandWars(wars))
  const events = await fetchJson<{ id: number; startedAt: number }[]>(`/export/${REGION}/basic_event.json`)
  const eventWars = slimEventWars(wars, events)
  total += await save('event_wars.json', eventWars)

  console.log('drops…')
  const [niceItems, svts] = await Promise.all([
    fetchJson<Parameters<typeof slimItems>[0]>(`/export/${REGION}/nice_item.json`),
    fetchJson<Parameters<typeof slimItems>[1]>(`/export/${REGION}/basic_svt.json`),
  ])
  const items = slimItems(niceItems, svts)
  // 報酬の礼装は同梱済みの礼装アイコンを使い、種火・フォウなどの顔は顔アイコンにする
  await Promise.all(
    Object.entries(items).map(async ([id, item]) => {
      item.icon = icons.ids.has(Number(id)) ? `data/JP/ce/${id}.jpg` : await localFace(item.icon)
    }),
  )
  // 画面のコードに URL を直接書いている画像
  const fixed = [...Object.values(CLASS_ICON_ID).map(classIconUrl), ...EFFECT_CATEGORIES.map((c) => skillIconUrl(c.icon)), ATK_FOU_IMAGE]
  await Promise.all(fixed.map((url) => images.asset(url)))
  total += await save('items.json', items)
  const quests = await questInfo(wars, freeWars, eventWars, items, localFace)
  total += quests.bytes + (await save('quest_info.json', quests.info))
  total += images.stats.bytes
  console.log(`bundled images: ${images.stats.count}（${(images.stats.bytes / 1e6).toFixed(1)} MB）`)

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
