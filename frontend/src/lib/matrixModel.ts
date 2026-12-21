import type { AudioPatchOutput, Console, DeskModel, HiddenPort, InputCable, InputChannel, InputDevice, InputSource, OutputCable, OutputDevice, PortSide, StageMulti, Stagebox } from '../types'
import type { FlowGraphName } from './cableRules'
import { orderChannels, poolOf, stripWidth } from './deskStrips'
import {
  auxJackCount,
  channelPorts,
  consoleAuxPorts,
  consoleLocalPorts,
  devicePorts as inputDevicePorts,
  inputDeviceProfile,
  isCablelessEdge,
  localJackCount as localInputCount,
  sourcePorts,
} from './inputGraph'
import { feeder } from './jacks'
import {
  consoleLocalPorts as outputLocalPorts,
  isCablelessToKind,
  isStageMultiVisibleInOutputGraph,
  localJackCount as localOutputCount,
  mixerPorts,
  stageboxPorts,
  stageMultiPorts,
  type PortJack,
} from './outputGraph'

/**
 * The matrix's rows and columns (matrix-view D4), built from the same port
 * functions Flow draws from. Only numbers and names are added here; which ports
 * exist, and what a jack is, stay decided in one place.
 */

/** A cable row of either graph. The matrix treats both alike. */
export type PatchCable = Omit<InputCable, 'from_kind' | 'to_kind'> & {
  from_kind: InputCable['from_kind'] | OutputCable['from_kind'] | 'channel' | 'mix'
  to_kind: InputCable['to_kind'] | OutputCable['to_kind'] | 'mix'
}

/** The audio tabs' 'cab' and 'desk'; Desk Routing's tables by name. */
export type TableId = string
/** Desk Routing is a third graph: routes inside one desk (desk-routing-matrix D2). */
export type MatrixGraph = FlowGraphName | 'routing'
export type LineDir = 'out' | 'in'

/** One row or one column: a mono port, a stereo jack, or one side of a desk pair. */
export interface Line {
  id: string
  box: string
  dir: LineDir
  /** Place among the box's lines on this side, which is what a move counts in. */
  index: number
  kind: string
  ref: number
  ports: number[]
  shape: 'mono' | 'jack' | 'pair'
  role?: 'L' | 'R'
  /** The stereo channel or output a pair's two sides share. */
  pair?: string
  /** The number in the head; empty where the line only has a name. */
  num: string
  /** How a run of numbers is written; undefined where lines do not count. */
  count?: number
  /** The line's own name. A jack without one is named by what is on it. */
  label?: string
  /** In a sentence: "Stagebox L 12", "ch 5 Hi-hat", "Bass DI Out". */
  name: string
  /** What goes before a run of channel numbers: "ch", "Monitors ch". */
  lead?: string
  color?: string
  /** May feed several. */
  many: boolean
  /** May be fed by several: a mix's sources (desk-routing-matrix D3). */
  gathers?: boolean
  /** Drawn red in its head: a mix past its pool. */
  warn?: boolean
  hidden: boolean
  /** A stage multi line with nothing on it yet, which may carry either width (stage-multi-stereo-lines). */
  line?: boolean
}

export type BoxKind = 'sources' | 'multi' | 'device' | 'stagebox' | 'local' | 'aux' | 'desk' | 'mixer' | 'strips' | 'mixes'

export interface Box {
  key: string
  name: string
  kind: BoxKind
  out: Line[]
  in: Line[]
  /** Too few lines for a head: each line carries the box's name instead. */
  smallOut: boolean
  smallIn: boolean
  /** The out ports an in port feeds. */
  forward: (port: number) => string[]
  /** The in port feeding an out port, given the out line's kind. */
  back: (kind: string, port: number) => string | undefined
}

export interface MatrixTable {
  id: TableId
  name: string
  noun: 'cable' | 'route'
  rows: Box[]
  cols: Box[]
  corner: { row: string; col: string }
}

export interface MatrixModel {
  graph: MatrixGraph
  /** Why two lines can never join, where Flow's rules are not the ones that say. */
  refuse?: (from: Line, to: Line) => string | undefined
  /** Why the patch a save would leave cannot be saved, given the one it leaves; checked before it is sent. */
  check?: (next: { points: { from: string; to: string }[] }, before: { points: { from: string; to: string }[] }) => string | undefined
  tables: MatrixTable[]
  boxes: Map<string, Box>
  lines: Map<string, Line>
  /** The line each port is on. */
  lineAt: Map<string, Line>
}

export const portKey = (kind: string, id: number, dir: LineDir, port: number) => `${kind}:${id}${dir === 'out' ? '>' : '<'}${port}`

/** Below this a box of jacks has no head of its own (mockup §08). */
const HEADED = 4

interface PortLike {
  kind: string
  id: number
  port: number
  label: string
  jack?: PortJack
  line?: boolean
}

/** Ports as lines: a stereo jack's two become one. */
function toLines(ports: PortLike[], dir: LineDir, box: string, describe: (port: PortLike, index: number) => Partial<Line>, hidden: (port: PortLike) => boolean): Line[] {
  const lines: Line[] = []
  for (const port of ports) {
    if (port.jack?.width === 'stereo' && port.jack.role === 'R') {
      const left = lines[lines.length - 1]
      left.ports.push(port.port)
      left.hidden &&= hidden(port)
      continue
    }
    const index = lines.length
    lines.push({
      id: portKey(port.kind, port.id, dir, port.port),
      box,
      dir,
      index,
      kind: port.kind,
      ref: port.id,
      /* A multi line carrying L+R is a stereo jack whose two sides are its one port. */
      ports: port.jack?.shared ? [port.port, port.port] : [port.port],
      shape: port.jack?.width === 'stereo' ? 'jack' : 'mono',
      ...(port.line ? { line: true } : {}),
      num: '',
      name: port.label,
      many: false,
      hidden: hidden(port),
      ...describe(port, index),
    })
  }
  return lines
}

/** Whether a jack's own label says only which number it is. */
const isPlain = (label: string, port: number) => label === `In ${port + 1}` || label === `Out ${port + 1}`

interface JackBox {
  key: string
  name: string
  kind: BoxKind
  /** What a line is named after, where it is not the box's own name. */
  lineName?: string
  outs: PortLike[]
  ins: PortLike[]
  many: boolean
  forward?: Box['forward']
  back?: Box['back']
  /** The kind and id the stored marks use, and whether its sides hide apart. */
  mark: { kind: HiddenPort['kind']; id: number; apart: boolean }
}

function jackBox(graph: FlowGraphName, marks: HiddenPort[], box: JackBox): Box {
  const isHidden = (dir: LineDir) => (port: PortLike) => {
    const side: PortSide = !box.mark.apart ? 'both' : port.kind === 'device_link' ? 'link' : dir
    return marks.some((mark) => mark.graph === graph && mark.kind === box.mark.kind && mark.ref_id === box.mark.id && mark.side === side && mark.port === port.port)
  }
  const side = (ports: PortLike[], dir: LineDir) => {
    const jacks = ports.filter((port) => port.jack?.role !== 'R').length
    const small = jacks < HEADED
    const many = dir === 'out' && box.many
    return {
      small,
      lines: toLines(
        ports,
        dir,
        box.key,
        (port) => {
          const jack = port.jack?.label
          const own = box.mark.apart || (jack !== undefined && !isPlain(jack, port.port)) ? jack : undefined
          /* A device's jacks count only when they are one plain row of them. */
          const counted = own === undefined || isPlain(own, port.port)
          const tag = counted ? `${port.port + 1}` : own
          const named = box.lineName ?? box.name
          const name = small && own !== undefined ? `${named} ${own}` : `${named} ${tag}`
          return {
            many,
            name,
            num: !small && counted ? `${port.port + 1}` : '',
            count: !small && counted ? port.port + 1 : undefined,
            label: small ? name : counted ? undefined : own,
          }
        },
        isHidden(dir),
      ),
    }
  }
  const out = side(box.outs, 'out')
  const into = side(box.ins, 'in')
  const through = (port: number) => portKey(box.mark.kind, box.mark.id, 'in', port)
  return {
    key: box.key,
    name: box.name,
    kind: box.kind,
    out: out.lines,
    in: into.lines,
    smallOut: out.small,
    smallIn: into.small,
    forward: box.forward ?? ((port) => [portKey(box.mark.kind, box.mark.id, 'out', port)]),
    back: box.back ?? ((_, port) => through(port)),
  }
}

const NO_WAY: Pick<Box, 'forward' | 'back'> = { forward: () => [], back: () => undefined }

function deviceBox(graph: FlowGraphName, marks: HiddenPort[], device: InputDevice | OutputDevice): Box {
  // Both device rows carry the same fields, so one reader does for either.
  const { inputs, outputs, links } = inputDevicePorts(device as InputDevice)
  const profile = inputDeviceProfile(device as InputDevice)
  return jackBox(graph, marks, {
    key: `device:${device.id}`,
    name: device.name,
    kind: 'device',
    ins: inputs,
    outs: [...outputs, ...links],
    many: false,
    mark: { kind: 'device', id: device.id, apart: true },
    forward: (port) =>
      profile.routes
        .filter((route) => route.from === port)
        .map((route) => portKey(route.to === 'link' ? 'device_link' : 'device', device.id, 'out', route.port)),
    back: (kind, port) => {
      const from = feeder(profile, kind === 'device_link' ? 'link' : 'out', port)
      return from === undefined ? undefined : portKey('device', device.id, 'in', from)
    },
  })
}

const stageboxKey = (id: number) => `stagebox:${id}`

function multiBox(graph: FlowGraphName, marks: HiddenPort[], multi: StageMulti, cables: PatchCable[]): Box {
  const { inputs, outputs } = stageMultiPorts(multi, graph, cables)
  /* On the output side its lines are the loom's returns, "Loom Ret 3", under the box's own name. */
  const lineName = graph === 'output' ? `${multi.name} Ret` : undefined
  return jackBox(graph, marks, { key: `stage_multi:${multi.id}`, name: multi.name, lineName, kind: 'multi', ins: inputs, outs: outputs, many: false, mark: { kind: 'stage_multi', id: multi.id, apart: false } })
}

const deskName = (desk: Console) => desk.name || 'Console'
/** "LOCAL" alone says which desk while there is only one. */
const panelName = (what: string, desk: Console, desks: Console[]) => (desks.length > 1 ? `${deskName(desk)} ${what}` : what)

export function finish(graph: MatrixGraph, tables: MatrixTable[]): MatrixModel {
  const boxes = new Map<string, Box>()
  const lines = new Map<string, Line>()
  const lineAt = new Map<string, Line>()
  for (const table of tables) {
    table.rows = table.rows.filter((box) => box.out.length > 0)
    table.cols = table.cols.filter((box) => box.in.length > 0)
    for (const box of [...table.rows, ...table.cols]) {
      if (boxes.has(box.key)) continue
      boxes.set(box.key, box)
      for (const line of [...box.out, ...box.in]) {
        lines.set(line.id, line)
        for (const port of line.ports) lineAt.set(portKey(line.kind, line.ref, line.dir, port), line)
      }
    }
  }
  return { graph, tables, boxes, lines, lineAt }
}

export interface InputRig {
  sources: InputSource[]
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  consoles: Console[]
  cables: PatchCable[]
  hiddenPorts: HiddenPort[]
  modelOf: (desk: Console) => DeskModel
}

export function buildInputMatrix(rig: InputRig): MatrixModel {
  const marks = rig.hiddenPorts
  const sources: Box = {
    key: 'sources',
    name: 'Sources',
    kind: 'sources',
    out: rig.sources
      .flatMap((source) => toLines(sourcePorts(source), 'out', 'sources', (port) => ({ many: true, label: port.jack ? source.name : port.label, name: port.jack ? source.name : port.label }), () => false))
      .map((line, index) => ({ ...line, index })),
    in: [],
    smallOut: false,
    smallIn: false,
    ...NO_WAY,
  }
  const multis = rig.stageMultis.map((multi) => multiBox('input', marks, multi, rig.cables))
  const devices = rig.devices.map((device) => deviceBox('input', marks, device))
  const stageboxes = rig.stageboxes.map((box) => {
    const { inputs, outputs } = stageboxPorts(box, box.input_count, 'in')
    return jackBox('input', marks, { key: stageboxKey(box.id), name: box.name, kind: 'stagebox', ins: inputs, outs: outputs, many: true, mark: { kind: 'stagebox', id: box.id, apart: false } })
  })
  const locals = rig.consoles.map((desk) => {
    const { inputs, outputs } = consoleLocalPorts(desk, localInputCount(desk, rig.cables))
    return jackBox('input', marks, { key: `console_local:${desk.id}`, name: panelName('LOCAL', desk, rig.consoles), kind: 'local', ins: inputs, outs: outputs, many: true, mark: { kind: 'console_local', id: desk.id, apart: false } })
  })
  const auxes = rig.consoles.map((desk) => {
    const { inputs, outputs } = consoleAuxPorts(desk, auxJackCount(desk, rig.cables))
    return jackBox('input', marks, { key: `console_aux:${desk.id}`, name: panelName('AUX', desk, rig.consoles), kind: 'aux', ins: inputs, outs: outputs, many: true, mark: { kind: 'console_aux', id: desk.id, apart: false } })
  })
  const strips = (key: string, name: string, channels: InputChannel[], model: DeskModel | undefined, prefix: string): Box => ({
    key,
    name,
    kind: 'desk',
    out: [],
    in: orderChannels(channels)
      .flatMap((channel) => {
        const aux = poolOf(channel) === 'aux'
        const own = channel.channel_name || `Ch ${channel.channel_number}`
        const wide = model ? stripWidth(model, channel) === 2 : false
        return channelPorts(channel).map((port): Line => {
          const role = channel.width === 'stereo' ? (port.port === 0 ? 'L' : 'R') : undefined
          const count = channel.channel_number + (wide && role === 'R' ? 1 : 0)
          return {
            id: portKey('channel', channel.id, 'in', port.port),
            box: key,
            dir: 'in',
            index: 0,
            kind: 'channel',
            ref: channel.id,
            ports: [port.port],
            shape: role ? 'pair' : 'mono',
            role,
            pair: role ? own : undefined,
            num: aux ? `A${count}` : `${count}`,
            count: aux ? undefined : count,
            label: port.label,
            name: `${prefix}${aux ? 'aux' : 'ch'} ${count}${channel.channel_name ? ` ${port.label}` : role ? ` ${role}` : ''}`,
            lead: `${prefix}ch`,
            color: channel.color,
            many: false,
            hidden: false,
          }
        })
      })
      .map((line, index) => ({ ...line, index })),
    smallOut: false,
    smallIn: false,
    ...NO_WAY,
  })
  const desks = rig.consoles.map((desk, i) =>
    strips(`desk:${desk.id}`, deskName(desk), rig.channels.filter((channel) => channel.console_id === desk.id), rig.modelOf(desk), i === 0 ? '' : `${deskName(desk)} `),
  )
  desks.push(strips('desk:none', 'No desk', rig.channels.filter((channel) => !rig.consoles.some((desk) => desk.id === channel.console_id)), undefined, rig.consoles.length > 0 ? 'No desk ' : ''))

  return finish('input', [
    { id: 'cab', name: 'Stage cabling', noun: 'cable', rows: [sources, ...multis, ...devices], cols: [...multis, ...devices, ...stageboxes, ...locals, ...auxes], corner: { row: 'Out of', col: 'Into' } },
    { id: 'desk', name: 'Into the desk', noun: 'route', rows: [...stageboxes, ...locals, ...auxes], cols: desks, corner: { row: 'Jack', col: 'Channel' } },
  ])
}

export interface OutputRig {
  outputs: AudioPatchOutput[]
  devices: OutputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  consoles: Console[]
  cables: PatchCable[]
  hiddenPorts: HiddenPort[]
}

export function buildOutputMatrix(rig: OutputRig): MatrixModel {
  const marks = rig.hiddenPorts
  const multis = rig.stageMultis.filter((multi) => isStageMultiVisibleInOutputGraph(multi)).map((multi) => multiBox('output', marks, multi, rig.cables))
  const devices = rig.devices.map((device) => deviceBox('output', marks, device))
  const stageboxes = rig.stageboxes.map((box) => {
    const { inputs, outputs } = stageboxPorts(box)
    return jackBox('output', marks, { key: stageboxKey(box.id), name: box.name, kind: 'stagebox', ins: inputs, outs: outputs, many: false, mark: { kind: 'stagebox', id: box.id, apart: false } })
  })
  const locals = rig.consoles.map((desk) => {
    const { inputs, outputs } = outputLocalPorts(desk, localOutputCount(desk, rig.cables))
    return jackBox('output', marks, { key: `console_local:${desk.id}`, name: panelName('LOCAL', desk, rig.consoles), kind: 'local', ins: inputs, outs: outputs, many: false, mark: { kind: 'console_local', id: desk.id, apart: false } })
  })
  const sends = (key: string, name: string, outputs: AudioPatchOutput[]): Box => ({
    key,
    name,
    kind: 'mixer',
    out: [...outputs]
      .sort((a, b) => a.output_number - b.output_number || a.id - b.id)
      .flatMap((output) =>
        mixerPorts([output]).map((port): Line => {
          const role = output.width === 'stereo' ? (port.port === 0 ? 'L' : 'R') : undefined
          return {
            id: portKey('mixer', output.id, 'out', port.port),
            box: key,
            dir: 'out',
            index: 0,
            kind: 'mixer',
            ref: output.id,
            ports: [port.port],
            shape: role ? 'pair' : 'mono',
            role,
            pair: role ? output.output_name || `Ch ${output.output_number}` : undefined,
            num: `${output.output_number}`,
            label: port.label,
            name: port.label,
            color: output.color,
            many: true,
            hidden: false,
          }
        }),
      )
      .map((line, index) => ({ ...line, index })),
    in: [],
    smallOut: false,
    smallIn: false,
    ...NO_WAY,
  })
  const desks = rig.consoles.map((desk) => sends(`mixer:${desk.id}`, `${deskName(desk)} outputs`, rig.outputs.filter((output) => output.console_id === desk.id)))
  desks.push(sends('mixer:none', rig.consoles.length > 0 ? 'No desk' : 'Outputs', rig.outputs.filter((output) => !rig.consoles.some((desk) => desk.id === output.console_id))))

  return finish('output', [
    { id: 'desk', name: 'Out of the desk', noun: 'route', rows: desks, cols: [...stageboxes, ...locals], corner: { row: 'Desk output', col: 'Send' } },
    { id: 'cab', name: 'Stage cabling', noun: 'cable', rows: [...stageboxes, ...locals, ...multis, ...devices], cols: [...multis, ...devices], corner: { row: 'Out of', col: 'Into' } },
  ])
}

/** Nothing to cable: no table has both a sender and a receiver. */
export function isEmptyMatrix(model: MatrixModel): boolean {
  return model.tables.every((table) => table.rows.length === 0 || table.cols.length === 0)
}

/** Whether a cable between these kinds is routing or a built-in tail, with no item to pick. */
export function isCableless(graph: MatrixGraph, fromKind: string, toKind: string): boolean {
  if (graph === 'routing') return true
  return graph === 'input' ? isCablelessEdge(fromKind as InputCable['from_kind'], toKind as InputCable['to_kind']) : isCablelessToKind(toKind as OutputCable['to_kind'])
}
