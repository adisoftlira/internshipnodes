import { useState } from 'react'
import { Eye, Lock } from 'lucide-react'
import type { ThreadMessage } from '../api/types'
import { Button, Segmented, Textarea } from './ui'
import { ago, cn } from '../lib/utils'

/** Conversation with a strict visual split between user-visible replies and internal notes. */
export function Thread({ thread, canPost, pending, onPost }: { thread: ThreadMessage[]; canPost: boolean; pending: boolean; onPost: (kind: ThreadMessage['kind'], body: string) => Promise<unknown> }) {
  const [kind, setKind] = useState<ThreadMessage['kind']>('internal')
  const [body, setBody] = useState('')
  return (
    <div className="flex flex-1 flex-col">
      <ol className="flex flex-1 flex-col gap-3 p-5">
        {thread.map((m) => (
          <li key={m.id} className={cn('flex flex-col gap-1 rounded-md border px-3 py-2.5', m.kind === 'internal' ? 'border-dashed border-accent/40 bg-accent-soft/40' : 'border-border bg-raised/50')}>
            <p className="flex items-center gap-2 text-xs">
              <span className="font-medium text-foreground">{m.author}</span>
              {m.kind === 'internal' ? (
                <span className="flex items-center gap-1 text-accent">
                  <Lock className="size-3" /> Internal note
                </span>
              ) : (
                <span className="flex items-center gap-1 text-muted">
                  <Eye className="size-3" /> Visible to user
                </span>
              )}
              <span className="ml-auto font-mono text-[11px] text-subtle">{ago(m.at)}</span>
            </p>
            <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-pretty">{m.body}</p>
          </li>
        ))}
      </ol>
      {canPost && (
        <form
          className="sticky bottom-0 flex flex-col gap-2 border-t border-border bg-surface p-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const r = await onPost(kind, body)
            if (r !== undefined || true) setBody('')
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <Segmented
              label="Message type"
              value={kind}
              onChange={setKind}
              options={[
                { id: 'internal', label: 'Internal note' },
                { id: 'public', label: 'Reply to user' },
              ]}
            />
            <span className={cn('text-xs', kind === 'public' ? 'text-primary' : 'text-accent')}>{kind === 'public' ? 'The user will receive this message' : 'Only administrators can see this'}</span>
          </div>
          <Textarea
            value={body}
            maxLength={5000}
            onChange={(e) => setBody(e.target.value)}
            aria-label={kind === 'public' ? 'Reply to user' : 'Internal note'}
            placeholder={kind === 'public' ? 'Write a reply…' : 'Add an internal note…'}
            className={cn(kind === 'internal' && 'border-dashed border-accent/40')}
          />
          <div className="flex justify-end">
            <Button type="submit" variant={kind === 'public' ? 'primary' : 'secondary'} disabled={body.trim().length < 2} loading={pending}>
              {kind === 'public' ? 'Send reply' : 'Add note'}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
