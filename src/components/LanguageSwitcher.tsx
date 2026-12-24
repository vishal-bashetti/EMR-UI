import { useTranslation } from 'react-i18next'
import { SUPPORTED_LANGUAGES } from '../i18n'
import { Icons } from './Icons'

/** compact: one button that names the other language. Otherwise a normal list. */
export default function LanguageSwitcher({ compact }: { compact?: boolean }) {
  const { i18n, t } = useTranslation()
  const current = (i18n.language || 'en').split('-')[0]
  const next = SUPPORTED_LANGUAGES[(SUPPORTED_LANGUAGES.findIndex(item => item.code === current) + 1) % SUPPORTED_LANGUAGES.length]

  if (compact) return (
    <button type="button" className="nav-item" title={next.label} aria-label={`${t('language.label')}: ${next.label}`} onClick={() => void i18n.changeLanguage(next.code)}>
      {Icons.language}<span className="nav-label" lang={next.code}>{next.label}</span>
    </button>
  )
  return (
    <div>
      <label htmlFor="workspace-language" className="field-label">{t('language.label')}</label>
      <select id="workspace-language" value={current} onChange={event => void i18n.changeLanguage(event.target.value)} className="input">
        {SUPPORTED_LANGUAGES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
    </div>
  )
}
