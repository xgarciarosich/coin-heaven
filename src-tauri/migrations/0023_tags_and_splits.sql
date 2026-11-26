-- Tags, and transactions split across categories.
--
-- A tag is a label that cuts across categories: "Holiday", "Work expense",
-- "Wedding". A transaction can carry any number of them.
CREATE TABLE tag (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL COLLATE NOCASE UNIQUE
                       CHECK (length(trim(name)) BETWEEN 1 AND 40),
    color      TEXT,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE txn_tag (
    txn_id INTEGER NOT NULL REFERENCES txn(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    PRIMARY KEY (txn_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX ix_txn_tag_tag ON txn_tag (tag_id);

-- A split divides one bank line into parts that each have their own
-- category: a supermarket receipt that was half food and half household. The
-- bank line itself stays exactly as imported, so dedupe and "undo import"
-- keep working; the parts always add up to it (checked when they are saved).
CREATE TABLE txn_split (
    id           INTEGER PRIMARY KEY,
    txn_id       INTEGER NOT NULL REFERENCES txn(id) ON DELETE CASCADE,
    amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
    category_id  INTEGER REFERENCES pl_category(id) ON DELETE SET NULL,
    note         TEXT,
    sort_order   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_txn_split_txn ON txn_split (txn_id);

-- Every figure reads this view, so a split is counted here once: a split
-- transaction becomes one row per part, under the part's category (or the
-- transaction's own when the part has none). Refunds booked against a split
-- bill are netted on its first part. Rows still carry the transaction's id,
-- so anything per transaction sums by id.
DROP VIEW IF EXISTS v_txn_net;

CREATE VIEW v_txn_net AS
WITH refunds AS (
    SELECT parent_txn_id AS id, SUM(amount_minor) AS minor
    FROM txn
    WHERE link_kind = 'reimbursement' AND parent_txn_id IS NOT NULL
    GROUP BY parent_txn_id
),
first_part AS (
    SELECT txn_id, MIN(id) AS part_id
    FROM txn_split GROUP BY txn_id
)
SELECT e.id,
       e.account_id,
       e.booked_on,
       e.currency,
       e.project_id,
       e.effective_category_id,
       e.amount_minor AS gross_minor,
       e.amount_minor + COALESCE(r.minor, 0) AS net_minor
FROM v_txn_effective e
JOIN txn t ON t.id = e.id
LEFT JOIN refunds r ON r.id = e.id
LEFT JOIN pl_category k ON k.id = e.effective_category_id
WHERE t.is_neutral_transfer = 0
  AND COALESCE(k.kind, 'expense') <> 'neutral'
  AND NOT (t.parent_txn_id IS NOT NULL AND t.link_kind = 'reimbursement')
  AND NOT EXISTS (SELECT 1 FROM txn_split s WHERE s.txn_id = t.id)
UNION ALL
SELECT e.id,
       e.account_id,
       e.booked_on,
       e.currency,
       e.project_id,
       COALESCE(s.category_id, e.effective_category_id) AS effective_category_id,
       s.amount_minor AS gross_minor,
       s.amount_minor + CASE WHEN s.id = f.part_id
                             THEN COALESCE(r.minor, 0) ELSE 0 END AS net_minor
FROM txn_split s
JOIN v_txn_effective e ON e.id = s.txn_id
JOIN txn t ON t.id = s.txn_id
JOIN first_part f ON f.txn_id = s.txn_id
LEFT JOIN refunds r ON r.id = s.txn_id
LEFT JOIN pl_category k ON k.id = COALESCE(s.category_id, e.effective_category_id)
WHERE t.is_neutral_transfer = 0
  AND COALESCE(k.kind, 'expense') <> 'neutral'
  AND NOT (t.parent_txn_id IS NOT NULL AND t.link_kind = 'reimbursement');
