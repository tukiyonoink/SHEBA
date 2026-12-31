// AppMedia 編成投稿掲示板の実例（オーディール・コール「神秘主義者と魂の故郷（南アジア）」94090701）の再現。
// 編成：前衛 ハベトロット・シンエリ（エリザベート・バートリー〔シンデレラ〕）・光のコヤンスカヤ、控え オベロン。マスター礼装は極地用カルデア制服。
// 投稿の記載（コメントの補足を含む）：
//  - 黒の聖杯はシンエリに（未凸・Lv80・ATK 2034）。選択スキルはすべてシンエリへ。
//  - 1w：ハベトロット S1・S2・S3（S1 の弱体無効で、シンエリ S3 のスキル封印を防ぐ）→ シンエリ S3（再使用のため先に）→ ハベトロット宝具。
//  - 2w：光コヤン S2・S3 → オベロン S2 → シンエリ S2 → シンエリ宝具（カリ）→ 亡者にクリティカル殴り。
//  - 3w：光コヤン S1 → オベロン S1・S3 → 極地 S2（コメントで訂正）→ シンエリ S3 → シンエリ宝具。
//  - シンエリ S3 はスキルマ（CT4）が前提。NP が足りないときはシンエリのアペンド 2（NP 獲得）を前提にする（コメントより）。
// SHEBA での再現の状況（乱数 0.9）：
//  - 1w（ハベ宝具 55,655 × 2 体）と 3w（シンエリ宝具 1,160,522 対 HP 1,152,554。ぎりぎり）は再現できる。
//  - 2w は、シンエリ宝具でカリ・サンガ（303,175）を倒したあと、亡者（46,233）を投稿どおり「バフを集めたシンエリのクリティカル殴り」で倒す前提。
//    SHEBA の殴りは「前衛で最も弱い騎の最弱カード」で判定するのでオベロン・光コヤンのカードで足りず、HAND は 2w で失敗（damage）する。
//    battle.ts の `punch` を一時的に最強カード判定にすると同じ手順で 3 ターン成功する（乱数 0.9 でも 1.0 でも）。騎とカードを選ぶ殴りは未対応。
//  - 探索も、同じ理由で解 0 件。
//   LIVE=1 [HAND=1] [EXH=1] [LIMIT=秒] [SHOW=1] [RATE=1] npx vitest run src/__tests__/live/asia-post-live.test.ts --disableConsoleIntercept
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { prepareSearch } from '../../state/prepare'
import { DEFAULT_SETTINGS, defaultState, newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import { simulate } from '../../engine/simulate'
import type { Plan, SkillUse } from '../../engine/battleTypes'
import { searchParties } from '../../search/parties'

const data = join(import.meta.dirname, '..', '..', '..', 'public', 'data', 'JP')
;(globalThis as Record<string, unknown>).self ??= globalThis
;(globalThis as Record<string, unknown>).location = new URL('http://localhost/')
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input)
  if (u.startsWith('http://localhost/data/JP/')) {
    const file = join(data, decodeURIComponent(u.slice('http://localhost/data/JP/'.length)))
    return existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 })
  }
  return realFetch(input, init)
}) as typeof fetch

const HABETROT = 404200 // ハベトロット（ライダー）
const SHINERI = 404600 // エリザベート・バートリー〔シンデレラ〕（シンエリ）
const KOYAN = 604200 // 光のコヤンスカヤ
const OBERON = 2800100
const BLACK_GRAIL = 9400480
const POLAR_MC = 110 // 極地用カルデア制服

/** 投稿の編成。ATK・フォウ・Lv は投稿に無いので既定（Lv は聖杯なしの最大、フォウ 1000）。スキルの「-」は Lv1。光コヤンはサポート（フレンド） */
export function asiaPostState(): AppState {
  const own = (svtId: number, rarity: number, patch: Partial<ServantEntry>): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, rarity),
    uid: `asia-${svtId}`,
    fou: 1000,
    ...patch,
  })
  const s = defaultState()
  return {
    ...s,
    owned: [
      own(HABETROT, 4, { npLevel: 5, skills: [1, 10, 1], appends: [0, 10, 0, 0, 0] }),
      own(SHINERI, 4, { npLevel: 5, skills: [1, 10, 10], appends: [0, 10, 0, 0, 0] }),
      own(OBERON, 5, { skills: [10, 10, 10] }),
    ],
    supports: [{ ...newServantEntry(KOYAN, true), uid: 'asia-sup-koyan' }],
    ces: [{ uid: 'asia-ce', equipId: BLACK_GRAIL, mlb: false, limit: 0, count: 1, level: 80 }], // 黒の聖杯（未凸 Lv80 = ATK 2034）
    mcs: [{ mcId: POLAR_MC, level: 10 }],
    classBoards: [],
    quest: { questId: 94090701, phase: 1 },
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, maxCost: 0, allowPunch: true, allowCrit: true, randomRate: process.env.RATE ? Number(process.env.RATE) : 0.9 },
  }
}

const live = process.env.LIVE && existsSync(join(data, 'basic_servant.json'))

;(live && process.env.DUMP ? describe : describe.skip)('スキルの中身', () => {
  it('dump', async () => {
    const input = await prepareSearch(asiaPostState(), () => {})
    for (const u of [...input.owned, ...input.supports]) console.log(u.name, u.isSupport ? '(サ)' : '', 'ATK', u.atk, u.skills.map((s, i) => `S${i + 1}:${s.name} CT${s.ct} ${JSON.stringify(s.effects).slice(0, 300)}`).join('\n  '))
    console.log('MC', input.mcs[0].name, input.mcs[0].skills.map((s, i) => `S${i + 1}:${s.name} CT${s.ct}`).join(' | '))
    console.log('waves', input.quest.waves.map((w) => w.map((e) => `${e.name} HP${e.hp} ${e.className}`).join(' / ')).join('\n  '), 'fieldSizes', JSON.stringify(input.quest.fieldSizes))
    console.log('CE', input.ces.map((c) => `${c.spec.name} ATK${c.spec.atk}`).join(','))
  })
})

/**
 * 投稿の手順を再生する（HAND=1）。units は 0 ハベトロット・1 シンエリ・2 光コヤン（サポート）・3 オベロン（控え）。
 * T1：ハベ S1・S2・S3（シンエリへ）→ シンエリ S3 → ハベ宝具（ハベは S3 で退場し、控えのオベロンが入る）
 * T2：光コヤン S2・S3 → オベロン S2 → シンエリ S2 → シンエリ宝具（残りは殴り）
 * T3：光コヤン S1 → オベロン S1・S3 → 極地 S2（コメントの訂正）→ シンエリ S3 → シンエリ宝具
 */
export function asiaPostPlan(input: Awaited<ReturnType<typeof prepareSearch>>): Plan {
  const by = (id: number, sup = false) => (sup ? input.supports : input.owned).find((u) => u.svtId === id)!
  const mc = input.mcs[0]
  const step = (turn: number, actor: number | 'mc', slot: number, extra: Partial<SkillUse> = {}): SkillUse => ({ turn, actor, slot, ...extra })
  return {
    units: [by(HABETROT), by(SHINERI), by(KOYAN, true), by(OBERON)],
    ces: [null, input.ces[0].spec, null, null],
    mc,
    npOrder: [[0], [1], [1]],
    skillUses: [
      step(1, 0, 0, { target: 1 }), step(1, 0, 1), step(1, 0, 2, { target: 1 }), step(1, 1, 2),
      step(2, 2, 1, { target: 1 }), step(2, 2, 2, { target: 1 }), step(2, 3, 1, { target: 1 }), step(2, 1, 1),
      step(3, 2, 0, { target: 1 }), step(3, 3, 0), step(3, 3, 2, { target: 1 }), step(3, 'mc', 1, { target: 1 }), step(3, 1, 2),
    ],
  }
}

;(live && process.env.HAND ? describe : describe.skip)('投稿の手順の再生（南アジア）', () => {
  it('SHEBA での結果', async () => {
    const input = await prepareSearch(asiaPostState(), () => {})
    const plan = asiaPostPlan(input)
    const r = simulate(plan, input.quest, input.rel, { ...input.settings })
    console.log('HAND ok=', r.ok, 'fail=', r.failKind, 'T', r.failTurn, r.failActor, 'progress', r.progress.toFixed(2), 'leaves', JSON.stringify(r.leaves))
    // 現状は 2w の殴りが未対応のため T2 で失敗する（上の「再現の状況」）。殴りで騎とカードを選べるようになったら ok に変える
    expect(r.ok).toBe(false)
    expect(r.failKind).toBe('damage')
    expect(r.failTurn).toBe(2)
    r.turns.forEach((t) =>
      console.log(' T' + t.turn, 'front', t.frontStart.join(''), '→', t.frontAfter.join(''), 'ゲージ', t.gaugesBefore.map((x) => x / 100).join('/'),
        'NP', t.nps.map((n) => `${plan.units[n.actor].name}:OC${n.oc} ${n.targets.map((x) => x.damage + '/' + x.hp).join(',')}`).join(' '), '殴り', t.punches.length),
    )
  }, 300_000)
})

/** 同じ編成（ハベトロット・シンエリ・サポート光コヤン・オベロン）で探索して、解が出るか。今は 2w の殴りが未対応（下記）で解 0 件のはず */
;(live ? describe : describe.skip)('投稿の編成の探索（南アジア）', () => {
  it('探索', async () => {
    const input = await prepareSearch(asiaPostState(), () => {})
    const settings = { ...input.settings, exhaustive: !!process.env.EXH, timeLimitMs: Number(process.env.LIMIT ?? 30) * 1000 }
    let sols = 0
    const t0 = Date.now()
    for (const r of searchParties({ ...input, settings })) {
      if (!('plan' in r)) continue
      sols++
      if (process.env.SHOW)
        console.log('SOL', r.plan.units.map((u, i) => u.name + (r.plan.ces[i] ? '+' + r.plan.ces[i]!.name : '')).join('/'), 'T', r.sim.turns.length,
          JSON.stringify(r.plan.skillUses.map((u) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : r.plan.units[u.actor].name}S${u.slot + 1}${u.target !== undefined ? '→' + r.plan.units[u.target].name : ''}`)))
    }
    console.log(`南アジア投稿編成: ${((Date.now() - t0) / 1000).toFixed(1)}秒 解 ${sols} 件`)
    if (process.env.STRICT) expect(sols).toBeGreaterThan(0)
  }, 900_000)
})
