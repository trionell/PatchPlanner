import { Navigate, useLocation } from 'react-router'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { StartPage } from '../pages/StartPage'
import { AcceptStep } from './AcceptStep'
import { Layout } from './Layout'

/** Root route: signed-out visitors see the public start page at "/" and are
 * bounced to /login from any other path; signed-in visitors who have not accepted
 * the terms in force see the accept step on whatever address they asked for, and
 * everyone else gets the app shell. */
export function RootGate() {
  const { user, isLoading } = useCurrentUser()
  const location = useLocation()

  if (isLoading) return null
  if (!user) {
    return location.pathname === '/' ? <StartPage /> : <Navigate to="/login" replace />
  }
  if (user.needsAcceptance) return <AcceptStep user={user} />
  return <Layout />
}
