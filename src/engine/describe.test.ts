import { describe, expect, it } from 'vitest'
import type { NiceFunction, NiceSkill, SVal } from '../data/atlasTypes'
import { fillDetail, skillTip } from './describe'

const svals = (values: number[], rest: Partial<SVal> = {}) => values.map((Value) => ({ Rate: 1000, Value, ...rest })) as SVal[]
const func = (funcType: string, list: SVal[], type?: string): NiceFunction => ({
  funcId: 1,
  funcType,
  funcTargetType: 'ptOne',
  funcTargetTeam: 'player',
  functvals: [],
  funcquestTvals: [],
  buffs: type ? [{ id: 1, name: type, type, ckSelfIndv: [], ckOpIndv: [] }] : [],
  svals: list,
})

describe('説明チップ', () => {
  it('1 効果 1 行にして、値の幅を書き足す', () => {
    const sub = { ...func('lossNp', svals([2000])), funcTargetType: 'self' }
    const skill: NiceSkill = {
      id: 1,
      num: 2,
      name: '朝のひばり EX',
      priority: 1,
      coolDown: [8, 6],
      detail: '味方単体のNPを増やす＆「ターン終了時に自身のNPを減らす状態(1回)」<強化扱い>を付与【デメリット】 ＋ スター獲得',
      functions: [
        func('gainNp', svals([3000, 5000])),
        { ...func('addStateShort', svals([1, 1], { Value2: 1 }), 'selfturnendFunction'), sub: [sub] },
        func('gainStar', svals([10, 20])),
      ],
    }
    expect(skillTip(skill).split('\n')).toEqual([
      '【朝のひばり EX】(CT8→6)',
      '味方単体のNPを増やす(30〜50%)',
      '&「ターン終了時に自身のNPを減らす状態(1回/20%)」<強化扱い>を付与【デメリット】',
      '+スター獲得(10〜20個)',
    ])
  })

  it('アペンドの説明の穴を埋める', () => {
    const functions = [func('addState', svals([300, 400, 500]), 'upCommandall')]
    expect(fillDetail('性能を{{1:Value:m}}%アップする', functions)).toBe('性能を30〜50%アップする')
    expect(fillDetail('性能を{{1:Value:m}}%アップする', functions, 2)).toBe('性能を40%アップする')
  })
})
