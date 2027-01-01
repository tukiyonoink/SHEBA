// 固定した左の枠の中に置くと上のタブの下に潜るので、#root の直下に出すポップアップ
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from '../shared/Modal'

export function Popup({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <Modal title={title} className="effect-tab" onClose={onClose}>
      {children}
    </Modal>,
    document.getElementById('root')!,
  )
}
