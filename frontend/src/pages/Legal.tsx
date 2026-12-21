import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Cable } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { getLegalDoc, legalTitles, type LegalDocName } from '../api/legal'
import { LegalText, TEXT_LINK } from '../components/legal/LegalText'
import { Button } from '../components/ui/Button'
import { buttonClasses } from '../components/ui/buttonVariants'
import { Tab, TabList } from '../components/ui/Tabs'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useIsMobile } from '../hooks/useIsMobile'
import { CONTACT_EMAIL } from '../components/LoginRefusal'
import { formatLegalDate, parseLegal } from '../lib/legalMarkdown'
import { cn } from '../lib/utils'

const OTHER: Record<LegalDocName, LegalDocName> = { terms: 'privacy', privacy: 'terms' }

/**
 * `/terms` and `/privacy`: the reading page (patterns.md, the reading page). One
 * layout for a signed-in and a signed-out reader, outside the app shell at every
 * width, because Google's reviewer opens the privacy URL signed out and two layouts
 * for one text would be two answers. Only the control at the bar's right changes.
 */
export function LegalPage({ doc }: { doc: LegalDocName }) {
  const isMobile = useIsMobile()
  const { user } = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const query = useQuery({ queryKey: ['legal', doc], queryFn: ({ signal }) => getLegalDoc(doc, signal) })
  const blocks = useMemo(() => (query.data ? parseLegal(query.data.body, doc) : []), [query.data, doc])
  const sections = blocks.flatMap((b) => (b.kind === 'h2' ? [{ id: b.id, text: b.plain }] : []))
  const current = useCurrentSection(sections.map((s) => s.id))

  useEffect(() => {
    document.title = `${legalTitles[doc]} · PatchPlanner`
    window.scrollTo(0, 0)
  }, [doc])

  // Back to the page the reader came from, or the dashboard when they arrived by a
  // link. A reader at the accept step goes back to it: RootGate shows it at "/".
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/'))
  const back = user ? (
    <Button variant="ghost" size="sm" onClick={goBack} className="gap-1.5">
      <ArrowLeft className="h-3.5 w-3.5" />
      Back to PatchPlanner
    </Button>
  ) : (
    <Link to="/login" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
      Sign in
    </Link>
  )

  const tabs = (
    <TabList>
      {(['terms', 'privacy'] as const).map((name) => (
        <Tab key={name} active={name === doc} onClick={() => navigate(`/${name}`, { replace: true })}>
          {legalTitles[name]}
        </Tab>
      ))}
    </TabList>
  )

  const data = query.data
  const article = (
    <article className="min-w-0 text-sm leading-6 text-zinc-300">
      {/* The bar holds the tabs from 900 px; below it they head the text. */}
      <div className="mb-6 min-[900px]:hidden">{tabs}</div>
      {query.isError && <p className="text-zinc-400">The text could not be loaded. Reload the page to try again.</p>}
      {data && (
        <>
          <h1 className="text-2xl font-semibold text-zinc-100">{data.title}</h1>
          <p className="mb-7 mt-1 leading-5 text-zinc-400">
            Version {data.version}, effective {formatLegalDate(data.effective)}
          </p>
          <LegalText blocks={blocks} stacked={isMobile} />
          <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 border-t border-zinc-800 pt-4 leading-5 text-zinc-400">
            <span>
              Next:{' '}
              <Link to={`/${OTHER[doc]}`} className={TEXT_LINK}>
                {legalTitles[OTHER[doc]]}
              </Link>
            </span>
            <span>Questions: {CONTACT_EMAIL}</span>
          </div>
        </>
      )}
    </article>
  )

  if (isMobile) {
    return (
      <div className="min-h-[100svh] bg-zinc-950 text-zinc-100">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-zinc-800 bg-zinc-950/95 px-2 backdrop-blur">
          <button
            type="button"
            aria-label={user ? 'Back to PatchPlanner' : 'Back to sign in'}
            onClick={user ? goBack : () => navigate('/login')}
            className="flex h-11 w-11 items-center justify-center rounded-md text-zinc-300"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="truncate text-sm font-semibold">{legalTitles[doc]}</span>
        </header>
        <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+3rem)] pt-5">{article}</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-6 border-b border-zinc-800 bg-zinc-950/95 px-8 backdrop-blur">
        <Link to={user ? '/' : '/login'} className="flex items-center gap-2.5 whitespace-nowrap text-sm font-semibold">
          <span className="rounded-md bg-amber-500/15 p-1.5 text-amber-400">
            <Cable className="h-4 w-4" />
          </span>
          PatchPlanner
        </Link>
        <div className="hidden min-[900px]:block">{tabs}</div>
        <span className="flex-1" />
        {back}
      </header>
      <div className="grid justify-center gap-12 px-8 pb-[72px] pt-10 min-[900px]:grid-cols-[188px_minmax(0,65ch)] max-[899px]:grid-cols-[minmax(0,65ch)]">
        <nav aria-label="Contents" className="sticky top-20 hidden flex-col self-start min-[900px]:flex">
          <span className="mb-2 ml-3 text-xs text-zinc-300">Contents</span>
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              onClick={(event) => {
                event.preventDefault()
                document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' })
              }}
              className={cn(
                'border-l-2 px-2.5 py-1 text-xs transition-colors',
                // The current section takes the sidebar's left edge in zinc-100, not
                // amber: in a text, amber would read as emphasis (P4).
                s.id === current ? 'border-zinc-100 text-zinc-100' : 'border-zinc-800 text-zinc-400 hover:text-zinc-100',
              )}
            >
              {s.text}
            </a>
          ))}
        </nav>
        {article}
      </div>
    </div>
  )
}

/** The last section whose heading has passed under the bar. */
function useCurrentSection(ids: string[]): string | undefined {
  const [current, setCurrent] = useState<string | undefined>(undefined)
  const key = ids.join(',')
  useEffect(() => {
    if (!key) return
    const list = key.split(',')
    const onScroll = () => {
      let at = list[0]
      for (const id of list) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top < 120) at = id
      }
      setCurrent(at)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [key])
  return current
}
