import type { AccountSummary, SharedEvent } from '../api/account'
import { formatLegalDate } from './legalMarkdown'

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The confirm's button: Slice 60's label, so the admin's confirm and your own read alike. */
export function selfDeleteLabel(s: Pick<AccountSummary, 'events'>): string {
  return s.events > 0 ? `Delete account and ${plural(s.events, 'event')}` : 'Delete account'
}

/** What the confirm's opening sentence counts after the email; null when the account owns nothing. */
export function ownsSentence(s: Pick<AccountSummary, 'events' | 'inventories'>): string | null {
  return s.events + s.inventories > 0
    ? `everything it owns: ${plural(s.events, 'event')} and ${plural(s.inventories, 'inventory', 'inventories')}`
    : null
}

/** The shared-events sentence, or null when nothing is shared. */
export function sharedSentence(s: Pick<AccountSummary, 'sharedEvents' | 'sharedWith'>): string | null {
  const n = s.sharedEvents.length
  if (n === 0) return null
  const lose = s.sharedWith === 1 ? 'loses' : 'lose'
  return `${n} of those events ${n === 1 ? 'is' : 'are'} shared, so ${plural(s.sharedWith, 'other person', 'other people')} ${lose} ${n === 1 ? 'it' : 'them'} too:`
}

/** The owned events nobody else is in: counted, never named. Null when there are none or none is shared. */
export function unsharedSentence(s: Pick<AccountSummary, 'events' | 'sharedEvents'>): string | null {
  const rest = s.events - s.sharedEvents.length
  if (s.sharedEvents.length === 0 || rest <= 0) return null
  return rest === 1 ? 'The other event is not shared.' : `The other ${rest} are not shared.`
}

/** The events you leave, or null when you are a member of none. */
export function memberSentence(s: Pick<AccountSummary, 'memberOf'>): string | null {
  if (s.memberOf === 0) return null
  return s.memberOf === 1
    ? 'You also leave 1 event another person owns. What you changed in it stays.'
    : `You also leave ${s.memberOf} events other people own. What you changed in them stays.`
}

/** A member by name, or by email when there is none. */
export function memberNames(event: SharedEvent): string {
  return event.members.map((m) => m.name.trim() || m.email).join(', ')
}

export function eventDate(event: SharedEvent): string {
  return event.startDate ? formatLegalDate(event.startDate) : 'No date'
}

/** The account card's count, before anything is clicked. */
export function deleteCardSentence(s: AccountSummary): string {
  const owns =
    s.events + s.inventories > 0
      ? `This deletes your account, the ${plural(s.events, 'event')} you own and your ${plural(s.inventories, 'inventory', 'inventories')}.`
      : 'This deletes your account. You own no events and no inventories.'
  const shared =
    s.sharedEvents.length > 0
      ? ` ${s.sharedEvents.length} of those events ${s.sharedEvents.length === 1 ? 'is' : 'are'} shared with ${plural(s.sharedWith, 'other person', 'other people')}, who lose ${s.sharedEvents.length === 1 ? 'it' : 'them'} too.`
      : s.events > 0
        ? ' None of your events is shared.'
        : ''
  const leave =
    s.memberOf === 0 ? '' : s.memberOf === 1 ? ' You leave the 1 event another person owns.' : ` You leave the ${s.memberOf} events other people own.`
  return owns + shared + leave
}

/** The note `/login` shows after a delete: `?deleted=<events>,<inventories>`. */
export function deletedNote(param: string): string {
  const [events, inventories] = param.split(',').map((x) => Number(x) || 0)
  if (events + inventories === 0) return 'Your account is deleted. You are signed out.'
  return `Your account is deleted, with ${plural(events, 'event')} and ${plural(inventories, 'inventory', 'inventories')}. You are signed out.`
}
