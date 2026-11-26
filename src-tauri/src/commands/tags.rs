//! Tags on transactions, and transactions split across categories.
//!
//! A tag cuts across categories ("Holiday", "Work expense"); a split divides
//! one bank line into parts with their own category. Neither touches the
//! bank line itself, so imports, dedupe and "undo import" are unaffected; the
//! figures pick splits up through `v_txn_net`.

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub color: Option<String>,
    pub txn_count: i64,
}

#[tauri::command]
pub fn tag_list(state: State<'_, AppState>) -> AppResult<Vec<Tag>> {
    state.db()?.with(list)
}

pub fn list(c: &rusqlite::Connection) -> AppResult<Vec<Tag>> {
    let mut stmt = c.prepare(
        "SELECT g.id, g.name, g.color, (SELECT count(*) FROM txn_tag x WHERE x.tag_id = g.id)
         FROM tag g ORDER BY g.name COLLATE NOCASE",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Tag {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                txn_count: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Create a tag, or rename / recolour one. Returns its id. A name that is
/// already taken (in any letter case) returns the existing tag rather than
/// failing, so typing "holiday" when "Holiday" exists just uses it.
#[tauri::command]
pub fn tag_save(
    state: State<'_, AppState>,
    id: Option<i64>,
    name: String,
    color: Option<String>,
) -> AppResult<i64> {
    let out = state.db()?.with(|c| save(c, id, &name, color.as_deref()))?;
    state.backup.mark_dirty();
    Ok(out)
}

pub fn save(
    c: &rusqlite::Connection,
    id: Option<i64>,
    name: &str,
    color: Option<&str>,
) -> AppResult<i64> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::Invalid("a tag needs a name".into()));
    }
    if name.chars().count() > 40 {
        return Err(AppError::Invalid(
            "a tag name can be at most 40 characters".into(),
        ));
    }
    let existing: Option<i64> = rusqlite::OptionalExtension::optional(c.query_row(
        "SELECT id FROM tag WHERE name = ?1 COLLATE NOCASE",
        [name],
        |r| r.get(0),
    ))?;
    match id {
        None => {
            if let Some(e) = existing {
                return Ok(e);
            }
            c.execute(
                "INSERT INTO tag (name, color) VALUES (?1, ?2)",
                rusqlite::params![name, color],
            )?;
            Ok(c.last_insert_rowid())
        }
        Some(id) => {
            if existing.is_some_and(|e| e != id) {
                return Err(AppError::Invalid(
                    "there is already a tag with that name".into(),
                ));
            }
            let n = c.execute(
                "UPDATE tag SET name = ?1, color = ?2 WHERE id = ?3",
                rusqlite::params![name, color, id],
            )?;
            if n == 0 {
                return Err(AppError::Invalid("that tag no longer exists".into()));
            }
            Ok(id)
        }
    }
}

/// Delete a tag. The transactions it was on stay; they just lose the label.
#[tauri::command]
pub fn tag_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state
        .db()?
        .with(|c| Ok(c.execute("DELETE FROM tag WHERE id = ?1", [id])?))?;
    state.backup.mark_dirty();
    Ok(())
}

/// Put a tag on (or take it off) a set of transactions.
#[tauri::command]
pub fn txn_tag_set(
    state: State<'_, AppState>,
    ids: Vec<i64>,
    tag_id: i64,
    on: bool,
) -> AppResult<()> {
    state.db()?.with(|c| set_tag(c, &ids, tag_id, on))?;
    state.backup.mark_dirty();
    Ok(())
}

pub fn set_tag(c: &rusqlite::Connection, ids: &[i64], tag_id: i64, on: bool) -> AppResult<()> {
    let tx = c.unchecked_transaction()?;
    {
        let mut stmt = tx.prepare(if on {
            "INSERT OR IGNORE INTO txn_tag (txn_id, tag_id) VALUES (?1, ?2)"
        } else {
            "DELETE FROM txn_tag WHERE txn_id = ?1 AND tag_id = ?2"
        })?;
        for id in ids {
            stmt.execute(rusqlite::params![id, tag_id])
                .map_err(|e| match e {
                    rusqlite::Error::SqliteFailure(f, _)
                        if f.code == rusqlite::ErrorCode::ConstraintViolation =>
                    {
                        AppError::Invalid("that tag no longer exists".into())
                    }
                    other => other.into(),
                })?;
        }
    }
    tx.commit()?;
    Ok(())
}

/* ---------------------------------------------------------------- splits */

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SplitLine {
    pub amount_minor: i64,
    pub category_id: Option<i64>,
    #[serde(default)]
    pub note: Option<String>,
}

#[tauri::command]
pub fn txn_split_get(state: State<'_, AppState>, txn_id: i64) -> AppResult<Vec<SplitLine>> {
    state.db()?.with(|c| split_get(c, txn_id))
}

pub fn split_get(c: &rusqlite::Connection, txn_id: i64) -> AppResult<Vec<SplitLine>> {
    let mut stmt = c.prepare(
        "SELECT amount_minor, category_id, note FROM txn_split
         WHERE txn_id = ?1 ORDER BY sort_order, id",
    )?;
    let rows = stmt
        .query_map([txn_id], |r| {
            Ok(SplitLine {
                amount_minor: r.get(0)?,
                category_id: r.get(1)?,
                note: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Replace a transaction's parts. An empty list removes the split and the
/// transaction counts whole again.
#[tauri::command]
pub fn txn_split_set(
    state: State<'_, AppState>,
    txn_id: i64,
    lines: Vec<SplitLine>,
) -> AppResult<()> {
    state.db()?.with(|c| split_set(c, txn_id, &lines))?;
    state.backup.mark_dirty();
    Ok(())
}

pub fn split_set(c: &rusqlite::Connection, txn_id: i64, lines: &[SplitLine]) -> AppResult<()> {
    let amount: i64 = rusqlite::OptionalExtension::optional(c.query_row(
        "SELECT amount_minor FROM txn WHERE id = ?1",
        [txn_id],
        |r| r.get(0),
    ))?
    .ok_or_else(|| AppError::Invalid("that transaction no longer exists".into()))?;
    if !lines.is_empty() {
        if lines.len() < 2 {
            return Err(AppError::Invalid("a split needs at least two parts".into()));
        }
        if lines.iter().any(|l| l.amount_minor == 0) {
            return Err(AppError::Invalid(
                "every part of a split needs an amount".into(),
            ));
        }
        let sum: i64 = lines.iter().map(|l| l.amount_minor).sum();
        if sum != amount {
            return Err(AppError::Invalid(
                "the parts of a split must add up to the transaction".into(),
            ));
        }
    }
    let tx = c.unchecked_transaction()?;
    tx.execute("DELETE FROM txn_split WHERE txn_id = ?1", [txn_id])?;
    for (i, l) in lines.iter().enumerate() {
        let note = l.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
        tx.execute(
            "INSERT INTO txn_split (txn_id, amount_minor, category_id, note, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![txn_id, l.amount_minor, l.category_id, note, i as i64],
        )?;
    }
    // A split is a decision about this line: it no longer waits for review.
    if !lines.is_empty() {
        tx.execute("UPDATE txn SET needs_review = 0 WHERE id = ?1", [txn_id])?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, crate::db::Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::db::Db::open(
            &dir.path().join("t.db"),
            &secrecy::SecretString::from("0".repeat(64)),
        )
        .unwrap();
        (dir, db)
    }

    fn seed(c: &rusqlite::Connection) -> AppResult<(i64, i64, i64, i64)> {
        c.execute(
            "INSERT INTO account (name, kind, currency) VALUES ('Bank', 'checking', 'EUR')",
            [],
        )?;
        let acct = c.last_insert_rowid();
        let cat = |name: &str| -> AppResult<i64> {
            c.execute(
                "INSERT INTO pl_category (name, kind) VALUES (?1, 'expense')",
                [name],
            )?;
            Ok(c.last_insert_rowid())
        };
        let food = cat("Food test")?;
        let home = cat("Home test")?;
        c.execute(
            "INSERT INTO txn (account_id, booked_on, amount_minor, description_raw,
                              description_norm, dedupe_hash, category_override_id)
             VALUES (?1, '2026-02-03', -10000, 'SUPERMARKET', 'SUPERMARKET', 'h1', ?2)",
            rusqlite::params![acct, food],
        )?;
        Ok((acct, c.last_insert_rowid(), food, home))
    }

    fn by_cat(c: &rusqlite::Connection) -> Vec<(Option<i64>, i64)> {
        let mut s = c
            .prepare(
                "SELECT effective_category_id, SUM(net_minor) FROM v_txn_net
                 GROUP BY effective_category_id ORDER BY effective_category_id",
            )
            .unwrap();
        s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn a_split_is_counted_by_its_parts_and_must_add_up() {
        let (_d, db) = db();
        db.with(|c| {
            let (_acct, t, food, home) = seed(c)?;
            assert_eq!(by_cat(c), vec![(Some(food), -10000)]);

            let part = |a: i64, cat: Option<i64>| SplitLine {
                amount_minor: a,
                category_id: cat,
                note: None,
            };
            // Does not add up, too few parts, a zero part: all refused.
            assert!(split_set(c, t, &[part(-6000, Some(food)), part(-3000, Some(home))]).is_err());
            assert!(split_set(c, t, &[part(-10000, Some(food))]).is_err());
            assert!(split_set(c, t, &[part(-10000, Some(food)), part(0, Some(home))]).is_err());

            split_set(c, t, &[part(-6000, None), part(-4000, Some(home))])?;
            // A part with no category of its own keeps the transaction's.
            assert_eq!(by_cat(c), vec![(Some(food), -6000), (Some(home), -4000)]);
            assert_eq!(split_get(c, t)?.len(), 2);

            // A refund against the split bill is netted once, on the first part.
            c.execute(
                "INSERT INTO txn (account_id, booked_on, amount_minor, description_raw,
                                  description_norm, dedupe_hash, parent_txn_id, link_kind)
                 SELECT account_id, '2026-02-10', 1000, 'REFUND', 'REFUND', 'h2', id,
                        'reimbursement' FROM txn WHERE id = ?1",
                [t],
            )?;
            assert_eq!(by_cat(c), vec![(Some(food), -5000), (Some(home), -4000)]);

            // Removing the split puts the whole line back.
            split_set(c, t, &[])?;
            assert_eq!(by_cat(c), vec![(Some(food), -9000)]);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn tags_are_reused_by_name_and_go_on_and_off() {
        let (_d, db) = db();
        db.with(|c| {
            let (_acct, t, _food, _home) = seed(c)?;
            let a = save(c, None, " Holiday ", None)?;
            assert_eq!(save(c, None, "holiday", None)?, a);
            assert!(save(c, None, "  ", None).is_err());
            let b = save(c, None, "Work", None)?;
            assert!(save(c, Some(b), "HOLIDAY", None).is_err());

            set_tag(c, &[t], a, true)?;
            set_tag(c, &[t], a, true)?; // twice is still once
            assert_eq!(list(c)?.iter().find(|g| g.id == a).unwrap().txn_count, 1);
            set_tag(c, &[t], a, false)?;
            assert_eq!(list(c)?.iter().find(|g| g.id == a).unwrap().txn_count, 0);

            // Deleting the transaction takes its tags and parts with it.
            set_tag(c, &[t], b, true)?;
            c.execute("DELETE FROM txn WHERE id = ?1", [t])?;
            assert_eq!(list(c)?.iter().find(|g| g.id == b).unwrap().txn_count, 0);
            Ok(())
        })
        .unwrap();
    }
}
