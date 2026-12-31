// 編成の 1 騎の詳細（サポート・グランド・礼装・育成・手動のバフ）。
import type { BasicServant } from '../../data/atlasTypes'
import type { EquipSummary } from '../../data/slim'
import { MANUAL_ALLY } from '../../calc/questCalc'
import { grandRival, type AppState } from '../../state/store'
import { ServantFields } from '../servants/ServantFields'
import { ServantInfo } from '../servants/ServantInfo'
import starOn from '../../assets/star-on.png'
import { CeInputs, CeLevelPop } from './CeControls'
import { ManualBuffs } from './ManualBuffs'
import { diffOfMember, MemberDiffNotice } from './MemberDiffNotice'
import type { SavedCe, SavedMember } from './saved'
import { VIRTUAL_LABEL } from './virtualCe'

export function MemberEditor({
  member: m,
  others,
  state,
  update,
  basics,
  equip,
  wide,
  copying,
  onPatch,
  onToggleCopy,
  onClose,
  onReselect,
  onCeTap,
  onRemove,
}: {
  member: SavedMember
  /** 編成のほかの騎 */
  others: SavedMember[]
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  basics?: Map<number, BasicServant>
  equip?: EquipSummary
  /** PC の右の列に出している（閉じるボタンは出さず、下にステータスを出す） */
  wide: boolean
  /** この騎の礼装を複製する先を選んでいる */
  copying: boolean
  onPatch: (fn: (m: SavedMember) => SavedMember) => void
  onToggleCopy: () => void
  onClose: () => void
  onReselect: () => void
  onCeTap: () => void
  onRemove: () => void
}) {
  const setCe = (ce: SavedCe) => onPatch((x) => ({ ...x, ce }))
  return (
    <div className="qc-editor">
      <div className="qc-row">
        <label>
          <input type="checkbox" checked={m.support} onChange={(ev) => onPatch((x) => ({ ...x, support: ev.target.checked }))} />
          サポート
        </label>
        <label title="グランドサーヴァントに指定している（ATK +1000。自分の騎はクラス枠ごとに 1 騎）">
          <input type="checkbox" checked={!!m.entry.grand} onChange={(ev) => onPatch((x) => ({ ...x, entry: { ...x.entry, grand: ev.target.checked } }))} />
          グランド
        </label>
        {m.ce && (
          <button className={`mini ${copying ? 'active' : ''}`} data-tip="この礼装を別の騎にも付ける（複製先の礼装枠をタップ。礼装をドラッグするとき Ctrl / Alt / Shift を押しても複製）" onClick={onToggleCopy}>
            礼装を複製
          </button>
        )}
        {!wide && (
          <button className="mini" onClick={onClose}>
            閉じる
          </button>
        )}
      </div>
      {m.kept !== undefined && m.kept === diffOfMember(state, m)?.sig && <MemberDiffNotice member={m} state={state} update={update} basics={basics} onPatch={onPatch} />}
      {copying && <small className="muted">複製先の礼装枠をタップしてください（もう一度「礼装を複製」で中止）。</small>}
      <ServantFields
        entry={m.entry}
        servant={basics?.get(m.entry.svtId)}
        defaultNpSeconds={state.settings.defaultNpSeconds}
        showVariants
        icons
        otherGrand={
          m.support
            ? undefined
            : grandRival(others.filter((x) => !x.support).map((x) => x.entry), basics?.get(m.entry.svtId), basics)
        }
        ceRow={<CeInputs ce={m.ce} equip={equip} onChange={setCe} />}
        onFaceClick={onReselect}
        underFace={
          <span className="ce-wrap">
            {/* 「1・上限」が出る礼装には説明チップを出さない（重なるため） */}
            <button className="qc-ce" data-tip={equip ? undefined : m.ce?.virtual ? `仮想礼装（${VIRTUAL_LABEL[m.ce.virtual.kind]}）` : '概念礼装を選ぶ'} aria-label={equip?.name ?? '概念礼装を選ぶ'} onClick={onCeTap}>
              {equip?.face ? <img className="ce-img" src={equip!.face} alt={equip!.name} /> : <span className="ce-img ce-none">{m.ce?.virtual ? '仮想' : m.ce ? '礼装' : '礼装なし'}</span>}
            </button>
            {m.ce?.mlb && <img className="ce-star" src={starOn} alt="限凸" />}
            <CeLevelPop ce={m.ce} equip={equip} onChange={setCe} />
          </span>
        }
        belowAppends={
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
