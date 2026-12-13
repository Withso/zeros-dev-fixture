// Exact interest, annuity and loan arithmetic.
//
//   parseRate('6%/12')                    Fraction 1/200       '5%', '0.05', '1/20', or '6%/12' (a yearly rate per month)
//   futureValue(1000, '5%', 10)           Fraction             principal * (1 + rate)^periods
//   presentValue(fv, rate, periods)       annuityPayment(principal, rate, periods)
//   annuityFutureValue(payment, rate, n)  loanBalance(principal, rate, n, paid)
//   amortization(principal, rate, n, { cents })   rows { period, payment, interest, principal, balance }
//   npv(rate, [cf0, cf1, ...])            exact net present value;   irr([cf0, cf1, ...]) is a double (bisection)
//   effectiveRate(nominal, m)             (1 + nominal/m)^m - 1
//   roundTo(f, decimals)  formatMoney(f)  half-up rounding and "1,199.10" text
//
// Rates are per period and every result is an exact Fraction, so a 30-year mortgage payment is a
// true rational number; only `irr` (a root of a polynomial) is approximate.
import { Fraction } from './rational.mjs';

export class FinanceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FinanceError';
  }
}

export const MAX_PERIODS = 1200;
export const MAX_FLOWS = 1000;
export const MAX_EXACT_ROWS = 360; // exact schedules grow expensive; cents schedules go to MAX_PERIODS

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

export function parseRate(value) {
  if (typeof value !== 'string') return Fraction.from(value);
  const text = value.trim();
  if (!text.includes('%')) return Fraction.parse(text);
  const m = /^(.+?)\s*%\s*(?:\/\s*(\d+))?$/.exec(text);
  if (!m) throw new SyntaxError(`Invalid rate "${value}" (try 5%, 0.05, 1/20 or 6%/12)`);
  const rate = Fraction.parse(m[1]).div(100);
  if (m[2] === undefined) return rate;
  if (BigInt(m[2]) === 0n) throw new RangeError('Cannot divide a rate by 0');
  return rate.div(new Fraction(BigInt(m[2])));
}

function periodsArg(value, { allowZero = true } = {}) {
  const f = Fraction.from(value);
  const min = allowZero ? 0n : 1n;
  if (!f.isInteger || f.num < min || f.num > BigInt(MAX_PERIODS)) {
    throw new RangeError(`periods must be an integer from ${min} to ${MAX_PERIODS}`);
  }
  return Number(f.num);
}

function rateArg(value) {
  const r = parseRate(value);
  if (r.cmp(-1) <= 0) throw new RangeError('The rate per period must be greater than -100%');
  return r;
}

// (1 + r)^n
const growth = (rate, n) => ONE.add(rate).pow(n);

// Rounds half away from zero to `decimals` places (a Fraction).
export function roundTo(value, decimals = 2) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) throw new RangeError('decimals must be an integer from 0 to 30');
  const f = Fraction.from(value);
  const scale = new Fraction(10n ** BigInt(decimals));
  const scaled = f.mul(scale).abs().add(new Fraction(1n, 2n));
  const whole = scaled.num / scaled.den; // floor of a non-negative fraction
  return new Fraction(f.sign < 0 ? -whole : whole).div(scale);
}

// "1,199.10": rounded to `decimals` places with thousands separators.
export function formatMoney(value, { decimals = 2, symbol = '', group = true } = {}) {
  const r = roundTo(value, decimals);
  const scale = 10n ** BigInt(decimals);
  const scaled = r.mul(new Fraction(scale));
  const negative = scaled.num < 0n;
  const digits = (negative ? -scaled.num : scaled.num).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  const grouped = group ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole;
  return `${negative ? '-' : ''}${symbol}${grouped}${decimals ? `.${fraction}` : ''}`;
}

export function futureValue(principal, rate, periods) {
  return Fraction.from(principal).mul(growth(rateArg(rate), periodsArg(periods)));
}

export function presentValue(future, rate, periods) {
  return Fraction.from(future).div(growth(rateArg(rate), periodsArg(periods)));
}

// The level payment that repays `principal` over `periods` payments at the end of each period.
export function annuityPayment(principal, rate, periods) {
  const r = rateArg(rate);
  const n = periodsArg(periods, { allowZero: false });
  const p = Fraction.from(principal);
  if (r.sign === 0) return p.div(n);
  return p.mul(r).div(ONE.sub(growth(r, n).pow(-1)));
}

// What regular end-of-period payments of `payment` grow to after `periods` periods.
export function annuityFutureValue(payment, rate, periods) {
  const r = rateArg(rate);
  const n = periodsArg(periods);
  const pmt = Fraction.from(payment);
  if (r.sign === 0) return pmt.mul(n);
  return pmt.mul(growth(r, n).sub(ONE)).div(r);
}

// The balance still owed after `paid` level payments.
export function loanBalance(principal, rate, periods, paid) {
  const r = rateArg(rate);
  const n = periodsArg(periods, { allowZero: false });
  const k = periodsArg(paid);
  if (k > n) throw new RangeError('paid cannot exceed the number of periods');
  const p = Fraction.from(principal);
  const pmt = annuityPayment(p, r, n);
  return p.mul(growth(r, k)).sub(annuityFutureValue(pmt, r, k));
}

// The repayment schedule. With { cents: true } the payment and every interest charge are rounded
// to cents and the last payment absorbs the difference, like a real loan.
export function amortization(principal, rate, periods, { cents = false } = {}) {
  const r = rateArg(rate);
  const n = periodsArg(periods, { allowZero: false });
  if (!cents && n > MAX_EXACT_ROWS) {
    throw new RangeError(`An exact schedule is limited to ${MAX_EXACT_ROWS} periods (use { cents: true } for longer loans)`);
  }
  let balance = Fraction.from(principal);
  const level = cents ? roundTo(annuityPayment(balance, r, n)) : annuityPayment(balance, r, n);
  const rows = [];
  for (let period = 1; period <= n; period++) {
    const interest = cents ? roundTo(balance.mul(r)) : balance.mul(r);
    const payment = period === n && cents ? balance.add(interest) : level;
    const repaid = payment.sub(interest);
    balance = balance.sub(repaid);
    rows.push({ period, payment, interest, principal: repaid, balance });
  }
  return rows;
}

function flowsArg(flows) {
  if (!Array.isArray(flows) || flows.length === 0) throw new TypeError('cash flows must be a non-empty array');
  if (flows.length > MAX_FLOWS) throw new RangeError(`At most ${MAX_FLOWS} cash flows are supported`);
  return flows.map((f) => Fraction.from(f));
}

// Net present value: cash flow k happens at the end of period k (flow 0 is today).
export function npv(rate, flows) {
  const r = rateArg(rate);
  const list = flowsArg(flows);
  if (list.length - 1 > MAX_PERIODS) throw new RangeError(`periods must be an integer from 0 to ${MAX_PERIODS}`);
  const factor = ONE.add(r);
  return list.reduce((sum, cf, k) => sum.add(cf.div(factor.pow(k))), ZERO);
}

// The rate per period at which the net present value is zero (a double, found by bisection).
export function irr(flows) {
  const list = flowsArg(flows).map((f) => f.toNumber());
  if (!(list.some((f) => f > 0) && list.some((f) => f < 0))) throw new FinanceError('The cash flows need at least one positive and one negative value');
  const value = (r) => list.reduce((sum, cf, k) => sum + cf / (1 + r) ** k, 0);
  let lo = -0.999999;
  let hi = 1;
  while (Math.sign(value(lo)) === Math.sign(value(hi))) {
    hi *= 2;
    if (hi > 1e9) throw new FinanceError('No internal rate of return was found');
  }
  const increasing = value(hi) > value(lo);
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    if (increasing === value(mid) > 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

// The yearly rate equivalent to `nominal` compounded `m` times a year.
export function effectiveRate(nominal, m) {
  const n = periodsArg(m, { allowZero: false });
  return growth(parseRate(nominal).div(n), n).sub(ONE);
}
