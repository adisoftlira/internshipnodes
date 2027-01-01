import { Empty, PageHeader } from './ui'

export function Placeholder({ title, description = 'This page has not been built yet.' }: { title: string; description?: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Empty title="Nothing here yet" description={description} />
    </>
  )
}
