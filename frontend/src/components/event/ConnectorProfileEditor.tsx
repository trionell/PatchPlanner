import { Fragment } from 'react'
import { Plus, X } from 'lucide-react'
import {
  feeder,
  jackLabel,
  jacksOf,
  portCount,
  portLabel,
  presetRoutes,
  profileSummary,
  recognizePreset,
  ROUTING_PRESETS,
  setRoute,
  type Jack,
  type JackSide,
  type RoutingPreset,
} from '../../lib/jacks'
import { cn } from '../../lib/utils'
import type { ConnectorProfile, JackRun } from '../../types'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { MicroLabel } from '../ui/Label'
import { Select } from '../ui/Select'

/**
 * A box's connector profile, edited (device-jacks): its kind, a list of jack
 * runs per side and, for a device, which input feeds each output and link.
 *
 * It sits inside an editor that is already open — the catalog's row editor, an
 * owned item's, a placed device's card — under that editor's Save, so it holds
 * no draft of its own: every change goes straight to `onChange`. The matrix is
 * therefore all controls (patterns §2, "a grid inside an open editor").
 *
 * On a phone the matrix becomes a list of outputs, each with a picker of the
 * input that feeds it: the HP amp's 16 columns at 44 px would need 704 px.
 */

export interface ConnectorOption {
  value: string
  label: string
}

interface ConnectorProfileEditorProps {
  value: ConnectorProfile | undefined
  onChange: (profile: ConnectorProfile | undefined) => void
  connectors: ConnectorOption[]
  /** The list form of the routing, with 44 px rows. */
  phone?: boolean
  readOnly?: boolean
  /** Which kinds this editor may choose between; a placed box keeps its own. */
  kinds?: ConnectorProfile['kind'][]
  /** A placed box always has a profile; only a catalog item may go without. */
  removable?: boolean
}

const SIDES: Record<ConnectorProfile['kind'], { side: JackSide; label: string; noun: string; name: string }[]> = {
  device: [
    { side: 'in', label: 'Inputs', noun: 'Input', name: 'In' },
    { side: 'out', label: 'Outputs', noun: 'Output', name: 'Out' },
    { side: 'link', label: 'Links', noun: 'Link', name: 'Link' },
  ],
  stagebox: [
    { side: 'in', label: 'Inputs', noun: 'Input', name: 'In' },
    { side: 'out', label: 'Outputs', noun: 'Output', name: 'Out' },
  ],
  ycable: [],
}

const KIND_LABEL: Record<ConnectorProfile['kind'], string> = { device: 'Device', stagebox: 'Stagebox', ycable: 'Y cable' }

function runsKey(side: JackSide): 'inputs' | 'outputs' | 'links' {
  return side === 'in' ? 'inputs' : side === 'out' ? 'outputs' : 'links'
}

/** A new profile of a kind: one mono XLR run per side it has. */
function blankProfile(kind: ConnectorProfile['kind'], connector = 'xlr'): ConnectorProfile {
  const profile: ConnectorProfile = { kind, inputs: [], outputs: [], links: [], routes: [] }
  if (kind === 'ycable') return profile
  profile.inputs = [{ count: 1, connector, width: 'mono', name: 'In' }]
  profile.outputs = [{ count: 1, connector, width: 'mono', name: 'Out' }]
  if (kind === 'device') profile.routes = presetRoutes(profile, 'channel')
  return profile
}

/**
 * Keeps the routing true after the runs change: a profile that was a preset
 * stays that preset over its new ports; a custom map keeps every route whose
 * ports still exist.
 */
function withRuns(before: ConnectorProfile, after: ConnectorProfile): ConnectorProfile {
  if (after.kind !== 'device') return { ...after, links: after.kind === 'stagebox' ? [] : after.links, routes: [] }
  const preset = recognizePreset(before)
  if (preset !== 'custom') return { ...after, routes: presetRoutes(after, preset) }
  const ins = portCount(after, 'in')
  return {
    ...after,
    routes: after.routes.filter((r) => r.from < ins && r.port < portCount(after, r.to)),
  }
}

function changeKind(profile: ConnectorProfile, kind: ConnectorProfile['kind']): ConnectorProfile {
  if (kind === 'ycable') return blankProfile('ycable')
  if (profile.kind === 'ycable') return blankProfile(kind)
  return withRuns(profile, { ...profile, kind, links: kind === 'stagebox' ? [] : profile.links })
}

/** "Out 1–7 · ports 1–7", "HP 1–2 · sends 5–8": what one run covers. */
function runRange(profile: ConnectorProfile, side: JackSide, runIndex: number): string {
  const jacks = jacksOf(profile, side)
  const before = profile[runsKey(side)].slice(0, runIndex).reduce((n, run) => n + run.count, 0)
  const mine = jacks.slice(before, before + profile[runsKey(side)][runIndex].count)
  if (mine.length === 0) return ''
  const first = mine[0]
  const last = mine[mine.length - 1]
  const name = first === last ? jackLabel(first) : `${jackLabel(first)}–${last.number || ''}`.replace(/–$/, '')
  const p0 = first.ports[0] + 1
  const p1 = last.ports[last.ports.length - 1] + 1
  const noun = profile.kind === 'stagebox' && side === 'out' ? 'sends' : 'ports'
  return `${name} · ${noun} ${p0 === p1 ? p0 : `${p0}–${p1}`}`
}

export function ConnectorProfileEditor({
  value,
  onChange,
  connectors,
  phone = false,
  readOnly = false,
  kinds = ['device', 'stagebox', 'ycable'],
  removable = true,
}: ConnectorProfileEditorProps) {
  const defaultConnector = connectors[0]?.value ?? 'xlr'

  if (!value) {
    return (
      <div className="space-y-2 rounded-md border border-zinc-800 p-3">
        <MicroLabel>Connector profile</MicroLabel>
        <p className="text-xs text-zinc-400">None. Placing this item asks for its port counts, and draws one mono run per side.</p>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {kinds.map((kind) => (
              <Button key={kind} type="button" size="sm" variant="secondary" onClick={() => onChange(blankProfile(kind, defaultConnector))}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {KIND_LABEL[kind]}
              </Button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const profile = value
  const setRuns = (side: JackSide, runs: JackRun[]) => onChange(withRuns(profile, { ...profile, [runsKey(side)]: runs }))
  const patchRun = (side: JackSide, index: number, change: Partial<JackRun>) =>
    setRuns(side, profile[runsKey(side)].map((run, i) => (i === index ? { ...run, ...change } : run)))

  return (
    <div className="space-y-3 rounded-md border border-zinc-800 p-3" data-profile-editor>
      <div className="flex flex-wrap items-center gap-2">
        <MicroLabel>Connector profile</MicroLabel>
        {kinds.length > 1 && (
          <Segmented
            label="Kind"
            options={kinds.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))}
            value={profile.kind}
            onChange={(kind) => onChange(changeKind(profile, kind))}
            disabled={readOnly}
            phone={phone}
          />
        )}
        <span className="font-mono text-xs text-zinc-500">{profileSummary(profile)}</span>
        {!readOnly && removable && (
          <button type="button" className="ml-auto text-xs text-zinc-500 hover:text-zinc-300" onClick={() => onChange(undefined)}>
            Remove profile
          </button>
        )}
      </div>

      {profile.kind === 'ycable' ? (
        <p className="text-xs text-zinc-400">A Y cable: one stereo end and two mono legs. It is offered first when a Y is drawn.</p>
      ) : (
        <div className={cn('grid gap-4', !phone && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
          <div className="space-y-3">
            {SIDES[profile.kind].map(({ side, label, noun, name }) => {
              const runs = profile[runsKey(side)]
              const jacks = jacksOf(profile, side)
              return (
                <div key={side} className="space-y-1.5">
                  <div className="flex items-baseline gap-2">
                    <MicroLabel>{label}</MicroLabel>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {jacks.length} jacks · {portCount(profile, side)} ports
                    </span>
                  </div>
                  {runs.length === 0 && <p className="text-xs text-zinc-500">None.</p>}
                  {runs.map((run, index) => (
                    <RunRow
                      key={index}
                      run={run}
                      sideLabel={label}
                      range={runRange(profile, side, index)}
                      connectors={connectors}
                      phone={phone}
                      readOnly={readOnly}
                      onChange={(change) => patchRun(side, index, change)}
                      onRemove={() => setRuns(side, runs.filter((_, i) => i !== index))}
                    />
                  ))}
                  {!readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setRuns(side, [...runs, { count: 1, connector: runs[runs.length - 1]?.connector ?? defaultConnector, width: 'mono', name: runs[runs.length - 1]?.name ?? name }])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {noun} run
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="space-y-2">
            {profile.kind === 'stagebox' ? <StageboxRouting profile={profile} /> : <DeviceRouting profile={profile} onChange={onChange} phone={phone} readOnly={readOnly} />}
          </div>
        </div>
      )}
    </div>
  )
}

function RunRow({
  run,
  sideLabel,
  range,
  connectors,
  phone,
  readOnly,
  onChange,
  onRemove,
}: {
  run: JackRun
  sideLabel: string
  range: string
  connectors: ConnectorOption[]
  phone: boolean
  readOnly: boolean
  onChange: (change: Partial<JackRun>) => void
  onRemove: () => void
}) {
  const options = connectors.some((option) => option.value === run.connector) ? connectors : [...connectors, { value: run.connector, label: run.connector }]
  const size = phone ? 'md' : 'sm'
  const count = (
    <Input
      size={size}
      type="number"
      min={1}
      max={256}
      className="w-16"
      aria-label={`${sideLabel}, how many`}
      value={run.count}
      disabled={readOnly}
      onChange={(event) => onChange({ count: Math.min(256, Math.max(1, Number(event.target.value) || 1)) })}
    />
  )
  const connector = (
    <Select size={size} aria-label="Connector" value={run.connector} disabled={readOnly} onChange={(event) => onChange({ connector: event.target.value })}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  )
  const width = (
    <Segmented
      label="Width"
      options={[
        { value: 'mono', label: 'Mono' },
        { value: 'stereo', label: 'Stereo' },
      ]}
      value={run.width}
      onChange={(next) => onChange({ width: next })}
      disabled={readOnly}
      phone={phone}
    />
  )
  const name = (
    <Input
      size={size}
      className="w-20"
      aria-label="Name"
      value={run.name}
      disabled={readOnly}
      onChange={(event) => onChange({ name: event.target.value })}
      onBlur={(event) => event.target.value.trim() === '' && onChange({ name: sideLabel === 'Links' ? 'Link' : sideLabel === 'Inputs' ? 'In' : 'Out' })}
    />
  )
  const remove = !readOnly && (
    <button type="button" aria-label="Remove this run" className={cn('inline-flex items-center justify-center text-zinc-500 hover:text-zinc-200', phone ? 'h-11 w-11' : 'h-8 w-8')} onClick={onRemove}>
      <X className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
  const rangeText = <span className="font-mono text-[11px] text-zinc-500">{range}</span>

  if (phone) {
    return (
      <div className="space-y-2 rounded-md border border-zinc-800/80 p-2">
        <div className="flex items-center gap-2">
          {count}
          <span className="text-zinc-500">×</span>
          {connector}
        </div>
        {width}
        <div className="flex items-center gap-2">
          {name}
          {rangeText}
          <span className="flex-1" />
          {remove}
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {count}
      <span className="text-zinc-500">×</span>
      {connector}
      {width}
      {name}
      {remove}
      {rangeText}
    </div>
  )
}

function StageboxRouting({ profile }: { profile: ConnectorProfile }) {
  const stereo = jacksOf(profile, 'out').filter((jack) => jack.width === 'stereo')
  return (
    <>
      <MicroLabel>Routing</MicroLabel>
      <p className="text-xs text-zinc-400">
        A stagebox carries send N to port N, so it has no matrix.
        {stereo.length > 0 && (
          <>
            {' '}
            {stereo.map((jack, i) => (
              <Fragment key={jack.index}>
                {i > 0 && ', '}
                <span className="text-zinc-200">{jackLabel(jack)}</span> is sends {jack.ports[0] + 1} and {jack.ports[1] + 1}
              </Fragment>
            ))}
            .
          </>
        )}{' '}
        The input side does the same with mic jacks.
      </p>
    </>
  )
}

/** Every output and link port, in column order, with the jack it belongs to. */
function feedColumns(profile: ConnectorProfile): { to: 'out' | 'link'; port: number; jack: Jack; label: string }[] {
  return (['out', 'link'] as const).flatMap((to) => jacksOf(profile, to).flatMap((jack) => jack.ports.map((port) => ({ to, port, jack, label: portLabel(jack, port) }))))
}

function DeviceRouting({ profile, onChange, phone, readOnly }: { profile: ConnectorProfile; onChange: (profile: ConnectorProfile) => void; phone: boolean; readOnly: boolean }) {
  const preset = recognizePreset(profile)
  const inputs = jacksOf(profile, 'in').flatMap((jack) => jack.ports.map((port) => ({ port, label: portLabel(jack, port) })))
  const columns = feedColumns(profile)
  const presetSelect = (
    <Select
      size={phone ? 'md' : 'sm'}
      aria-label="Preset"
      value={preset}
      disabled={readOnly}
      onChange={(event) => event.target.value !== 'custom' && onChange({ ...profile, routes: presetRoutes(profile, event.target.value as RoutingPreset) })}
    >
      {preset === 'custom' && <option value="custom">Custom</option>}
      {ROUTING_PRESETS.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </Select>
  )

  if (inputs.length === 0 || columns.length === 0) {
    return (
      <>
        <MicroLabel>Routing</MicroLabel>
        <p className="text-xs text-zinc-500">{inputs.length === 0 ? 'No inputs, so nothing to route.' : 'No outputs or links, so nothing to route.'}</p>
      </>
    )
  }

  if (phone) {
    return (
      <>
        <MicroLabel>Routing</MicroLabel>
        <label className="block space-y-1">
          <span className="text-[11px] text-zinc-500">Preset</span>
          {presetSelect}
        </label>
        <div className="divide-y divide-zinc-800/60">
          {columns.map((column) => {
            const from = feeder(profile, column.to, column.port)
            return (
              <div key={`${column.to}:${column.port}`} className="flex min-h-11 items-center gap-3">
                <span className="flex-1 text-sm text-zinc-200">{column.label}</span>
                <Select
                  size="md"
                  className="w-40"
                  aria-label={`${column.label} is fed by`}
                  value={from ?? ''}
                  disabled={readOnly}
                  onChange={(event) => onChange({ ...profile, routes: setRoute(profile, column.to, column.port, event.target.value === '' ? null : Number(event.target.value)) })}
                >
                  <option value="">nothing</option>
                  {inputs.map((input) => (
                    <option key={input.port} value={input.port}>
                      ← {input.label}
                    </option>
                  ))}
                </Select>
              </div>
            )
          })}
        </div>
      </>
    )
  }

  // Column heads: the side's jack name groups, then each jack, then L/R when any is stereo.
  const anyStereo = columns.some((column) => column.jack.width === 'stereo')
  const jackHeads = (['out', 'link'] as const).flatMap((to) => jacksOf(profile, to))
  const firstLink = columns.findIndex((column) => column.to === 'link')
  const linkEdge = (i: number) => i === firstLink && i > 0 && 'border-l border-zinc-600'

  return (
    <>
      <div className="flex items-baseline gap-2">
        <MicroLabel>Routing</MicroLabel>
        <span className="font-mono text-[11px] text-zinc-500">one input per output</span>
      </div>
      {presetSelect}
      <div className="overflow-x-auto">
        <table className="border-collapse font-mono text-[11px] text-zinc-400">
          <thead>
            <tr>
              <th />
              {jackHeads.map((jack, i) => (
                <th key={`${jack.side}:${jack.index}`} colSpan={jack.ports.length} className={cn('px-0.5 font-normal', jack.side === 'link' && i === jacksOf(profile, 'out').length && i > 0 && 'border-l border-zinc-600')}>
                  {jackLabel(jack)}
                </th>
              ))}
            </tr>
            {anyStereo && (
              <tr>
                <th />
                {columns.map((column, i) => (
                  <th key={`${column.to}:${column.port}`} className={cn('px-0.5 font-normal text-zinc-500', linkEdge(i))}>
                    {column.jack.width === 'stereo' ? (column.port === column.jack.ports[0] ? 'L' : 'R') : ''}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {inputs.map((input) => (
              <tr key={input.port}>
                <th className="whitespace-nowrap pr-2 text-right font-normal">{input.label}</th>
                {columns.map((column, i) => {
                  const on = feeder(profile, column.to, column.port) === input.port
                  const label = `${input.label} feeds ${column.label}`
                  return (
                    <td key={`${column.to}:${column.port}`} className={cn('p-0 text-center', linkEdge(i))}>
                      <button
                        type="button"
                        aria-pressed={on}
                        aria-label={label}
                        title={label}
                        disabled={readOnly}
                        className="inline-flex h-6 w-6 items-center justify-center"
                        onClick={() => onChange({ ...profile, routes: setRoute(profile, column.to, column.port, on ? null : input.port) })}
                      >
                        <span className={cn('block h-2.5 w-2.5 border', on ? 'border-amber-400 bg-amber-400' : 'border-zinc-600')} />
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  phone,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
  phone?: boolean
}) {
  return (
    <span role="group" aria-label={label} className="inline-flex overflow-hidden rounded-md border border-zinc-700">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            'px-2.5 text-xs',
            phone ? 'h-11' : 'h-8',
            option.value === value ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200',
          )}
        >
          {option.label}
        </button>
      ))}
    </span>
  )
}
