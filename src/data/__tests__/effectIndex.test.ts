import { describe, expect, it } from 'vitest'
import { CATEGORY_GROUPS, EFFECT_CATEGORIES, effectKeys, largestAmount, sumEffects } from '../effectIndex'
import type { NiceFunction } from '../atlasTypes'

const func = (funcType: string, funcTargetType: string, buff?: { type: string; name: string; self?: number[] }): NiceFunction => ({
  funcId: 1,
  funcType,
  funcTargetType,
  funcTargetTeam: 'playerAndEnemy',
  functvals: [],
  funcquestTvals: [],
  svals: [{}],
  buffs: buff ? [{ id: 1, name: buff.name, type: buff.type, ckSelfIndv: (buff.self ?? []).map((id) => ({ id, name: '' })), ckOpIndv: [] }] : [],
})

describe('効果の分類', () => {
  const keys = (f: NiceFunction) => effectKeys(f, new Map())
  it('解除は対象で強化解除と弱体解除に分ける', () => {
    expect(keys(func('subState', 'enemy'))).toEqual(['強化解除'])
    expect(keys(func('subState', 'ptAll'))).toEqual(['弱体解除'])
  })
  it('カード性能はカードの色、特攻付与は〔〕の名前で分ける', () => {
    expect(keys(func('addStateShort', 'self', { type: 'upCommandall', name: 'Artsアップ', self: [4001] }))).toEqual(['アーツ性能アップ'])
    expect(keys(func('addStateShort', 'self', { type: 'upDamage', name: '威力アップ〔魔性〕' }))).toEqual(['特攻付与:魔性'])
  })
})

describe('sumEffects', () => {
  const rows: Parameters<typeof sumEffects>[0] = [
    { k: 0, e: [['攻撃力アップ', 'party', 3, '20%'], ['バスター性能アップ', 'self', 1, '30%'], ['防御力ダウン', 'self', 3, '10%']] },
    { k: 2, e: [['攻撃力アップ', 'self', 0, '10%']] },
    { k: 1, e: [['宝具威力アップ', 'party', 3, '30/40/45%'], ['特攻宝具:竜', '', 0, '400%']] },
    { k: 1, e: [['宝具威力アップ', 'self', 3, 'OC 15/20%'], ['必中', 'self', 1, '確率80%']] },
  ]
  it('選んだ効果を足す。宝具は大きいほうだけ', () => {
    expect(sumEffects(rows, ['攻撃力アップ', 'バスター性能アップ', '宝具威力アップ', '防御力ダウン'])).toEqual({
      total: [{ value: 90, unit: '%' }],
      parts: [
        { key: '攻撃力アップ', value: 30, unit: '%' },
        { key: 'バスター性能アップ', value: 30, unit: '%' },
        { key: '宝具威力アップ', value: 30, unit: '%' },
      ],
    })
  })
})

describe('sumEffects のカード', () => {
  it('最高の色は、色ごとに足していちばん大きい色だけ', () => {
    const rows: Parameters<typeof sumEffects>[0] = [
      { k: 0, e: [['バスター性能アップ', 'self', 3, '30%'], ['バスター耐性ダウン', 'enemy', 3, '10%'], ['アーツ性能アップ', 'self', 3, '35%'], ['攻撃力アップ', 'self', 3, '20%']] },
    ]
    const keys = ['バスター性能アップ', 'バスター耐性ダウン', 'アーツ性能アップ', '攻撃力アップ']
    expect(sumEffects(rows, keys, { bestColor: true }).total).toEqual([{ value: 60, unit: '%' }])
    expect(sumEffects(rows, keys).total).toEqual([{ value: 95, unit: '%' }])
  })
})

describe('sumEffects の EX', () => {
  it('含めると合計に足し、別にすると合計に入れない', () => {
    const rows: Parameters<typeof sumEffects>[0] = [{ k: 0, e: [['EX性能アップ', 'self', 3, '50%'], ['バスター性能アップ', 'self', 3, '30%']] }]
    const keys = ['EX性能アップ', 'バスター性能アップ']
    expect(sumEffects(rows, keys, { bestColor: true }).total).toEqual([{ value: 80, unit: '%' }])
    expect(sumEffects(rows, keys, { bestColor: true, separateEx: true })).toMatchObject({ total: [{ value: 30, unit: '%' }], ex: 50 })
  })
})

describe('sumEffects の特攻', () => {
  it('特性が違う特攻は足さない。敵にかかるアップは数えない', () => {
    const rows: Parameters<typeof sumEffects>[0] = [
      { k: 2, e: [['特攻付与:竜', 'self', 0, '30%'], ['特攻付与:魔性', 'self', 0, '75%'], ['攻撃力アップ', 'enemyAll', 3, '20%']] },
      { k: 0, e: [['特攻付与:竜', 'self', 3, '30%']] },
    ]
    expect(sumEffects(rows, ['特攻', '攻撃力アップ']).total).toEqual([{ value: 75, unit: '%' }])
  })
})

describe('largestAmount', () => {
  it('いちばん大きい値（割合とそのほかは分ける）', () => {
    expect(largestAmount([['ダメージカット', 'self', 1, '1000'], ['防御力アップ', 'self', 3, '20%'], ['防御力アップ', 'party', 3, '30%']])).toEqual([30, 1000])
  })
})

describe('系統の大分け', () => {
  it('どの系統も 1 つの大分けに入る', () => {
    expect(CATEGORY_GROUPS.flatMap(([, labels]) => labels).sort()).toEqual(EFFECT_CATEGORIES.map((c) => c.label).sort())
  })
})
