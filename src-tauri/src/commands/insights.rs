//! Short notes about your money that come to you: a category running well
//! above its usual, a subscription that got dearer, a budget heading over,
//! a savings rate that moved, cash sitting idle.
//!
//! Every number is worked out here, from the same view every other figure
//! reads (`v_txn_net`); the sentences are the UI's, filled in with these
//! numbers. Nothing is generated, so nothing can be made up.
//!
//! Dismissing a note covers the numbers that were on it, not the subject for
//! ever: each note carries a fingerprint of its figures, and when they move
//! enough to give a different fingerprint, the note comes back.

use crate::commands::recurring;
use crate::error::AppResult;
use crate::state::AppState;
use chrono::{Datelike, Duration, NaiveDate};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use tauri::State;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Insight {
    /// What sort of note: picks the sentence the UI writes.
    pub kind: String,
    /// What it is about (a category id, a payment key): one note per subject.
    pub subject: String,
    /// "watch" deserves a look, "good" is good news, "info" is for interest.
    pub severity: String,
    pub fingerprint: String,
    /// Money in minor units, shares in basis points, counts as they are.
    pub numbers: BTreeMap<String, i64>,
    /// Names and dates the sentence needs.
    pub words: BTreeMap<String, String>,
}

/* ------------------------------------------------------------ thresholds */

/// A category is "well above its usual" at a quarter more…
const SPIKE_BPS: i64 = 2_500;
/// …and by at least this much money, so a €4 coffee habit is not news.
const SPIKE_MIN_MINOR: i64 = 5_000;
/// How many months make "usual", and how many of them need spending in them.
const USUAL_MONTHS: i32 = 6;
const USUAL_MIN_MONTHS: usize = 3;
/// A price rise is news for this long after it happened.
const PRICE_NEWS_DAYS: i64 = 90;
/// A budget is "at risk" when the month is on course to pass it by a tenth.
const BUDGET_RISK_BPS: i64 = 11_000;
/// Too early in the month to project anything before this day.
const BUDGET_FROM_DAY: u32 = 5;
/// A savings rate that moved by five points or more.
const SAVINGS_MOVE_BPS: i64 = 500;
/// Cash beyond this many months of spending is sitting idle.
const IDLE_MONTHS: i64 = 6;

/* ---------------------------------------------------------------- months */

fn first_of(d: NaiveDate) -> NaiveDate {
    NaiveDate::from_ymd_opt(d.year(), d.month(), 1).unwrap_or(d)
}

/// The first day of the month `delta` months from `d`'s.
fn shift(d: NaiveDate, delta: i32) -> NaiveDate {
    let m0 = d.year() * 12 + d.month0() as i32 + delta;
    NaiveDate::from_ymd_opt(m0.div_euclid(12), m0.rem_euclid(12) as u32 + 1, 1).unwrap_or(d)
}

fn ym(d: NaiveDate) -> String {
    format!("{:04}-{:02}", d.year(), d.month())
}

fn days_in(d: NaiveDate) -> i64 {
    (shift(d, 1) - first_of(d)).num_days()
}

/// Spending per category per month, as positive amounts, from `from` up to
/// and excluding `to`.
fn spend_by_month(
    c: &rusqlite::Connection,
    from: NaiveDate,
    to: NaiveDate,
) -> AppResult<HashMap<(i64, String), i64>> {
    let mut stmt = c.prepare(
        "SELECT n.effective_category_id, substr(n.booked_on, 1, 7), -SUM(n.net_minor)
         FROM v_txn_net n
         JOIN pl_category k ON k.id = n.effective_category_id
         WHERE k.kind = 'expense' AND n.booked_on >= ?1 AND n.booked_on < ?2
         GROUP BY 1, 2",
    )?;
    let mut out = HashMap::new();
    let mut q = stmt.query(rusqlite::params![from.to_string(), to.to_string()])?;
    while let Some(r) = q.next()? {
        let v: i64 = r.get(2)?;
        if v > 0 {
            out.insert((r.get(0)?, r.get(1)?), v);
        }
    }
    Ok(out)
}

fn category_names(c: &rusqlite::Connection) -> AppResult<HashMap<i64, String>> {
    let mut stmt = c.prepare("SELECT id, name FROM pl_category")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<HashMap<_, _>, _>>()?;
    Ok(rows)
}

/// Income and spending (positive) over [from, to).
fn totals(c: &rusqlite::Connection, from: NaiveDate, to: NaiveDate) -> AppResult<(i64, i64)> {
    Ok(c.query_row(
        "SELECT COALESCE(SUM(CASE WHEN net_minor > 0 THEN net_minor END), 0),
                COALESCE(-SUM(CASE WHEN net_minor < 0 THEN net_minor END), 0)
         FROM v_txn_net WHERE booked_on >= ?1 AND booked_on < ?2",
        rusqlite::params![from.to_string(), to.to_string()],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?)
}

/// Round to a step, so a fingerprint does not change over a few cents.
fn bucket(v: i64, step: i64) -> i64 {
    if step <= 0 {
        v
    } else {
        (v + step / 2).div_euclid(step)
    }
}

fn note(kind: &str, subject: String, severity: &str, fingerprint: String) -> Insight {
    Insight {
        kind: kind.into(),
        subject,
        severity: severity.into(),
        fingerprint,
        numbers: BTreeMap::new(),
        words: BTreeMap::new(),
    }
}

/* ----------------------------------------------------------------- rules */

/// Last month's categories that ran well above their usual.
fn spikes(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    let month = shift(today, -1);
    let start = shift(month, -USUAL_MONTHS);
    let spend = spend_by_month(c, start, first_of(today))?;
    let names = category_names(c)?;
    let key = ym(month);
    let mut out = Vec::new();
    for ((cat, period), &spent) in &spend {
        if *period != key {
            continue;
        }
        let history: Vec<i64> = (1..=USUAL_MONTHS)
            .filter_map(|k| spend.get(&(*cat, ym(shift(month, -k)))).copied())
            .collect();
        if history.len() < USUAL_MIN_MONTHS {
            continue;
        }
        // Months with nothing in them count as nothing: "usual" is per month.
        let usual = history.iter().sum::<i64>() / i64::from(USUAL_MONTHS);
        if usual <= 0 {
            continue;
        }
        let over = spent - usual;
        let bps = over * 10_000 / usual;
        if bps < SPIKE_BPS || over < SPIKE_MIN_MINOR {
            continue;
        }
        let mut n = note(
            "spending_spike",
            format!("cat:{cat}"),
            "watch",
            format!("{key}:{}", bucket(spent, 1_000)),
        );
        n.numbers.insert("spent".into(), spent);
        n.numbers.insert("usual".into(), usual);
        n.numbers.insert("overBps".into(), bps);
        n.numbers.insert("categoryId".into(), *cat);
        n.words.insert(
            "category".into(),
            names.get(cat).cloned().unwrap_or_default(),
        );
        n.words.insert("month".into(), key.clone());
        out.push(n);
    }
    // The biggest overspends first, and no more than two of them.
    out.sort_by_key(|n| -(n.numbers["spent"] - n.numbers["usual"]));
    out.truncate(2);
    Ok(out)
}

/// Recurring payments that recently got dearer.
fn price_rises(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    let report = recurring::detect(c, today)?;
    let mut out = Vec::new();
    for item in report.items.iter().filter(|i| i.active) {
        let Some(p) = &item.price_change else {
            continue;
        };
        let Ok(on) = NaiveDate::parse_from_str(&p.on, "%Y-%m-%d") else {
            continue;
        };
        if p.change_bps <= 0 || (today - on).num_days() > PRICE_NEWS_DAYS {
            continue;
        }
        let mut n = note(
            "price_rise",
            format!("rec:{}", item.key),
            "watch",
            format!("{}:{}", p.on, p.to_minor),
        );
        n.numbers.insert("from".into(), p.from_minor);
        n.numbers.insert("to".into(), p.to_minor);
        n.numbers.insert("changeBps".into(), p.change_bps);
        // What the rise costs over a year at the payment's rhythm.
        if p.to_minor > 0 {
            n.numbers.insert(
                "yearlyExtra".into(),
                item.yearly_minor * (p.to_minor - p.from_minor) / p.to_minor,
            );
        }
        n.words.insert("name".into(), item.name.clone());
        n.words.insert("on".into(), p.on.clone());
        out.push(n);
    }
    Ok(out)
}

/// This month's budgets that are on course to be passed.
fn budgets_at_risk(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    if today.day() < BUDGET_FROM_DAY {
        return Ok(Vec::new());
    }
    let month = first_of(today);
    let key = ym(month);
    let year = today.year().to_string();
    let mut monthly: HashMap<i64, i64> = HashMap::new();
    let mut annual: HashMap<i64, i64> = HashMap::new();
    {
        let mut stmt = c.prepare(
            "SELECT category_id, period, amount_minor FROM budget WHERE period IN (?1, ?2)",
        )?;
        let mut q = stmt.query(rusqlite::params![key, year])?;
        while let Some(r) = q.next()? {
            let period: String = r.get(1)?;
            let target = if period.len() == 4 {
                &mut annual
            } else {
                &mut monthly
            };
            target.insert(r.get(0)?, r.get(2)?);
        }
    }
    for (cat, v) in annual {
        monthly.entry(cat).or_insert(v / 12);
    }
    if monthly.is_empty() {
        return Ok(Vec::new());
    }
    let spend = spend_by_month(c, month, today + Duration::days(1))?;
    let names = category_names(c)?;
    let elapsed = i64::from(today.day());
    let length = days_in(month);
    let mut out = Vec::new();
    for (cat, budget) in monthly {
        if budget <= 0 {
            continue;
        }
        let spent = spend.get(&(cat, key.clone())).copied().unwrap_or(0);
        let projected = spent * length / elapsed;
        if projected * 10_000 < budget * BUDGET_RISK_BPS {
            continue;
        }
        let mut n = note(
            "budget_at_risk",
            format!("cat:{cat}"),
            "watch",
            // A tenth of the budget at a time: it comes back as it gets worse.
            format!("{key}:{}", bucket(projected * 10 / budget, 1)),
        );
        n.numbers.insert("spent".into(), spent);
        n.numbers.insert("budget".into(), budget);
        n.numbers.insert("projected".into(), projected);
        n.numbers.insert("categoryId".into(), cat);
        n.words.insert(
            "category".into(),
            names.get(&cat).cloned().unwrap_or_default(),
        );
        out.push(n);
    }
    out.sort_by_key(|n| -(n.numbers["projected"] * 10_000 / n.numbers["budget"].max(1)));
    out.truncate(2);
    Ok(out)
}

/// The savings rate of the last three months against the three before.
fn savings_rate(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    let end = first_of(today);
    let mid = shift(today, -3);
    let start = shift(today, -6);
    let (in_now, out_now) = totals(c, mid, end)?;
    let (in_before, out_before) = totals(c, start, mid)?;
    if in_now <= 0 || in_before <= 0 || out_before <= 0 {
        return Ok(Vec::new());
    }
    let now = (in_now - out_now) * 10_000 / in_now;
    let before = (in_before - out_before) * 10_000 / in_before;
    let moved = now - before;
    if moved.abs() < SAVINGS_MOVE_BPS {
        return Ok(Vec::new());
    }
    let mut n = note(
        "savings_rate",
        "savings".into(),
        if moved > 0 { "good" } else { "watch" },
        format!("{}:{}", ym(shift(today, -1)), bucket(now, 100)),
    );
    n.numbers.insert("nowBps".into(), now);
    n.numbers.insert("beforeBps".into(), before);
    Ok(vec![n])
}

/// Cash beyond several months of spending, on the latest net-worth date.
fn idle_cash(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    let latest: Option<(String, i64)> = rusqlite::OptionalExtension::optional(c.query_row(
        "SELECT taken_on, liquid_minor FROM v_net_worth ORDER BY taken_on DESC LIMIT 1",
        [],
        |r| Ok((r.get(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0))),
    ))?;
    let Some((on, liquid)) = latest else {
        return Ok(Vec::new());
    };
    let end = first_of(today);
    let start = shift(today, -12);
    let months: i64 = c.query_row(
        "SELECT count(DISTINCT substr(booked_on, 1, 7)) FROM v_txn_net
         WHERE booked_on >= ?1 AND booked_on < ?2",
        rusqlite::params![start.to_string(), end.to_string()],
        |r| r.get(0),
    )?;
    if months < 3 {
        return Ok(Vec::new());
    }
    let (_, spent) = totals(c, start, end)?;
    let monthly = spent / months;
    if monthly <= 0 || liquid <= monthly * IDLE_MONTHS {
        return Ok(Vec::new());
    }
    let mut n = note(
        "idle_cash",
        "cash".into(),
        "info",
        format!("{on}:{}", bucket(liquid, 100_000)),
    );
    n.numbers.insert("liquid".into(), liquid);
    n.numbers.insert("monthlySpend".into(), monthly);
    n.numbers.insert("monthsCovered".into(), liquid / monthly);
    n.numbers
        .insert("beyond".into(), liquid - monthly * IDLE_MONTHS);
    n.numbers.insert("bufferMonths".into(), IDLE_MONTHS);
    n.words.insert("on".into(), on);
    Ok(vec![n])
}

/* -------------------------------------------------------------- commands */

/// Every note that applies today and has not been dismissed with these same
/// numbers, most pressing first.
pub fn list(c: &rusqlite::Connection, today: NaiveDate) -> AppResult<Vec<Insight>> {
    let mut all = Vec::new();
    all.extend(budgets_at_risk(c, today)?);
    all.extend(price_rises(c, today)?);
    all.extend(spikes(c, today)?);
    all.extend(savings_rate(c, today)?);
    all.extend(idle_cash(c, today)?);

    let mut dismissed: HashMap<(String, String), String> = HashMap::new();
    {
        let mut stmt = c.prepare("SELECT kind, subject, fingerprint FROM insight_dismissed")?;
        let mut q = stmt.query([])?;
        while let Some(r) = q.next()? {
            dismissed.insert((r.get(0)?, r.get(1)?), r.get(2)?);
        }
    }
    all.retain(|n| dismissed.get(&(n.kind.clone(), n.subject.clone())) != Some(&n.fingerprint));
    let rank = |s: &str| match s {
        "watch" => 0,
        "good" => 1,
        _ => 2,
    };
    // Stable: within a severity, the order the rules were written in.
    all.sort_by_key(|n| rank(&n.severity));
    Ok(all)
}

#[tauri::command]
pub fn insight_list(state: State<'_, AppState>) -> AppResult<Vec<Insight>> {
    let today = chrono::Local::now().date_naive();
    state.db()?.with(|c| list(c, today))
}

pub fn dismiss(
    c: &rusqlite::Connection,
    kind: &str,
    subject: &str,
    fingerprint: &str,
) -> AppResult<()> {
    c.execute(
        "INSERT INTO insight_dismissed (kind, subject, fingerprint) VALUES (?1, ?2, ?3)
         ON CONFLICT(kind, subject) DO UPDATE SET fingerprint = excluded.fingerprint,
                                                 dismissed_at = excluded.dismissed_at",
        rusqlite::params![kind, subject, fingerprint],
    )?;
    Ok(())
}

/// "Seen it": hide this note until its numbers change.
#[tauri::command]
pub fn insight_dismiss(
    state: State<'_, AppState>,
    kind: String,
    subject: String,
    fingerprint: String,
) -> AppResult<()> {
    state
        .db()?
        .with(|c| dismiss(c, &kind, &subject, &fingerprint))?;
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

    struct Seed {
        acct: i64,
        n: std::cell::Cell<i64>,
    }
    impl Seed {
        fn new(c: &rusqlite::Connection) -> Self {
            c.execute(
                "INSERT INTO account (name, kind, currency) VALUES ('Bank', 'checking', 'EUR')",
                [],
            )
            .unwrap();
            Seed {
                acct: c.last_insert_rowid(),
                n: std::cell::Cell::new(0),
            }
        }
        fn cat(&self, c: &rusqlite::Connection, name: &str, kind: &str) -> i64 {
            c.execute(
                "INSERT INTO pl_category (name, kind) VALUES (?1, ?2)",
                [name, kind],
            )
            .unwrap();
            c.last_insert_rowid()
        }
        fn txn(&self, c: &rusqlite::Connection, on: &str, minor: i64, desc: &str, cat: i64) {
            self.n.set(self.n.get() + 1);
            c.execute(
                "INSERT INTO txn (account_id, booked_on, amount_minor, description_raw,
                                  description_norm, dedupe_hash, category_override_id)
                 VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6)",
                rusqlite::params![
                    self.acct,
                    on,
                    minor,
                    desc,
                    format!("h{}", self.n.get()),
                    cat
                ],
            )
            .unwrap();
        }
    }

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn months_shift_across_years() {
        assert_eq!(shift(d("2026-01-15"), -1), d("2025-12-01"));
        assert_eq!(shift(d("2026-11-30"), 3), d("2027-02-01"));
        assert_eq!(days_in(d("2028-02-10")), 29);
    }

    #[test]
    fn a_month_well_above_usual_is_noted_and_dismissal_holds_until_it_moves() {
        let (_d, db) = db();
        db.with(|c| {
            let s = Seed::new(c);
            let food = s.cat(c, "Food t", "expense");
            for m in 5..=10 {
                s.txn(c, &format!("2026-{m:02}-10"), -30_000, "SHOP", food);
            }
            // November: twice the usual.
            s.txn(c, "2026-11-10", -60_000, "SHOP", food);
            let today = d("2026-12-03");
            let notes = list(c, today)?;
            let spike = notes
                .iter()
                .find(|n| n.kind == "spending_spike")
                .expect("spike");
            assert_eq!(spike.numbers["spent"], 60_000);
            assert_eq!(spike.numbers["usual"], 30_000);
            assert_eq!(spike.words["category"], "Food t");

            dismiss(c, &spike.kind, &spike.subject, &spike.fingerprint)?;
            assert!(list(c, today)?.iter().all(|n| n.kind != "spending_spike"));
            // A late line lands in November: new numbers, the note returns.
            s.txn(c, "2026-11-28", -20_000, "SHOP", food);
            assert!(list(c, today)?.iter().any(|n| n.kind == "spending_spike"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn small_or_new_categories_are_not_spikes() {
        let (_d, db) = db();
        db.with(|c| {
            let s = Seed::new(c);
            let coffee = s.cat(c, "Coffee t", "expense");
            for m in 5..=10 {
                s.txn(c, &format!("2026-{m:02}-10"), -1_000, "CAFE", coffee);
            }
            // Doubled, but only by €10: not worth a note.
            s.txn(c, "2026-11-10", -2_000, "CAFE", coffee);
            // A category seen for the first time has no "usual" to beat.
            let new = s.cat(c, "New t", "expense");
            s.txn(c, "2026-11-12", -90_000, "SOFA", new);
            assert!(
                list(c, d("2026-12-03"))?
                    .iter()
                    .all(|n| n.kind != "spending_spike")
            );
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn a_budget_on_course_to_be_passed_is_at_risk() {
        let (_d, db) = db();
        db.with(|c| {
            let s = Seed::new(c);
            let fun = s.cat(c, "Fun t", "expense");
            c.execute(
                "INSERT INTO budget (category_id, period, amount_minor) VALUES (?1, '2026-11', 30000)",
                [fun],
            )?;
            // €200 by the 10th of a 30-day month is on course for €600.
            s.txn(c, "2026-11-08", -20_000, "BAR", fun);
            let notes = list(c, d("2026-11-10"))?;
            let b = notes.iter().find(|n| n.kind == "budget_at_risk").expect("budget");
            assert_eq!(b.numbers["projected"], 60_000);
            // Too early in the month to say.
            assert!(list(c, d("2026-11-03"))?.iter().all(|n| n.kind != "budget_at_risk"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn a_subscription_that_got_dearer_is_noted_while_it_is_news() {
        let (_d, db) = db();
        db.with(|c| {
            let s = Seed::new(c);
            let subs = s.cat(c, "Subs t", "expense");
            for (m, a) in [
                (6, 1299),
                (7, 1299),
                (8, 1299),
                (9, 1299),
                (10, 1599),
                (11, 1599),
            ] {
                s.txn(
                    c,
                    &format!("2026-{m:02}-05"),
                    -a,
                    "STREAMFLIX MONTHLY",
                    subs,
                );
            }
            let notes = list(c, d("2026-11-20"))?;
            let p = notes
                .iter()
                .find(|n| n.kind == "price_rise")
                .expect("price rise");
            assert_eq!((p.numbers["from"], p.numbers["to"]), (1299, 1599));
            // Half a year later it is old news.
            assert!(
                list(c, d("2027-05-20"))?
                    .iter()
                    .all(|n| n.kind != "price_rise")
            );
            Ok(())
        })
        .unwrap();
    }
}
