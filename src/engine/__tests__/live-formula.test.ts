// 実データ（Atlas API）から作ったサーヴァントで、ダメージ・NP 獲得量が検証値と一致するかを見る。
// formula.test.ts と同じ検証値を、parse.ts → battle.ts を通して確かめる。LIVE=1 のときだけ実行する。
import { describe, expect, it } from 'vitest'
import { getRelations, getServant } from '../../data/atlas'
import { simulate } from '../battle'
import { buildUnit } from '../parse'
import type { ServantBuild } from '../parse'
import type { EnemySpec, UnitSpec } from '../types'

const live = process.env.LIVE === '1'
const opts = { allowPunch: false, allowCrit: false, overkillOnKillingHit: false }

/** 開始時に NP 100% を与えて、1 体の敵に宝具を 1 回撃つ */
async function fireOnce(unit: UnitSpec, enemy: Omit<EnemySpec, 'name' | 'traits' | 'hp'>) {
  unit.passives.push({ kind: 'gainNp', target: 'self', value: 10000, rate: 1000, targetTraits: [] })
  const quest = { name: 't', fieldTraits: [], waves: [[{ name: 'e', traits: [], hp: 10_000_000, ...enemy }]] }
  const plan = { units: [unit], ces: [null], mc: null, npOrder: [[0]], skillUses: [] }
  const r = simulate(plan, quest, await getRelations(), opts)
  return r.turns[0].nps[0]
}

const build = (level: number, npLevel: number, fouAtk = 0): ServantBuild => ({
  level,
  npLevel,
  skillLevels: [10, 10, 10],
  appendLevels: [0, 0, 0, 0, 0],
  fouAtk,
})

describe.skipIf(!live)('実データでの検証', () => {
  it('アルトリア Lv90 NP1 vs 天のキャスター = 12542', async () => {
    const u = buildUnit('a', await getServant(100100), build(90, 1), false, [])
    const np = await fireOnce(u, { className: 'caster', attribute: 'sky', tdRate: 1200 })
    expect(np.targets[0].damage).toBe(12542)
  }, 60000)

  it('アルトリア Lv120 + フォウ 1000 + 礼装 ATK 2000 = 19469', async () => {
    const u = buildUnit('a', await getServant(100100), build(120, 1, 1000), false, [])
    u.atk += 2000
    const np = await fireOnce(u, { className: 'caster', attribute: 'sky', tdRate: 1200 })
    expect(np.targets[0].damage).toBe(19469)
  }, 60000)

  it('ギルガメッシュ〔キャスター〕の宝具 NP 獲得量 vs バーサーカー = 1 hit 42', async () => {
    const u = buildUnit('g', await getServant(501800), build(90, 1), false, [])
    const np = await fireOnce(u, { className: 'berserker', attribute: 'earth', tdRate: 800 })
    expect(np.refund).toBe(42 * u.np.hits.length)
  }, 60000)
})
