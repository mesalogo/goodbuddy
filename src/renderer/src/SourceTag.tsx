import { useTranslation } from 'react-i18next'

/** `builtin`: ships with GoodBuddy, also when an update came from ShareServer. */
export type CapabilitySource = 'builtin' | 'shareServer' | 'custom'

/** Where a Store item comes from. */
export function SourceTag({ source }: { source: CapabilitySource }): React.JSX.Element {
  const { t } = useTranslation('app')
  return <span className="source-tag">{t(`applications.sources.${source}`)}</span>
}
