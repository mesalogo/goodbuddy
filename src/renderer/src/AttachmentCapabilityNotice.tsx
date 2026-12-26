import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentRuntimeSelection } from '../../shared/runtime-selection-contracts'

export function AttachmentCapabilityNotice({ conversationId, selection, revision }: {
  conversationId: string; selection?: AgentRuntimeSelection; revision: string
}): React.JSX.Element {
  const { t } = useTranslation('settings')
  const [state, setState] = useState<'checking' | 'supported' | 'unsupported' | 'unconfirmed'>('checking')
  const key = JSON.stringify(selection)
  useEffect(() => {
    let active = true
    void window.goodbuddy.context.imageCapability(conversationId, JSON.parse(key ?? 'null') ?? undefined).then((result) => {
      if (active) setState(result.supported ? 'supported' : 'unsupported')
    }, () => { if (active) setState('unconfirmed') })
    return () => { active = false }
  }, [conversationId, key, revision])
  return state === 'supported' ? <></> : <p className="settings-warning" role="status">{t(`documentParsing.capabilityNotice.${state}`)}</p>
}
