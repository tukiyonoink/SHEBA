// クエスト情報を計算用の形に変換する。
import type { NiceQuestPhase } from '../data/atlasTypes'
import type { EnemySpec, QuestSpec } from './types'

export function questFromPhase(q: NiceQuestPhase): QuestSpec {
  return {
    id: q.id,
    phase: q.phase,
    name: `${q.warLongName.replace(/\n/g, ' ')} ${q.spotName} ${q.name}`.trim(),
    fieldTraits: q.individuality.map((t) => t.id),
    waves: q.stages
      .slice()
      .sort((a, b) => a.wave - b.wave)
      .map((st) =>
        st.enemies
          .filter((e) => e.deck === 'enemy')
          .sort((a, b) => a.deckId - b.deckId)
          .map(
            (e): EnemySpec => ({
              name: e.name,
              className: e.svt.className,
              attribute: e.svt.attribute,
              traits: e.traits.map((t) => t.id),
              hp: e.hp,
              tdRate: e.serverMod?.tdRate ?? 1000,
              face: e.svt.face,
            }),
          ),
      ),
  }
}
