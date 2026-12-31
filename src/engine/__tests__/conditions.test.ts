import { describe, expect, it } from 'vitest'
import type { NiceFunction, NiceSkill } from '../../data/atlasTypes'
import { toSkillSpec } from '../parse/skills'
import { playerEffects } from '../parse/effects'
import { matchTraits } from '../types'

const fn = (over: Partial<NiceFunction> = {}, sval: Record<string, number> = {}): NiceFunction => ({
  funcId: 1,
  funcType: 'gainNp',
  funcTargetType: 'self',
  funcTargetTeam: 'playerAndEnemy',
  functvals: [],
  funcquestTvals: [],
  buffs: [],
  svals: [{ Rate: 1000, Value: 2000, ...sval }],
  ...over,
})
const atk = (over: Partial<NiceFunction> = {}, script: Record<string, unknown> = {}, sval: Record<string, number> = {}) =>
  fn({ funcType: 'addState', buffs: [{ id: 1, name: '攻撃力アップ', type: 'upAtk', ckSelfIndv: [], ckOpIndv: [], script }], ...over }, sval)
const effects = (list: NiceFunction[]) => playerEffects(list, (f) => f.svals[0])

describe('条件つきの効果', () => {
  it('特性の条件：負は「持たない」、and は全部、any はどれか', () => {
    const has = (t: number) => t === 1 || t === 2
    expect(matchTraits(has, [1, 3])).toBe(true)
    expect(matchTraits(has, [1, -2])).toBe(false)
    expect(matchTraits(has, [-3])).toBe(true)
    expect(matchTraits(has, [1, 3], 'and')).toBe(false)
    expect(matchTraits(has, [3, -4], 'any')).toBe(true)
  })

  it('敵が使うとき専用の効果は、味方には付けない', () => {
    expect(effects([atk({ funcTargetTeam: 'player' }), atk({ funcTargetTeam: 'enemy' })])).toHaveLength(1)
    expect(effects([atk({ funcTargetTeam: 'player', funcTargetType: 'enemy' }), atk({ funcTargetTeam: 'enemy', funcTargetType: 'enemy' })])).toHaveLength(1)
  })

  it('持たないことが条件の特性（functvals の negative）', () => {
    expect(effects([fn({ functvals: [{ id: 10009, name: '', negative: true }] })])[0]).toMatchObject({ targetTraits: [-10009] })
  })

  it('クエストの条件・HP が減っていることが条件の効果・スターの条件', () => {
    expect(effects([fn({ funcquestTvals: [{ id: 2392, name: '' }] })])[0]).toMatchObject({ quest: [2392] })
    expect(effects([atk({}, { HP_LOWER: 500 })])).toEqual([])
    expect(effects([atk({}, {}, { StarHigher: 10 })])[0]).toMatchObject({ cond: { minStars: 10 } })
  })

  it('装備時のみの礼装と、前の効果が成功したときだけの効果', () => {
    const skill: NiceSkill = { id: 1, num: 1, name: 'x', priority: 0, coolDown: [1], functions: [atk()], actIndividuality: [{ id: 100100, name: '' }] }
    expect(toSkillSpec('svt', 0, skill, 1).effects[0]).toMatchObject({ act: [100100] })
    const chain = effects([fn(), fn({}, { TriggeredFuncPosition: 1 })])
    expect(chain[0]).toMatchObject({ fn: 1 })
    expect(chain[1]).toMatchObject({ fn: 2, after: 1 })
  })
})
