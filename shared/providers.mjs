export const providers = {
  local: { name: '本地规则', group: '离线工具' },
  codex: { name: 'Codex CLI', group: '本机运行器' },
  claude: { name: 'Claude Code', group: '本机运行器' },
  ollama: { name: 'Ollama', group: '本机模型服务', endpoint: 'http://127.0.0.1:11434' },
  lmstudio: { name: 'LM Studio', group: '本机模型服务', endpoint: 'http://127.0.0.1:1234' },
  deepseek: {
    name: 'DeepSeek',
    group: '国内模型服务',
    needsKey: true,
    endpoint: 'https://api.deepseek.com',
    examples: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  qwen: {
    name: '通义千问 · 百炼',
    group: '国内模型服务',
    needsKey: true,
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    examples: ['qwen-plus', 'qwen3.5-plus'],
  },
  glm: {
    name: '智谱 GLM',
    group: '国内模型服务',
    needsKey: true,
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    examples: ['glm-4.7'],
  },
  kimi: {
    name: 'Kimi · 月之暗面',
    group: '国内模型服务',
    needsKey: true,
    endpoint: 'https://api.moonshot.cn/v1',
    examples: ['kimi-k2.5'],
  },
  api: { name: '兼容模型服务', group: '自定义服务' },
}
export const effortNames = {
  default: '模型默认',
  off: '关闭思考',
  on: '开启思考',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最大',
  ultra: '超高',
}
export function endpointFor(runner, custom) {
  return runner === 'api' ? (custom || '').trim().replace(/\/+$/, '') : providers[runner]?.endpoint
}
export function supportedEfforts(runner, model, levels, customReasoning = false) {
  let values = levels?.[model]
  if (!Array.isArray(values)) {
    const common = ['low', 'medium', 'high']
    if (runner === 'codex' || (runner === 'claude' && !/haiku/i.test(model))) values = common
    else if (runner === 'deepseek' && /^deepseek-(?:v4|flash)/i.test(model))
      values = ['off', 'low', 'high', 'max']
    else if (
      runner === 'qwen' &&
      /^(?:qwen3[.5-9-]*-(?:plus|max|flash)|qwen-plus|qwen-turbo)(?:-|$)/i.test(model)
    )
      values = ['off', ...common]
    else if (
      (runner === 'glm' && /^glm-(?:4\.[567]|5)/i.test(model)) ||
      (runner === 'kimi' && /^kimi-k(?:2\.[56]|3)/i.test(model))
    )
      values = ['off', 'on']
    else if (
      runner === 'api' &&
      (customReasoning || /^(?:o[134](?:-|$)|gpt-5|(?:openai\/)?gpt-oss)/i.test(model))
    )
      values = common
    else values = []
  }
  return ['default', ...new Set(values.filter((v) => v !== 'default' && Object.hasOwn(effortNames, v)))]
}
export function reasoningFields(runner, effort = 'default') {
  if (effort === 'default') return {}
  if (!Object.hasOwn(effortNames, effort)) throw new Error('无效的推理强度。')
  if (runner === 'ollama') return { think: effort === 'off' ? false : effort === 'on' ? true : effort }
  if (runner === 'lmstudio') return { reasoning: effort }
  if (runner === 'qwen') {
    if (effort === 'off') return { enable_thinking: false }
    const budget = { low: 1024, medium: 4096, high: 8192 }[effort]
    if (budget) return { enable_thinking: true, thinking_budget: budget }
    if (effort === 'on') return { enable_thinking: true }
  }
  if (['deepseek', 'glm', 'kimi'].includes(runner)) {
    if (effort === 'off' || effort === 'on')
      return { thinking: { type: effort === 'off' ? 'disabled' : 'enabled' } }
    if (runner === 'deepseek') return { thinking: { type: 'enabled' }, reasoning_effort: effort }
  }
  if (runner === 'api') return { reasoning_effort: effort }
  throw new Error('该服务不支持所选推理强度。')
}
