import {
  ClipboardCheck,
  FileText,
  FolderTree,
  Globe2,
  NotebookPen,
  SquareTerminal,
  type LucideIcon
} from 'lucide-react'
import type { WorkbarAppId } from '../../shared/workbar-contracts'
import { ChannelIcon } from './ChannelIcon'

// Platform tabs use the same marks as the application center.
const WecomIcon = (): React.JSX.Element => <ChannelIcon channel="wecom" />
const FeishuIcon = (): React.JSX.Element => <ChannelIcon channel="feishu" />

const icons: Record<WorkbarAppId, LucideIcon | (() => React.JSX.Element)> = {
  tasks: ClipboardCheck,
  document: FileText,
  workspace: FolderTree,
  browser: Globe2,
  notes: NotebookPen,
  terminal: SquareTerminal,
  wecom: WecomIcon,
  feishu: FeishuIcon
}

/** The mark of a workbar application, wherever its tab is shown. */
export function WorkbarAppIcon({ appId }: { appId: WorkbarAppId }): React.JSX.Element {
  const Icon = icons[appId]
  return <Icon />
}
