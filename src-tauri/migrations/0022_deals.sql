-- Real-estate opportunities: deals being looked at before any money moves.
--
-- A deal is a name, a status and the figures behind it. The figures are kept
-- as one JSON document because the list of recurring costs is open-ended and
-- the numbers are only ever read and written together; every result (cash
-- flow, yields, return) is worked out from them when needed, never stored,
-- so there is nothing to keep in step.
CREATE TABLE deal (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    status      TEXT    NOT NULL DEFAULT 'considering'
                CHECK (status IN ('considering', 'saved', 'discarded')),
    inputs_json TEXT    NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX deal_status ON deal(status);
