import { Link } from 'react-router'

/** The two legal texts, at the foot of the sidebar and of More (patterns.md §6, §7a). */
export function LegalLinks({ className, linkClassName }: { className?: string; linkClassName?: string }) {
  return (
    <div className={className}>
      <Link to="/terms" className={linkClassName}>
        Terms of Service
      </Link>
      <Link to="/privacy" className={linkClassName}>
        Privacy Policy
      </Link>
    </div>
  )
}
