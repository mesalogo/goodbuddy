import type { ToolLocation } from './tool-location'

export type BuiltinModelToolSummary = {
  name: string
  displayName: string
  description: string
  access: 'read' | 'write'
  group: 'filesystem' | 'browser' | 'web' | 'programming' | 'image'
}

export const builtinModelTools = [
  {
    name: 'generate_image',
    displayName: 'Generate or edit image',
    description: 'Generate or edit an image with an enabled image model and save it in this conversation.',
    access: 'write',
    group: 'image'
  },
  {
    name: 'save_image',
    displayName: 'Save image to file',
    description: 'Save a generated or uploaded image from this conversation to a local PNG, JPEG or WebP file.',
    access: 'write',
    group: 'image'
  },
  {
    name: 'workspace_rg',
    displayName: '搜索工作区',
    description:
      '使用内置 ripgrep 原生参数搜索或列出文件，使用当前账号权限，长输出可分页续读。',
    access: 'read',
    group: 'filesystem'
  },
  {
    name: 'workspace_read_text',
    displayName: '读取工作区文本',
    description: '分页读取可访问的文件；二进制文件使用 base64。',
    access: 'read',
    group: 'filesystem'
  },
  {
    name: 'workspace_apply_patch',
    displayName: '应用补丁',
    description:
      '使用 apply_patch 格式新增、修改或删除可访问的文本文件。',
    access: 'write',
    group: 'filesystem'
  },
  {
    name: 'browser_navigate',
    displayName: '浏览器导航',
    description: '在隔离浏览器中打开当前设备可连接的 HTTP 或 HTTPS 页面。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_snapshot',
    displayName: '读取浏览器快照',
    description: '读取当前页面的结构化可访问性快照及元素引用，包含框架内页面。',
    access: 'read',
    group: 'browser'
  },
  {
    name: 'browser_click',
    displayName: '点击浏览器元素',
    description: '点击最近一次浏览器快照中的可见元素。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_type',
    displayName: '输入浏览器文本',
    description: '将页面输入框内容替换为指定文本，包括密码框；空文本可清空字段。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_select',
    displayName: '选择浏览器选项',
    description: '在最近一次快照标识的原生选择控件中选择值。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_back',
    displayName: '浏览器返回',
    description: '在隔离浏览器的历史记录中返回上一页。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_screenshot',
    displayName: '截取浏览器页面',
    description: '截取当前可见页面区域、约 200KB 的有界 JPEG 图片。',
    access: 'read',
    group: 'browser'
  },
  {
    name: 'browser_action',
    displayName: '浏览器交互',
    description: '使用 Playwright 执行悬停、按键、滚动、拖拽、勾选、等待、上传、弹框、坐标点击、填表；读取控制台、网络请求或下载结果。ref 来自最近快照。上传路径与下载路径均位于运行 GoodBuddy 桌面的设备，远端工作区文件须先传到该设备。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'browser_tabs',
    displayName: '管理浏览器标签',
    description: '列出、创建、选择或关闭当前会话的浏览器标签。选择后请重新获取快照。',
    access: 'write',
    group: 'browser'
  },
  {
    name: 'web_search',
    displayName: '联网搜索',
    description:
      '通过 Exa 托管 MCP 搜索公开网页，查询词会发送给第三方服务。',
    access: 'read',
    group: 'web'
  },
  {
    name: 'web_fetch',
    displayName: '读取网页',
    description:
      '通过 Exa 托管 MCP 读取公开 HTTP 或 HTTPS 网页的有界正文。',
    access: 'read',
    group: 'web'
  },
  {
    name: 'process_execute',
    displayName: '进程执行',
    description:
      '使用当前用户权限运行 PowerShell、Bash 或 Sh 命令，可指定工作目录；长输出保留完整内容并支持分页续读。',
    access: 'write',
    group: 'programming'
  },
  {
    name: 'output_read',
    displayName: '续读工具输出',
    description: '按 cursor 分页读取当前会话已保留的搜索、进程或 Subagent 输出；会话释放后失效。',
    access: 'read',
    group: 'programming'
  },
  {
    name: 'subagent_delegate',
    displayName: '编程 Subagent',
    description:
      '将聚焦任务委派给同一模型连接，继承当前工作区和可用能力；长输出可分页续读。',
    access: 'read',
    group: 'programming'
  }
] as const satisfies readonly BuiltinModelToolSummary[]

export const builtinModelToolGroups = [
  {
    id: 'filesystem',
    name: '工作区文件',
    description:
      '搜索和分页读取文件，通过补丁新增、修改或删除文本文件；需要批量处理、脚本、测试、构建或其他文件操作时使用进程执行。',
    tools: builtinModelTools.filter((tool) => tool.group === 'filesystem'),
    location: 'project'
  },
  {
    id: 'web',
    name: '联网搜索',
    description:
      '启用后，直连模型可搜索并读取公开网页。',
    tools: builtinModelTools.filter((tool) => tool.group === 'web'),
    location: 'anywhere'
  },
  {
    id: 'programming',
    name: '开发工具',
    description:
      '直连模型可运行项目命令，或将聚焦的开发任务委派给使用相同工作区和可用能力的 Subagent。',
    tools: builtinModelTools.filter((tool) => tool.group === 'programming'),
    location: 'project'
  }
] as const satisfies readonly {
  id: string
  name: string
  description: string
  tools: readonly BuiltinModelToolSummary[]
  location: ToolLocation
}[]
