-- Slice 62 review: a link locked to an email is the guard for a leaked link,
-- and an email Google does not vouch for could be anyone's (Slice 60's rule).
-- The join happens outside the sign-in that saw Google's answer, so the answer
-- is kept. Written at every sign-in; 0 until then.
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
