# event-invites Specification

## Purpose
Lets an owner or contributor bring anyone onto an event with a link they copy and
send themselves, and lets the person who opens it sign in and join in one press.
## Requirements
### Requirement: A link is made from four choices and shown once

An owner or contributor SHALL be able to make an invite link on an event from:

- **Role**: contributor or viewer. Default contributor. A link SHALL NOT give owner.
- **Expires in**: 1, 7 or 30 days. Default 7.
- **Works**: once, or until it expires. Default once.
- **Only for this email**: optional. When set, only a Google account with that
  email SHALL be able to use the link. A value that is not an email address SHALL
  be refused with "That is not an email address. Leave it empty for anyone with
  the link."

The link SHALL carry an unguessable token of at least 128 random bits. The server
SHALL store only a hash of the token, and SHALL return the full link only in the
response that creates it. The drawer SHALL show the address once, in the new
link's card, as selectable text with **Copy link** (reading **Copied** after a
press) and the sentence "Copy it now. The link is shown only this once." The card
SHALL keep the address until the drawer closes.

An event SHALL hold at most 20 live links; the server SHALL refuse the 21st with
403 and a message naming the limit. A viewer's request to make a link SHALL be
refused.

#### Scenario: Defaults

- **WHEN** a contributor opens the link form and presses **Create link** at once
- **THEN** a contributor link that works once and expires in 7 days is made, and
  its address is shown with **Copy link**

#### Scenario: Shown once

- **WHEN** the drawer is closed and opened again after a link was made
- **THEN** the link's card shows its settings and no address, and no API response
  carries the token

#### Scenario: The cap

- **WHEN** an event holds 20 live links and someone makes another
- **THEN** the server refuses it with 403 and the form shows the message

### Requirement: Live links are listed and revoked by anyone who can share

The drawer SHALL list the event's live links (not expired, not revoked, not used
up) in an *Invite links* section, newest first, each as a card with:

- a title: the locked email, or "Anyone with the link" in quieter ink;
- the role as a chip;
- a line: "Works once" or "Works until it expires"; for an until-expiry link,
  "Used by N" or "Not used yet"; "Expires in N days"; "Made by you" or the
  maker's name.

Owner and contributors SHALL see and revoke every live link, whoever made it.
Revoke SHALL take effect at once with no confirm. A link SHALL keep working after
its maker leaves or is removed. With no live links the section SHALL read "No live
links. A link lets in someone who has never signed in."

A viewer SHALL NOT see the section, and the server SHALL answer a viewer's
request for the list with 403.

#### Scenario: A contributor revokes the owner's link

- **WHEN** a contributor presses Revoke on a link the owner made
- **THEN** the link leaves the list at once, and opening it shows the revoked page

#### Scenario: A viewer asks for the list

- **WHEN** a viewer requests the event's invite links
- **THEN** the server answers 403 and the drawer never shows the section

### Requirement: The landing page answers every link

`/invite/<token>` SHALL be a page outside the app's sign-in gate, on the login
page's ground and brand mark, readable signed out. It SHALL show exactly one of:

- **Live**: "<maker> invited you to <event>", the event's dates, what the role
  can do, and "The link works until <date>." in the neutral note box. A locked
  link adds "It works only for the Google account <masked email>.", the address
  shown with its middle hidden (`to•••@nybergsound.com`). Signed out, the button
  reads **Sign in with Google and join**. Signed in, the page names the account,
  the button reads **Join as a contributor** (or viewer), and a "Not you? Sign in
  with another Google account" link opens Google's chooser.
- **Already a member**: "You are already on <event> as a <role>. This link does
  not change your role. To get more, ask a contributor on the event." with **Open
  the event**. The link is not used up.
- **Expired**: "This link has expired. It stopped working on <date>. Ask the
  person who sent it for a new one."
- **Revoked**: "This link was turned off. Someone on the event revoked it. Ask
  the person who sent it for a new one."
- **Used up**: "This link was already used. It worked once, and someone joined
  with it. If that was not you, ask the person who sent it for a new one."
- **Unknown**: "This link does not work. Check that you copied all of it, or ask
  the person who sent it for a new one."
- **Wrong account** (locked, signed in as another email), in the red box: "This
  link is for <masked email>. You are signed in as <email>." with **Sign in with
  another Google account**.
- **Sign-up closed** (a new account refused), in the red box: "Sign-up is closed,
  and <email> is not on the list. This link still works when sign-up opens, until
  <date>." with **Sign in with another Google account**.

The dead states (expired, revoked, used up, unknown) SHALL NOT name the event or
its inviter. They end with **Go to your events** when signed in, otherwise **Go to
PatchPlanner**.

#### Scenario: Signed out on a live link

- **WHEN** a signed-out person opens a live contributor link
- **THEN** the page names the inviter, the event, its dates and the role, and
  offers **Sign in with Google and join**

#### Scenario: A dead link says nothing about the event

- **WHEN** anyone opens an expired link
- **THEN** the page says it expired and when, and shows no event name

#### Scenario: Guessing

- **WHEN** a client requests many invite tokens from one address
- **THEN** the requests are rate-limited per address as sign-in is

### Requirement: Sign-in carries the link and the join needs no second press

The landing's sign-in SHALL send the token to the sign-in route, which SHALL keep
it beside the OAuth state for the length of the round trip. After a successful
sign-in the callback SHALL return to the link's page instead of `/`. When the
sign-in was started by the landing's own button on this site, and the account
needs no acceptance, the server SHALL join on the way back and open the event's
Overview. A sign-in started from anywhere else SHALL return to the link's page
and SHALL NOT join: a page on another site must not be able to join a signed-in
visitor with no press.

Signed in without that round trip, the page SHALL show the invite and join only
on **Join as …**: a signed-in person always sees what they are joining first.

#### Scenario: Signed out to joined

- **WHEN** a signed-out person with an account presses **Sign in with Google and
  join** and completes Google sign-in
- **THEN** they land on the event's Overview as a member with the link's role,
  having pressed nothing else

#### Scenario: A sign-in link on another site

- **WHEN** a page on another site sends a signed-in visitor to the sign-in route
  with a link's token
- **THEN** after Google they land on the link's page, not on the event, and are
  not a member until they press **Join as …**

#### Scenario: Signed in

- **WHEN** a signed-in non-member opens a live link
- **THEN** the page shows the invite and joins only when they press **Join as a
  contributor**

### Requirement: Joining by link is checked when it happens

Joining SHALL succeed only while the link is live and, for a locked link, only
when the signed-in account's email equals the locked email (case ignored) and
Google verified that email at the account's latest sign-in. An unverified email
SHALL read as the wrong account, and SHALL NOT create an account through a
locked link. A join
SHALL add the account as a member with the link's role and the link's maker as
the inviter. A once link SHALL be used up by the first join and SHALL admit
nobody after; two joins racing on a once link SHALL admit exactly one, and the other SHALL
be answered with the used-up state, never a server error. An
until-expiry link SHALL count each join. A member or the owner opening a link
SHALL keep their role and SHALL NOT use the link. Joining SHALL require the
account to have accepted the terms in force.

#### Scenario: A once link, twice

- **WHEN** two accounts join with the same once link
- **THEN** the first is a member, and the second sees the used-up page

#### Scenario: Locked to someone else

- **WHEN** an existing account whose email differs from the lock opens a locked
  link
- **THEN** the page shows the wrong-account refusal and joining is refused

#### Scenario: A member opens a link

- **WHEN** a viewer opens a live contributor link to their own event
- **THEN** they stay a viewer and the link's use count does not change

