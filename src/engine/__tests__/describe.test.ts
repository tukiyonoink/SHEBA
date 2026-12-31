import { describe, expect, it } from 'vitest'
import type { NiceFunction, NiceNP, NiceSkill, SVal } from '../../data/atlasTypes'
import { fillDetail, npTip, skillTip } from '../describe'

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
  it('1 効果 1 行にして、設定しているレベルの値を書き足す', () => {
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
    expect(skillTip(skill, 10).split('\n')).toEqual([
      '【朝のひばり EX】(CT6)',
      '味方単体のNPを増やす(50%)',
      '&「ターン終了時に自身のNPを減らす状態(1回/20%)」<強化扱い>を付与【デメリット】',
      '+スター獲得(20個)',
    ])
  })

  it('アペンドの説明の穴を埋める', () => {
    const functions = [func('addState', svals([300, 400, 500]), 'upCommandall')]
    expect(fillDetail('性能を{{1:Value:m}}%アップする', functions)).toBe('性能を30%アップする')
    expect(fillDetail('性能を{{1:Value:m}}%アップする', functions, 2)).toBe('性能を40%アップする')
  })

  it('宝具は設定しているレベルの値で、OC で変わる値は 5 段階を並べる', () => {
    const damage = { ...func('damageNp', svals([6000, 8000])), svals2: svals([6000, 8000]), svals3: svals([6000, 8000]) }
    const buff = (v: number) => svals([v, v], { Turn: 3 })
    const up = { ...func('addState', buff(100), 'upDefence'), svals2: buff(200), svals3: buff(300), svals4: buff(400), svals5: buff(500) }
    const np = { name: '宝具', detail: '敵全体に強力な攻撃＆味方全体の防御力をアップ(3ターン)', functions: [damage, up] } as unknown as NiceNP
    expect(npTip(np, 2).split('\n')).toEqual(['【宝具】', '敵全体に強力な攻撃(800%)', '&味方全体の防御力をアップ(3ターン/10/20/30/40/50%)'])
  })
})
