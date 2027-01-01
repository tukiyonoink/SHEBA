import { describe, expect, it } from 'vitest'
import { buffTotals, effectKeys } from '../effectIndex'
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

describe('buffTotals', () => {
  it('スキルは足し、宝具は大きいほうだけを足す', () => {
    expect(
      buffTotals([
        { k: 0, e: [['攻撃力アップ', 'party', 3, '20%'], ['無敵', 'self', 1, ''], ['防御力ダウン', 'self', 3, '10%']] },
        { k: 2, e: [['攻撃力アップ', 'self', 0, '10%']] },
        { k: 1, e: [['攻撃力アップ', 'party', 3, '30/40/45%'], ['特攻宝具:竜', '', 0, '400%']] },
        { k: 1, e: [['攻撃力アップ', 'self', 3, 'OC 15/20%'], ['スター獲得', 'self', 0, '15個'], ['必中', 'self', 1, '確率80%']] },
      ]),
    ).toEqual([
      { key: '攻撃力アップ', value: 60, unit: '%' },
      { key: 'スター獲得', value: 15, unit: '個' },
    ])
  })
})
