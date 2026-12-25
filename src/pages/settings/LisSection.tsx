import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import { useCheckLISHealth, useConnectLIS, useDisconnectLIS, useLISStatus } from '../../hooks/useLISIntegration'
import { Icons } from '../../components/Icons'
import { Field, Loading, LoadError, Notice, Sheet } from '../../components/ui'
import { fmtDateTime } from '../../utils/format'
import { ConfirmModal } from './parts'
import { errorText, useUnsaved } from './helpers'
import type { LISStatus } from '../../api/lisIntegration'

const keyProblem = (key: string) => {
  if (!key) return ''
  if (key.startsWith('ey') || (key.match(/\./g) || []).length >= 2) return 'This is a sign-in token (JWT), not an integration key. Paste the integration key, which starts with "lis_".'
  if (!key.startsWith('lis_')) return 'An integration key starts with "lis_".'
  return ''
}

/** The server sends this time in UTC without saying so. */
const checkedAt = (value: string) => fmtDateTime(/(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`)

function Connection({ status, onTest, testing, testFailed }: { status: LISStatus; onTest: () => void; testing: boolean; testFailed: boolean }) {
  const connected = status.status === 'CONNECTED' || status.connected
  const state: ReactNode = connected ? <span className="status status-ok">{Icons.check}Connected</span>
    : status.status === 'TEMPORARILY_UNAVAILABLE' ? <span className="status status-warn">{Icons.alert}Not answering</span>
    : status.status === 'KEY_REJECTED' ? <span className="status status-warn">{Icons.alert}Key rejected</span>
    : status.status === 'INCOMPATIBLE' ? <span className="status status-warn">{Icons.alert}Version does not fit</span>
    : status.configured ? 'Not checked yet' : 'Not connected'
  const advice = connected ? null
    : status.status === 'TEMPORARILY_UNAVAILABLE' ? 'The lab system could not be reached. It may be switched off, or the network is down. Patient links and orders are kept.'
    : status.status === 'KEY_REJECTED' ? 'The key was withdrawn or has expired. Make a new one in the lab system under Settings, EMR Integration, and enter it below. Patient links are kept.'
    : status.status === 'INCOMPATIBLE' ? 'This version of the lab system cannot take orders or share its test list with this app. Ask your lab software supplier for an update.'
    : null
  const facts = [['Address', status.host], ['Account', status.account], ['Last checked', status.last_checked && checkedAt(status.last_checked)]].filter(([, value]) => value)
  return (
    <div className="sheet-pad">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5">
          <dt className="text-mute">Status</dt><dd role="status">{state}</dd>
          {facts.map(([label, value]) => <div key={label} className="contents"><dt className="text-mute">{label}</dt><dd className="break-all">{value}</dd></div>)}
        </dl>
        {status.configured && <button type="button" className="btn btn-sm" disabled={testing} onClick={onTest}>{Icons.refresh}{testing ? 'Testing…' : 'Test connection'}</button>}
      </div>
      {advice && <Notice tone="warn" className="mt-4">{advice}</Notice>}
      {testFailed && <p role="alert" className="field-error">Could not run the test. The status above may be old.</p>}
      {status.connected && <p className="mt-3"><Link to="/labs" className="link">Open lab results</Link></p>}
    </div>
  )
}

/** The server lets only people who manage users connect or disconnect the lab system. */
export default function LisSection({ canConnect, onUnsaved }: { canConnect: boolean; onUnsaved?: (unsaved: boolean) => void }) {
  const { t } = useTranslation()
  const status = useLISStatus()
  const connect = useConnectLIS()
  const disconnect = useDisconnectLIS()
  const checkHealth = useCheckLISHealth()
  const [typedHost, setTypedHost] = useState<string | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [disconnecting, setDisconnecting] = useState(false)
  const savedHost = status.data?.host ?? ''
  const host = typedHost ?? savedHost
  const problem = keyProblem(apiKey)
  const configured = !!status.data?.configured
  useUnsaved(!!apiKey || host !== savedHost, onUnsaved)

  const handleConnect = async (event: FormEvent) => {
    event.preventDefault()
    if (problem) return
    try {
      const result = await connect.mutateAsync({ host, api_key: apiKey })
      setTypedHost(result.host)
      setApiKey('')
      toast.success('Lab system connected')
    } catch { /* shown under the form */ }
  }

  return (
    <Sheet title={t('settings.tabLis')} sub="Connects your lab's own system (LIS). Its tests and prices replace the Lab Catalog here, orders go to it and results come back.">
      {status.isPending ? <Loading rows={7} label="Loading the connection…" />
        : !status.data ? <LoadError what="the lab system connection" onRetry={() => void status.refetch()} />
        : <>
          <Connection status={status.data} onTest={() => checkHealth.mutate()} testing={checkHealth.isPending} testFailed={checkHealth.isError} />
          {!canConnect ? <p className="border-t border-line px-5 py-4 text-mute">Only someone who can manage users can connect or disconnect the lab system.</p> : (
            <form onSubmit={event => void handleConnect(event)} className="border-t border-line px-5 py-5 max-md:px-4">
              <h3>{configured ? 'Change the address or key' : 'Connect'}</h3>
              <p className="mb-4 text-mute">Make the key in the lab system under Settings, EMR Integration. It is stored encrypted here.</p>
              <div className="grid max-w-xl gap-4">
                <Field label="Lab system address" required hint="The address you open the lab system with. The rest is found automatically."><input type="url" className="input" value={host} onChange={event => setTypedHost(event.target.value)} placeholder="https://lis.yourclinic.com" /></Field>
                <Field label="Integration key" required hint="Starts with lis_. To take access away, withdraw the key in the lab system." error={problem}><input type="password" className="input" autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value.trim())} /></Field>
                {connect.isError && <Notice tone="alert" role="alert">{errorText(connect.error, 'Could not connect the lab system. Check the address, the key and the network.')}</Notice>}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn btn-primary" disabled={connect.isPending || !!problem}>{Icons.check}{connect.isPending ? 'Checking the connection…' : configured ? 'Save key and reconnect' : 'Connect lab system'}</button>
                  {configured && <button type="button" className="btn btn-danger" onClick={() => setDisconnecting(true)}>{Icons.ban}Disconnect</button>}
                </div>
              </div>
            </form>
          )}
        </>}
      {disconnecting && (
        <ConfirmModal icon={Icons.ban} title="Disconnect the lab system?" save="Disconnect" done="Lab system disconnected" onClose={() => setDisconnecting(false)}
          onSave={async () => { await disconnect.mutateAsync(); setTypedHost(null) }} failed="Could not disconnect the lab system.">
          <p>Orders and results stop, and this app goes back to its own list of lab tests. Links between patients and the lab system and past orders are kept, so you can connect again with a valid key.</p>
        </ConfirmModal>
      )}
    </Sheet>
  )
}
