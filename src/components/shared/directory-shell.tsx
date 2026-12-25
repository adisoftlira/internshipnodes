import { Link } from '@/components/shared/nav'
import { Search } from 'lucide-react'
import { Eyebrow } from '@/components/shared/marks'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function DirectoryShell({
  eyebrow,
  title,
  intro,
  basePath,
  q,
  placeholder,
  chips,
  activeChip,
  chipParam,
  count,
  noun,
  children,
}: {
  eyebrow: string
  title: string
  intro: string
  basePath: string
  q: string
  placeholder: string
  chips: string[]
  activeChip: string
  chipParam: string
  count: number
  noun: [string, string]
  children: React.ReactNode
}) {
  const chipHref = (value: string) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (value) params.set(chipParam, value)
    const s = params.toString()
    return s ? `${basePath}?${s}` : basePath
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 md:px-6 md:py-14">
      <header className="flex flex-col gap-3">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="text-4xl font-semibold md:text-5xl">{title}</h1>
        <p className="max-w-2xl leading-relaxed text-muted-foreground text-pretty">{intro}</p>
      </header>

      <div className="flex flex-col gap-4">
        <form action={basePath} className="flex gap-2">
          {activeChip && <input type="hidden" name={chipParam} value={activeChip} />}
          <label className="relative flex-1 md:max-w-md">
            <span className="sr-only">Search</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input name="q" defaultValue={q} placeholder={placeholder} className="h-10 pl-9" />
          </label>
          <Button type="submit" variant="outline" className="h-10">
            Search
          </Button>
        </form>
        <nav aria-label="Filter" className="-mx-4 overflow-x-auto px-4">
          <ul className="flex w-max gap-2">
            {['', ...chips].map((c) => (
              <li key={c || 'all'}>
                <Link
                  href={chipHref(c)}
                  aria-current={activeChip === c ? 'true' : undefined}
                  className={cn(
                    'block rounded-full border px-3 py-1.5 text-sm transition-colors hover:border-foreground/30',
                    activeChip === c ? 'border-primary bg-primary text-primary-foreground hover:border-primary' : 'bg-card',
                  )}
                >
                  {c || 'All'}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="border-b pb-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{count}</span> {count === 1 ? noun[0] : noun[1]}
        </p>
      </div>
      {children}
    </div>
  )
}
