/** Where a suspended person writes. The terms name the same address. */
export const CONTACT_EMAIL = 'info@patchplanner.net'

const RETRY = 'Sign-in failed — please try again.'

/**
 * The refusal, naming the account that was refused (patterns.md §5). The most common
 * cause of a refusal is signing in with the wrong Google account, and a message that
 * does not say which account cannot tell the person that.
 */
export function LoginRefusal({ error, email }: { error: string; email: string | null }) {
  const who = email ? <b className="font-semibold text-red-200">{email}</b> : 'This Google account'
  if (error === 'not_allowed') {
    return (
      <>
        Sign-up is closed, and {who} is not on the list. If you meant to use another Google account, sign in with
        that one.
      </>
    )
  }
  if (error === 'suspended') {
    return (
      <>
        {who} is suspended and cannot sign in. If you think this is a mistake, write to {CONTACT_EMAIL}.
      </>
    )
  }
  return <>{RETRY}</>
}
