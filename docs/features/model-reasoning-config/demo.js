/* global document, window */

const $ = (id) => document.getElementById(id)
const thinkingButton = $('thinking-button')
const thinkingMenu = $('thinking-menu')
const toast = $('toast')
const labels = { default: '自动', off: '关闭', low: '低', medium: '中', high: '高', max: '最高' }
const brainIcon = '<svg class="brain-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 4.5a3 3 0 0 0-5.7 1.4A3.1 3.1 0 0 0 3 11.5a3.1 3.1 0 0 0 1.2 5.9A3.1 3.1 0 0 0 10 19.5V6.8a3 3 0 0 0-.5-2.3Z"/><path d="M14.5 4.5a3 3 0 0 1 5.7 1.4A3.1 3.1 0 0 1 21 11.5a3.1 3.1 0 0 1-1.2 5.9A3.1 3.1 0 0 1 14 19.5V6.8a3 3 0 0 1 .5-2.3Z"/><path d="M9.5 8.5c1.7 0 2.5 1 2.5 2.5s-.8 2.5-2.5 2.5M14.5 8.5c-1.7 0-2.5 1-2.5 2.5s.8 2.5 2.5 2.5M12 11v9"/></svg>'

function showToast(text) {
  toast.textContent = text
  toast.classList.remove('hidden')
  window.clearTimeout(showToast.timer)
  showToast.timer = window.setTimeout(() => toast.classList.add('hidden'), 2200)
}

thinkingButton.addEventListener('click', (event) => {
  event.stopPropagation()
  thinkingMenu.classList.toggle('hidden')
  thinkingButton.setAttribute('aria-expanded', String(!thinkingMenu.classList.contains('hidden')))
})
document.addEventListener('click', () => {
  thinkingMenu.classList.add('hidden')
  thinkingButton.setAttribute('aria-expanded', 'false')
})
thinkingMenu.addEventListener('click', (event) => {
  const option = event.target.closest('[data-thinking]')
  if (!option) return
  const value = option.dataset.thinking
  thinkingButton.innerHTML = `${brainIcon}思考：${labels[value]}⌄`
  thinkingMenu.querySelectorAll('[data-thinking]').forEach((item) => item.classList.toggle('selected', item === option))
  showToast(value === 'default' ? '已恢复连接默认值' : `本次会话使用：${labels[value]}`)
})

$('reset-session').addEventListener('click', () => {
  thinkingButton.innerHTML = `${brainIcon}思考：自动⌄`
  thinkingMenu.querySelectorAll('[data-thinking]').forEach((item) => item.classList.toggle('selected', item.dataset.thinking === 'default'))
  showToast('已恢复连接默认值')
})

function openSettings() {
  $('settings').classList.remove('hidden')
  $('main').classList.add('settings-open')
}
function closeSettings() {
  $('settings').classList.add('hidden')
  $('main').classList.remove('settings-open')
}
$('open-settings').addEventListener('click', openSettings)
$('close-settings').addEventListener('click', closeSettings)
$('cancel-settings').addEventListener('click', closeSettings)
$('save-settings').addEventListener('click', () => { closeSettings(); showToast('设置已保存，新会话将使用该默认值') })

$('probe').addEventListener('click', () => {
  const button = $('probe')
  button.textContent = '检测中…'
  button.disabled = true
  window.setTimeout(() => {
    button.textContent = '重新检测 ↗'
    button.disabled = false
    $('probe-result').classList.remove('hidden')
    showToast('检测完成：已收到思考内容')
  }, 900)
})

$('send').addEventListener('click', () => {
  const draft = $('draft')
  if (!draft.value.trim()) { draft.focus(); return }
  showToast('演示页面未发送真实请求')
  draft.value = ''
})
$('new-chat').addEventListener('click', () => showToast('已创建一个空白会话（演示）'))

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { thinkingMenu.classList.add('hidden'); closeSettings() }
})
