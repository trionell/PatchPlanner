import { useReferenceTemplate } from './useReferenceData'
import type { ConnectorOption } from '../components/event/ConnectorProfileEditor'

/**
 * The connectors a catalog profile picks from (device-jacks): the user's own
 * vocabulary template — a catalog belongs to no event — line connectors first,
 * then speaker connectors, each once.
 */
export function useProfileConnectors(): ConnectorOption[] {
  const { options } = useReferenceTemplate()
  const seen = new Set<string>()
  return [...options('preamp_connectors'), ...options('speaker_cable_types')]
    .filter((option) => !seen.has(option.value) && seen.add(option.value))
    .map((option) => ({ value: option.value, label: option.label }))
}
