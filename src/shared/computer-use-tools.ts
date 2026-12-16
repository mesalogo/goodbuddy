/**
 * Tools exposed by the bundled Cua Driver (see resources/cua-driver-artifacts.lock.json)
 * through the built-in Computer Use MCP. The driver serves the authoritative
 * schemas at runtime; this list only describes them in settings. It matches
 * `cua-driver mcp` 0.73.7 on Windows under GoodBuddy's policy, which withholds
 * `install_extension` and the tools upstream deprecated for removal. Platform-specific
 * tools may differ slightly on macOS and Linux.
 */
export const computerUseToolCatalog = [
  { name: 'list_apps', access: 'read', description: '列出已安装和正在运行的应用及其状态。' },
  { name: 'list_windows', access: 'read', description: '列出顶层窗口、所属进程、位置和层级。' },
  { name: 'launch_app', access: 'write', description: '在后台启动应用，不抢占当前焦点。' },
  { name: 'kill_app', access: 'write', description: '结束由本次运行启动的应用进程。' },
  { name: 'bring_to_front', access: 'write', description: '把指定窗口切换到前台。' },
  { name: 'set_window_frame', access: 'write', description: '调整窗口位置与大小并回读核验。' },
  { name: 'invoke_menu', access: 'write', description: '按菜单路径逐级展开并触发应用菜单项。' },
  { name: 'debug_window_info', access: 'read', description: '输出进程顶层窗口的诊断信息。' },
  { name: 'get_window_state', access: 'read', description: '读取窗口的无障碍树和截图，返回可操作的元素引用。' },
  { name: 'verify_state', access: 'read', description: '用确定性条件核验窗口当前状态。' },
  { name: 'get_desktop_state', access: 'read', description: '截取整个显示器画面。' },
  { name: 'get_screen_size', access: 'read', description: '读取主显示器分辨率和缩放比例。' },
  { name: 'get_cursor_position', access: 'read', description: '读取鼠标当前位置。' },
  { name: 'zoom', access: 'read', description: '以原始分辨率放大窗口截图的指定区域。' },
  { name: 'parse_visual_regions', access: 'read', description: '解析截图中的文字与图标区域，需要用户另行安装的扩展。' },
  { name: 'click', access: 'write', description: '按元素引用或窗口坐标单击。' },
  { name: 'double_click', access: 'write', description: '按元素引用或窗口坐标双击。' },
  { name: 'right_click', access: 'write', description: '按元素引用或窗口坐标右击。' },
  { name: 'drag', access: 'write', description: '在窗口内按下、拖动并释放。' },
  { name: 'scroll', access: 'write', description: '滚动目标窗口的焦点区域。' },
  { name: 'move_cursor', access: 'write', description: '移动代理光标，不移动用户鼠标。' },
  { name: 'type_text', access: 'write', description: '向目标元素或窗口输入文本。' },
  { name: 'press_key', access: 'write', description: '按下并释放单个按键。' },
  { name: 'hotkey', access: 'write', description: '同时按下组合键。' },
  { name: 'set_value', access: 'write', description: '通过无障碍值接口直接设置元素的值。' },
  { name: 'clipboard_read', access: 'read', description: '读取系统剪贴板的类型和文本。' },
  { name: 'clipboard_write', access: 'write', description: '用文本、图片或文件替换系统剪贴板内容。' },
  { name: 'run_steps', access: 'write', description: '按顺序批量执行多个操作，并返回变化结果。' },
  { name: 'run_script', access: 'write', description: '在隔离脚本环境中用 JavaScript 编排多步操作。' },
  { name: 'browser_prepare', access: 'write', description: '把浏览器工具绑定到 Chrome、Edge 或 Electron 窗口。' },
  { name: 'get_browser_state', access: 'read', description: '读取已绑定浏览器标签页的内容与元素。' },
  { name: 'page', access: 'write', description: '旧版网页读取与 DOM 查询。' },
  { name: 'browser_navigate', access: 'write', description: '让已绑定的标签页打开新地址。' },
  { name: 'browser_click', access: 'write', description: '点击已绑定标签页中的元素或坐标。' },
  { name: 'browser_type', access: 'write', description: '向已绑定标签页输入文本。' },
  { name: 'browser_select', access: 'write', description: '选择网页下拉框中的选项。' },
  { name: 'browser_pointer', access: 'write', description: '在网页中悬停、右击、双击、滚动或拖动。' },
  { name: 'browser_dialog', access: 'write', description: '查看或处理网页弹出的对话框。' },
  { name: 'browser_set_input_files', access: 'write', description: '为网页文件选择框指定本机文件。' },
  { name: 'browser_download', access: 'write', description: '触发网页下载并保存到指定目录。' },
  { name: 'browser_motion_policy', access: 'write', description: '为浏览器标签页设置减少动画偏好。' },
  { name: 'start_session', access: 'write', description: '创建或恢复一个操作会话。' },
  { name: 'get_session', access: 'read', description: '读取会话状态。' },
  { name: 'list_sessions', access: 'read', description: '列出当前连接的会话。' },
  { name: 'end_session', access: 'write', description: '结束会话并清理光标、录制等资源。' },
  { name: 'set_agent_cursor_enabled', access: 'write', description: '显示或隐藏代理光标。' },
  { name: 'set_agent_cursor_motion', access: 'write', description: '设置代理光标的运动样式。' },
  { name: 'set_agent_cursor_theme', access: 'write', description: '选择已安装的代理光标主题。' },
  { name: 'set_agent_cursor_badge', access: 'write', description: '显示或隐藏代理光标下方的会话标签。' },
  { name: 'get_agent_cursor_state', access: 'read', description: '读取代理光标的状态。' },
  { name: 'start_recording', access: 'write', description: '开始记录操作轨迹，可选录制视频。' },
  { name: 'stop_recording', access: 'write', description: '停止记录操作轨迹。' },
  { name: 'get_recording_state', access: 'read', description: '读取轨迹记录状态。' },
  { name: 'get_config', access: 'read', description: '读取驱动的持久配置。' },
  { name: 'set_config', access: 'write', description: '修改驱动的持久配置。' },
  { name: 'check_permissions', access: 'read', description: '检查辅助功能、屏幕录制等系统权限。' },
  { name: 'health_report', access: 'read', description: '一次性输出驱动的端到端诊断。' },
  { name: 'check_for_update', access: 'read', description: '查询上游是否有新版本，不会自动更新。' },
  { name: 'get_guide', access: 'read', description: '读取驱动自带的操作指南。' }
] as const satisfies readonly {
  name: string
  access: 'read' | 'write'
  description: string
}[]
