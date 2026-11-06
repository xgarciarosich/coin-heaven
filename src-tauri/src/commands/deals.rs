//! Real-estate opportunities: look at a deal, keep it or put it aside.
//!
//! The figures of a deal are stored as entered; what they come to is worked
//! out by [`crate::deals`] each time, so a list of deals can never show
//! numbers that disagree with the editor.

use crate::deals::{self, DealInputs, DealResult};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::State;

const MAX_NAME_CHARS: usize = 120;
const MAX_NOTES_CHARS: usize = 5_000;
const TARGETS_KEY: &str = "deals.targets";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Deal {
    pub id: i64,
    pub name: String,
    /// "considering", "saved" or "discarded".
    pub status: String,
    pub inputs: DealInputs,
    /// `None` when the figures cannot be worked out (a half-filled deal).
    pub result: Option<DealResult>,
    pub updated_at: String,
}

/// What a deal has to reach to count as good, in the person's own terms.
/// Shown as green/amber/red beside each yardstick.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Targets {
    pub net_yield_bps: i64,
    pub cash_on_cash_bps: i64,
    pub cashflow_monthly_minor: i64,
    pub dscr_x100: i64,
    pub irr_bps: i64,
}

impl Default for Targets {
    fn default() -> Self {
        Targets {
            net_yield_bps: 500,
            cash_on_cash_bps: 600,
            cashflow_monthly_minor: 0,
            dscr_x100: 125,
            irr_bps: 800,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DealBook {
    pub deals: Vec<Deal>,
    pub targets: Targets,
}

fn check_name(name: &str) -> AppResult<String> {
    let n = name.trim();
    if n.is_empty() {
        return Err(AppError::Invalid("a deal needs a name".into()));
    }
    if n.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Invalid("a deal's name is too long".into()));
    }
    Ok(n.to_string())
}

fn check_status(s: &str) -> AppResult<()> {
    if matches!(s, "considering" | "saved" | "discarded") {
        Ok(())
    } else {
        Err(AppError::Invalid(
            "a deal is being considered, saved or discarded".into(),
        ))
    }
}

fn read_targets(c: &rusqlite::Connection) -> Targets {
    c.query_row(
        "SELECT value_json FROM app_setting WHERE key = ?1",
        [TARGETS_KEY],
        |r| r.get::<_, String>(0),
    )
    .ok()
    .and_then(|j| serde_json::from_str(&j).ok())
    .unwrap_or_default()
}

pub fn list(c: &rusqlite::Connection) -> AppResult<DealBook> {
    let mut stmt = c.prepare(
        "SELECT id, name, status, inputs_json, updated_at FROM deal
         ORDER BY updated_at DESC, id DESC",
    )?;
    let mut deals = Vec::new();
    let mut rows = stmt.query([])?;
    while let Some(r) = rows.next()? {
        let json: String = r.get(3)?;
        let inputs: DealInputs = serde_json::from_str(&json)
            .map_err(|e| AppError::Other(format!("cannot read a saved deal: {e}")))?;
        let result = deals::evaluate(&inputs).ok();
        deals.push(Deal {
            id: r.get(0)?,
            name: r.get(1)?,
            status: r.get(2)?,
            inputs,
            result,
            updated_at: r.get(4)?,
        });
    }
    Ok(DealBook {
        deals,
        targets: read_targets(c),
    })
}

#[tauri::command]
pub fn deal_list(state: State<'_, AppState>) -> AppResult<DealBook> {
    state.db()?.with(list)
}

/// Work out a deal without saving it, for the editor as the figures change.
#[tauri::command]
pub fn deal_evaluate(inputs: DealInputs) -> AppResult<DealResult> {
    deals::evaluate(&inputs)
}

/// Create (`id` is `None`) or update a deal. Returns its id.
#[tauri::command]
pub fn deal_save(
    state: State<'_, AppState>,
    id: Option<i64>,
    name: String,
    status: String,
    inputs: DealInputs,
) -> AppResult<i64> {
    let name = check_name(&name)?;
    check_status(&status)?;
    if inputs.notes.chars().count() > MAX_NOTES_CHARS {
        return Err(AppError::Invalid("the notes are too long".into()));
    }
    let json = serde_json::to_string(&inputs)
        .map_err(|e| AppError::Other(format!("cannot save a deal: {e}")))?;
    let saved = state.db()?.with(|c| match id {
        Some(id) => {
            let n = c.execute(
                "UPDATE deal SET name = ?2, status = ?3, inputs_json = ?4,
                        updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
                 WHERE id = ?1",
                rusqlite::params![id, name, status, json],
            )?;
            if n == 0 {
                return Err(AppError::Invalid("that deal no longer exists".into()));
            }
            Ok(id)
        }
        None => {
            c.execute(
                "INSERT INTO deal (name, status, inputs_json) VALUES (?1, ?2, ?3)",
                rusqlite::params![name, status, json],
            )?;
            Ok(c.last_insert_rowid())
        }
    })?;
    state.backup.mark_dirty();
    Ok(saved)
}

#[tauri::command]
pub fn deal_set_status(state: State<'_, AppState>, id: i64, status: String) -> AppResult<()> {
    check_status(&status)?;
    let n = state.db()?.with(|c| {
        Ok(c.execute(
            "UPDATE deal SET status = ?2,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
             WHERE id = ?1",
            rusqlite::params![id, status],
        )?)
    })?;
    if n == 0 {
        return Err(AppError::Invalid("that deal no longer exists".into()));
    }
    state.backup.mark_dirty();
    Ok(())
}

#[tauri::command]
pub fn deal_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state
        .db()?
        .with(|c| Ok(c.execute("DELETE FROM deal WHERE id = ?1", [id])?))?;
    state.backup.mark_dirty();
    Ok(())
}

/// A copy to try different figures on, kept as "considering".
#[tauri::command]
pub fn deal_duplicate(state: State<'_, AppState>, id: i64, name: String) -> AppResult<i64> {
    let name = check_name(&name)?;
    let new = state.db()?.with(|c| {
        let n = c.execute(
            "INSERT INTO deal (name, status, inputs_json)
             SELECT ?2, 'considering', inputs_json FROM deal WHERE id = ?1",
            rusqlite::params![id, name],
        )?;
        if n == 0 {
            return Err(AppError::Invalid("that deal no longer exists".into()));
        }
        Ok(c.last_insert_rowid())
    })?;
    state.backup.mark_dirty();
    Ok(new)
}

#[tauri::command]
pub fn deal_set_targets(state: State<'_, AppState>, targets: Targets) -> AppResult<()> {
    let json = serde_json::to_string(&targets)
        .map_err(|e| AppError::Other(format!("cannot save the targets: {e}")))?;
    state.db()?.with(|c| {
        c.execute(
            "INSERT INTO app_setting (key, value_json) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')",
            rusqlite::params![TARGETS_KEY, json],
        )?;
        Ok(())
    })?;
    state.backup.mark_dirty();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_deal_comes_back_worked_out_and_status_changes_stick() {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::db::Db::open(
            &dir.path().join("t.db"),
            &secrecy::SecretString::from("0".repeat(64)),
        )
        .unwrap();
        let inputs = DealInputs {
            price_minor: 10_000_000,
            monthly_rent_minor: 60_000,
            ..DealInputs::default()
        };
        let json = serde_json::to_string(&inputs).unwrap();
        db.with(|c| {
            c.execute(
                "INSERT INTO deal (name, inputs_json) VALUES ('Flat', ?1)",
                [&json],
            )?;
            c.execute("UPDATE deal SET status = 'saved'", [])?;
            Ok(())
        })
        .unwrap();
        let book = db.with(list).unwrap();
        assert_eq!(book.deals.len(), 1);
        assert_eq!(book.deals[0].status, "saved");
        assert_eq!(
            book.deals[0].result.as_ref().unwrap().equity_minor,
            10_000_000
        );
        assert_eq!(book.targets, Targets::default());
        // A status outside the three is refused by the database itself.
        assert!(
            db.with(|c| Ok(c.execute("UPDATE deal SET status = 'sold'", [])?))
                .is_err()
        );
    }
}
