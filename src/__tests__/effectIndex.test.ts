import { describe, expect, it } from 'vitest'
import { effectKeys } from '../data/effectIndex'
import type { NiceFunction } from '../data/atlasTypes'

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
