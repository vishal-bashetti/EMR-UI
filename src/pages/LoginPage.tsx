import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { login } from '../api/auth'
import { getMe } from '../api/users'
import { useClinic } from '../hooks/useSettings'
import useAuthStore from '../store/authStore'
import { remember } from '../utils/remember'
import { Field, Notice } from '../components/ui'
import { preloadWorkspacePage } from '../workspacePages'
import { Icons } from '../components/Icons'

export default function LoginPage() {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [isShown, setIsShown] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { setTokens, setUser } = useAuthStore()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: clinic, isPending: clinicPending } = useClinic()

  // Most people land on Today, so it is ready by the time they have typed their password.
  useEffect(() => { void preloadWorkspacePage('/today') }, [])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await login(username, password)
      setTokens(data.access_token, data.refresh_token)
      const me = await getMe()
      setUser(me)
      queryClient.clear()
      queryClient.setQueryData(['me'], remember('me', me))
      navigate('/')
    } catch (err) {
      const response = isAxiosError(err) ? err.response : undefined
      const detail = (response?.data as { detail?: unknown } | undefined)?.detail
      // A server that is down must not read as a wrong password.
      const isUnreachable = isAxiosError(err) && (!response || response.status >= 500)
      setError(response?.status !== 401 && typeof detail === 'string' && detail ? detail
        : isUnreachable ? t('login.unreachable', 'Could not reach the server. Check the connection and try again.')
        : t('login.error'))
    } finally {
      setLoading(false)
    }
  }

  const place = clinic?.address || clinic?.phone

  return (
    <main className="grid min-h-dvh place-items-center bg-page px-4 py-8">
      <div className="w-full max-w-[400px]">
        <div className="mb-5 flex items-center gap-3 px-1">
          {clinicPending ? <span aria-hidden="true" className="skeleton size-12" /> : <img src={clinic?.logo_path ? `/api/${clinic.logo_path.replace(/\\/g, '/')}` : '/logo.png'} alt="" className="size-12 rounded-lg bg-white object-contain"
            onError={event => { if (!event.currentTarget.src.endsWith('/logo.png')) event.currentTarget.src = '/logo.png' }} />}
          <div className="min-w-0">
            {/* Both lines keep their place. Another name first, or a line that comes later, would move the form. */}
            <p className="min-h-[1lh] text-lg font-bold">{clinicPending ? '' : clinic?.name || t('common.appName')}</p>
            {(place || clinicPending) && <p className="line-clamp-2 min-h-[1lh] text-sm text-mute">{place}</p>}
          </div>
        </div>

        <div className="sheet p-6 max-md:p-5">
          <h1>{t('login.welcomeBack')}</h1>
          <p className="mt-1 mb-5 text-mute">{t('login.subtitle')}</p>

          <form onSubmit={handleSubmit} className="grid gap-4">
            <Field label={t('login.username')}>
              <input id="login-username" type="text" className="input" value={username} onChange={event => setUsername(event.target.value)} required autoFocus
                autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={t('login.usernamePlaceholder')} />
            </Field>
            <div className="relative">
              <Field label={t('login.password')}>
                <input id="login-password" type={isShown ? 'text' : 'password'} className="input pr-24" value={password} onChange={event => setPassword(event.target.value)} required
                  autoComplete="current-password" autoCapitalize="none" spellCheck={false} placeholder={t('login.passwordPlaceholder')} />
              </Field>
              <button type="button" className="btn btn-quiet btn-sm absolute right-1 bottom-[3px] max-md:bottom-0.5" aria-controls="login-password"
                aria-label={isShown ? t('login.hidePassword', 'Hide password') : t('login.showPassword', 'Show password')} onClick={() => setIsShown(!isShown)}>{Icons.eye}{isShown ? t('login.hide', 'Hide') : t('login.show', 'Show')}</button>
            </div>

            {error && <Notice tone="alert" role="alert">{error}</Notice>}

            <button type="submit" disabled={loading} className="btn btn-primary min-h-11 w-full text-md">{loading ? t('login.signingIn') : t('login.signIn')}</button>
          </form>
        </div>
      </div>
    </main>
  )
}
