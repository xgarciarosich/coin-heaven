-- Notes about your money that were dismissed, and with which numbers.
--
-- A dismissal covers the figures that were on the note (its fingerprint),
-- not the subject for ever: when the figures change, the note comes back.
CREATE TABLE insight_dismissed (
    kind         TEXT NOT NULL,
    subject      TEXT NOT NULL,
    fingerprint  TEXT NOT NULL,
    dismissed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    PRIMARY KEY (kind, subject)
) WITHOUT ROWID;
