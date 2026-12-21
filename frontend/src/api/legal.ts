import { get } from './client'

export type LegalDocName = 'terms' | 'privacy'

export interface LegalDoc {
  title: string
  version: number
  /** `YYYY-MM-DD`, UTC. */
  effective: string
  /** The version an account must have accepted today; one less than `version`
   * while a new version waits for its date. */
  inForce: number
  /** Markdown, without the title, the version line or comments. */
  body: string
  /** This version's change note, item by item; empty when there is none. */
  changes: string[]
}

export const legalTitles: Record<LegalDocName, string> = { terms: 'Terms of Service', privacy: 'Privacy Policy' }

export const getLegalDoc = (name: LegalDocName, signal?: AbortSignal) => get<LegalDoc>(`/legal/${name}`, signal)
