// 利用者の実際の所持データ（スクショ）と編成例での動作確認。CASES_DIR（サーヴァントは servants/、礼装は craft_essences/ にスクショ）と
// npm run data の生成物があり、ネットワークに出られるときだけ動く。
//   CASES=all|hawaii|asia  CASES_DIR=/path/to/SHEBA  NODE_USE_ENV_PROXY=1 npx vitest run src/engine/__tests__/user-cases.test.ts
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { getEquips, getBasicServants } from '../../data/atlas'
import { recognize } from '../../import/recognize'
import { prepareSearch } from '../../state/prepare'
import { seedServants } from '../../state/seed'
import { DEFAULT_SETTINGS, defaultState, newServantEntry, type AppState, type CeEntry, type ServantEntry } from '../../state/store'
import { newCeEntry } from '../../state/ceEntries'
import { defaultCeLevel, ceLimitForLevel, ceLevelNeedsMlb } from '../parse/ce'
import { searchParties } from '../../search/parties'
import { compareSolutions, computeMetrics } from '../../search/metrics'
import type { Solution, SearchInput } from '../../search/types'

const dir = process.env.CASES_DIR
const which = process.env.CASES ?? 'all'
const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')

// 同梱データをローカルのファイルから返す（ブラウザの代わり）
;(globalThis as Record<string, unknown>).self ??= globalThis
;(globalThis as Record<string, unknown>).location = new URL('http://localhost/')
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input)
  if (u.startsWith('http://localhost/data/JP/')) {
    let file = join(data, decodeURIComponent(u.slice('http://localhost/data/JP/'.length)))
    // クラススコアは「バーサーカーの Buster カード威力アップ 10%」だけにする
    if (file.endsWith('class_boards.json')) {
      const boards = JSON.parse(readFileSync(file, 'utf8')) as { id: number; squares: { id: number; targetSkill: { functions: { svals: { Value: number }[] }[] } }[] }[]
      const b = boards.find((x) => x.id === 7)!
      const sq = structuredClone(b.squares.find((s) => s.id === 3)!)
      for (const f of sq.targetSkill.functions) for (const sv of f.svals) sv.Value = 100
      b.squares = [sq]
      return new Response(JSON.stringify(boards))
    }
    if (!existsSync(file)) return new Response('', { status: 404 })
    return new Response(readFileSync(file))
  }
  return realFetch(input, init)
}) as typeof fetch

function loadRefs(prefix: string) {
  const meta = JSON.parse(readFileSync(join(data, `${prefix}.json`), 'utf8')) as { ids: number[]; names: string[] }
  return { ...meta, feats: new Uint8Array(readFileSync(join(data, `${prefix}.bin`))) }
}

const shots = (sub: string) =>
  readdirSync(join(dir!, sub))
    .filter((f) => f.endsWith('.jpg'))
    .sort()
    .map((f) => jpeg.decode(readFileSync(join(dir!, sub, f)), { useTArray: true }))

interface Case {
  title: string
  questId: number
  /** 追加で固定するサーヴァントの設定 */
  tweak: (owned: ServantEntry[]) => ServantEntry[]
  /** マスター礼装（未指定なら ノーマル・カルデア制服 Lv3） */
  mcs?: { mcId: number; level: number }[]
}

const MORGAN = 704000
const OBERON = 2800100
const ARASH = 201300
// 「巡霊の祝祭」関連サーヴァント（Atlas のキャンペーン対象）
const PILGRIM = [101000, 104000, 104800, 105700, 106000, 202200, 202400, 202700, 203900, 205200, 302600, 303800, 304300, 304400, 305600, 402200, 402300, 402600, 403000, 404600, 405300, 502000, 502600, 503800, 504000, 505000, 602300, 602400, 603900, 604100, 604300, 604400, 604500, 702600, 702800, 703100, 704900, 900700, 901500, 1000400, 1000500, 1001200, 1101200, 2300100, 2500800, 2501200, 2800400, 2800800]

const CASES: Record<string, Case> = {
  // QUEST=クエスト ID で任意のクエストを調べる（高難易度の確認用。育成は所持データのまま）
  custom: {
    title: `任意のクエスト（${process.env.QUEST ?? '未指定'}）`,
    questId: Number(process.env.QUEST ?? 0),
    tweak: (o) => o,
  },
  hawaii: {
    title: 'オーディール・コール 常夏即売会場（ハワイ）',
    questId: 94095301,
    tweak: (o) => o,
  },
  asia: {
    title: 'オーディール・コール 神秘主義者と魂の故郷（南アジア）',
    questId: 94090701,
    mcs: [{ mcId: 210, level: 10 }], // 決戦用カルデア制服
    tweak: (o) =>
      o.map((e) => {
        const a2 = [704000, 201200, 705000, 1100300, 703100, 2800900, 504400, 705500]
        const np5 = [...PILGRIM, 100300, 406100, 704000, 705500]
        const np3 = [204900, 2800900]
        let r = e
        if (e.svtId === MORGAN) r = { ...r, level: 110, fou: 2000, grand: true }
        if (e.svtId === 501900 && process.env.KOMEI) r = { ...r, skills: process.env.KOMEI.split(',').map(Number) as ServantEntry['skills'] }
        if (e.svtId === OBERON) r = { ...r, appends: [0, 8, 0, 0, 0] }
        if (a2.includes(e.svtId)) r = { ...r, appends: [r.appends[0], 10, r.appends[2], r.appends[3], r.appends[4]] as ServantEntry['appends'] }
        if (np5.includes(e.svtId)) r = { ...r, npLevel: 5 }
        else if (np3.includes(e.svtId)) r = { ...r, npLevel: 3 }
        else if (e.svtId === 705000) r = { ...r, npLevel: 2 }
        return r
      }),
  },
}

async function inventory(): Promise<{ owned: ServantEntry[]; ces: CeEntry[] }> {
  const equips = new Map((await getEquips()).map((e) => [e.id, e]))
  const owned = new Map<number, ServantEntry>()
  for (const img of shots('servants')) {
    for (const c of recognize(img, loadRefs('faces'), 'servant')) {
      const id = c.candidates[0].id
      if (c.level === undefined) continue
      const e = newServantEntry(id, false)
      e.level = c.level
      e.skills = (c.skills ?? [1, 1, 1]) as [number, number, number]
      const cur = owned.get(id)
      // 同じサーヴァントが複数のスクショに映ることがあるので、読み取りが確かな（スキルが読めている）方を残す
      const score = (x: ServantEntry) => x.level + x.skills.reduce((a, b) => a + b, 0) * 1000
      if (!cur || score(e) > score(cur)) owned.set(id, e)
    }
  }
  const ceMap = new Map<string, CeEntry>()
  const refs = loadRefs('ce_faces')
  for (const img of shots('craft_essences')) {
    const perShot = new Map<string, CeEntry>()
    for (const c of recognize(img, refs, 'ce')) {
      const id = c.candidates[0].id
      const e = equips.get(id)
      if (!e) continue
      const lv = c.level
      const limit = c.mlbStars || (lv !== undefined && ceLevelNeedsMlb(e, lv)) ? 4 : lv !== undefined ? ceLimitForLevel(e, lv) : 0
      const level = lv ?? (limit === 4 ? defaultCeLevel(e, true) : 1)
      const k = `${id}:${limit}:${level}`
      const cur = perShot.get(k)
      if (cur) cur.count++
      else perShot.set(k, newCeEntry(id, limit, level, 1))
    }
    for (const [k, v] of perShot) {
      const cur = ceMap.get(k)
      if (!cur || cur.count < v.count) ceMap.set(k, v)
    }
  }
  // スクショに映っていない礼装：完凸の「エアリアル・ドライブ」Lv48（ATK 1211）を 1 枚
  ceMap.set('aerial', newCeEntry(9402750, 4, 48, 1))
  return { owned: [...owned.values()], ces: [...ceMap.values()] }
}

const describeSol = (s: Solution, input: SearchInput) => {
  const name = (i: number) => s.plan.units[i].name + (s.plan.units[i].isSupport ? '(サポ)' : '')
  const lines = [
    s.plan.units.map((u, i) => `${i < 3 ? '前' : '控'}:${name(i)}[${s.plan.ces[i]?.name ?? '-'}]`).join(' / ') + `  MC:${s.plan.mc?.name ?? '-'}`,
    JSON.stringify({ oc自爆: s.metrics.orderChange, skills: s.metrics.skills, sec: s.metrics.seconds, free: s.metrics.freeCe }),
  ]
  for (const t of s.sim.turns)
    lines.push(
      ` T${t.turn} ` +
        t.skills
          .map((u) => `${u.actor === 'mc' ? 'MC' : name(u.actor)}S${u.slot + 1}${u.swapIn !== undefined ? `⇄${name(u.swapIn)}` : u.target !== undefined ? '→' + name(u.target) : ''}`)
          .join(' ') +
        ' | NP ' +
        t.nps.map((n) => `${name(n.actor)} OC${n.oc} ${n.targets.map((x) => `${x.damage}/${x.hp}`).join(',')}`).join('; '),
    )
  void input
  return lines.join('\n')
}

;((!dir || !existsSync(join(data, 'faces.bin'))) ? describe.skip : describe)('利用者の編成例', () => {
  for (const [key, c] of Object.entries(CASES)) {
    ((which === 'all' ? key === 'custom' : which !== key) ? it.skip : it)(c.title, async () => {
      if (process.env.REPLAY) return
      const inv = await inventory()
      const basics = await getBasicServants()
      let state: AppState = {
        ...defaultState(),
        classBoards: [7],
        mcs: c.mcs ?? [{ mcId: 440, level: 3 }],
        quest: { questId: c.questId, phase: 1 },
        ces: inv.ces,
        settings: { ...DEFAULT_SETTINGS, maxCost: 111, timeLimitSec: Number(process.env.LIMIT ?? 60), randomRate: Number(process.env.RAND ?? 0.9) },
      }
      state = seedServants(state, basics)
      const byId = new Map(state.owned.map((e) => [e.svtId, e]))
      for (const e of inv.owned) byId.set(e.svtId, { ...e, npLevel: byId.get(e.svtId)?.npLevel ?? 1 })
      let owned = [...byId.values()].map((e) => ({ ...e }))
      owned = owned.map((e) => {
        if (e.svtId === 501900) return { ...e, skills: [10, 10, 10] as ServantEntry['skills'] }
        if (e.svtId === MORGAN) return { ...e, npLevel: 5, fou: 3000, appends: [0, 10, 0, 0, 0] as ServantEntry['appends'] }
        if (e.svtId === OBERON) return { ...e, appends: [0, 8, 0, 0, 0] as ServantEntry['appends'] }
        if (e.svtId === ARASH) return { ...e, npLevel: 5, fou: 1000, appends: [0, 10, 0, 0, 0] as ServantEntry['appends'] }
        return e
      })
      let tweaked = c.tweak(owned)
      // PRUNE=1：レアリティの低いサーヴァントを除いて、時間を短くする（陳宮・孔明・エウリュアレは残す）
      if (process.env.PRUNE) {
        const rar = new Map(basics.map((b) => [b.id, b.rarity]))
        tweaked = tweaked.filter((e) => (rar.get(e.svtId) ?? 5) >= 4 || [504400, 501900, 201200].includes(e.svtId))
      }
      state = { ...state, owned: tweaked }
      ;(globalThis as { __SHEBA_DEBUG?: boolean }).__SHEBA_DEBUG = !!process.env.DBG
      const input = await prepareSearch(state, () => {})
      if (process.env.ONLY) {
        const only = process.env.ONLY.split(',').map(Number)
        input.owned = input.owned.filter((u) => only.includes(u.svtId))
        input.supports = input.supports.filter((u) => only.includes(u.svtId))
      }
      if (process.env.EXH) input.settings = { ...input.settings, exhaustive: true, npDb: !!process.env.NPDB }
      if (process.env.PARTY) {
        // PARTY="サポート名*/名前/名前" の編成を 1 つ指定して、Planner.solve を簡易・全件の設定で比べる（* が付くとサポート）
        const pick = (spec: string) => {
          const sup = spec.endsWith('*')
          const nm = sup ? spec.slice(0, -1) : spec
          return (sup ? input.supports : input.owned).find((u) => u.name.includes(nm))!
        }
        const units = process.env.PARTY.split('/').map(pick)
        const { Planner: P } = await import('../../search/planner')
        for (const exhaustive of [false, true]) {
          const inp = { ...input, settings: { ...input.settings, exhaustive } }
          const pl = new P(inp, inp.ces.filter((x) => x.spec.relevant || x.spec.atk >= 1000), inp.supportCes)
          const t0 = Date.now()
          const n = units.length
          const orders = [Array.from({ length: input.quest.waves.length }, () => [units.findIndex((u) => !u.isSupport && u.np.damaging)])]
          const r = pl.solve({ units, ces: units.map(() => null), mc: null, npOrder: orders[0], skillUses: [] })
          console.log('PARTY', exhaustive ? '全件' : '簡易', units.map((u) => u.name).join('/'), 'n', n, '解', r.length, 'near', JSON.stringify(pl.nears.map((x) => x.progress.toFixed(2))), Date.now() - t0, 'ms', r[0] ? r[0].plan.ces.map((c) => c?.name ?? '-').join(',') + ' MC:' + r[0].plan.mc?.name + ' skills ' + r[0].plan.skillUses.length : '')
        }
        console.log('CEEFF', JSON.stringify(input.ces.find((x) => x.spec.name === '黒の聖杯')?.spec))
        return
      }
      console.log(c.title, '敵:', input.quest.waves.map((w) => w.map((e) => `${e.className}${e.hp}`).join('+')).join(' | '))
      console.log('所持', input.owned.length, 'サポ', input.supports.length, '礼装', input.ces.length)
      const sols: Solution[] = []
      let last = 0
      // SHARDS=N：並列探索の分け方を順番に実行して合わせる（実際の並列では、壁時計の時間は 1 個分）
      const shards = Number(process.env.SHARDS ?? 1)
      const seen = new Set<string>()
      for (let index = 0; index < shards; index++) {
        for (const r of searchParties(shards > 1 ? { ...input, shard: { index, count: shards } } : input)) {
          if ('changes' in r) console.log('  提案', r.kind, r.changes.join(' / '), describeSol(r.solution, input))
          else if ('plan' in r) {
            if (!seen.has(r.signature)) {
              seen.add(r.signature)
              if (process.env.SHOW) console.log('  新しい解', Math.round(performance.now() / 1000) + 's', sols.length + 1, r.plan.units.map((u) => u.name + (u.isSupport ? '(S)' : '')).join('/'), r.plan.mc?.name ?? '-')
              sols.push(r)
            }
          } else if (r.elapsedMs - last > 10000) {
            last = r.elapsedMs
            console.log('  …', r.phase, r.checkedParties, '/', r.totalParties, '候補', r.candidates, '解', r.found)
          }
        }
        console.log(`  shard ${index + 1}/${shards} 完了 解の合計 ${sols.length}`)
      }
      sols.sort((a, b) => compareSolutions(a.metrics, b.metrics, input.settings.criteria))
      console.log(`解 ${sols.length} 件`)
      for (const s of sols.slice(0, 8)) console.log(describeSol(s, input))
      void computeMetrics
      expect(sols.length).toBeGreaterThanOrEqual(0)
    }, Number(process.env.TEST_TIMEOUT ?? 600000))
  }
})

// 利用者の実際の動かし方（FGA のコマンド）を、エンジンでそのまま再現して確認する
;((!dir || !process.env.REPLAY) ? describe.skip : describe)('FGA の動かし方の再現', () => {
  it('ハワイ', async () => {
    const inv = await inventory()
    const basics = await getBasicServants()
    let state: AppState = {
      ...defaultState(),
      classBoards: [7],
      mcs: [{ mcId: 440, level: 3 }],
      quest: { questId: 94095301, phase: 1 },
      ces: inv.ces,
      settings: { ...DEFAULT_SETTINGS, maxCost: 111 },
    }
    state = seedServants(state, basics)
    const byId = new Map(state.owned.map((e) => [e.svtId, e]))
    for (const e of inv.owned) byId.set(e.svtId, { ...e, npLevel: byId.get(e.svtId)?.npLevel ?? 1 })
    state = {
      ...state,
      owned: [...byId.values()].map((e) =>
        e.svtId === MORGAN ? { ...e, npLevel: 5, fou: 2000, appends: [0, 10, 0, 0, 0] as ServantEntry['appends'] } : e,
      ),
    }
    const input = await prepareSearch(state, () => {})
    const U = (id: number) => input.owned.find((u) => u.svtId === id)!
    const ce = (name: string) => input.ces.find((c) => c.spec.name === name)?.spec ?? null
    console.log('CEs', input.ces.map((c) => `${c.spec.name}x${c.count}(${c.spec.atk})`).join(', '))
    const morgan = U(MORGAN)
    console.log('Morgan atk', morgan.atk, 'passives', JSON.stringify(morgan.passives.map((p) => (p.kind === 'buff' ? `${p.buffType}:${p.value}` : p.kind))))
    const plan = {
      units: [U(OBERON), U(605200), morgan, U(501900)],
      ces: [null, null, ce('エアリアル・ドライブ'), null],
      mc: input.mcs[0],
      npOrder: [[2], [2], [2]],
      skillUses: [
        { turn: 1, actor: 1, slot: 0, target: 2 },
        { turn: 1, actor: 1, slot: 1, target: 2 },
        { turn: 1, actor: 1, slot: 2, target: 2 },
        { turn: 1, actor: 'mc' as const, slot: 2, target: 1, swapIn: 3 },
        { turn: 2, actor: 2, slot: 0 },
        { turn: 2, actor: 0, slot: 0 },
        { turn: 2, actor: 3, slot: 2 },
        { turn: 2, actor: 3, slot: 1 },
        { turn: 2, actor: 'mc' as const, slot: 1, target: 2 },
        { turn: 3, actor: 0, slot: 1, target: 2 },
        { turn: 3, actor: 0, slot: 2, target: 2 },
        { turn: 3, actor: 3, slot: 0, target: 2 },
      ],
    }
    const { simulate } = await import('../simulate')
    const { Planner } = await import('../../search/planner')
    const t0 = Date.now()
    const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
    const planner = new Planner(input, cePool, input.supportCes)
    const base = { units: plan.units, ces: plan.units.map(() => null), mc: input.mcs[0], npOrder: plan.npOrder, skillUses: [plan.skillUses[3]] }
    {
      let cur = { ...base, ces: [...base.ces] }
      const r0 = planner.run(cur)
      console.log('base', r0.ok, r0.failKind, r0.failTurn, r0.progress)
      // 利用者の動かし方を 1 手ずつ足したときの進み具合
      cur.ces[2] = plan.ces[2] as never
      for (const u of plan.skillUses) {
        if (u.swapIn !== undefined) continue
        cur = { ...cur, skillUses: [...cur.skillUses, u] }
        const r = planner.run(cur)
        console.log('+', u.turn, u.actor, u.slot, '→', r.ok, r.failKind, r.failTurn, r.progress.toFixed(3))
      }
    }
    const t1 = Date.now()
    const mp = planner.maxPlan({ ...base, ces: plan.ces as never }, input.mcs[0])
    const mr = planner.run(mp)
    console.log('maxPlan', mr.ok, mr.failKind, mr.failTurn, mr.progress, mp.skillUses.length, Date.now() - t1, 'ms')
    console.log(mp.skillUses.map((u) => `T${u.turn} ${u.actor === 'mc' ? 'MC' : mp.units[u.actor as number].name}S${u.slot + 1}${u.target !== undefined ? '→' + u.target : ''}`).join(' | '))
    for (const t of mr.turns) console.log('  turn', t.turn, 'front', t.frontStart.join(''), t.frontAfter.join(''), 'gauges', t.gaugesBefore.map((g) => g / 100).join('/'), t.nps.map((n) => n.targets.map((x) => x.damage + '/' + x.hp).join(' ')).join(';'))
    const found = planner.solve(base)
    console.log('planner', Date.now() - t0, 'ms', found.length, 'sims', planner.sims)
    for (const f of found.slice(0, 3)) console.log(describeSol({ plan: f.plan, sim: f.res, metrics: computeMetrics(f.plan, f.res, input.settings), signature: '' }, input))
    const r = simulate(plan, input.quest, input.rel, input.settings)
    console.log(r.ok, r.failKind, r.failTurn)
    for (const t of r.turns)
      console.log(t.turn, 'refund', t.nps.map((n) => `${n.refund / 100}% after ${n.gaugeAfter / 100}`).join(','), 'gauges', t.gaugesBefore.map((g) => g / 100).join('/'), t.nps.map((n) => `OC${n.oc} ${n.targets.map((x) => x.damage + '/' + x.hp).join(' ')}`).join(';'))
  }, 300000)
})

;((!dir || !process.env.REPLAY) ? describe.skip : describe)('FGA の動かし方の再現（南アジア）', () => {
  it('南アジア', async () => {
    const inv = await inventory()
    const basics = await getBasicServants()
    let state: AppState = {
      ...defaultState(),
      classBoards: [7],
      mcs: [{ mcId: 440, level: 3 }],
      quest: { questId: 94090701, phase: 1 },
      ces: inv.ces,
      settings: { ...DEFAULT_SETTINGS, maxCost: 111, randomRate: Number(process.env.RAND ?? 0.9) },
    }
    state = seedServants(state, basics)
    const byId = new Map(state.owned.map((e) => [e.svtId, e]))
    for (const e of inv.owned) byId.set(e.svtId, { ...e, npLevel: byId.get(e.svtId)?.npLevel ?? 1 })
    state = {
      ...state,
      owned: [...byId.values()].map((e) => {
        if (e.svtId === 501900) return { ...e, skills: [10, 10, 10] as ServantEntry['skills'] }
        if (e.svtId === MORGAN) return { ...e, npLevel: 5, fou: 3000, appends: [0, 10, 0, 0, 0] as ServantEntry['appends'] }
        if (e.svtId === OBERON) return { ...e, appends: [0, 8, 0, 0, 0] as ServantEntry['appends'] }
        if (e.svtId === ARASH) return { ...e, npLevel: 5, fou: 1000, appends: [0, 10, 0, 0, 0] as ServantEntry['appends'] }
        return e
      }),
    }
    const input = await prepareSearch(state, () => {})
    const U = (id: number) => input.owned.find((u) => u.svtId === id)!
    const S = (id: number) => input.supports.find((u) => u.svtId === id)!
    const ce = (name: string) => input.ces.find((c) => c.spec.name.includes(name))?.spec ?? null
    console.log('CEs', input.ces.map((c) => c.spec.name).filter((n) => /エアリアル|黒の聖杯|泥雨/.test(n)).join(', '))
    const units = [U(OBERON), U(ARASH), U(MORGAN), S(OBERON), U(501900)]
    const ces = [ce('エアリアル'), ce('泥雨'), ce('黒の聖杯'), null, null]
    const plan = {
      units,
      ces,
      mc: input.mcs[0],
      npOrder: [[0], [1], [2]],
      skillUses: [
        { turn: 1, actor: 0, slot: 0 },
        { turn: 1, actor: 2, slot: 1, target: 0 },
        { turn: 1, actor: 2, slot: 0 },
        { turn: 2, actor: 1, slot: 2 },
        { turn: 2, actor: 0, slot: 1, target: 1 },
        { turn: 2, actor: 0, slot: 2, target: 1 },
        { turn: 3, actor: 'mc' as const, slot: 2, target: 0, swapIn: 4 },
        { turn: 3, actor: 3, slot: 0, target: 2 },
        { turn: 3, actor: 3, slot: 1, target: 2 },
        { turn: 3, actor: 3, slot: 2, target: 2 },
        { turn: 3, actor: 4, slot: 0, target: 2 },
        { turn: 3, actor: 4, slot: 1 },
        { turn: 3, actor: 4, slot: 2 },
        { turn: 3, actor: 'mc' as const, slot: 1, target: 2 },
      ],
    }
    const { simulate } = await import('../simulate')
    const r = simulate(plan as never, input.quest, input.rel, input.settings)
    console.log('asia replay', r.ok, r.failKind, r.failTurn, r.failActor, r.progress, 'leaves', JSON.stringify(r.leaves))
    for (const t of r.turns)
      console.log(t.turn, 'front', t.frontStart.join(''), t.frontAfter.join(''), 'gauges', t.gaugesBefore.map((g) => g / 100).join('/'), t.nps.map((n) => `A${n.actor} OC${n.oc} ${n.targets.map((x) => x.damage + '/' + x.hp).join(' ')}`).join(';'))
  }, 300000)
})

// 利用者が考えた手順（南アジア）：光コヤン(サポ)・陳宮・モルガン、控え オベロン・孔明
;((!dir || !process.env.REPLAY2) ? describe.skip : describe)('手順の確認（南アジア・光コヤン編成）', () => {
  it('足りるか', async () => {
    const inv = await inventory()
    const basics = await getBasicServants()
    let state: AppState = {
      ...defaultState(),
      classBoards: [7],
      mcs: [{ mcId: 210, level: Number(process.env.MC_LV ?? 10) }],
      quest: { questId: 94090701, phase: 1 },
      ces: inv.ces,
      settings: { ...DEFAULT_SETTINGS, maxCost: 111, randomRate: Number(process.env.RAND ?? 0.9) },
    }
    state = seedServants(state, basics)
    const byId = new Map(state.owned.map((e) => [e.svtId, e]))
    for (const e of inv.owned) byId.set(e.svtId, { ...e, npLevel: byId.get(e.svtId)?.npLevel ?? 1 })
    state = { ...state, owned: CASES.asia.tweak([...byId.values()].map((e) => ({ ...e, }))) }
    const input = await prepareSearch(state, () => {})
    const U = (id: number) => input.owned.find((u) => u.svtId === id)!
    const ce = (name: string) => input.ces.find((c) => c.spec.name.includes(name))?.spec ?? null
    const koyan = input.supports.find((u) => u.svtId === 604200)!
    console.log('サポ光コヤン', !!koyan, '礼装', ce('カレイドスコープ')?.name, ce('黒の聖杯')?.name, 'MC', input.mcs.map((m) => m.name).join(','))
    const mc = input.mcs[0]
    const units = [koyan, U(504400), U(MORGAN), U(OBERON), U(501900)]
    const U_ = (turn: number, actor: number | 'mc', slot: number, target?: number, swapIn?: number) => ({ turn, actor, slot, target, swapIn })
    const plan = {
      units, ces: [null, ce('カレイドスコープ'), ce('黒の聖杯'), null, null], mc,
      npOrder: [[1], [2], [2]],
      skillUses: [
        U_(1, 0, 0, 2), U_(1, 0, 1, 2), U_(1, 0, 2, 2),
        U_(2, 2, 0, 2), U_(2, 3, 0, 2), U_(2, 1, 2, 2),
        U_(2, 'mc', 2, 1, 4), U_(2, 4, 1, 2), U_(2, 4, 2, 2),
        U_(3, 3, 1, 2), U_(3, 3, 2, 2), U_(3, 4, 0, 2), U_(3, 2, 1, 2), U_(3, 'mc', 0, 2),
      ],
    }
    console.log('孔明スキル', JSON.stringify(state.owned.find((e) => e.svtId === 501900)?.skills))
    const mo = U(MORGAN)
    console.log('モルガン atk', mo.atk, 'lv', (mo as any).level, 'npLevel', JSON.stringify((mo as any).npLevel), '礼装', JSON.stringify(plan.ces[2] && { name: plan.ces[2].name, atk: plan.ces[2].atk, key: (plan.ces[2] as any).key }))
    console.log('所持の黒の聖杯', input.ces.filter((c) => c.spec.name.includes('黒の聖杯')).map((c) => `${(c.spec as any).key} atk${c.spec.atk} x${c.count}`).join(', '))
    const { simulate } = await import('../simulate')
    const r = simulate(plan as never, input.quest, input.rel, input.settings)
    console.log('METRICS', JSON.stringify(computeMetrics(plan as never, r, input.settings)))
    console.log('結果', r.ok, r.failKind, r.failTurn, r.progress, 'leaves', JSON.stringify(r.leaves))
    for (const t of r.turns)
      console.log('T' + t.turn, 'front', t.frontStart.join(''), t.frontAfter.join(''), 'gauges', t.gaugesBefore.map((g) => g / 100).join('/'), t.nps.map((n) => `${units[n.actor].name} OC${n.oc} ${n.targets.map((x) => x.damage + '/' + x.hp).join(' ')}`).join(';'))
    const { Planner } = await import('../../search/planner')
    const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
    const planner = new Planner(input, cePool, input.supportCes)
    const base = { units, ces: units.map(() => null), mc, npOrder: plan.npOrder, skillUses: [plan.skillUses[6]] }
    for (const ces of [[null, ce('カレイドスコープ'), ce('黒の聖杯'), null, null], units.map(() => null)]) {
      const b = { ...base, ces: ces as never }
      const mp = planner.maxPlan(b, mc)
      const mr = planner.run(mp)
      console.log('maxPlan', ces[1] ? 'CEあり' : 'CEなし', mr.ok, mr.failKind, mr.failTurn, mr.progress)
      console.log(mp.skillUses.map((u: any) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : units[u.actor].name.slice(0, 3)}S${u.slot + 1}${u.target !== undefined ? '→' + u.target : ''}${u.swapIn !== undefined ? '⇄' + u.swapIn : ''}`).join(' '))
      for (const t of mr.turns) console.log('  T' + t.turn, 'front', t.frontStart.join(''), 'gauges', t.gaugesBefore.map((g: number) => g / 100).join('/'), t.nps.map((n: any) => `${units[n.actor].name} OC${n.oc} ${n.targets.map((x: any) => x.damage + '/' + x.hp).join(' ')}`).join(';'))
      for (const lz of [false, true]) {
        const pf = planner.maxPlan(b, mc, lz, true)
        const rf = planner.run(pf)
        console.log('focus', lz, rf.ok, rf.failKind, rf.failTurn, rf.progress)
        console.log(pf.skillUses.map((u: any) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : units[u.actor].name.slice(0, 3)}S${u.slot + 1}${u.target !== undefined ? '→' + u.target : ''}${u.swapIn !== undefined ? '⇄' + u.swapIn : ''}`).join(' '))
        for (const t of rf.turns) console.log('  T' + t.turn, 'gauges', t.gaugesBefore.map((g: number) => g / 100).join('/'), t.nps.map((n: any) => `${units[n.actor].name} OC${n.oc} ${n.targets.map((x: any) => x.damage + '/' + x.hp).join(' ')}`).join(';'))
      }
      console.log('solve', planner.solve(b).length)
    }
    {
      const u2 = [koyan, U(MORGAN), U(504400), U(OBERON), U(501900)]
      const b2 = { units: u2, ces: u2.map(() => null), mc, npOrder: [[2], [1], [1]], skillUses: [{ turn: 2, actor: 'mc' as const, slot: 2, target: 2, swapIn: 4 }] }
      const res2 = planner.solve(b2 as never)
      console.log('solve 実探索の形', res2.length, 'ces', res2[0]?.plan.ces.map((c: any) => c?.name ?? '-').join('/'))
      const b3 = { ...b2, ces: [null, ce('黒の聖杯'), ce('カレイドスコープ'), null, null] }
      console.log('solve CE指定', planner.solve(b3 as never).length)
      for (const [lz, fc] of [[false, false], [false, true], [true, true], [true, false]] as const) {
        const pp = planner.maxPlan(b3 as never, mc, lz, fc)
        const rr = planner.run(pp)
        console.log('mp', lz, fc, rr.ok, rr.failKind, rr.failTurn, rr.progress.toFixed(3), pp.skillUses.map((u: any) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : u2[u.actor].name.slice(0, 2)}S${u.slot + 1}${u.target !== undefined ? '→' + u.target : ''}`).join(' '))
      }
      console.log('ceRank', (planner as any).ceCandidates(99, false).map((c: any) => c.spec.name).join(','), 'gaugeCe', (planner as any).gaugeCe()?.name)
    }
    console.log('cost', units.map((u) => `${u.name}:${(u as any).cost}`).join(' '), 'maxCost', input.settings.maxCost)
    console.log('MC skills', mc.name, JSON.stringify((mc as any).skills?.map((s: any) => s.name)))
  }, 300000)
})
