// 編成の 1 騎の詳細（礼装・育成・グランド・手動のバフ）。
import { useState } from 'react'
import type { BasicServant } from '../../data/atlasTypes'
import type { EquipSummary } from '../../data/slim'
import { MANUAL_ALLY } from '../../calc/questCalc'
import { grandRival, type AppState } from '../../state/store'
import { ServantFields } from '../servants/ServantFields'
import { ServantInfo } from '../servants/ServantInfo'
import starOn from '../../assets/star-on.png'
import { CeInputs, CeLevelPop } from './CeControls'
import { ManualBuffs } from './ManualBuffs'
import { MemberDiffNotice } from './MemberDiffNotice'
import { diffOfMember } from './memberDiff'
import type { SavedCe, SavedMember } from './saved'
import { VIRTUAL_LABEL } from './virtualCe'

export function MemberEditor({
  member: m,
  support,
  others,
  state,
  update,
  basics,
  equip,
  wide,
  onSupport,
  onPatch,
  onClose,
  onReselect,
  onCeTap,
  onCeRemove,
  onRemove,
}: {
  member: SavedMember
  /** サポート枠の騎 */
  support: boolean
  /** 編成のほかの自分の騎 */
  others: SavedMember[]
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  basics?: Map<number, BasicServant>
  equip?: EquipSummary
  /** PC の右の列に出している（閉じるボタンは出さず、下にステータスを出す） */
  wide: boolean
  /** サポートの指定を付ける・外す */
  onSupport: (on: boolean) => void
  onPatch: (fn: (m: SavedMember) => SavedMember) => void
  onClose: () => void
  onReselect: () => void
  onCeTap: () => void
  onCeRemove: () => void
  onRemove: () => void
}) {
  const setCe = (ce: SavedCe) => onPatch((x) => ({ ...x, ce }))
  /** 所持サーヴァントの登録との違いを開いている */
  const [showDiff, setShowDiff] = useState(false)
  const differs = !!diffOfMember(state, m, support)
  return (
    <div className="qc-editor">
      {!wide && (
        <div className="qc-row">
          <button className="mini" onClick={onClose}>
            閉じる
          </button>
        </div>
      )}
      {showDiff && differs && <MemberDiffNotice member={m} state={state} update={update} basics={basics} onPatch={onPatch} />}
      <ServantFields
        entry={m.entry}
        servant={basics?.get(m.entry.svtId)}
        defaultNpSeconds={state.settings.defaultNpSeconds}
        showVariants
        icons
        support={{ checked: support, onChange: onSupport }}
        label={
          differs && (
            <button type="button" className={`diff-btn ${showDiff ? 'active' : ''}`} aria-expanded={showDiff} aria-label="所持サーヴァントの登録との違い" data-tip="所持サーヴァントの登録と一部違います（押すと詳細）" onClick={() => setShowDiff(!showDiff)}>
              ⚠
            </button>
          )
        }
        otherGrand={support ? undefined : grandRival(others.map((x) => x.entry), basics?.get(m.entry.svtId), basics)}
        ceRow={<CeInputs ce={m.ce} equip={equip} onChange={setCe} />}
        onFaceClick={onReselect}
        underFace={
          <span className="ce-wrap">
            {/* 「1・上限」が出る礼装には説明チップを出さない（重なるため） */}
            <button className="qc-ce" data-tip={equip ? undefined : m.ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[m.ce.virtual.kind]}）` : '概念礼装を選ぶ'} aria-label={equip?.name ?? '概念礼装を選ぶ'} onClick={onCeTap}>
              {equip?.face ? <img className="ce-img" src={equip!.face} alt={equip!.name} /> : <span className="ce-img ce-none">{m.ce?.virtual ? '仮想' : m.ce ? '礼装' : '礼装なし'}</span>}
            </button>
            {m.ce?.mlb && <img className="ce-star" src={starOn} alt="限凸" />}
            {m.ce && (
              <button type="button" className="face-x ce-x" aria-label="概念礼装を外す" onClick={onCeRemove}>
                ×
              </button>
            )}
            <CeLevelPop ce={m.ce} equip={equip} onChange={setCe} />
          </span>
        }
        moreExtra={
          <details className="manual-all">
            <summary>手動のバフ・デバフ（全Wave）{m.manual && <small>（{Object.keys(m.manual).length} 件）</small>}</summary>
            <ManualBuffs items={MANUAL_ALLY} values={m.manual} onChange={(v) => onPatch((x) => ({ ...x, manual: v }))} />
          </details>
        }
        onPatch={(p) => onPatch((x) => ({ ...x, entry: { ...x.entry, ...p } }))}
        onDelete={onRemove}
      />
      {wide && <ServantInfo key={m.entry.uid} svtId={m.entry.svtId} entry={m.entry} />}
    </div>
  )
}
