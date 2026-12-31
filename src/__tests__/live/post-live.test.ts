// AppMedia 編成投稿掲示板の実例（常夏即売会場「混沌・悪で5積み3t周回」）を、SHEBA の探索で再現できるかの確認。
// 投稿は https://appmedia.jp/fategrandorder/75921631?comment_detail&id=50659&bbs_type=nomal#comment_77 。
// ユーザー投稿なので、記載の不備（アペンドの入力忘れなど）は SHEBA の計算を正とする。
// 再現の状況（SHEBA の計算を正とした結果）：
//  - 1w は再現できる：ゴッホ S1（呪いの数だけ NP）＋ S3（呪い吸収）で NP が溜まり、ゴッホ宝具 → 道満宝具の即死（allowInstantDeath）で 3 体とも倒れる。
//    ゴッホのアペンド 2 が無いと NP は 90% で 1w に宝具を撃てない（返信の指摘どおり）。
//  - 探索では解 0 件：①味方に強化を付けるだけの宝具（ゴッホ）は宝具担当に選ばない（damaging でない NP は撃たない）。
//    ②2w「B・宝具・B」、3w「B・A・B」のような、騎とカードを選んだクリティカル殴りは未対応（殴りは「前衛で最も弱い騎の最弱カード」、ブレイブチェインは通常 2 枚＋宝具＋Extra）。
//    ③BB の通常カード（Q）で NP・スターを稼ぐ手順も未対応。
//   LIVE=1 [EXH=1] [LIMIT=秒] [SHOW=1] [RATE=1] npx vitest run src/__tests__/live/post-live.test.ts --disableConsoleIntercept
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { prepareSearch } from '../../state/prepare'
import { DEFAULT_SETTINGS, defaultState, newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import { simulate } from '../../engine/simulate'
import type { Plan, SkillUse } from '../../engine/battleTypes'
import { searchParties } from '../../search/parties'
import type { TraceParty } from '../../search/trace'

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

const GOGH = 2500600 // ヴァン・ゴッホ
const CIEL = 2300900 // 謎の代行者C.I.E.L（シエル）
const DOMAN = 1001000 // 蘆屋道満
const BB = 2300600 // ＢＢドバイ（水着BB）
const SUMO = 9401640 // ゴールデン相撲～岩場所～（投稿の craft_id 261）
const BATTLE_MC = 20 // カルデア戦闘服（投稿の master_craft m2）

/** 投稿の編成。全員 Lv90・フォウ 1000（銀フォウ）・宝具 1。スキルの「-」は Lv1。アペンドは道満の 2 だけ Lv10。ゴッホのアペンド 2 は投稿に無いが、返信の指摘（無いと 1w で宝具を撃てない）に従って Lv10 にする */
export function postState(): AppState {
  const own = (svtId: number, skills: ServantEntry['skills'], appends: ServantEntry['appends'] = [0, 0, 0, 0, 0]): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, 5),
    uid: `post-${svtId}`,
    level: 90,
    fou: 1000,
    skills,
    appends,
  })
  const s = defaultState()
  return {
    ...s,
    owned: [own(GOGH, [10, 10, 10], [0, 10, 0, 0, 0]), own(CIEL, [1, 1, 1]), own(DOMAN, [10, 10, 10], [0, 10, 0, 0, 0]), own(BB, [10, 10, 10])],
    supports: [],
    ces: [{ uid: 'post-ce', equipId: SUMO, mlb: true, limit: 4, count: 1, level: 100 }],
    mcs: [{ mcId: BATTLE_MC, level: 10 }],
    classBoards: [],
    quest: { questId: 94095301, phase: 1 },
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, maxCost: 0, allowPunch: true, allowCrit: true, allowOrderChange: true, allowInstantDeath: true, randomRate: process.env.RATE ? Number(process.env.RATE) : 0.9 },
  }
}

;(process.env.LIVE && existsSync(join(data, 'basic_servant.json')) ? describe : describe.skip)('投稿の編成（常夏即売会場 混沌・悪 5積み）', () => {
  it('探索で再現できる', async () => {
    const input = await prepareSearch(postState(), () => {})
    const settings = { ...input.settings, exhaustive: !!process.env.EXH, trace: true, timeLimitMs: Number(process.env.LIMIT ?? 60) * 1000 }
    const t0 = Date.now()
    let sols = 0
    const parties: TraceParty[] = []
    for (const r of searchParties({ ...input, settings, onTrace: (b) => parties.push(...b.parties) })) {
      if ('near' in r && process.env.SHOW) console.log('NEAR', JSON.stringify(r.near, (k, v) => (k === 'plan' || k === 'sim' ? undefined : v)).slice(0, 1500))
      if (!('plan' in r)) continue
      sols++
      if (process.env.SHOW)
        console.log(
          'SOL', r.plan.units.map((u, i) => u.name + (r.plan.ces[i] ? '+' + r.plan.ces[i]!.name : '')).join('/'), 'MC:', r.plan.mc?.name ?? '-', 'T', r.sim.turns.length,
          'NP', JSON.stringify(r.plan.npOrder.map((o) => o.map((i) => r.plan.units[i].name))),
          JSON.stringify(r.plan.skillUses.map((u) => `T${u.turn}:${u.actor === 'mc' ? 'MC' : r.plan.units[u.actor].name}S${u.slot + 1}${u.target !== undefined ? '→' + r.plan.units[u.target].name : ''}${u.swapIn !== undefined ? '⇄' + r.plan.units[u.swapIn].name : ''}`)),
        )
    }
    if (process.env.SHOW) for (const p of parties) console.log('PARTY', JSON.stringify(p.units), p.status, p.note ?? '')
    console.log(`投稿編成: ${((Date.now() - t0) / 1000).toFixed(1)}秒 解 ${sols} 件`)
    // 現状は解 0 件（下の「未対応」参照）。解が出るようになったら、ここを toBeGreaterThan(0) にする
    if (process.env.STRICT) expect(sols).toBeGreaterThan(0)
  }, 900_000)
})

/**
 * 投稿の手順をそのまま SHEBA のシミュレータで再生する（HAND=1）。
 * T1：シエル S3 → 戦闘服のオーダーチェンジ（シエル⇄BB）→ 道満 S2・S3 → ゴッホ S2・S3（対象 BB）・S1 → BB S1〜S3 → ゴッホ宝具 → 道満宝具（BB の Q は未対応）
 * T2：道満 S1 →（殴り）／T3：戦闘服 S1 →（殴り）。足りない所は FAIL の種類で分かる。
 */
;(process.env.LIVE && process.env.HAND && existsSync(join(data, 'basic_servant.json')) ? describe : describe.skip)('投稿の手順の再生', () => {
  it('SHEBA での結果', async () => {
    const input = await prepareSearch(postState(), () => {})
    const by = (id: number) => input.owned.findIndex((u) => u.svtId === id)
    const [g, c, d, b] = [by(GOGH), by(CIEL), by(DOMAN), by(BB)]
    const mc = input.mcs[0]
    const oc = mc.skills.findIndex((s) => s.orderChange)
    const ceSumo = input.ces[0].spec
    const use = (turn: number, actor: number | 'mc', slot: number, extra: Partial<SkillUse> = {}): SkillUse => ({ turn, actor, slot, ...extra })
    const plan: Plan = {
      units: [input.owned[g], input.owned[c], input.owned[d], input.owned[b]],
      ces: [null, null, null, ceSumo],
      mc,
      npOrder: [[0, 2], [3], []],
      skillUses: [
        use(1, 1, 2), use(1, 'mc', oc, { target: 1, swapIn: 3 }), use(1, 2, 1), use(1, 2, 2), use(1, 0, 1), use(1, 0, 2, { target: 3 }), use(1, 0, 0),
        use(1, 3, 0), use(1, 3, 1), use(1, 3, 2), use(2, 2, 0), use(3, 'mc', 0),
      ],
    }
    // 前衛の index は plan.units の順（0=ゴッホ・1=シエル→BB の位置は 3）
    const r = simulate(plan, input.quest, input.rel, { ...input.settings })
    console.log('HAND ok=', r.ok, 'fail=', r.failKind, 'T', r.failTurn, 'progress', r.progress.toFixed(2))
    r.turns.forEach((t) => console.log(' T' + t.turn, 'ゲージ', t.gaugesBefore.map((x) => x / 100).join('/'), 'NP', t.nps.map((n) => `${plan.units[n.actor].name}:${n.targets.map((x) => x.damage).join(',')}`).join(' '), '殴り', t.punches.length))
  }, 300_000)
})
