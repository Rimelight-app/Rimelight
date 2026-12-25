import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { HardDrive, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'
import { z } from 'zod'
import { GlassPiece } from '@/app/components/liquid/glass-piece'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { Button } from '@/app/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/app/components/ui/card'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/app/components/ui/form'
import { Input } from '@/app/components/ui/input'
import { Password } from '@/app/components/ui/password'
import { LOCAL_SCAN_EVENT } from '@/app/observers/local-library-observer'
import { useTranslation } from '@/i18n'
import { ROUTES } from '@/routes/routesList'
import {
  activateServer,
  connectLocalLibrary,
  hasLocalLibrary,
} from '@/service/local-library'
import { signInMessage } from '@/service/sign-in'
import { useAppActions, useAppData } from '@/store/app.store'
import { useSignIns } from '@/store/sign-ins'
import { removeSlashFromUrl } from '@/utils/removeSlashFromUrl'

const loginSchema = z.object({
  url: z
    .url({ error: 'login.form.validations.url' })
    .refine((value) => /^https?:\/\//.test(value), {
      message: 'login.form.validations.protocol',
    }),
  username: z.string({ error: 'login.form.validations.username' }),
  password: z.string({ error: 'login.form.validations.password' }),
})

type FormData = z.infer<typeof loginSchema>

const defaultUrl = 'http://'

export function LoginForm() {
  // Liquid Glass (0.7.0): the login card is a big glass panel.
  const liquid = useIsLiquid()
  const [loading, setLoading] = useState(false)
  const [localLoading, setLocalLoading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { saveConfig } = useAppActions()
  // After "Log in again" the address and username are still known.
  const { url: savedUrl, username: savedUsername } = useAppData()
  const locked = useSignIns((s) => s.locked) && Boolean(savedUrl)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const form = useForm<FormData>({
    resolver: zodResolver(loginSchema),
    values: {
      url: savedUrl || defaultUrl,
      username: savedUrl ? savedUsername : '',
      password: '',
    },
  })

  /** Plays folders on this computer through the built-in local library. */
  async function useMusicOnThisComputer() {
    setLocalLoading(true)
    try {
      let state = await window.api.localLibrary.state()
      if (!state.folders.length)
        state = await window.api.localLibrary.addFolder()
      if (!state.folders.length) return
      const server = await connectLocalLibrary()
      if (!server) {
        toast.error(t('rimelight.local.failed'))
        return
      }
      activateServer(server)
      window.dispatchEvent(new Event(LOCAL_SCAN_EVENT))
      await queryClient.invalidateQueries()
      navigate(ROUTES.LIBRARY.HOME, { replace: true })
    } finally {
      setLocalLoading(false)
    }
  }

  async function onSubmit(data: FormData) {
    setLoading(true)
    setProblem(null)

    const result = await saveConfig({
      ...data,
      url: removeSlashFromUrl(data.url),
    })

    if (result.ok) {
      await queryClient.invalidateQueries()
      toast.success(t('toast.server.success'))
      navigate(ROUTES.LIBRARY.HOME, { replace: true })
    } else {
      setLoading(false)
      setProblem(signInMessage(result))
    }
  }

  return (
    <>
      <Card
        className={
          liquid
            ? 'lg-login-card relative w-[450px] rounded-[28px] border-0 bg-transparent shadow-none'
            : 'w-[450px] bg-background-foreground'
        }
      >
        {liquid && (
          <GlassPiece
            thickness="thick"
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-[28px]"
          />
        )}
        <Form {...form}>
          <form onSubmit={form.handleSubmit((data) => onSubmit(data))}>
            <CardHeader className="flex">
              <CardTitle className="flex flex-row justify-between items-center">
                {t('login.form.server')}
              </CardTitle>
              <CardDescription>{t('login.form.description')}</CardDescription>
            </CardHeader>

            <CardContent className="space-y-2">
              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="required">
                      {t('login.form.url')}
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        id="url"
                        type="text"
                        placeholder={t('login.form.urlDescription')}
                        autoCorrect="false"
                        autoCapitalize="false"
                        spellCheck="false"
                      />
                    </FormControl>
                    <FormDescription>
                      {t('login.form.urlDescription')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="required">
                      {t('login.form.username')}
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        value={field.value ?? ''}
                        id="username"
                        type="text"
                        placeholder={t('login.form.usernamePlaceholder')}
                        autoCorrect="false"
                        autoCapitalize="false"
                        spellCheck="false"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="required">
                      {t('login.form.password')}
                    </FormLabel>
                    <FormControl>
                      <Password {...field} value={field.value ?? ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>

            <CardFooter className="flex flex-col gap-3">
              {problem && (
                <p
                  role="alert"
                  data-testid="login-problem"
                  className="w-full text-[13px] leading-snug text-rose-300"
                >
                  {problem}
                </p>
              )}
              {locked && !problem && (
                <p
                  data-testid="login-locked"
                  className="w-full text-[13px] leading-snug text-white/70"
                >
                  {t('login.locked')}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t('login.form.connecting')}
                  </>
                ) : (
                  <>{t('login.form.connect')}</>
                )}
              </Button>
            </CardFooter>
          </form>
        </Form>
      </Card>
      {hasLocalLibrary() && (
        <div className="mt-4 flex w-[450px] flex-col items-center gap-2 text-center">
          <p className="text-[13px] text-white/55">
            {t('rimelight.local.loginHint')}
          </p>
          <Button
            type="button"
            variant="ghost"
            className="glass-chip h-9 rounded-full px-4 text-[13px] text-white/85 hover:bg-white/[0.14] hover:text-white"
            disabled={localLoading}
            onClick={useMusicOnThisComputer}
            data-testid="login-local"
          >
            {localLoading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <HardDrive className="mr-2 h-4 w-4" strokeWidth={1.75} />
            )}
            {t('rimelight.local.login')}
          </Button>
        </div>
      )}
    </>
  )
}
