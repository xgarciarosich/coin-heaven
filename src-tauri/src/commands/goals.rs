//! Savings goals: a target, an optional date, and the net-worth lines that
//! hold the money for it.
//!
//! Progress is read from the latest net-worth date, so a goal moves when the
//! sheet is updated, like everything else in Net worth. Money is set aside
//! per line, either a fixed amount (an earmark) or the whole line, and the
//! same euro cannot be set aside for two goals.

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use chrono::{Datelike, NaiveDate};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::State;

type LineKey = (String, String);

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GoalLine {
    pub bucket: String,
    pub label: String,
    /// `None`: the whole line.
    pub earmark_minor: Option<i64>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GoalInput {
    pub name: String,
    pub target_minor: i64,
    pub target_on: Option<String>,
    pub basis: String,
    pub lines: Vec<GoalLine>,
    #[serde(default)]
    pub deal_id: Option<i64>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: i64,
    pub name: String,
    pub target_minor: i64,
    pub target_on: Option<String>,
    pub basis: String,
    pub start_on: String,
    pub status: String,
    pub deal_id: Option<i64>,
    pub lines: Vec<GoalLine>,
    /// What counts toward the goal now.
    pub saved_minor: i64,
    /// Saved over target, in basis points, capped at 100%.
    pub progress_bps: i64,
    /// What is still to put by; 0 once reached.
    pub left_minor: i64,
    /// What a month it takes to arrive on the date, when there is one and
    /// it is still ahead.
    pub per_month_minor: Option<i64>,
}

/// A line of the latest sheet that money can be set aside from.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LineOption {
    pub bucket: String,
    pub class_name: String,
    pub label: String,
    pub value_minor: i64,
    /// What no active goal has set aside yet.
    pub free_minor: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GoalBook {
    pub goals: Vec<Goal>,
    pub lines: Vec<LineOption>,
    /// The net-worth date progress is read from.
    pub as_of: Option<String>,
}

/* --------------------------------------------------------------- reading */

/// What each line is worth (net of a loan on it) on a net-worth date. Only
/// what is owned can be set aside: debt classes are left out.
fn values_on(c: &rusqlite::Connection, snapshot: i64) -> AppResult<HashMap<LineKey, i64>> {
    let mut stmt = c.prepare(
        "SELECT l.bucket, l.label, SUM(l.gross_value_minor - l.debt_minor)
         FROM wealth_line l JOIN asset_class k ON k.key = l.bucket
         WHERE l.snapshot_id = ?1 AND k.kind <> 'liability'
         GROUP BY l.bucket, l.label",
    )?;
    let mut out = HashMap::new();
    let mut q = stmt.query([snapshot])?;
    while let Some(r) = q.next()? {
        out.insert((r.get(0)?, r.get(1)?), r.get::<_, i64>(2)?.max(0));
    }
    Ok(out)
}

fn latest(c: &rusqlite::Connection) -> AppResult<Option<(i64, String)>> {
    Ok(c.query_row(
        "SELECT id, taken_on FROM wealth_snapshot ORDER BY taken_on DESC LIMIT 1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()?)
}

/// The sheet a goal started from: the last one on or before its start, or
/// the first one there is.
fn start_snapshot(c: &rusqlite::Connection, start_on: &str) -> AppResult<Option<i64>> {
    let before: Option<i64> = c
        .query_row(
            "SELECT id FROM wealth_snapshot WHERE taken_on <= ?1 ORDER BY taken_on DESC LIMIT 1",
            [start_on],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match before {
        Some(id) => Some(id),
        None => c
            .query_row(
                "SELECT id FROM wealth_snapshot ORDER BY taken_on LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?,
    })
}

fn amount_in(lines: &[GoalLine], values: &HashMap<LineKey, i64>) -> i64 {
    lines
        .iter()
        .map(|l| {
            let v = values
                .get(&(l.bucket.clone(), l.label.clone()))
                .copied()
                .unwrap_or(0);
            l.earmark_minor.map_or(v, |e| e.min(v))
        })
        .sum()
}

fn lines_of(c: &rusqlite::Connection, goal: i64) -> AppResult<Vec<GoalLine>> {
    let mut stmt = c.prepare(
        "SELECT bucket, label, earmark_minor FROM goal_line WHERE goal_id = ?1
         ORDER BY bucket, label",
    )?;
    let rows = stmt
        .query_map([goal], |r| {
            Ok(GoalLine {
                bucket: r.get(0)?,
                label: r.get(1)?,
                earmark_minor: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Whole months from `today` to `on`, at least one.
fn months_until(today: NaiveDate, on: NaiveDate) -> i64 {
    let m = (on.year() - today.year()) * 12 + on.month() as i32 - today.month() as i32;
    i64::from(m.max(1))
}

pub fn book(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<GoalBook> {
    let now = latest(c)?;
    let values = match &now {
        Some((id, _)) => values_on(c, *id)?,
        None => HashMap::new(),
    };

    let mut goals = Vec::new();
    {
        let mut stmt = c.prepare(
            "SELECT id, name, target_minor, target_on, basis, start_on, status, deal_id
             FROM goal ORDER BY status = 'active' DESC, COALESCE(target_on, '9999'), id",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<i64>>(7)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (id, name, target, target_on, basis, start_on, status, deal_id) in rows {
            let lines = lines_of(c, id)?;
            let current = amount_in(&lines, &values);
            let saved = if basis == "contributions" {
                let start = match start_snapshot(c, &start_on)? {
                    Some(s) => amount_in(&lines, &values_on(c, s)?),
                    None => current,
                };
                (current - start).max(0)
            } else {
                current
            };
            let left = (target - saved).max(0);
            let per_month = target_on
                .as_deref()
                .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
                .filter(|d| *d > today && left > 0)
                .map(|d| (left + months_until(today, d) - 1) / months_until(today, d));
            goals.push(Goal {
                id,
                name,
                target_minor: target,
                target_on,
                basis,
                start_on,
                status,
                deal_id,
                lines,
                saved_minor: saved,
                progress_bps: (saved * 10_000 / target).min(10_000),
                left_minor: left,
                per_month_minor: per_month,
            });
        }
    }

    // What every line has left once the active goals have taken their part.
    let claimed = claims(c, None, &values)?;
    let mut lines = Vec::new();
    if let Some((id, _)) = &now {
        let mut stmt = c.prepare(
            "SELECT l.bucket, k.name, l.label
             FROM wealth_line l JOIN asset_class k ON k.key = l.bucket
             WHERE l.snapshot_id = ?1 AND k.kind <> 'liability'
             GROUP BY l.bucket, l.label ORDER BY k.sort_order, l.label",
        )?;
        let rows = stmt
            .query_map([id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (bucket, class_name, label) in rows {
            let key = (bucket.clone(), label.clone());
            let value = values.get(&key).copied().unwrap_or(0);
            lines.push(LineOption {
                bucket,
                class_name,
                label,
                value_minor: value,
                free_minor: (value - claimed.get(&key).copied().unwrap_or(0)).max(0),
            });
        }
    }
    Ok(GoalBook {
        goals,
        lines,
        as_of: now.map(|(_, d)| d),
    })
}

/// What the active goals (other than `except`) hold of each line.
fn claims(
    c: &rusqlite::Connection,
    except: Option<i64>,
    values: &HashMap<LineKey, i64>,
) -> AppResult<HashMap<LineKey, i64>> {
    let mut stmt = c.prepare(
        "SELECT gl.bucket, gl.label, gl.earmark_minor FROM goal_line gl
         JOIN goal g ON g.id = gl.goal_id
         WHERE g.status = 'active' AND g.id <> COALESCE(?1, -1)",
    )?;
    let mut out: HashMap<LineKey, i64> = HashMap::new();
    let mut q = stmt.query([except])?;
    while let Some(r) = q.next()? {
        let key: LineKey = (r.get(0)?, r.get(1)?);
        let earmark: Option<i64> = r.get(2)?;
        // A whole line is all of it, whatever it is worth today.
        let amount = earmark.unwrap_or_else(|| values.get(&key).copied().unwrap_or(i64::MAX / 4));
        *out.entry(key).or_default() += amount;
    }
    Ok(out)
}

/* --------------------------------------------------------------- writing */

pub fn save(c: &rusqlite::Connection, id: Option<i64>, g: &GoalInput) -> AppResult<i64> {
    let name = g.name.trim();
    if name.is_empty() {
        return Err(AppError::Invalid("a goal needs a name".into()));
    }
    if g.target_minor <= 0 {
        return Err(AppError::Invalid("a goal needs an amount to reach".into()));
    }
    if !matches!(g.basis.as_str(), "balance" | "contributions") {
        return Err(AppError::Invalid("unknown way of counting a goal".into()));
    }
    if let Some(d) = g.target_on.as_deref() {
        NaiveDate::parse_from_str(d, "%Y-%m-%d")
            .map_err(|_| AppError::Invalid("date must be YYYY-MM-DD".into()))?;
    }
    // The same money cannot go to two goals.
    if let Some((snap, _)) = latest(c)? {
        let values = values_on(c, snap)?;
        let taken = claims(c, id, &values)?;
        for l in &g.lines {
            let key = (l.bucket.clone(), l.label.clone());
            let value = values.get(&key).copied().unwrap_or(0);
            let others = taken.get(&key).copied().unwrap_or(0);
            let wants = l.earmark_minor.unwrap_or(value);
            if others > 0 && (l.earmark_minor.is_none() || others + wants > value) {
                return Err(AppError::Invalid(
                    "that money is already set aside for another goal".into(),
                ));
            }
        }
    }
    let tx = c.unchecked_transaction()?;
    let id = match id {
        Some(id) => {
            let n = tx.execute(
                "UPDATE goal SET name = ?1, target_minor = ?2, target_on = ?3, basis = ?4,
                        deal_id = ?5 WHERE id = ?6",
                rusqlite::params![name, g.target_minor, g.target_on, g.basis, g.deal_id, id],
            )?;
            if n == 0 {
                return Err(AppError::Invalid("that goal no longer exists".into()));
            }
            tx.execute("DELETE FROM goal_line WHERE goal_id = ?1", [id])?;
            id
        }
        None => {
            tx.execute(
                "INSERT INTO goal (name, target_minor, target_on, basis, deal_id)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![name, g.target_minor, g.target_on, g.basis, g.deal_id],
            )?;
            tx.last_insert_rowid()
        }
    };
    for l in &g.lines {
        tx.execute(
            "INSERT OR REPLACE INTO goal_line (goal_id, bucket, label, earmark_minor)
             VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![id, l.bucket, l.label, l.earmark_minor.filter(|e| *e > 0)],
        )?;
    }
    tx.commit()?;
    Ok(id)
}

#[tauri::command]
pub fn goal_list(state: State<'_, AppState>) -> AppResult<GoalBook> {
    let today = chrono::Local::now().date_naive();
    state.db()?.with(|c| book(c, today))
}

#[tauri::command]
pub fn goal_save(state: State<'_, AppState>, id: Option<i64>, goal: GoalInput) -> AppResult<i64> {
    let id = state.db()?.with(|c| save(c, id, &goal))?;
    state.backup.mark_dirty();
    Ok(id)
}

/// Mark a goal reached, archive it, or bring it back. A goal that is not
/// active lets go of the money it set aside.
#[tauri::command]
pub fn goal_set_status(state: State<'_, AppState>, id: i64, status: String) -> AppResult<()> {
    if !matches!(status.as_str(), "active" | "done" | "archived") {
        return Err(AppError::Invalid("unknown goal status".into()));
    }
    state.db()?.with(|c| {
        c.execute(
            "UPDATE goal SET status = ?1 WHERE id = ?2",
            rusqlite::params![status, id],
        )?;
        Ok(())
    })?;
    state.backup.mark_dirty();
    Ok(())
}

#[tauri::command]
pub fn goal_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state
        .db()?
        .with(|c| Ok(c.execute("DELETE FROM goal WHERE id = ?1", [id])?))?;
    state.backup.mark_dirty();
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

    fn sheet(c: &rusqlite::Connection, on: &str, savings: i64, fund: i64) -> AppResult<()> {
        c.execute("INSERT INTO wealth_snapshot (taken_on) VALUES (?1)", [on])?;
        let id = c.last_insert_rowid();
        let bucket: String = c.query_row(
            "SELECT key FROM asset_class WHERE kind = 'liquid' ORDER BY sort_order LIMIT 1",
            [],
            |r| r.get(0),
        )?;
        for (label, v) in [("Savings", savings), ("Fund", fund)] {
            c.execute(
                "INSERT INTO wealth_line (snapshot_id, bucket, label, gross_value_minor)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![id, bucket, label, v],
            )?;
        }
        Ok(())
    }

    fn input(name: &str, target: i64, basis: &str, lines: Vec<GoalLine>) -> GoalInput {
        GoalInput {
            name: name.into(),
            target_minor: target,
            target_on: Some("2027-06-30".into()),
            basis: basis.into(),
            lines,
            deal_id: None,
        }
    }

    fn line(c: &rusqlite::Connection, label: &str, earmark: Option<i64>) -> GoalLine {
        let bucket: String = c
            .query_row(
                "SELECT key FROM asset_class WHERE kind = 'liquid' ORDER BY sort_order LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        GoalLine {
            bucket,
            label: label.into(),
            earmark_minor: earmark,
        }
    }

    #[test]
    fn progress_reads_the_latest_sheet_and_the_date_sets_a_monthly_pace() {
        let (_d, db) = db();
        db.with(|c| {
            sheet(c, "2026-06-30", 1_000_000, 500_000)?;
            let id = save(
                c,
                None,
                &input("Car", 2_000_000, "balance", vec![line(c, "Savings", None)]),
            )?;
            let today = NaiveDate::from_ymd_opt(2026, 7, 15).unwrap();
            let g = book(c, today)?
                .goals
                .into_iter()
                .find(|g| g.id == id)
                .unwrap();
            assert_eq!(g.saved_minor, 1_000_000);
            assert_eq!(g.progress_bps, 5_000);
            // €10,000 to go over 11 months, rounded up.
            assert_eq!(g.per_month_minor, Some(90_910));

            // A new sheet moves the goal.
            sheet(c, "2026-09-30", 1_500_000, 500_000)?;
            let g = book(c, today)?
                .goals
                .into_iter()
                .find(|g| g.id == id)
                .unwrap();
            assert_eq!(g.saved_minor, 1_500_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn contributions_count_only_what_was_added_since_the_start() {
        let (_d, db) = db();
        db.with(|c| {
            sheet(c, "2020-01-31", 1_000_000, 0)?;
            let id = save(
                c,
                None,
                &input(
                    "Trip",
                    500_000,
                    "contributions",
                    vec![line(c, "Savings", None)],
                ),
            )?;
            // Started today: the 2020 sheet is the one it starts from.
            sheet(c, "2099-01-31", 1_300_000, 0)?;
            let g = book(c, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap())?
                .goals
                .into_iter()
                .find(|g| g.id == id)
                .unwrap();
            assert_eq!(g.saved_minor, 300_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn the_same_money_cannot_be_set_aside_twice_until_a_goal_lets_go() {
        let (_d, db) = db();
        db.with(|c| {
            sheet(c, "2026-06-30", 1_000_000, 500_000)?;
            let a = save(
                c,
                None,
                &input(
                    "A",
                    600_000,
                    "balance",
                    vec![line(c, "Savings", Some(600_000))],
                ),
            )?;
            // 600 + 400 of a 1,000 line fits; 600 + 500 does not.
            assert!(
                save(
                    c,
                    None,
                    &input(
                        "B",
                        400_000,
                        "balance",
                        vec![line(c, "Savings", Some(400_000))]
                    )
                )
                .is_ok()
            );
            assert!(
                save(
                    c,
                    None,
                    &input(
                        "C",
                        100_000,
                        "balance",
                        vec![line(c, "Savings", Some(100_000))]
                    )
                )
                .is_err()
            );
            // Nor can a line someone already earmarked be taken whole.
            assert!(
                save(
                    c,
                    None,
                    &input("D", 100_000, "balance", vec![line(c, "Savings", None)])
                )
                .is_err()
            );
            // Editing a goal does not count its own earmark against itself.
            assert!(
                save(
                    c,
                    Some(a),
                    &input(
                        "A",
                        600_000,
                        "balance",
                        vec![line(c, "Savings", Some(600_000))]
                    )
                )
                .is_ok()
            );
            // Done goals let their money go.
            c.execute("UPDATE goal SET status = 'done'", [])?;
            assert!(
                save(
                    c,
                    None,
                    &input("E", 1_000, "balance", vec![line(c, "Savings", None)])
                )
                .is_ok()
            );
            let free = book(c, NaiveDate::from_ymd_opt(2026, 7, 1).unwrap())?
                .lines
                .into_iter()
                .find(|l| l.label == "Fund")
                .unwrap()
                .free_minor;
            assert_eq!(free, 500_000);
            Ok(())
        })
        .unwrap();
    }
}
