import { Check, Loader2, Plus, Trash2, Wifi } from 'lucide-react'
import { FormEvent, useEffect, useState } from 'react'
import {
  Content,
  ContentItem,
  ContentItemForm,
  ContentItemTitle,
  ContentSeparator,
  Header,
  HeaderDescription,
  HeaderTitle,
  Root,
} from '@/app/components/settings/section'
import { Switch } from '@/app/components/ui/switch'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/utils'
import { signInMessage } from '@/service/sign-in'
import { useAppStore } from '@/store/app.store'
import { useServerPrefill } from '@/store/server-prefill.store'
import {
  measureServer,
  rememberCurrentServer,
  SavedServer,
  switchToServer,
  useServersStore,
  verifyServer,
} from '@/store/servers.store'
import { useSignIns } from '@/store/sign-ins'
import { LocalLibrarySettings } from './local-library'
import { RescanLibrarySettings } from './rescan'

const pill =
  'glass-chip inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-white/80 transition-colors hover:bg-white/[0.14] hover:text-white disabled:opacity-40'

function LatencyBadge({ ms }: { ms: number | null | undefined }) {
  const { t } = useTranslation()
  if (ms === undefined) return null
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] tabular-nums',
        ms === null
          ? 'bg-rose-500/15 text-rose-300'
          : 'bg-white/[0.08] text-white/75',
      )}
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          ms === null
            ? 'bg-rose-400'
            : ms < 80
              ? 'bg-emerald-400'
              : ms < 250
                ? 'bg-amber-400'
                : 'bg-orange-400',
        )}
      />
      {ms === null ? t('rimelight.servers.offline') : `${ms} ms`}
    </span>
  )
}

/** Where the sign-ins are, as the saved servers are shown above it. */
function SignInsKept() {
  const { t } = useTranslation()
  const { kept, locked } = useSignIns()
  if (!kept) return null
  return (
    <p
      className="px-1 text-[12px] leading-snug text-white/60"
      data-testid="sign-ins-kept"
    >
      {t(
        `rimelight.servers.signIns.${kept === 'open' && locked ? 'locked' : kept}`,
      )}
    </p>
  )
}

function ServerRow({
  server,
  active,
}: {
  server: SavedServer
  active: boolean
}) {
  const { t } = useTranslation()
  const remove = useServersStore((s) => s.remove)
  const [ms, setMs] = useState<number | null | undefined>(undefined)
  const [testing, setTesting] = useState(false)

  const test = async () => {
    setTesting(true)
    setMs(await measureServer(server))
    setTesting(false)
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: test once on open
  useEffect(() => {
    test()
  }, [])

  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors',
        active
          ? 'bg-white/[0.08] ring-1 ring-white/10'
          : 'hover:bg-white/[0.04]',
      )}
    >
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full',
          active ? 'bg-white text-ink' : 'bg-white/[0.08] text-white/60',
        )}
      >
        {active ? <Check className="size-4" /> : <Wifi className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-medium">{server.name}</p>
        <p className="truncate text-[12px] text-white/60">
          {server.username} · {server.url}
        </p>
      </div>
      <LatencyBadge ms={ms} />
      <button type="button" onClick={test} disabled={testing} className={pill}>
        {testing ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          t('rimelight.servers.test')
        )}
      </button>
      {active ? (
        <span className="inline-flex h-8 items-center rounded-full bg-white px-3 text-[12px] font-semibold text-ink">
          {t('rimelight.servers.active')}
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={() => switchToServer(server)}
            className={pill}
          >
            {t('rimelight.servers.use')}
          </button>
          <button
            type="button"
            onClick={() => remove(server.id)}
            className="flex size-8 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
            aria-label={t('rimelight.servers.remove')}
          >
            <Trash2 className="size-4" />
          </button>
        </>
      )}
    </li>
  )
}

function AddServer({
  onDone,
  initial,
}: {
  onDone: () => void
  initial?: { url: string; username: string } | null
}) {
  const { t } = useTranslation()
  const upsert = useServersStore((s) => s.upsert)
  const [form, setForm] = useState({
    name: '',
    url: initial?.url ?? '',
    username: initial?.username ?? '',
    password: '',
  })
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setChecking(true)
    setProblem(null)
    const result = await verifyServer(
      form.url,
      form.username,
      form.password,
      form.name,
    )
    setChecking(false)
    if ('problem' in result) {
      setProblem(signInMessage(result.problem))
      return
    }
    upsert(result.server)
    onDone()
  }

  const input =
    'h-9 rounded-full border border-white/10 bg-white/[0.05] px-4 text-[13px] outline-none placeholder:text-white/35 focus:border-white/30'

  return (
    <form
      onSubmit={submit}
      className="grid gap-2 rounded-2xl bg-white/[0.04] p-3 sm:grid-cols-2"
    >
      <input
        className={input}
        placeholder={t('rimelight.servers.name')}
        aria-label={t('rimelight.servers.name')}
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <input
        className={input}
        placeholder="http://100.x.y.z:4533"
        aria-label={t('rimelight.names.address')}
        required
        value={form.url}
        onChange={(e) => setForm({ ...form, url: e.target.value })}
      />
      <input
        className={input}
        placeholder={t('login.form.username')}
        aria-label={t('login.form.username')}
        required
        autoComplete="username"
        value={form.username}
        onChange={(e) => setForm({ ...form, username: e.target.value })}
      />
      <input
        className={input}
        placeholder={t('login.form.password')}
        aria-label={t('login.form.password')}
        required
        type="password"
        autoComplete="current-password"
        value={form.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })}
      />
      <div className="flex items-center gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={checking}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-4 text-[12px] font-semibold text-ink hover:bg-white disabled:opacity-60"
        >
          {checking && <Loader2 className="size-3.5 animate-spin" />}
          {t('rimelight.servers.save')}
        </button>
        <button type="button" onClick={onDone} className={pill}>
          {t('rimelight.servers.cancel')}
        </button>
        {problem && (
          <span role="alert" className="text-[12px] text-rose-300">
            {problem}
          </span>
        )}
      </div>
    </form>
  )
}

export function ServersSettings() {
  const { t } = useTranslation()
  const { servers, autoSelectFastest, setAutoSelectFastest } = useServersStore()
  const { url, username } = useAppStore((s) => s.data)
  // A restored backup's server (no server saved): its add form, pre-filled.
  const prefill = useServerPrefill((s) => s.prefill)
  const clearPrefill = useServerPrefill((s) => s.set)
  const [adding, setAdding] = useState(prefill !== null)

  useEffect(() => {
    rememberCurrentServer()
  }, [])

  return (
    <div className="space-y-4">
      <Root>
        <Header>
          <HeaderTitle>{t('rimelight.servers.group')}</HeaderTitle>
          <HeaderDescription>
            {t('rimelight.servers.description')}
          </HeaderDescription>
        </Header>
        <Content>
          <ul className="space-y-1.5">
            {servers.map((s) => (
              <ServerRow
                key={s.id}
                server={s}
                active={s.url === url && s.username === username}
              />
            ))}
          </ul>
          <SignInsKept />
          {adding ? (
            <AddServer
              initial={prefill}
              onDone={() => {
                clearPrefill(null)
                setAdding(false)
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={pill}
            >
              <Plus className="size-3.5" />
              {t('rimelight.servers.add')}
            </button>
          )}
          <ContentItem>
            <ContentItemTitle info={t('rimelight.servers.fastest.info')}>
              {t('rimelight.servers.fastest.label')}
            </ContentItemTitle>
            <ContentItemForm>
              <Switch
                checked={autoSelectFastest}
                onCheckedChange={setAutoSelectFastest}
              />
            </ContentItemForm>
          </ContentItem>
        </Content>
        <ContentSeparator />
      </Root>
      <RescanLibrarySettings />
      <LocalLibrarySettings />
    </div>
  )
}
