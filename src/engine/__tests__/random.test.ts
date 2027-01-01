import { describe, expect, it } from 'vitest'
import type { NiceSkill } from '../../data/atlasTypes'
import { toSkillSpec } from '../parse/skills'
import { randomChoices } from '../parse/effects'

const fn = (funcType: string, sval: Record<string, number>) => ({ funcId: 1, funcType, funcTargetType: 'self', funcTargetTeam: 'playerAndEnemy', functvals: [], funcquestTvals: [], buffs: [], svals: [sval] })
const skill = { id: 9, num: 3, name: 'x', priority: 0, coolDown: [7], functions: [fn('gainNp', { Rate: 1000, Value: 1000 }), fn('gainNp', { Rate: 1000, Value: 2000, ActSet: 2 }), fn('gainStar', { Rate: 300, Value: 10 })] } as unknown as NiceSkill

describe('ランダムに発生する効果', () => {
  /** 指定が無いときに働く効果 */
  const kinds = (picks?: Record<string, number>) => {
    const sk = toSkillSpec('svt', 0, skill, 1, picks)
    return sk.effects.filter((e) => e.pick === undefined || e.pick === sk.defaultPick).map((e) => `${e.kind}:${'value' in e ? e.value : ''}`)
  }
  it('出た候補を使うときに選べる（最後はスキップ）', () => {
    const sk = toSkillSpec('svt', 0, skill, 1)
    expect(sk.choices?.map((c) => c.label)).toEqual(['NP増加20%', 'スキップ'])
    expect(sk.defaultPick).toBe(1)
  })
  it('何も選ばなければ、確実な効果だけ', () => expect(kinds()).toEqual(['gainNp:1000']))
  it('候補を選ぶと、その効果が足される', () => expect(kinds({ '9': 2 })).toEqual(['gainNp:1000', 'gainNp:2000']))
  it('確率の効果は、発動するにしたときだけ', () => expect(kinds({ '9p': 1 })).toEqual(['gainNp:1000', 'gainStar:10']))
  it('選べるものの一覧', () => {
    const c = randomChoices(skill.functions, 1)
    expect(c.sets).toEqual([{ value: 2, label: 'NP増加20%', icons: [601] }])
    expect(c.chance).toBe(true)
  })
})
