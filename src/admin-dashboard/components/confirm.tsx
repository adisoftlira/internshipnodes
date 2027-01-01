import { useEffect, useId, useState, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button, Field, Input, Modal, Textarea } from './ui'

/**
 * Confirmation for state-changing actions. Requires a reason (sent to the
 * audit log) and, for high-impact actions, typing an exact phrase.
 */
export function ConfirmAction({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  danger,
  requireReason = true,
  minReason = 8,
  typeToConfirm,
  pending,
  onConfirm,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  confirmLabel: string
  danger?: boolean
  requireReason?: boolean
  minReason?: number
  typeToConfirm?: string
  pending?: boolean
  onConfirm: (reason: string) => Promise<unknown> | void
  children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const rid = useId()
  const tid = useId()
  useEffect(() => {
    if (open) {
      setReason('')
      setTyped('')
    }
  }, [open])
  const reasonOk = !requireReason || reason.trim().length >= minReason
  const typedOk = !typeToConfirm || typed === typeToConfirm
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={!reasonOk || !typedOk} loading={pending} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {danger && (
        <div className="flex gap-2.5 rounded-md border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs text-danger">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>This is a high-impact action. It will be recorded in the immutable audit log with your identity and reason.</span>
        </div>
      )}
      {children}
      {requireReason && (
        <Field label="Reason (recorded in audit log)" htmlFor={rid} hint={`Minimum ${minReason} characters`}>
          <Textarea id={rid} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Explain why this action is being taken" />
        </Field>
      )}
      {typeToConfirm && (
        <Field label={`Type “${typeToConfirm}” to confirm`} htmlFor={tid}>
          <Input id={tid} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
        </Field>
      )}
    </Modal>
  )
}

/** Reusable section for permission-gated action areas, showing why controls are unavailable. */
export function PermissionNote({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-subtle">{children}</p>
}
