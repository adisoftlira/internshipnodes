import { useEffect, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { callApi } from '../../lib/api'
import { Button, Field, Select } from './ui'

type SlotAssignment = {
  assetId: string
  altText: string
  status: 'draft' | 'published'
  asset?: { id: string; originalName?: string; altText?: string; status?: string } | null
}

type WebsiteImageSlot = {
  key: string
  label: string
  description?: string
  publicationStatus: string
  assignment: SlotAssignment | null
}

/**
 * Picks a public website image slot from the Media Library's slot registry and
 * shows which asset is currently assigned to it. The slot key is what the CMS
 * stores; the image itself is managed in the Media Library.
 */
export function MediaSlotPicker({
  value,
  onChange,
  label = 'Image slot',
}: {
  value: string
  onChange: (slotKey: string) => void
  label?: string
}) {
  const [slots, setSlots] = useState<WebsiteImageSlot[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await callApi<{ slots: WebsiteImageSlot[] }>('getAdminWebsiteImageSlots')
      setSlots(result.slots)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Image slots could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const selected = slots.find((slot) => slot.key === value)
  const assigned = selected?.assignment?.asset

  return (
    <div className="flex flex-col gap-1.5">
      <Field label={label} hint="Images are uploaded and published in the Media Library.">
        <Select value={value} disabled={loading} onChange={(event) => onChange(event.target.value)}>
          <option value="">{loading ? 'Loading slots…' : 'No image'}</option>
          {slots.map((slot) => (
            <option key={slot.key} value={slot.key}>{slot.label}</option>
          ))}
          {value && !selected && <option value={value}>{value}</option>}
        </Select>
      </Field>
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}{' '}
          <Button type="button" size="sm" variant="ghost" onClick={() => void load()}>Retry</Button>
        </p>
      )}
      {selected && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <ImageIcon className="size-3.5" aria-hidden />
          {assigned
            ? `${assigned.originalName || assigned.altText || 'Assigned image'} · ${selected.assignment?.status === 'published' ? 'published' : 'draft'}`
            : 'No image assigned to this slot yet.'}
        </p>
      )}
    </div>
  )
}
