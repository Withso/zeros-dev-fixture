import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { convert, units, Rational, CalcError } from "./calc.mjs";
import * as direct from "./units.mjs";
import { createSession } from "./repl.mjs";

const { parseUnit, dimensionName, listUnits } = units;
const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const exact = (v, from, to) => String(convert(v, from, to, { exact: true }));
const close = (actual, expected, tolerance = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not ${expected}`);

test("the facade re-exports the units module", () => {
  assert.equal(convert, direct.convert);
  assert.equal(units.parseUnit, direct.parseUnit);
});

test("length conversions are exact where the definitions are", () => {
  assert.equal(convert(1, "ft", "in"), 12);
  assert.equal(convert(1, "yd", "ft"), 3);
  assert.equal(convert(1, "in", "cm"), 2.54);
  assert.equal(convert(1, "mi", "m"), 1609.344);
  assert.equal(convert(1, "nmi", "m"), 1852);
  assert.equal(convert(5280, "ft", "mi"), 1);
  close(convert(5, "km", "mi"), 3.1068559611866697);
});

test("results are computed on fractions, so there is no floating-point drift", () => {
  assert.equal(convert(0.1, "m", "cm"), 10);
  assert.equal(convert(0.3, "m", "mm"), 300);
  assert.equal(exact(5, "km", "mi"), "78125/25146");
  assert.equal(exact(1, "ft", "in"), "12");
  assert.equal(exact(1, "mph", "km/h"), "25146/15625");
  assert.ok(convert(1, "ft", "m", { exact: true }) instanceof Rational);
});

test("mass, time and volume", () => {
  assert.equal(convert(1, "lb", "oz"), 16);
  assert.equal(convert(1, "kg", "g"), 1000);
  close(convert(1, "kg", "lb"), 2.2046226218487757);
  assert.equal(convert(2, "h", "min"), 120);
  assert.equal(convert(1, "wk", "d"), 7);
  assert.equal(convert(1, "d", "s"), 86400);
  assert.equal(convert(1, "gal", "qt"), 4);
  assert.equal(convert(1, "gal", "cup"), 16);
  assert.equal(convert(1, "gal", "L"), 3.785411784);
  assert.equal(convert(1, "tbsp", "tsp"), 3);
  assert.equal(convert(1, "L", "mL"), 1000);
});

test("metric prefixes work on symbols and on long names", () => {
  assert.equal(convert(1, "km", "m"), 1000);
  assert.equal(convert(1, "mm", "m"), 0.001);
  assert.equal(convert(1, "µm", "nm"), 1000);
  assert.equal(convert(1, "um", "nm"), 1000);
  assert.equal(convert(250, "mg", "g"), 0.25);
  assert.equal(convert(1, "Mg", "kg"), 1000);
  assert.equal(convert(1, "kilometers", "meters"), 1000);
  assert.equal(convert(1, "milligram", "gram"), 0.001);
  assert.equal(convert(1, "ms", "s"), 0.001);
  assert.equal(convert(1, "kPa", "Pa"), 1000);
  assert.equal(convert(1, "GHz", "Hz"), 1e9);
});

test("exact spellings win over prefixes (min, mi, d, pt, cal)", () => {
  assert.equal(convert(1, "min", "s"), 60);
  assert.equal(convert(1, "mi", "ft"), 5280);
  assert.equal(convert(1, "d", "h"), 24);
  assert.equal(convert(1, "pt", "cup"), 2);
  assert.equal(convert(1, "kcal", "cal"), 1000);
  assert.equal(parseUnit("mm").text, "mm");
  assert.deepEqual(parseUnit("min").dimension, [0, 0, 1, 0, 0]);
  assert.deepEqual(parseUnit("mm").dimension, [1, 0, 0, 0, 0]);
});

test("a prefix only attaches to units that allow it, in the matching spelling", () => {
  for (const bad of ["kft", "kmin", "kilofoot", "kmeters", "kilom", "Kib", "Kim", "kibimeter"]) {
    assert.throws(() => parseUnit(bad), /Unknown unit/, bad);
  }
});

test("temperature scales use their offsets", () => {
  assert.equal(convert(100, "degC", "degF"), 212);
  assert.equal(convert(32, "degF", "degC"), 0);
  assert.equal(convert(-40, "degC", "degF"), -40);
  assert.equal(convert(0, "degC", "K"), 273.15);
  assert.equal(convert(0, "K", "degC"), -273.15);
  assert.equal(convert(98.6, "°F", "°C"), 37);
  assert.equal(exact(0, "degF", "K"), "45967/180");
  assert.equal(convert(1, "K", "mK"), 1000);
});

test("temperature scales cannot be combined with other units", () => {
  for (const bad of ["degC*m", "degC^2", "J/degC", "(degC)/s"]) {
    assert.throws(() => parseUnit(bad), (e) => e instanceof CalcError && /can only be used on its own/.test(e.message), bad);
  }
  assert.equal(convert(1, "J/K", "J/K"), 1);
  assert.equal(parseUnit("(degC)").affine, true);
});

test("compound units multiply, divide and take integer powers", () => {
  close(convert(100, "km/h", "m/s"), 27.77777777777778);
  assert.equal(exact(100, "km/h", "m/s"), "250/9");
  assert.equal(convert(1, "m^2", "cm^2"), 10000);
  assert.equal(convert(1, "m²", "cm²"), 10000);
  assert.equal(convert(1, "m^3", "L"), 1000);
  assert.equal(convert(1, "m³", "L"), 1000);
  assert.equal(convert(1, "N", "kg*m/s^2"), 1);
  assert.equal(convert(1, "kg*m/s^2", "kg*m*s^-2"), 1);
  assert.equal(convert(1, "1/s", "Hz"), 1);
  assert.equal(convert(1, "W*h", "Wh"), 1);
  assert.equal(convert(1, "kg*m^2/s^2", "J"), 1);
  assert.equal(convert(60, "m/s", "km/min"), 3.6);
  assert.equal(convert(1, "m/m", "1"), 1);
});

test("`/` binds left to right and parentheses group", () => {
  assert.equal(convert(1, "kg/m/s", "kg/(m*s)"), 1);
  assert.equal(convert(1, "m/s*s", "m"), 1);
  assert.equal(convert(1, "J/(kg*K)", "m^2/(s^2*K)"), 1);
  assert.deepEqual(parseUnit("m/s^2").dimension, [1, 0, -2, 0, 0]);
  assert.deepEqual(parseUnit("(m/s)^2").dimension, [2, 0, -2, 0, 0]);
  assert.deepEqual(parseUnit(" m * s ").dimension, [1, 0, 1, 0, 0]);
});

test("energy, power and pressure", () => {
  assert.equal(convert(1, "kWh", "J"), 3600000);
  assert.equal(convert(1, "cal", "J"), 4.184);
  assert.equal(convert(1, "atm", "Pa"), 101325);
  assert.equal(convert(1, "bar", "kPa"), 100);
  close(convert(1, "atm", "psi"), 14.695948775513449);
  close(convert(1, "hp", "W"), 745.6998715822702);
  close(convert(1, "lbf", "N"), 4.4482216152605);
  assert.equal(convert(1, "kn", "nmi/h"), 1);
});

test("data units: bits, bytes, decimal and binary prefixes", () => {
  assert.equal(convert(1, "B", "bit"), 8);
  assert.equal(convert(1, "KiB", "B"), 1024);
  assert.equal(convert(1, "kB", "B"), 1000);
  assert.equal(convert(1, "GiB", "MiB"), 1024);
  assert.equal(convert(1, "GiB", "MB"), 1073.741824);
  assert.equal(convert(1, "Mbit", "kB"), 125);
  assert.equal(convert(8, "bits", "bytes"), 1);
  assert.equal(convert(1, "MB/s", "Mbit/s"), 8);
});

test("long names and plurals", () => {
  assert.equal(convert(2, "feet", "inches"), 24);
  assert.equal(convert(1, "miles", "kilometers") > 1.6, true);
  assert.equal(convert(1, "hours", "seconds"), 3600);
  assert.equal(convert(1, "pounds", "ounces"), 16);
  assert.equal(convert(1, "celsius", "kelvin"), 274.15);
  assert.equal(convert(1, "fahrenheit", "celsius") < 0, true);
});

test("accepts numbers, BigInts and Rationals as values", () => {
  assert.equal(convert(2n, "ft", "in"), 24);
  assert.equal(convert(new Rational(1n, 2n), "ft", "in"), 6);
  assert.equal(exact(new Rational(1n, 3n), "ft", "in"), "4");
  assert.equal(convert(-3, "m", "cm"), -300);
  assert.equal(convert(0, "km", "mi"), 0);
  assert.throws(() => convert("5", "m", "cm"), TypeError);
  assert.throws(() => convert(NaN, "m", "cm"), CalcError);
  assert.throws(() => convert(Infinity, "m", "cm"), CalcError);
});

test("converting between different dimensions names both", () => {
  assert.throws(() => convert(1, "m", "kg"), (e) => e instanceof CalcError && e.message === "Cannot convert m to kg: length and mass differ");
  assert.throws(() => convert(1, "J", "W"), /energy and power differ/);
  assert.throws(() => convert(1, "m/s", "m"), /speed and length differ/);
  assert.throws(() => convert(1, "m^2", "m^3"), /area and volume differ/);
  assert.throws(() => convert(1, "m*s", "m"), /length\*time and length differ/);
  assert.throws(() => convert(1, "degC", "m"), /temperature and length differ/);
});

test("malformed or unknown units throw a CalcError", () => {
  const cases = [
    ["foo", /Unknown unit "foo"/],
    ["", /Expected a unit/],
    ["   ", /Expected a unit/],
    ["m/", /found the end/],
    ["/s", /Expected a unit/],
    ["m^", /Expected an integer exponent/],
    ["m^x", /Expected an integer exponent/],
    ["m^2.5", /Unexpected/],
    ["m^99", /out of range/],
    ["(m", /Expected "\)"/],
    ["m)", /Unexpected/],
    ["m s", /Unexpected "s"/],
    ["2m", /Only 1 can stand alone/],
    ["m$", /Unexpected character "\$"/],
  ];
  for (const [text, pattern] of cases) {
    assert.throws(() => parseUnit(text), (e) => e instanceof CalcError && pattern.test(e.message), JSON.stringify(text));
  }
  assert.throws(() => parseUnit(5), TypeError);
  assert.throws(() => convert(1, "m", "furlong"), /Unknown unit "furlong"/);
});

test("parseUnit describes a unit with an exact factor", () => {
  const km = parseUnit("km");
  assert.equal(km.text, "km");
  assert.equal(String(km.factor), "1000");
  assert.equal(km.affine, false);
  assert.equal(String(parseUnit("in").factor), "127/5000");
  assert.equal(String(parseUnit("degF").offset), "45967/180");
  assert.equal(Object.isFrozen(km), true);
});

test("dimensionName gives readable names and composes unknown ones", () => {
  assert.equal(dimensionName(parseUnit("m").dimension), "length");
  assert.equal(dimensionName(parseUnit("N").dimension), "force");
  assert.equal(dimensionName(parseUnit("m/s^2").dimension), "acceleration");
  assert.equal(dimensionName(parseUnit("m/m").dimension), "dimensionless");
  assert.equal(dimensionName(parseUnit("kg*m").dimension), "length*mass");
  assert.equal(dimensionName(parseUnit("m^2/s").dimension), "length^2/time");
  assert.equal(dimensionName(parseUnit("1/m").dimension), "1/length");
  assert.throws(() => dimensionName([1, 2]), TypeError);
});

test("listUnits groups the canonical symbols", () => {
  const groups = listUnits();
  const length = groups.find((g) => g.group === "length");
  assert.deepEqual(length.units.slice(0, 3), ["m", "in", "ft"]);
  assert.ok(groups.some((g) => g.group === "temperature" && g.units.includes("degC")));
  assert.ok(groups.every((g) => g.units.length > 0));
  assert.equal(new Set(groups.map((g) => g.group)).size, groups.length);
  for (const { units: names } of groups) for (const name of names) assert.doesNotThrow(() => parseUnit(name), name);
});

test("round trips agree for every pair of units of the same dimension", () => {
  for (const { units: names } of listUnits()) {
    for (const a of names) {
      for (const b of names) {
        const there = convert(7, a, b, { exact: true });
        const back = convert(there, b, a, { exact: true });
        assert.equal(String(back), "7", `${a} -> ${b} -> ${a}`);
      }
    }
  }
});

test("REPL :convert in float mode", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":convert 5 km to mi").out, ["3.10685596119"]);
  assert.deepEqual(session.handle(":convert 100 degC to degF").out, ["212"]);
  assert.deepEqual(session.handle(":convert 100 km/h to m/s").out, ["27.7777777778"]);
  session.handle(":set d 3");
  assert.deepEqual(session.handle(":convert d*2 + 1 ft to in").out, ["84"]);
  assert.deepEqual(session.handle(":convert 1 GiB to MB").out, ["1073.741824"]);
});

test("REPL :convert in exact mode prints fractions", () => {
  const session = createSession({ exact: true });
  assert.deepEqual(session.handle(":convert 5 km to mi").out, ["78125/25146"]);
  assert.deepEqual(session.handle(":convert 1/3 ft to in").out, ["4"]);
  assert.deepEqual(session.handle(":convert 100 degC to degF").out, ["212"]);
});

test("REPL :convert reports errors and usage without ending the session", () => {
  const session = createSession();
  assert.match(session.handle(":convert 1 m to kg").err[0], /^error: Cannot convert m to kg/);
  assert.match(session.handle(":convert 1 foo to m").err[0], /^error: Unknown unit "foo"/);
  assert.match(session.handle(":convert 1 m to").err[0], /^error: usage: :convert VALUE FROM to TO/);
  assert.match(session.handle(":convert").err[0], /^error: usage: :convert/);
  assert.match(session.handle(":convert 1 +  m to km").err[0], /^error: /);
  assert.match(session.handle(":convert f(x) = x m to km").err[0], /^error: /);
  assert.deepEqual(session.handle(":convert 1 km to m").out, ["1000"]);
});

test("REPL :units lists the groups and :help mentions :convert", () => {
  const session = createSession();
  const { out } = session.handle(":units");
  assert.ok(out.includes("length: m, in, ft, yd, mi, nmi"));
  assert.ok(out.some((line) => line.startsWith("temperature: K, degC, degF")));
  assert.match(session.handle(":help").out[0], /:convert VALUE FROM to TO/);
});

test("the REPL script converts piped input", () => {
  const input = [":convert 26.2 mi to km", ":convert 1 h to s", ":convert 1 m to kg", ":convert 72 degF to degC", ""].join("\n");
  const r = spawnSync(process.execPath, [REPL], { input, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "42.1648128\n3600\n22.2222222222\n");
  assert.equal(r.stderr, "error: Cannot convert m to kg: length and mass differ\n");
  const e = spawnSync(process.execPath, [REPL, "--exact"], { input: ":convert 72 degF to degC\n", encoding: "utf8" });
  assert.equal(e.stdout, "200/9\n");
});
