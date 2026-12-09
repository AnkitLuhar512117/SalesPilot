-- The client's own time zone (an IANA name such as Asia/Jerusalem), so invitations can show the meeting time on both sides.
-- Empty means not known yet: invitations then show the organiser's time zone only.
ALTER TABLE accounts ADD COLUMN time_zone text;
