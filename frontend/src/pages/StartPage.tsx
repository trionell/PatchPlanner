import '@fontsource-variable/familjen-grotesk'
import { Cable } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { loginUrl } from '../api/auth'
import { DeskDemo } from '../components/start/DeskDemo'
import { LightingDemo } from '../components/start/LightingDemo'
import { PatchDemo } from '../components/start/PatchDemo'
import { RentalDemo } from '../components/start/RentalDemo'
import { Section } from '../components/start/Section'
import { StagePlotDemo } from '../components/start/StagePlotDemo'
import '../components/start/start.css'

/*
 * The signed-out marketing page, and it is **outside the design language**
 * (design/audit.md Part 2b). It shares the brand mark, the amber accent and the
 * dark ground with the application, and nothing else. A landing page must be
 * memorable to someone who has never seen the product; the application must
 * disappear behind the patch. So do not "converge" this file.
 *
 * What it says has to be true (openspec/specs/start-page): name only what the app
 * does, and keep "free right now" in step with section 7 of the terms.
 */

const CONTACT = 'info@patchplanner.net'

const ALSO: [title: string, text: string][] = [
  ['Invite with a link', 'Send a link and choose whether the person can edit or only look. They sign in and land in the event.'],
  ['Works on your phone', 'Look up a channel or fix a patch from the stage, in a layout made for small screens.'],
  ['Paper for load-in', 'The audio plan as one PDF, with the patch, the rig and a drawing where each cable can be followed.'],
  ['Find the dead line', 'Follow any channel from the source to the desk, or from the desk to the speaker. Gaps are marked.'],
  ['Your own gear', 'Keep a list of what you own. It goes on the plan and stays off the rental order.'],
  ['Your own words', 'Set up connectors, cable types and colours the way your crew says them. New events start from that.'],
]

function SignIn() {
  return <a className="sp-btn" href={loginUrl}>Sign in with Google</a>
}

export function StartPage() {
  const [paused, setPaused] = useState(false)
  return (
    <div className="sp-page">
      <header className="sp-header">
        <div className="sp-wrap">
          <div className="sp-brand">
            <span className="sp-mark"><Cable aria-hidden="true" strokeWidth={2.4} /></span>
            PatchPlanner
          </div>
          <nav aria-label="On this page">
            <a href="#plotting">Stage plot</a>
            <a href="#lighting">Lighting</a>
            <a href="#order">Rental order</a>
            <a href="#desk">Desk files</a>
          </nav>
          <SignIn />
        </div>
      </header>

      <main className={paused ? 'sp-still' : undefined}>
        <Section art="cables" className="sp-hero">
          <div className="sp-top">
            <h1>Patch the whole show before you touch a cable.</h1>
            <div>
              <p>
                PatchPlanner keeps the patch, the lighting rig, the stage plot and the rental order
                for a live event in one plan. Change one and the others follow.
              </p>
              <div className="sp-cta">
                <SignIn />
                <span>Open to everyone, and free right now.</span>
              </div>
            </div>
          </div>
          <PatchDemo onPause={setPaused} paused={paused} />
        </Section>

        <Section art="sound" artSide="right" className="sp-alt" id="plotting">
          <div className="sp-two">
            <StagePlotDemo />
            <div className="sp-copy">
              <h2>A stage plot you can measure from.</h2>
              <p>
                Place people, instruments, wedges, risers and truss at their real size. Every item
                has a height, so the front and side views draw themselves.
              </p>
              <p>Export a PDF with all three views to one scale and a list of what goes where.</p>
            </div>
          </div>
        </Section>

        <Section art="rays" artSide="left" id="lighting">
          <div className="sp-two sp-copy-first">
            <div className="sp-copy">
              <h2>Hang twelve fixtures, get twelve addresses.</h2>
              <p>
                Add fixtures to a truss in one go. PatchPlanner gives them DMX addresses and fixture
                IDs in order, and flags two that share a number.
              </p>
              <p>Pick the mode and the channel count comes with it.</p>
            </div>
            <LightingDemo />
          </div>
        </Section>

        <Section art="coil" artSide="right" className="sp-alt" id="order">
          <div className="sp-two">
            <RentalDemo />
            <div className="sp-copy">
              <h2>The order writes itself, and speaks up.</h2>
              <p>
                Every mic, stand, cable and fixture in the plan is counted. Ask for more than the
                supplier has, and the line says so before you send it.
              </p>
              <p>
                Prices follow your supplier&apos;s rate for the number of days. Bring in their price
                list as a spreadsheet, then send the order as PDF or Excel.
              </p>
            </div>
          </div>
        </Section>

        <Section art="eq" artSide="left" id="desk">
          <div className="sp-two sp-copy-first">
            <div className="sp-copy">
              <h2>Walk up to a desk that already knows the show.</h2>
              <p>
                Names, colours, 48 V, stereo pairs, groups and routing go into a file the desk
                loads. Before the download you see anything that will not fit.
              </p>
            </div>
            <div><DeskDemo /></div>
          </div>
        </Section>

        <Section>
          <h2>Then bring the crew.</h2>
          <div className="sp-also">
            {ALSO.map(([title, text]) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section art="cables" className="sp-end">
          <div>
            <h2>Plan your next show here.</h2>
            <p>
              All you need is a Google account. Nothing is charged unless you choose a paid plan,
              and there are none today.
            </p>
          </div>
          <SignIn />
        </Section>
      </main>

      <footer className="sp-footer">
        <div className="sp-wrap">
          <span>PatchPlanner</span>
          <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </div>
      </footer>
    </div>
  )
}
