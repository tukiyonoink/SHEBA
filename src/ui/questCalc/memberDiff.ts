// 編成の騎と、所持サーヴァントの登録との違い。
import { diffFromOwned } from '../../state/ownedDiff'
import type { AppState } from '../../state/store'
import type { SavedMember } from './saved'

/** 所持の登録との違い（サポートは対象外） */
export const diffOfMember = (state: AppState, m: SavedMember, support: boolean) => (support ? null : diffFromOwned(state.owned, m.entry))
