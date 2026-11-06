//! Assessing a property before buying it.
//!
//! Pure maths: the figures of a deal in, the cash flow and yardsticks out.
//! Money is integer minor units and rates are basis points, as everywhere
//! else; only the multi-year projection (growth, IRR) uses floats, because it
//! compounds.

use crate::error::{AppError, AppResult};
use crate::money::Money;
use crate::sim::mortgage::{Loan, annuity_payment};
use serde::{Deserialize, Serialize};

/// A trillion, in cents: larger than anything real, small enough not to overflow.
const MAX_AMOUNT_MINOR: i64 = 100_000_000_000_000;
const MAX_COSTS: usize = 50;

/// An extra recurring cost: insurance, community fees, a garage…
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub name: String,
    pub amount_minor: i64,
    /// "month" or "year".
    pub per: String,
}

/// Everything entered about a deal. Every field has a default so a deal saved
/// by an older version still opens after a field is added.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct DealInputs {
    pub price_minor: i64,
    /// Transfer tax or VAT on the purchase.
    pub purchase_tax_bps: i64,
    /// Notary, registry, agency, legal: as a share of the price.
    pub other_closing_bps: i64,
    pub renovation_minor: i64,
    /// Anything else paid once before renting: furniture, a survey…
    pub other_upfront_minor: i64,

    pub monthly_rent_minor: i64,
    /// Share of the year the home is empty.
    pub vacancy_bps: i64,
    /// Letting agent or manager, as a share of the rent collected.
    pub mgmt_fee_bps: i64,
    /// Upkeep and repairs, as a share of the rent collected.
    pub maintenance_bps: i64,
    /// Property tax, yearly.
    pub property_tax_yearly_minor: i64,
    /// Tax on the rental profit.
    pub rental_tax_bps: i64,
    pub costs: Vec<Cost>,

    /// Share of the price that is borrowed.
    pub loan_bps: i64,
    pub rate_bps: i64,
    pub term_months: u32,

    pub appreciation_bps: i64,
    /// How fast rent and running costs rise each year.
    pub growth_bps: i64,
    pub hold_years: u32,

    pub notes: String,
}

impl Default for DealInputs {
    fn default() -> Self {
        DealInputs {
            price_minor: 0,
            purchase_tax_bps: 0,
            other_closing_bps: 0,
            renovation_minor: 0,
            other_upfront_minor: 0,
            monthly_rent_minor: 0,
            vacancy_bps: 0,
            mgmt_fee_bps: 0,
            maintenance_bps: 0,
            property_tax_yearly_minor: 0,
            rental_tax_bps: 0,
            costs: Vec::new(),
            loan_bps: 0,
            rate_bps: 0,
            term_months: 300,
            appreciation_bps: 200,
            growth_bps: 200,
            hold_years: 10,
            notes: String::new(),
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DealResult {
    // What it takes to buy.
    pub purchase_tax_minor: i64,
    pub other_closing_minor: i64,
    pub total_cost_minor: i64,
    pub loan_minor: i64,
    /// Own money needed up front.
    pub equity_minor: i64,

    // A typical month, first year.
    pub rent_collected_monthly_minor: i64,
    pub running_costs_monthly_minor: i64,
    pub mortgage_monthly_minor: i64,
    pub tax_monthly_minor: i64,
    pub cashflow_monthly_minor: i64,

    // A year.
    pub gross_rent_yearly_minor: i64,
    pub noi_yearly_minor: i64,
    pub cashflow_yearly_minor: i64,

    // Yardsticks. `None` when the denominator is nothing.
    pub gross_yield_bps: Option<i64>,
    pub net_yield_bps: Option<i64>,
    pub cash_on_cash_bps: Option<i64>,
    /// Net operating income ÷ mortgage payments, ×100 (150 = 1.50).
    pub dscr_x100: Option<i64>,
    /// Share of the year it must be let to cover running costs and the mortgage.
    pub breakeven_occupancy_bps: Option<i64>,
    pub payback_years_x10: Option<i64>,

    // Looking ahead over the holding period.
    pub value_at_end_minor: i64,
    pub loan_left_minor: i64,
    pub profit_minor: i64,
    pub irr_bps: Option<i64>,
    pub equity_multiple_x100: Option<i64>,
}

fn ratio_bps(num: Money, den: Money) -> Option<i64> {
    (den.minor() > 0).then(|| (num.minor() as i128 * 10_000 / den.minor() as i128) as i64)
}

fn check_amount(v: i64) -> AppResult<()> {
    if (0..=MAX_AMOUNT_MINOR).contains(&v) {
        Ok(())
    } else {
        Err(AppError::Invalid(
            "an amount must be zero or more, and not absurdly large".into(),
        ))
    }
}

fn check_pct(v: i64) -> AppResult<()> {
    if (0..=10_000).contains(&v) {
        Ok(())
    } else {
        Err(AppError::Invalid(
            "a percentage must be between 0 and 100".into(),
        ))
    }
}

pub fn validate(i: &DealInputs) -> AppResult<()> {
    if i.price_minor <= 0 {
        return Err(AppError::Invalid("the price must be more than zero".into()));
    }
    for v in [
        i.price_minor,
        i.renovation_minor,
        i.other_upfront_minor,
        i.monthly_rent_minor,
        i.property_tax_yearly_minor,
    ] {
        check_amount(v)?;
    }
    for v in [
        i.purchase_tax_bps,
        i.other_closing_bps,
        i.vacancy_bps,
        i.mgmt_fee_bps,
        i.maintenance_bps,
        i.rental_tax_bps,
        i.loan_bps,
    ] {
        check_pct(v)?;
    }
    if i.mgmt_fee_bps + i.maintenance_bps > 10_000 {
        return Err(AppError::Invalid(
            "a percentage must be between 0 and 100".into(),
        ));
    }
    if !(0..=3_000).contains(&i.rate_bps) {
        return Err(AppError::Invalid(
            "the mortgage rate must be between 0 and 30 %".into(),
        ));
    }
    if i.loan_bps > 0 && !(1..=600).contains(&i.term_months) {
        return Err(AppError::Invalid(
            "the loan term must be between 1 month and 50 years".into(),
        ));
    }
    if !(1..=50).contains(&i.hold_years) {
        return Err(AppError::Invalid(
            "the holding period must be between 1 and 50 years".into(),
        ));
    }
    if !(-2_000..=3_000).contains(&i.appreciation_bps) || !(-2_000..=3_000).contains(&i.growth_bps)
    {
        return Err(AppError::Invalid(
            "a yearly rise must be between -20 and 30 %".into(),
        ));
    }
    if i.costs.len() > MAX_COSTS {
        return Err(AppError::Invalid(
            "a deal can have at most 50 extra costs".into(),
        ));
    }
    for c in &i.costs {
        check_amount(c.amount_minor)?;
        if !matches!(c.per.as_str(), "month" | "year") {
            return Err(AppError::Invalid(format!(
                "a cost is paid monthly or yearly, not {:?}",
                c.per
            )));
        }
    }
    Ok(())
}

/// Yearly cost of the extra items.
fn extra_costs_yearly(i: &DealInputs) -> Money {
    i.costs
        .iter()
        .map(|c| {
            let a = Money::from_minor(c.amount_minor);
            if c.per == "month" { a.mul_int(12) } else { a }
        })
        .sum()
}

/// One year's operating picture at `growth` times the first year's rent and
/// fixed costs. Returns (collected rent, running costs).
fn year_operations(i: &DealInputs, growth: f64) -> (Money, Money) {
    let gross = Money::from_minor(i.monthly_rent_minor)
        .mul_int(12)
        .mul_f64(growth);
    let collected = gross.mul_bps(10_000 - i.vacancy_bps);
    let fixed =
        (Money::from_minor(i.property_tax_yearly_minor) + extra_costs_yearly(i)).mul_f64(growth);
    let running = collected.mul_bps(i.mgmt_fee_bps) + collected.mul_bps(i.maintenance_bps) + fixed;
    (collected, running)
}

pub fn evaluate(i: &DealInputs) -> AppResult<DealResult> {
    validate(i)?;
    let price = Money::from_minor(i.price_minor);
    let purchase_tax = price.mul_bps(i.purchase_tax_bps);
    let other_closing =
        price.mul_bps(i.other_closing_bps) + Money::from_minor(i.other_upfront_minor);
    let total_cost = price + purchase_tax + other_closing + Money::from_minor(i.renovation_minor);
    let loan_amount = price.mul_bps(i.loan_bps);
    let equity = total_cost - loan_amount;

    let payment = if loan_amount.is_zero() {
        Money::ZERO
    } else {
        annuity_payment(loan_amount, i.rate_bps, i.term_months)
    };

    // Walk the loan year by year alongside the rent.
    let mut loan =
        (!loan_amount.is_zero()).then(|| Loan::new(loan_amount, i.rate_bps, i.term_months));
    let growth_factor = 1.0 + i.growth_bps as f64 / 10_000.0;

    let mut flows: Vec<f64> = vec![-(equity.minor() as f64)];
    let mut first = None;
    let mut total_back = 0.0;
    for year in 0..i.hold_years {
        let growth = growth_factor.powi(year as i32);
        let (collected, running) = year_operations(i, growth);
        let noi = collected - running;
        let (mut interest, mut paid) = (Money::ZERO, Money::ZERO);
        if let Some(l) = loan.as_mut() {
            for _ in 0..12 {
                let p = l.advance_one_month();
                interest += p.interest;
                paid += p.payment;
            }
        }
        let tax = (noi - interest).max(Money::ZERO).mul_bps(i.rental_tax_bps);
        let cashflow = noi - paid - tax;
        if first.is_none() {
            first = Some((collected, running, noi, paid, tax, cashflow));
        }
        total_back += cashflow.minor() as f64;
        flows.push(cashflow.minor() as f64);
    }
    let (collected, running, noi, paid, tax, cashflow) = first.expect("hold_years is at least 1");

    let value_end =
        price.mul_f64((1.0 + i.appreciation_bps as f64 / 10_000.0).powi(i.hold_years as i32));
    let loan_left = loan.as_ref().map_or(Money::ZERO, |l| l.balance);
    let sale = value_end - loan_left;
    *flows.last_mut().expect("at least two flows") += sale.minor() as f64;
    total_back += sale.minor() as f64;
    let profit = Money::from_minor((total_back - equity.minor() as f64).round() as i64);

    let gross_year = Money::from_minor(i.monthly_rent_minor).mul_int(12);
    let dscr = (!paid.is_zero()).then(|| (noi.minor() as i128 * 100 / paid.minor() as i128) as i64);

    // Share of the year it must be let to break even on running costs and the
    // mortgage (tax on a loss is nothing, so it is left out).
    let fixed = Money::from_minor(i.property_tax_yearly_minor) + extra_costs_yearly(i);
    let keep_bps = 10_000 - i.mgmt_fee_bps - i.maintenance_bps;
    let breakeven = ratio_bps(fixed + paid, gross_year.mul_bps(keep_bps));

    Ok(DealResult {
        purchase_tax_minor: purchase_tax.minor(),
        other_closing_minor: other_closing.minor(),
        total_cost_minor: total_cost.minor(),
        loan_minor: loan_amount.minor(),
        equity_minor: equity.minor(),
        rent_collected_monthly_minor: collected.mul_f64(1.0 / 12.0).minor(),
        running_costs_monthly_minor: running.mul_f64(1.0 / 12.0).minor(),
        mortgage_monthly_minor: payment.minor(),
        tax_monthly_minor: tax.mul_f64(1.0 / 12.0).minor(),
        cashflow_monthly_minor: cashflow.mul_f64(1.0 / 12.0).minor(),
        gross_rent_yearly_minor: gross_year.minor(),
        noi_yearly_minor: noi.minor(),
        cashflow_yearly_minor: cashflow.minor(),
        gross_yield_bps: ratio_bps(gross_year, total_cost),
        net_yield_bps: ratio_bps(noi, total_cost),
        cash_on_cash_bps: ratio_bps(cashflow, equity),
        dscr_x100: dscr,
        breakeven_occupancy_bps: breakeven,
        payback_years_x10: (cashflow.minor() > 0 && equity.minor() > 0)
            .then(|| (equity.minor() as i128 * 10 / cashflow.minor() as i128) as i64),
        value_at_end_minor: value_end.minor(),
        loan_left_minor: loan_left.minor(),
        profit_minor: profit.minor(),
        irr_bps: irr(&flows).map(|r| (r * 10_000.0).round() as i64),
        equity_multiple_x100: (equity.minor() > 0)
            .then(|| (total_back / equity.minor() as f64 * 100.0).round() as i64),
    })
}

/// Yearly internal rate of return by bisection; `None` when there is no sign
/// change (nothing put in, or nothing back) or no answer in a sane range.
fn irr(flows: &[f64]) -> Option<f64> {
    let npv = |r: f64| -> f64 {
        flows
            .iter()
            .enumerate()
            .map(|(t, f)| f / (1.0 + r).powi(t as i32))
            .sum()
    };
    let (mut lo, mut hi) = (-0.99, 10.0);
    if npv(lo).signum() == npv(hi).signum() {
        return None;
    }
    for _ in 0..200 {
        let mid = (lo + hi) / 2.0;
        if npv(mid).signum() == npv(lo).signum() {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Some((lo + hi) / 2.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn deal() -> DealInputs {
        DealInputs {
            price_minor: 20_000_000, // 200 000
            purchase_tax_bps: 800,
            other_closing_bps: 200,
            renovation_minor: 2_000_000,
            monthly_rent_minor: 100_000, // 1 000 / month
            property_tax_yearly_minor: 60_000,
            costs: vec![
                Cost {
                    name: "Insurance".into(),
                    amount_minor: 30_000,
                    per: "year".into(),
                },
                Cost {
                    name: "Community".into(),
                    amount_minor: 5_000,
                    per: "month".into(),
                },
            ],
            ..DealInputs::default()
        }
    }

    #[test]
    fn all_cash_numbers_add_up() {
        let r = evaluate(&deal()).unwrap();
        // 200 000 + 16 000 + 4 000 + 20 000
        assert_eq!(r.total_cost_minor, 24_000_000);
        assert_eq!(r.equity_minor, 24_000_000);
        assert_eq!(r.loan_minor, 0);
        // rent 12 000, costs 600 + 300 + 600
        assert_eq!(r.noi_yearly_minor, 1_050_000);
        assert_eq!(r.cashflow_yearly_minor, 1_050_000);
        assert_eq!(r.gross_yield_bps, Some(500));
        assert_eq!(r.net_yield_bps, Some(437));
        assert_eq!(r.dscr_x100, None);
    }

    #[test]
    fn a_mortgage_takes_its_payment_out_of_the_cashflow() {
        let mut d = deal();
        d.loan_bps = 7_000;
        d.rate_bps = 300;
        d.term_months = 300;
        let r = evaluate(&d).unwrap();
        assert_eq!(r.loan_minor, 14_000_000);
        assert_eq!(r.equity_minor, 10_000_000);
        assert!(r.mortgage_monthly_minor > 60_000 && r.mortgage_monthly_minor < 75_000);
        // 875 a month in, about 664 to the bank.
        let left = 87_500 - r.mortgage_monthly_minor;
        assert!(
            (r.cashflow_monthly_minor - left).abs() <= 1,
            "{}",
            r.cashflow_monthly_minor
        );
        assert!((100..150).contains(&r.dscr_x100.unwrap()));
        assert!(r.loan_left_minor < r.loan_minor);
    }

    #[test]
    fn vacancy_and_percentage_costs_come_off_the_rent() {
        let mut d = deal();
        d.vacancy_bps = 1_000;
        d.mgmt_fee_bps = 1_000;
        let r = evaluate(&d).unwrap();
        // collected 10 800, management 1 080
        assert_eq!(r.rent_collected_monthly_minor, 90_000);
        // 12 000 × 0.9 = 10 800; management 1 080; fixed 600 + 300 + 600
        assert_eq!(r.noi_yearly_minor, 1_080_000 - 108_000 - 150_000);
    }

    #[test]
    fn tax_is_only_charged_on_a_profit() {
        let mut d = deal();
        d.rental_tax_bps = 2_000;
        let r = evaluate(&d).unwrap();
        assert_eq!(r.cashflow_yearly_minor, 1_050_000 - 210_000);
        d.monthly_rent_minor = 10_000;
        assert_eq!(evaluate(&d).unwrap().tax_monthly_minor, 0);
    }

    #[test]
    fn a_return_is_found_and_a_total_loss_has_none() {
        let r = evaluate(&deal()).unwrap();
        let irr = r.irr_bps.unwrap();
        assert!(irr > 0 && irr < 1_500, "{irr}");
        let mut d = deal();
        d.monthly_rent_minor = 0;
        d.appreciation_bps = -2_000;
        d.hold_years = 5;
        let r = evaluate(&d).unwrap();
        assert!(r.profit_minor < 0);
        assert!(r.irr_bps.is_none_or(|v| v < 0));
    }

    #[test]
    fn nonsense_is_refused() {
        let mut d = deal();
        d.price_minor = 0;
        assert!(evaluate(&d).is_err());
        let mut d = deal();
        d.vacancy_bps = 10_001;
        assert!(evaluate(&d).is_err());
        let mut d = deal();
        d.costs[0].per = "week".into();
        assert!(evaluate(&d).is_err());
        let mut d = deal();
        d.loan_bps = 5_000;
        d.term_months = 0;
        assert!(evaluate(&d).is_err());
    }
}
