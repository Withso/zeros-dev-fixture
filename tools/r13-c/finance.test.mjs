import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { finance, FinanceError, Fraction } from './calc.mjs';

const {
  parseRate, roundTo, formatMoney, futureValue, presentValue, annuityPayment, annuityFutureValue,
  loanBalance, amortization, npv, irr, effectiveRate,
} = finance;
const S = String;
const M = formatMoney;

// ------------------------------------------------------------------- parseRate

test('parseRate reads percentages, decimals, fractions and per-period rates', () => {
  assert.equal(S(parseRate('5%')), '1/20');
  assert.equal(S(parseRate('0.05')), '1/20');
  assert.equal(S(parseRate('1/20')), '1/20');
  assert.equal(S(parseRate(' 12.5 % ')), '1/8');
  assert.equal(S(parseRate('6%/12')), '1/200');
  assert.equal(S(parseRate('7.5%/4')), '3/160');
  assert.equal(S(parseRate(0.1)), '1/10');
  assert.equal(S(parseRate(new Fraction(1n, 3n))), '1/3');
  assert.equal(S(parseRate('-2%')), '-1/50');
});

test('parseRate rejects malformed rates', () => {
  assert.throws(() => parseRate('abc'), SyntaxError);
  assert.throws(() => parseRate('5%/0'), { name: 'RangeError', message: 'Cannot divide a rate by 0' });
  assert.throws(() => parseRate('5%%'), SyntaxError);
  assert.throws(() => parseRate('%'), SyntaxError);
  assert.throws(() => parseRate('5%/x'), SyntaxError);
});

// -------------------------------------------------------------------- rounding

test('roundTo rounds half away from zero', () => {
  assert.equal(S(roundTo('2.675', 2)), '67/25');
  assert.equal(S(roundTo('-2.675', 2)), '-67/25');
  assert.equal(S(roundTo('0.5', 0)), '1');
  assert.equal(S(roundTo('-0.5', 0)), '-1');
  assert.equal(S(roundTo('1.004', 2)), '1');
  assert.equal(S(roundTo('1.005', 2)), '101/100'); // exact decimal ties round up, unlike Math.round(1.005 * 100)
  assert.equal(S(roundTo(new Fraction(1n, 3n), 4)), '3333/10000');
  assert.equal(S(roundTo(7)), '7');
  assert.throws(() => roundTo(1, -1), RangeError);
  assert.throws(() => roundTo(1, 2.5), RangeError);
});

test('formatMoney groups digits and keeps two decimals', () => {
  assert.equal(M(1234567.891), '1,234,567.89');
  assert.equal(M(0), '0.00');
  assert.equal(M(0.005), '0.01');
  assert.equal(M(-0.001), '0.00'); // no negative zero
  assert.equal(M(-1234.5), '-1,234.50');
  assert.equal(M('1/3'), '0.33');
  assert.equal(M(1234.5, { symbol: '$' }), '$1,234.50');
  assert.equal(M(-5, { symbol: '$' }), '-$5.00');
  assert.equal(M(1234567, { group: false }), '1234567.00');
  assert.equal(M('1/3', { decimals: 6 }), '0.333333');
  assert.equal(M(1234.6, { decimals: 0 }), '1,235');
});

// -------------------------------------------------------------------- interest

test('futureValue and presentValue compound exactly', () => {
  assert.equal(M(futureValue(1000, '5%', 10)), '1,628.89');
  assert.equal(M(presentValue(1000, '5%', 10)), '613.91');
  assert.equal(S(futureValue(100, '10%', 2)), '121');
  assert.equal(S(futureValue(100, '10%', 0)), '100');
  assert.equal(S(futureValue(100, 0, 50)), '100');
  assert.equal(S(futureValue('1/2', '1/2', 3)), '27/16');
  assert.equal(S(presentValue(futureValue(1234, '3.25%', 17), '3.25%', 17)), '1234'); // exact round trip
  assert.equal(S(futureValue(100, '-10%', 2)), '81');
});

test('rate and period validation', () => {
  assert.throws(() => futureValue(1, '-100%', 1), { name: 'RangeError', message: 'The rate per period must be greater than -100%' });
  assert.throws(() => futureValue(1, '1%', 1201), /periods must be an integer from 0 to 1200/);
  assert.throws(() => futureValue(1, '1%', 1.5), RangeError);
  assert.throws(() => futureValue(1, '1%', -1), RangeError);
  assert.throws(() => futureValue('x', '1%', 1), SyntaxError);
});

test('effectiveRate compounds a nominal yearly rate', () => {
  assert.equal(M(effectiveRate('6%', 12).mul(100), { decimals: 6 }), '6.167781');
  assert.equal(S(effectiveRate('10%', 1)), '1/10');
  assert.equal(S(effectiveRate('10%', 2)), '41/400');
  assert.equal(S(effectiveRate(0, 12)), '0');
  assert.throws(() => effectiveRate('6%', 0), RangeError);
});

// ------------------------------------------------------------------ annuities

test('annuityPayment matches the standard mortgage payment', () => {
  const payment = annuityPayment(200000, '6%/12', 360);
  assert.equal(M(payment), '1,199.10');
  assert.equal(M(payment.mul(360)), '431,676.38');
  assert.equal(M(payment.mul(360).sub(200000)), '231,676.38');
  assert.equal(S(annuityPayment(1200, 0, 12)), '100'); // no interest: just divide
  assert.equal(S(annuityPayment(1000, '10%', 1)), '1100');
  assert.throws(() => annuityPayment(1000, '5%', 0), RangeError);
});

test('annuityFutureValue and the payment formula are consistent', () => {
  assert.equal(M(annuityFutureValue(100, '1%', 12)), '1,268.25');
  assert.equal(S(annuityFutureValue(100, 0, 12)), '1200');
  assert.equal(S(annuityFutureValue(100, '10%', 3)), '331');
  // Paying the level payment for n periods grows to what the principal would have grown to.
  const p = 12345;
  const r = '2/3%';
  const n = 48;
  assert.equal(S(annuityFutureValue(annuityPayment(p, r, n), r, n)), S(futureValue(p, r, n)));
});

test('loanBalance falls to zero and agrees with the schedule', () => {
  assert.equal(M(loanBalance(200000, '6%/12', 360, 60)), '186,108.71');
  assert.equal(S(loanBalance(200000, '6%/12', 360, 360)), '0');
  assert.equal(S(loanBalance(5000, '1%', 24, 0)), '5000');
  const rows = amortization(5000, '1%', 24);
  for (const k of [1, 7, 12, 23]) assert.equal(S(rows[k - 1].balance), S(loanBalance(5000, '1%', 24, k)));
  assert.throws(() => loanBalance(1000, '1%', 12, 13), /paid cannot exceed the number of periods/);
});

// ----------------------------------------------------------------- amortization

test('exact amortization splits every payment into interest and principal', () => {
  const rows = amortization(1000, '1%', 3);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => M(r.payment)), ['340.02', '340.02', '340.02']);
  assert.deepEqual(rows.map((r) => M(r.interest)), ['10.00', '6.70', '3.37']);
  assert.deepEqual(rows.map((r) => M(r.balance)), ['669.98', '336.66', '0.00']);
  assert.equal(S(rows.at(-1).balance), '0'); // exactly zero, not just to the cent
  for (const r of rows) assert.equal(S(r.payment), S(r.interest.add(r.principal)));
  const totalPrincipal = rows.reduce((a, r) => a.add(r.principal), new Fraction(0n));
  assert.equal(S(totalPrincipal), '1000');
});

test('cents amortization rounds each step and clears the loan exactly', () => {
  const rows = amortization(1000, '1%', 3, { cents: true });
  assert.deepEqual(rows.map((r) => S(r.payment)), ['17001/50', '17001/50', '34003/100']); // last payment 340.03
  assert.deepEqual(rows.map((r) => S(r.interest)), ['10', '67/10', '337/100']);
  assert.equal(S(rows.at(-1).balance), '0');
  const mortgage = amortization(200000, '6%/12', 360, { cents: true });
  assert.equal(S(mortgage[0].payment), '11991/10');
  assert.equal(M(mortgage[0].interest), '1,000.00');
  assert.equal(S(mortgage.at(-1).balance), '0');
  assert.ok(mortgage.every((r) => r.payment.mul(100).isInteger && r.interest.mul(100).isInteger));
  assert.equal(M(mortgage.reduce((a, r) => a.add(r.interest), new Fraction(0n))), '231,677.04');
});

test('amortization limits the size of exact schedules', () => {
  assert.equal(amortization(1000, '1%', 360).length, 360);
  assert.throws(() => amortization(1000, '1%', 361), /exact schedule is limited to 360 periods/);
  assert.equal(amortization(100000, '5%/12', 1200, { cents: true }).length, 1200);
  assert.equal(S(amortization(1200, 0, 12)[0].interest), '0');
  assert.equal(S(amortization(1200, 0, 12)[11].balance), '0');
});

// ----------------------------------------------------------------- npv and irr

test('npv discounts cash flows exactly', () => {
  assert.equal(S(npv('10%', [-100, 110])), '0');
  assert.equal(S(npv('8%', [-1000, 300, 400, 500])), '347000/19683');
  assert.equal(M(npv('8%', [-1000, 300, 400, 500])), '17.63');
  assert.equal(S(npv(0, [-5, 2, 3])), '0');
  assert.equal(S(npv('10%', [100])), '100');
  assert.equal(S(npv('100%', [0, 0, 4])), '1');
  assert.throws(() => npv('5%', []), TypeError);
  assert.throws(() => npv('5%', 'abc'), TypeError);
  assert.throws(() => npv('5%', Array(1001).fill(1)), /At most 1000 cash flows/);
});

test('irr finds the rate that zeroes the net present value', () => {
  assert.ok(Math.abs(irr([-100, 110]) - 0.1) < 1e-12);
  assert.ok(Math.abs(irr([-100, -50, 300]) - 0.5) < 1e-12);
  const rate = irr([-1000, 300, 400, 500]);
  assert.ok(Math.abs(rate - 0.0889634) < 1e-6);
  assert.ok(Math.abs(npv(String(rate), [-1000, 300, 400, 500]).toNumber()) < 1e-6);
  assert.ok(irr([-100, 50, 50, 50]) > 0.2);
  assert.ok(irr([-100, 10, 10]) < 0); // a losing investment has a negative rate
  assert.throws(() => irr([1, 2, 3]), FinanceError);
  assert.throws(() => irr([-1, -2]), /at least one positive and one negative/);
  assert.throws(() => irr([]), TypeError);
});

// ------------------------------------------------------------------ properties

test('roundTo is within half a unit and idempotent on random fractions', () => {
  let state = 77;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let i = 0; i < 200; i++) {
    const f = new Fraction(BigInt(Math.floor(next() * 200001) - 100000), BigInt(1 + Math.floor(next() * 997)));
    const r = roundTo(f, 2);
    assert.ok(r.sub(f).abs().cmp('1/200') <= 0, S(f));
    assert.equal(S(roundTo(r, 2)), S(r));
    assert.ok(r.mul(100).isInteger);
  }
});

test('formatMoney agrees with toFixed away from ties', () => {
  for (const x of [0.1, 1.234, 99.999, 1234.5678, -0.49, -7.777, 100, 0.0049, 123456.789]) {
    const expected = x.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    assert.equal(M(x), expected.replace(/^-0\.00$/, '0.00'), String(x));
  }
});

test('a loan balance only falls and the payments cover the interest', () => {
  for (const [p, r, n] of [[10000, '1%', 24], [250000, '4.5%/12', 180], [999, '1/3', 5], [1, '10%', 10]]) {
    const payment = annuityPayment(p, r, n);
    assert.ok(payment.mul(n).cmp(p) > 0, 'with a positive rate you repay more than you borrowed');
    let previous = Fraction.from(p);
    for (let k = 1; k <= n; k += Math.max(1, Math.floor(n / 10))) {
      const balance = loanBalance(p, r, n, k);
      assert.ok(balance.cmp(previous) < 0, `balance after ${k}`);
      previous = balance;
    }
    assert.equal(S(loanBalance(p, r, n, n)), '0');
  }
});

test('npv at the irr is zero for several cash flow patterns', () => {
  for (const flows of [[-500, 200, 200, 200], [-1000, 0, 0, 1500], [-10, 3, 4, 5, 6], [-100, 30, 30, 30, 30]]) {
    const rate = irr(flows);
    assert.ok(Math.abs(npv(String(rate), flows).toNumber()) < 1e-6, flows.join());
    assert.ok(npv(String(rate - 0.01), flows).sign > 0 && npv(String(rate + 0.01), flows).sign < 0, 'npv falls as the rate rises');
  }
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 20_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :finance runs every operation', () => {
  const { code, out, err } = runRepl(
    ':finance fv 1000 5% 10',
    ':finance pv 1000 5% 10',
    ':finance pmt 200000 6%/12 360',
    ':finance balance 200000 6%/12 360 60',
    ':finance schedule 1000 1% 3',
    ':finance npv 8% -1000,300,400,500',
    ':finance irr -100,110',
    ':finance effective 6% 12',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    '1,628.89',
    '613.91',
    'payment: 1,199.10',
    'total paid: 431,676.38',
    'total interest: 231,676.38',
    '186,108.71',
    'n  payment  interest  principal  balance',
    '1   340.02     10.00     330.02   669.98',
    '2   340.02      6.70     333.32   336.66',
    '3   340.03      3.37     336.66     0.00',
    '17.63',
    '10.0000% per period',
    '6.167781%',
  ]);
});

test('REPL :finance reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':finance', ':finance foo', ':finance pmt 1 2', ':finance pmt 1000 5% 0', ':finance irr 1,2', ':finance fv 1 abc 2', ':finance schedule 1000 1% 12 0');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 7);
  assert.match(err[0], /usage: :finance <fv\|pv/);
  assert.match(err[1], /unknown finance operation "foo"/);
  assert.match(err[2], /usage: :finance pmt <principal> <rate> <periods>/);
  assert.match(err[3], /periods must be an integer from 1 to 1200/);
  assert.match(err[4], /at least one positive and one negative/);
  assert.match(err[5], /Invalid fraction "abc"/);
  assert.match(err[6], /rows must be a positive integer/);
});
