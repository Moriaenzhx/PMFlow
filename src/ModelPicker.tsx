import { Cpu, Gauge } from 'lucide-react'
import { useState } from 'react'
import { Choice } from './Choice'
import {
  catalogFor,
  effortNames,
  effortOf,
  modelOf,
  providers,
  resolveRunner,
  runnerIds,
  setEffort,
  setSelection,
  supportedEfforts,
} from './domain/models'
import type { Effort, Runner } from './domain/types'
import { useDiscovery } from './modelDiscovery'
import { useApp } from './state'

export function ModelPicker({
  review = false,
  disabled = false,
  onSwitching,
}: {
  review?: boolean
  disabled?: boolean
  onSwitching?: (saving: boolean) => void
}) {
  const {
    data: { settings },
    commit,
    go,
  } = useApp()
  const { runtime } = useDiscovery()
  const [saving, setBusy] = useState(false)
  function setSaving(value: boolean) {
    setBusy(value)
    onSwitching?.(value)
  }
  const runner = resolveRunner(settings, review)
  const model = modelOf(settings, runner, review)
  const value = JSON.stringify([runner, model])
  const options = runnerIds.flatMap((id) => {
    const provider = providers[id]
    const current = modelOf(settings, id, review)
    const catalog = id === 'local' ? [] : catalogFor(settings, id, runtime).models
    const cli = id === 'codex' || id === 'claude'
    const names = [...new Set([current, ...catalog, ...(cli ? [''] : [])])]
    const status = runtime.find((r) => r.id === id)
    const group = id === 'local' ? provider.group : provider.name + (status ? ' · ' + status.auth : '')
    return names.map((name) => ({
      value: JSON.stringify([id, name]),
      label: name || (cli ? provider.name + ' 默认模型' : provider.name),
      group,
    }))
  })
  const efforts = supportedEfforts(
    runner,
    model,
    runner === 'local' ? undefined : catalogFor(settings, runner, runtime).levels,
    settings.customReasoning,
  )
  return (
    <div className="model-picker">
      <Choice
        aria-label={review ? '评审运行器' : '助手模型'}
        className="model-choice"
        value={value}
        icon={Cpu}
        displayValue={model || providers[runner].name}
        options={[...options, { value: 'settings', label: '模型设置…', group: '配置' }]}
        disabled={disabled || saving}
        onValueChange={async (next) => {
          if (next === 'settings') {
            go('settings')
            return
          }
          const [id, name] = JSON.parse(next) as [Runner, string]
          setSaving(true)
          try {
            await commit((w) => setSelection(w.settings, id, name, runtime, review))
          } finally {
            setSaving(false)
          }
        }}
      />
      {runner !== 'local' && efforts.length > 1 && (
        <Choice
          aria-label={review ? '评审推理强度' : '助手推理强度'}
          className="effort-choice"
          icon={Gauge}
          disabled={disabled || saving}
          value={effortOf(settings, runner, review)}
          options={efforts.map((value) => ({ value, label: effortNames[value] }))}
          onValueChange={async (next) => {
            setSaving(true)
            try {
              await commit((w) => {
                setEffort(w.settings, runner, next as Effort, review)
              })
            } finally {
              setSaving(false)
            }
          }}
        />
      )}
    </div>
  )
}
