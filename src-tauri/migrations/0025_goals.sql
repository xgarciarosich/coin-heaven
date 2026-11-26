-- Savings goals, tied to the lines of the net-worth sheet.
--
-- A goal sets money aside: part of a line (an earmark), or all of it. The
-- same money cannot be set aside twice, which is checked when a goal is
-- saved; a goal that is done or archived lets its money go again.
--
-- Lines are identified by their asset class and label, because a line is
-- written again on every net-worth date: "Savings account" in "cash" is the
-- same pocket in March and in June.
CREATE TABLE goal (
    id           INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    target_minor INTEGER NOT NULL CHECK (target_minor > 0),
    target_on    TEXT    CHECK (target_on IS NULL OR
                                target_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    -- 'balance': what is in the lines now counts. 'contributions': only what
    -- was added since the goal started.
    basis        TEXT    NOT NULL DEFAULT 'balance'
                         CHECK (basis IN ('balance','contributions')),
    start_on     TEXT    NOT NULL DEFAULT (date('now')),
    status       TEXT    NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active','done','archived')),
    -- A deposit for a property being considered in Opportunities.
    deal_id      INTEGER REFERENCES deal(id) ON DELETE SET NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE goal_line (
    goal_id       INTEGER NOT NULL REFERENCES goal(id) ON DELETE CASCADE,
    bucket        TEXT    NOT NULL,
    label         TEXT    NOT NULL,
    -- NULL: the whole line belongs to the goal.
    earmark_minor INTEGER CHECK (earmark_minor IS NULL OR earmark_minor > 0),
    PRIMARY KEY (goal_id, bucket, label)
) WITHOUT ROWID;
