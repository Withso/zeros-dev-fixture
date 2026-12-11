"""Tests for length, mass, temperature, time, speed, volume, area, data, energy, pressure, power, force, frequency, angle, torque, density, luminance, illuminance, flux, flow, viscosity, kinematic, conductivity, and resistivity."""

import contextlib
import io
import json
import re
import subprocess
import sys
import unittest
from decimal import Decimal, localcontext
from pathlib import Path


TOOL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOL))

import units


# 15 length, 10 mass, 8 temperature, and 7 time conversions.
CONVERSIONS = (
    ("1", "km", "m", "1000"),
    ("1", "m", "cm", "100"),
    ("1", "m", "mm", "1000"),
    ("1", "cm", "mm", "10"),
    ("1", "in", "cm", "2.54"),
    ("12", "in", "ft", "1"),
    ("3", "ft", "yd", "1"),
    ("1", "ft", "m", "0.3048"),
    ("1", "yd", "m", "0.9144"),
    ("1", "mi", "m", "1609.344"),
    ("1", "mi", "km", "1.609344"),
    ("1", "nmi", "m", "1852"),
    ("1", "m", "nm", "1000000000"),
    ("1", "m", "um", "1000000"),
    ("1", "km", "cm", "100000"),
    ("1", "kg", "g", "1000"),
    ("1", "g", "mg", "1000"),
    ("1", "kg", "mg", "1000000"),
    ("1", "t", "kg", "1000"),
    ("1", "lb", "kg", "0.45359237"),
    ("16", "oz", "lb", "1"),
    ("1", "oz", "g", "28.349523125"),
    ("1", "st", "lb", "14"),
    ("1", "st", "kg", "6.35029318"),
    ("1", "g", "ug", "1000000"),
    ("0", "C", "F", "32"),
    ("100", "C", "F", "212"),
    ("32", "F", "C", "0"),
    ("212", "F", "C", "100"),
    ("0", "C", "K", "273.15"),
    ("0", "K", "C", "-273.15"),
    ("32", "F", "K", "273.15"),
    ("-40", "C", "F", "-40"),
    ("1", "min", "s", "60"),
    ("1", "h", "min", "60"),
    ("1", "h", "s", "3600"),
    ("1", "d", "h", "24"),
    ("1", "wk", "d", "7"),
    ("1", "s", "ms", "1000"),
    ("1", "ms", "us", "1000"),
)

EXPECTED_LIST = (
    'length\n'
    '  nm      nanometre\n'
    '  um      micrometre\n'
    '  mm      millimetre\n'
    '  cm      centimetre\n'
    '  m       metre\n'
    '  km      kilometre\n'
    '  in      inch\n'
    '  ft      foot\n'
    '  yd      yard\n'
    '  mi      mile\n'
    '  nmi     nautical mile\n'
    '\n'
    'mass\n'
    '  ug      microgram\n'
    '  mg      milligram\n'
    '  g       gram\n'
    '  kg      kilogram\n'
    '  t       tonne\n'
    '  oz      ounce\n'
    '  lb      pound\n'
    '  st      stone\n'
    '\n'
    'temperature\n'
    '  C       celsius\n'
    '  F       fahrenheit\n'
    '  K       kelvin\n'
    '\n'
    'time\n'
    '  ns      nanosecond\n'
    '  us      microsecond\n'
    '  ms      millisecond\n'
    '  s       second\n'
    '  min     minute\n'
    '  h       hour\n'
    '  d       day\n'
    '  wk      week\n'
    '\n'
    'speed\n'
    '  m/s     metre per second\n'
    '  cm/s    centimetre per second\n'
    '  ft/s    foot per second\n'
    '  km/h    kilometre per hour\n'
    '  mph     mile per hour\n'
    '  kn      knot\n'
    '\n'
    'volume\n'
    '  m3      cubic metre\n'
    '  L       litre\n'
    '  mL      millilitre\n'
    '  cm3     cubic centimetre\n'
    '  in3     cubic inch\n'
    '  ft3     cubic foot\n'
    '  floz    fluid ounce\n'
    '  cup     cup\n'
    '  pt      pint\n'
    '  qt      quart\n'
    '  gal     gallon\n'
    '\n'
    'area\n'
    '  mm2     square millimetre\n'
    '  cm2     square centimetre\n'
    '  m2      square metre\n'
    '  ha      hectare\n'
    '  km2     square kilometre\n'
    '  in2     square inch\n'
    '  ft2     square foot\n'
    '  yd2     square yard\n'
    '  ac      acre\n'
    '  mi2     square mile\n'
    '\n'
    'data\n'
    '  bit     bit\n'
    '  byte    byte\n'
    '  kbit    kilobit\n'
    '  Mbit    megabit\n'
    '  Gbit    gigabit\n'
    '  kB      kilobyte\n'
    '  MB      megabyte\n'
    '  GB      gigabyte\n'
    '  TB      terabyte\n'
    '  KiB     kibibyte\n'
    '  MiB     mebibyte\n'
    '  GiB     gibibyte\n'
    '  TiB     tebibyte\n'
    '\n'
    'energy\n'
    '  J       joule\n'
    '  kJ      kilojoule\n'
    '  MJ      megajoule\n'
    '  cal     calorie\n'
    '  kcal    kilocalorie\n'
    '  Wh      watt hour\n'
    '  kWh     kilowatt hour\n'
    '  BTU     british thermal unit\n'
    '\n'
    'pressure\n'
    '  Pa      pascal\n'
    '  hPa     hectopascal\n'
    '  kPa     kilopascal\n'
    '  MPa     megapascal\n'
    '  bar     bar\n'
    '  mbar    millibar\n'
    '  atm     atmosphere\n'
    '  torr    torr\n'
    '  inHg    inch of mercury\n'
    '  psi     pound-force per square inch\n'
    '\n'
    'power\n'
    '  W       watt\n'
    '  kW      kilowatt\n'
    '  MW      megawatt\n'
    '  hp      horsepower\n'
    '  PS      metric horsepower\n'
    '  BTUh    BTU per hour\n'
    '\n'
    'force\n'
    '  N       newton\n'
    '  kN      kilonewton\n'
    '  MN      meganewton\n'
    '  dyn     dyne\n'
    '  kgf     kilogram-force\n'
    '  tf      tonne-force\n'
    '  lbf     pound-force\n'
    '  ozf     ounce-force\n'
    '  kip     kip\n'
    '\n'
    'frequency\n'
    '  Hz      hertz\n'
    '  kHz     kilohertz\n'
    '  MHz     megahertz\n'
    '  GHz     gigahertz\n'
    '  THz     terahertz\n'
    '  rps     revolution per second\n'
    '  rpm     revolution per minute\n'
    '  bpm     beat per minute\n'
    '\n'
    'angle\n'
    '  rad     radian\n'
    '  deg     degree\n'
    '  amin    arcminute\n'
    '  asec    arcsecond\n'
    '  gon     gradian\n'
    '  turn    turn\n'
    '\n'
    'torque\n'
    '  N·m     newton-metre\n'
    '  kN·m    kilonewton-metre\n'
    '  N·cm    newton-centimetre\n'
    '  kgf·m   kilogram-force metre\n'
    '  kgf·cm  kilogram-force centimetre\n'
    '  lbf·ft  pound-force foot\n'
    '  lbf·in  pound-force inch\n'
    '  ozf·in  ounce-force inch\n'
    '  dyn·cm  dyne centimetre\n'
    '\n'
    'density\n'
    '  kg/m3   kilogram per cubic metre\n'
    '  g/cm3   gram per cubic centimetre\n'
    '  g/mL    gram per millilitre\n'
    '  g/L     gram per litre\n'
    '  kg/L    kilogram per litre\n'
    '  t/m3    tonne per cubic metre\n'
    '  lb/ft3  pound per cubic foot\n'
    '  lb/in3  pound per cubic inch\n'
    '  lb/gal  pound per gallon\n'
    '  oz/gal  ounce per gallon\n'
    '  SG      specific gravity\n'
    '\n'
    'luminance\n'
    '  cd/m2   candela per square metre\n'
    '  cd/cm2  candela per square centimetre\n'
    '  cd/mm2  candela per square millimetre\n'
    '  cd/ft2  candela per square foot\n'
    '  cd/in2  candela per square inch\n'
    '  lam     lambert\n'
    '  mlam    millilambert\n'
    '  fL      foot-lambert\n'
    '  asb     apostilb\n'
    '\n'
    'illuminance\n'
    '  lx      lux\n'
    '  klx     kilolux\n'
    '  mlx     millilux\n'
    '  ph      phot\n'
    '  lm/mm2  lumen per square millimetre\n'
    '  fc      foot-candle\n'
    '  lm/in2  lumen per square inch\n'
    '\n'
    'flux\n'
    '  lm      lumen\n'
    '  klm     kilolumen\n'
    '  mlm     millilumen\n'
    '  mscp    mean spherical candlepower\n'
    '\n'
    'flow\n'
    '  m3/s    cubic metre per second\n'
    '  L/s     litre per second\n'
    '  mL/s    millilitre per second\n'
    '  L/min   litre per minute\n'
    '  mL/min  millilitre per minute\n'
    '  m3/h    cubic metre per hour\n'
    '  L/h     litre per hour\n'
    '  gpm     gallon per minute\n'
    '  cfs     cubic foot per second\n'
    '  cfm     cubic foot per minute\n'
    '\n'
    'viscosity\n'
    '  Pa·s    pascal-second\n'
    '  mPa·s   millipascal-second\n'
    '  P       poise\n'
    '  cP      centipoise\n'
    '  psi·s   pound-force second per square inch\n'
    '  psf·s   pound-force second per square foot\n'
    '\n'
    'kinematic\n'
    '  m2/s    square metre per second\n'
    '  cm2/s   square centimetre per second\n'
    '  mm2/s   square millimetre per second\n'
    '  Stk     stokes\n'
    '  cSt     centistokes\n'
    '  ft2/s   square foot per second\n'
    '  in2/s   square inch per second\n'
    '\n'
    'conductivity\n'
    '  W/mK    watt per metre kelvin\n'
    '  W/cmK   watt per centimetre kelvin\n'
    '  kW/mK   kilowatt per metre kelvin\n'
    '  calcm   calorie per second centimetre\n'
    '  kcalm   kilocalorie per hour metre\n'
    '  Btuft   BTU per hour foot fahrenheit\n'
    '\n'
    'resistivity\n'
    '  mK/W    metre kelvin per watt\n'
    '  cmK/W   centimetre kelvin per watt\n'
    '  mmK/W   millimetre kelvin per watt\n'
    '  ftBtu   foot hour fahrenheit per BTU\n'
    '  mhcal   metre hour celsius per kilocalorie\n'
    '  cmcal   centimetre second celsius per calorie\n'
)


def run_cli(*args):
    return subprocess.run(
        [sys.executable, str(TOOL / "units.py"), *map(str, args)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=30,
    )


class ConversionTests(unittest.TestCase):
    def test_table_lists_40_conversions(self):
        self.assertEqual(len(CONVERSIONS), 40)
        triples = [(value, src, dst) for value, src, dst, _ in CONVERSIONS]
        self.assertEqual(len(triples), len(set(triples)))
        counts = {}
        for _, src, dst, _ in CONVERSIONS:
            source = units.resolve_unit(src)
            target = units.resolve_unit(dst)
            self.assertEqual(source.quantity, target.quantity)
            counts[source.quantity] = counts.get(source.quantity, 0) + 1
        self.assertEqual(
            counts,
            {"length": 15, "mass": 10, "temperature": 8, "time": 7},
        )

    def test_each_conversion_has_its_own_test(self):
        names = [
            name
            for name in dir(self)
            if re.fullmatch(r"test_\d{2}_(?:length|mass|temperature|time)_.+_to_.+", name)
        ]
        self.assertEqual(len(names), 40)


def _conversion_test(value, src, dst, expected):
    def test(self):
        result = units.convert(value, src, dst)
        source = units.resolve_unit(src)
        target = units.resolve_unit(dst)
        self.assertEqual(result.quantity, source.quantity)
        self.assertEqual(result.from_unit, source.symbol)
        self.assertEqual(result.to_unit, target.symbol)
        self.assertEqual(result.input, value)
        self.assertEqual(result.value, expected)
        self.assertEqual(result.amount, Decimal(expected))
        self.assertFalse(result.delta)
        back = units.convert(result.value, dst, src)
        self.assertEqual(back.value, value)
        self.assertEqual(back.amount, Decimal(value))

    test.__doc__ = f"{value} {src} = {expected} {dst}"
    return test


for _index, (_value, _src, _dst, _expected) in enumerate(CONVERSIONS, start=1):
    _quantity = units.resolve_unit(_src).quantity
    _name = f"test_{_index:02d}_{_quantity}_{_src}_to_{_dst}"
    setattr(ConversionTests, _name, _conversion_test(_value, _src, _dst, _expected))


class CatalogTests(unittest.TestCase):
    maxDiff = None

    def test_symbols_and_base_factors(self):
        self.assertEqual(
            [unit.symbol for unit in units.list_units()],
            [
                "nm", "um", "mm", "cm", "m", "km", "in", "ft", "yd", "mi", "nmi",
                "ug", "mg", "g", "kg", "t", "oz", "lb", "st",
                "C", "F", "K",
                "ns", "us", "ms", "s", "min", "h", "d", "wk",
                "m/s", "cm/s", "ft/s", "km/h", "mph", "kn",
                "m3", "L", "mL", "cm3", "in3", "ft3", "floz", "cup", "pt", "qt", "gal",
                "mm2", "cm2", "m2", "ha", "km2", "in2", "ft2", "yd2", "ac", "mi2",
                "bit", "byte", "kbit", "Mbit", "Gbit", "kB", "MB", "GB", "TB",
                "KiB", "MiB", "GiB", "TiB",
                "J", "kJ", "MJ", "cal", "kcal", "Wh", "kWh", "BTU",
                "Pa", "hPa", "kPa", "MPa", "bar", "mbar", "atm", "torr", "inHg", "psi",
                "W", "kW", "MW", "hp", "PS", "BTUh",
                "N", "kN", "MN", "dyn", "kgf", "tf", "lbf", "ozf", "kip",
                "Hz", "kHz", "MHz", "GHz", "THz", "rps", "rpm", "bpm",
                "rad", "deg", "amin", "asec", "gon", "turn",
                "N·m", "kN·m", "N·cm", "kgf·m", "kgf·cm", "lbf·ft", "lbf·in", "ozf·in", "dyn·cm",
                "kg/m3", "g/cm3", "g/mL", "g/L", "kg/L", "t/m3", "lb/ft3", "lb/in3", "lb/gal", "oz/gal", "SG",
                "cd/m2", "cd/cm2", "cd/mm2", "cd/ft2", "cd/in2", "lam", "mlam", "fL", "asb",
                "lx", "klx", "mlx", "ph", "lm/mm2", "fc", "lm/in2",
                "lm", "klm", "mlm", "mscp",
                "m3/s", "L/s", "mL/s", "L/min", "mL/min", "m3/h", "L/h", "gpm", "cfs", "cfm",
                "Pa·s", "mPa·s", "P", "cP", "psi·s", "psf·s",
                "m2/s", "cm2/s", "mm2/s", "Stk", "cSt", "ft2/s", "in2/s",
                "W/mK", "W/cmK", "kW/mK", "calcm", "kcalm", "Btuft",
                "mK/W", "cmK/W", "mmK/W", "ftBtu", "mhcal", "cmcal",
            ],
        )
        factors = {
            "nm": "1e-9",
            "um": "1e-6",
            "mm": "0.001",
            "cm": "0.01",
            "m": "1",
            "km": "1000",
            "in": "0.0254",
            "ft": "0.3048",
            "yd": "0.9144",
            "mi": "1609.344",
            "nmi": "1852",
            "ug": "1e-9",
            "mg": "0.000001",
            "g": "0.001",
            "kg": "1",
            "t": "1000",
            "oz": "0.028349523125",
            "lb": "0.45359237",
            "st": "6.35029318",
            "ns": "1e-9",
            "us": "0.000001",
            "ms": "0.001",
            "s": "1",
            "min": "60",
            "h": "3600",
            "d": "86400",
            "wk": "604800",
        }
        for symbol, factor in factors.items():
            unit = units.resolve_unit(symbol)
            self.assertEqual(unit.factor, Decimal(factor))
            self.assertEqual(unit.per, Decimal(1))
        for symbol in ("C", "F", "K"):
            self.assertIsNone(units.resolve_unit(symbol).factor)

    def test_every_registered_name_resolves(self):
        for unit in units.list_units():
            for name in (unit.symbol, unit.name, *unit.aliases):
                with self.subTest(name=name):
                    self.assertIs(units.resolve_unit(name), unit)
                    self.assertIs(units.resolve_unit(f"  {name}  "), unit)
                    # kN is a kilonewton; KN is still the knot.
                    # Nm is a newton-metre; NM is still the nanometre.
                    if name not in {"kN", "Nm"}:
                        self.assertIs(units.resolve_unit(name.upper()), unit)

    def test_text_and_json_catalogs(self):
        self.assertEqual(units.render_units(units.list_units()), EXPECTED_LIST)
        self.assertEqual(
            units.render_units(units.list_units("temperature")),
            "temperature\n  C  celsius\n  F  fahrenheit\n  K  kelvin\n",
        )
        self.assertEqual(units.list_units(" TIME "), units.list_units("time"))
        payload = json.loads(units.render_units_json(units.list_units()))
        self.assertEqual(len(payload), 192)
        self.assertEqual(
            payload[0],
            {"name": "nanometre", "quantity": "length", "symbol": "nm"},
        )
        self.assertEqual(
            [item["symbol"] for item in payload if item["quantity"] == "temperature"],
            ["C", "F", "K"],
        )

    def test_unknown_quantity(self):
        with self.assertRaisesRegex(units.UnitError, "unknown quantity: conductance"):
            units.list_units("conductance")


class BehaviorTests(unittest.TestCase):
    def test_aliases_spelling_and_micro_signs(self):
        cases = (
            ("1", "kilometer", "metres", "1000"),
            ("1", "feet", "inches", "12"),
            ("1", "pounds", "ounces", "16"),
            ("1", "metric ton", "kg", "1000"),
            ("0", "degrees celsius", "kelvin", "273.15"),
            ("0", "℃", "℉", "32"),
            ("1", "μm", "micrometres", "1"),
            ("1", "µs", "nanoseconds", "1000"),
            ("1", "mcg", "ug", "1"),
            ("1", "KM", "M", "1000"),
            ("0", "c", "f", "32"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.value, expected)

    def test_canonical_input_and_scientific_notation(self):
        result = units.convert("01", "km", "m")
        self.assertEqual((result.input, result.value), ("1", "1000"))
        result = units.convert("1.2300", "m", "cm")
        self.assertEqual((result.input, result.value), ("1.23", "123"))
        result = units.convert("1e3", "m", "km")
        self.assertEqual((result.input, result.value), ("1000", "1"))
        result = units.convert("+5", "km", "m")
        self.assertEqual((result.input, result.value), ("5", "5000"))
        result = units.convert("-.5", "km", "m")
        self.assertEqual(result.value, "-500")
        self.assertEqual(units.convert(1, "km", "m").value, "1000")
        self.assertEqual(units.convert(Decimal("2.54"), "cm", "in").value, "1")

    def test_rounding(self):
        self.assertEqual(units.convert("100", "F", "C").value, "37.7777777778")
        self.assertEqual(units.convert("100", "F", "C", precision=2).value, "37.78")
        self.assertEqual(units.convert("98.6", "F", "C", precision=2).value, "37.00")
        self.assertEqual(units.convert("1", "km", "m", precision=2).value, "1000.00")
        self.assertEqual(units.convert("-100", "F", "C").value, "-73.3333333333")
        self.assertEqual(units.convert("1", "F", "C", delta=True).value, "0.555555555556")
        self.assertEqual(units.convert("100", "F", "C", sig=4).value, "37.78")
        long = units.convert("1.234567890123456789", "m", "m")
        self.assertEqual(long.input, "1.234567890123456789")
        self.assertEqual(long.value, "1.23456789012")
        self.assertEqual(units.format_number(Decimal("1.005"), precision=2), "1.01")
        self.assertEqual(units.format_number(Decimal("-2.5"), precision=0), "-3")
        self.assertEqual(units.format_number(Decimal("-40.25"), precision=1), "-40.3")
        self.assertEqual(units.format_number(Decimal("-0.04"), precision=0), "0")
        self.assertEqual(units.format_number(Decimal("0"), precision=2), "0.00")
        kept = units.convert("1.20", "km", "m", precision=2)
        self.assertEqual(kept.input, "1.2")
        self.assertEqual(kept.value, "1200.00")

    def test_temperature_points_and_intervals(self):
        self.assertEqual(units.convert("98.6", "F", "C").value, "37")
        self.assertEqual(units.convert("-100", "C", "F").value, "-148")
        self.assertEqual(units.convert("1", "K", "C").value, "-272.15")
        self.assertEqual(units.convert("0", "C", "F", delta=True).value, "0")
        self.assertEqual(units.convert("1", "C", "F", delta=True).value, "1.8")
        self.assertEqual(units.convert("1", "C", "K", delta=True).value, "1")
        self.assertEqual(units.convert("9", "F", "C", delta=True).value, "5")
        self.assertEqual(units.convert("1.8", "F", "C", delta=True).value, "1")
        for symbol in ("C", "F", "K"):
            point = units.convert("5", symbol, symbol)
            interval = units.convert("5", symbol, symbol, delta=True)
            self.assertEqual(point.value, "5")
            self.assertEqual(interval.value, "5")
            self.assertTrue(interval.delta)
            self.assertFalse(point.delta)

    def test_identity_and_derived_chains(self):
        for unit in units.list_units():
            sample = "0" if unit.quantity == "temperature" else "1"
            result = units.convert(sample, unit.symbol, unit.name)
            self.assertEqual(result.value, sample)
        self.assertEqual(units.convert("1", "mi", "in").value, "63360")
        self.assertEqual(units.convert("1", "st", "oz").value, "224")
        self.assertEqual(units.convert("1", "d", "s").value, "86400")
        self.assertEqual(units.convert("1", "wk", "s").value, "604800")
        self.assertEqual(units.convert("1", "wk", "h").value, "168")

    def test_rejected_values(self):
        with self.assertRaisesRegex(units.UnitError, "cannot convert m \\(length\\) to kg \\(mass\\)"):
            units.convert("1", "meters", "kilograms")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not length"):
            units.convert("1", "m", "ft", delta=True)
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: metr \(did you mean m\?\)"):
            units.resolve_unit("metr")
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: poud \(did you mean lb\?\)"):
            units.resolve_unit("poud")
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: kilomter \(did you mean km\?\)"):
            units.resolve_unit("kilomter")
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: farenheit \(did you mean F\?\)"):
            units.resolve_unit("farenheit")
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: celcius \(did you mean C\?\)"):
            units.resolve_unit("celcius")
        with self.assertRaisesRegex(units.UnitError, r"\Aunknown unit: xyzzy\Z"):
            units.resolve_unit("xyzzy")
        with self.assertRaisesRegex(units.UnitError, "unit name is empty"):
            units.resolve_unit("  ")
        with self.assertRaisesRegex(units.UnitError, "invalid number: abc"):
            units.convert("abc", "m", "cm")
        with self.assertRaisesRegex(units.UnitError, "invalid number: 1,000"):
            units.convert("1,000", "m", "cm")
        with self.assertRaisesRegex(units.UnitError, "invalid number: True"):
            units.convert(True, "m", "cm")
        with self.assertRaisesRegex(units.UnitError, "use decimal text"):
            units.convert(1.5, "m", "cm")
        with self.assertRaisesRegex(units.UnitError, "number is out of range"):
            units.convert("1e1000", "m", "km")
        with self.assertRaisesRegex(units.UnitError, "number is out of range"):
            units.convert("1e-1000", "m", "km")
        with self.assertRaisesRegex(units.UnitError, "use either precision or sig"):
            units.convert("1", "m", "cm", precision=2, sig=4)
        with self.assertRaisesRegex(units.UnitError, "precision must be a non-negative integer"):
            units.convert("1", "m", "cm", precision=-1)
        with self.assertRaisesRegex(units.UnitError, "sig must be a positive integer"):
            units.convert("1", "m", "cm", sig=0)
        with self.assertRaisesRegex(units.UnitError, "precision must be at most 100"):
            units.convert("1", "m", "cm", precision=101)
        with self.assertRaisesRegex(units.UnitError, "sig must be at most 40"):
            units.convert("1", "m", "cm", sig=41)

    def test_json_object(self):
        text = units.render_json(units.convert("1", "lb", "kg"))
        self.assertEqual(
            json.loads(text),
            {
                "delta": False,
                "from": "lb",
                "input": "1",
                "quantity": "mass",
                "to": "kg",
                "value": "0.45359237",
            },
        )
        self.assertTrue(text.endswith("\n"))
        interval = json.loads(units.render_json(units.convert("1", "C", "F", delta=True)))
        self.assertEqual(interval["delta"], True)
        self.assertEqual(interval["value"], "1.8")


class SpeedTests(unittest.TestCase):
    def test_exact_ratios(self):
        cases = (
            ("1", "m/s", "km/h", "3.6"),
            ("1", "km/h", "m/s", "0.277777777778"),
            ("1", "mph", "km/h", "1.609344"),
            ("1", "mph", "m/s", "0.44704"),
            ("1", "kn", "km/h", "1.852"),
            ("1", "ft/s", "m/s", "0.3048"),
            ("1", "m/s", "cm/s", "100"),
            ("60", "mph", "km/h", "96.56064"),
            ("1", "ft/s", "mph", "0.681818181818"),
            ("1", "knots", "km/h", "1.852"),
            ("1", "kph", "miles per hour", "0.621371192237"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "speed")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))

    def test_rounded_displays_and_round_trips(self):
        rounded = (
            ("1", "m/s", "ft/s", "3.28083989501"),
            ("1", "m/s", "mph", "2.23693629205"),
            ("1", "kn", "m/s", "0.514444444444"),
            ("1", "mph", "kn", "0.868976241901"),
        )
        for value, src, dst, expected in rounded:
            with self.subTest(src=src, dst=dst):
                self.assertEqual(units.convert(value, src, dst).value, expected)
        for value, src, dst, expected in (
            ("1", "m/s", "km/h", "3.6"),
            ("3.6", "km/h", "m/s", "1"),
            ("0.44704", "m/s", "mph", "1"),
            ("1.852", "km/h", "kn", "1"),
            ("96.56064", "km/h", "mph", "60"),
        ):
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.value, expected)
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_speed_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("km/h").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("km/h").per, Decimal(3600))
        self.assertEqual(units.resolve_unit("mph").factor, Decimal("1609.344"))
        self.assertEqual(units.resolve_unit("mph").per, Decimal(3600))
        self.assertEqual(units.resolve_unit("kn").factor, Decimal(1852))
        self.assertEqual(units.resolve_unit("kn").per, Decimal(3600))
        self.assertEqual(units.resolve_unit("m/s").per, Decimal(1))
        self.assertEqual(units.resolve_unit("cm/s").factor, Decimal("0.01"))
        self.assertEqual(units.resolve_unit("ft/s").factor, Decimal("0.3048"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert m/s \(speed\) to m \(length\)"):
            units.convert("1", "m/s", "m")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not speed"):
            units.convert("1", "mph", "km/h", delta=True)

    def test_cli_speed(self):
        self.assertEqual(run_cli("1", "m/s", "km/h").stdout, "3.6\n")
        self.assertEqual(run_cli("60", "mph", "to", "km/h").stdout, "96.56064\n")
        self.assertEqual(run_cli("--precision", "2", "1", "m/s", "ft/s").stdout, "3.28\n")
        listed = run_cli("list", "speed")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("speed")))
        self.assertEqual(listed.stdout, run_cli("--list", "speed").stdout)


class VolumeTests(unittest.TestCase):
    def test_exact_metric_and_us_liquid_ratios(self):
        cases = (
            ("1", "m3", "L", "1000"),
            ("1", "L", "mL", "1000"),
            ("1", "mL", "cm3", "1"),
            ("1", "L", "cc", "1000"),
            ("1", "gal", "L", "3.785411784"),
            ("1", "gal", "in3", "231"),
            ("4", "qt", "gal", "1"),
            ("2", "pt", "qt", "1"),
            ("2", "cup", "pt", "1"),
            ("8", "floz", "cup", "1"),
            ("128", "floz", "gal", "1"),
            ("1", "ft3", "in3", "1728"),
            ("1", "in3", "mL", "16.387064"),
            ("1", "ft3", "L", "28.316846592"),
            ("1", "floz", "mL", "29.5735295625"),
            ("1", "cup", "mL", "236.5882365"),
            ("1", "qt", "L", "0.946352946"),
            ("1", "liter", "m³", "0.001"),
            ("1", "us gallon", "quarts", "4"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "volume")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_cubic_foot_in_gallons_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "ft3", "gal").value, "7.48051948052")

    def test_volume_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("m3").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("L").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("mL").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("cm3").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("in3").factor, Decimal("0.000016387064"))
        self.assertEqual(units.resolve_unit("ft3").factor, Decimal("0.028316846592"))
        self.assertEqual(units.resolve_unit("gal").factor, Decimal("0.003785411784"))
        self.assertEqual(units.resolve_unit("qt").factor, units.resolve_unit("gal").factor / 4)
        self.assertEqual(units.resolve_unit("pt").factor, units.resolve_unit("gal").factor / 8)
        self.assertEqual(units.resolve_unit("cup").factor, units.resolve_unit("gal").factor / 16)
        self.assertEqual(units.resolve_unit("floz").factor, units.resolve_unit("gal").factor / 128)
        for symbol in ("m3", "L", "mL", "cm3", "in3", "ft3", "floz", "cup", "pt", "qt", "gal"):
            self.assertEqual(units.resolve_unit(symbol).per, Decimal(1))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert L \(volume\) to kg \(mass\)"):
            units.convert("1", "L", "kg")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not volume"):
            units.convert("1", "L", "mL", delta=True)

    def test_cli_volume(self):
        self.assertEqual(run_cli("1", "gal", "L").stdout, "3.785411784\n")
        self.assertEqual(run_cli("2", "cup", "to", "floz").stdout, "16\n")
        self.assertEqual(run_cli("1", "m³", "L").stdout, "1000\n")
        listed = run_cli("list", "volume")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("volume")))
        self.assertEqual(listed.stdout, run_cli("--list", "volume").stdout)


class AreaTests(unittest.TestCase):
    def test_exact_area_ratios(self):
        cases = (
            ("1", "m2", "cm2", "10000"),
            ("1", "m2", "mm2", "1000000"),
            ("1", "km2", "m2", "1000000"),
            ("1", "km2", "ha", "100"),
            ("1", "ha", "m2", "10000"),
            ("1", "ft2", "in2", "144"),
            ("1", "yd2", "ft2", "9"),
            ("1", "ac", "ft2", "43560"),
            ("1", "mi2", "ac", "640"),
            ("1", "in2", "cm2", "6.4516"),
            ("1", "ft2", "m2", "0.09290304"),
            ("1", "yd2", "m2", "0.83612736"),
            ("1", "ac", "m2", "4046.8564224"),
            ("1", "ac", "ha", "0.40468564224"),
            ("1", "mi2", "km2", "2.58998811034"),
            ("1", "m²", "ha", "0.0001"),
            ("1", "sq ft", "sq in", "144"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "area")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_hectare_in_square_feet_and_exact_square_mile(self):
        self.assertEqual(units.convert("1", "ha", "ft2").value, "107639.104167")
        self.assertEqual(units.convert("1", "mi2", "m2", precision=6).value, "2589988.110336")

    def test_area_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("m2").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("cm2").factor, Decimal("0.0001"))
        self.assertEqual(units.resolve_unit("mm2").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("ha").factor, Decimal(10000))
        self.assertEqual(units.resolve_unit("km2").factor, Decimal(1000000))
        self.assertEqual(units.resolve_unit("in2").factor, Decimal("0.00064516"))
        self.assertEqual(units.resolve_unit("ft2").factor, Decimal("0.09290304"))
        self.assertEqual(units.resolve_unit("yd2").factor, Decimal("0.83612736"))
        self.assertEqual(units.resolve_unit("ac").factor, Decimal("4046.8564224"))
        self.assertEqual(units.resolve_unit("mi2").factor, Decimal("2589988.110336"))
        for symbol in ("mm2", "cm2", "m2", "ha", "km2", "in2", "ft2", "yd2", "ac", "mi2"):
            self.assertEqual(units.resolve_unit(symbol).per, Decimal(1))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert m2 \(area\) to m \(length\)"):
            units.convert("1", "m2", "m")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not area"):
            units.convert("1", "ha", "m2", delta=True)

    def test_cli_area(self):
        self.assertEqual(run_cli("1", "ac", "m2").stdout, "4046.8564224\n")
        self.assertEqual(run_cli("1", "ha", "to", "m2").stdout, "10000\n")
        self.assertEqual(run_cli("1", "mi2", "ac").stdout, "640\n")
        listed = run_cli("list", "area")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("area")))
        self.assertEqual(listed.stdout, run_cli("--list", "area").stdout)


class DataTests(unittest.TestCase):
    def test_decimal_and_binary_byte_ratios(self):
        cases = (
            ("1", "byte", "bit", "8"),
            ("8", "bit", "byte", "1"),
            ("1", "kB", "byte", "1000"),
            ("1", "KiB", "byte", "1024"),
            ("1", "MB", "kB", "1000"),
            ("1", "MiB", "KiB", "1024"),
            ("1", "MiB", "MB", "1.048576"),
            ("1", "GB", "MB", "1000"),
            ("1", "GiB", "MiB", "1024"),
            ("1", "GiB", "MB", "1073.741824"),
            ("1", "TB", "GB", "1000"),
            ("1", "TiB", "GiB", "1024"),
            ("1", "Mbit", "byte", "125000"),
            ("1", "MB", "Mbit", "8"),
            ("1", "kbit", "byte", "125"),
            ("1", "KiB", "bit", "8192"),
            ("1", "GB", "Gbit", "8"),
            ("1", "KB", "byte", "1000"),
            ("1", "megabit", "kilobyte", "125"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "data")
                self.assertEqual(result.from_unit, units.resolve_unit(src).symbol)
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_case_folds_bytes_and_keeps_megabits_distinct(self):
        self.assertIs(units.resolve_unit("mb"), units.resolve_unit("MB"))
        self.assertIs(units.resolve_unit("kb"), units.resolve_unit("kB"))
        self.assertEqual(units.resolve_unit("Mbit").symbol, "Mbit")
        self.assertEqual(units.convert("1", "mb", "kB").value, "1000")
        self.assertEqual(units.convert("1", "mbit", "byte").value, "125000")
        with self.assertRaisesRegex(units.UnitError, r"unknown unit: B\Z"):
            units.resolve_unit("B")

    def test_data_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("bit").factor, Decimal("0.125"))
        self.assertEqual(units.resolve_unit("byte").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kB").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("MB").factor, Decimal(1000000))
        self.assertEqual(units.resolve_unit("GB").factor, Decimal(1000000000))
        self.assertEqual(units.resolve_unit("TB").factor, Decimal(1000000000000))
        self.assertEqual(units.resolve_unit("KiB").factor, Decimal(1024))
        self.assertEqual(units.resolve_unit("MiB").factor, Decimal(1048576))
        self.assertEqual(units.resolve_unit("GiB").factor, Decimal(1073741824))
        self.assertEqual(units.resolve_unit("TiB").factor, Decimal(1099511627776))
        self.assertEqual(units.resolve_unit("kbit").factor, Decimal(125))
        self.assertEqual(units.resolve_unit("Mbit").factor, Decimal(125000))
        self.assertEqual(units.resolve_unit("Gbit").factor, Decimal(125000000))
        for unit in units.list_units("data"):
            self.assertEqual(unit.per, Decimal(1))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert byte \(data\) to m \(length\)"):
            units.convert("1", "byte", "m")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not data"):
            units.convert("1", "KiB", "MB", delta=True)

    def test_cli_data(self):
        self.assertEqual(run_cli("1", "MiB", "KiB").stdout, "1024\n")
        self.assertEqual(run_cli("1", "MiB", "MB").stdout, "1.048576\n")
        self.assertEqual(run_cli("1", "MB", "to", "Mbit").stdout, "8\n")
        listed = run_cli("list", "data")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("data")))
        self.assertEqual(listed.stdout, run_cli("--list", "data").stdout)


class EnergyTests(unittest.TestCase):
    def test_exact_energy_ratios(self):
        cases = (
            ("1", "kJ", "J", "1000"),
            ("1", "MJ", "kJ", "1000"),
            ("1", "cal", "J", "4.184"),
            ("1", "kcal", "cal", "1000"),
            ("1", "kcal", "J", "4184"),
            ("1", "kcal", "kJ", "4.184"),
            ("1", "Wh", "J", "3600"),
            ("1", "kWh", "Wh", "1000"),
            ("1", "kWh", "J", "3600000"),
            ("1", "kWh", "MJ", "3.6"),
            ("1", "BTU", "J", "1055.05585262"),
            ("1", "kWh", "kcal", "860.420650096"),
            ("1", "BTU", "kcal", "0.252164400722"),
            ("1", "watt-hour", "kJ", "3.6"),
            ("1", "kilowatt hour", "MJ", "3.6"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "energy")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_calorie_in_watt_hours_is_rounded(self):
        self.assertEqual(units.convert("1", "cal", "Wh").value, "0.00116222222222")

    def test_energy_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("J").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kJ").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("MJ").factor, Decimal(1000000))
        self.assertEqual(units.resolve_unit("cal").factor, Decimal("4.184"))
        self.assertEqual(units.resolve_unit("kcal").factor, Decimal(4184))
        self.assertEqual(units.resolve_unit("Wh").factor, Decimal(3600))
        self.assertEqual(units.resolve_unit("kWh").factor, Decimal(3600000))
        self.assertEqual(units.resolve_unit("BTU").factor, Decimal("1055.05585262"))
        for unit in units.list_units("energy"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("btu"), units.resolve_unit("BTU"))
        self.assertIs(units.resolve_unit("Calorie"), units.resolve_unit("cal"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert J \(energy\) to s \(time\)"):
            units.convert("1", "J", "s")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not energy"):
            units.convert("1", "kWh", "J", delta=True)

    def test_cli_energy(self):
        self.assertEqual(run_cli("1", "kWh", "MJ").stdout, "3.6\n")
        self.assertEqual(run_cli("1", "kcal", "to", "J").stdout, "4184\n")
        self.assertEqual(run_cli("1", "BTU", "J").stdout, "1055.05585262\n")
        listed = run_cli("list", "energy")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("energy")))
        self.assertEqual(listed.stdout, run_cli("--list", "energy").stdout)


class PressureTests(unittest.TestCase):
    def test_exact_pressure_ratios(self):
        cases = (
            ("1", "bar", "kPa", "100"),
            ("1", "bar", "mbar", "1000"),
            ("1", "bar", "Pa", "100000"),
            ("1", "mbar", "hPa", "1"),
            ("1", "kPa", "hPa", "10"),
            ("1", "MPa", "bar", "10"),
            ("1", "MPa", "kPa", "1000"),
            ("1", "atm", "Pa", "101325"),
            ("1", "atm", "bar", "1.01325"),
            ("1", "atm", "hPa", "1013.25"),
            ("1", "atm", "torr", "760"),
            ("1", "inHg", "torr", "25.4"),
            ("1", "mmHg", "torr", "1"),
            ("1", "psi", "Pa", "6894.75729317"),
            ("1", "psi", "kPa", "6.89475729317"),
            ("1", "torr", "Pa", "133.322368421"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "pressure")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_atmosphere_in_psi_is_rounded(self):
        self.assertEqual(units.convert("1", "atm", "psi").value, "14.6959487755")

    def test_pressure_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("Pa").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("bar").factor, Decimal(100000))
        self.assertEqual(units.resolve_unit("atm").factor, Decimal(101325))
        self.assertEqual(units.resolve_unit("torr").factor, Decimal(101325))
        self.assertEqual(units.resolve_unit("torr").per, Decimal(760))
        self.assertEqual(units.resolve_unit("inHg").per, Decimal(760))
        self.assertEqual(units.resolve_unit("psi").factor, Decimal("4.4482216152605"))
        self.assertEqual(units.resolve_unit("psi").per, Decimal("0.00064516"))
        self.assertIs(units.resolve_unit("mpa"), units.resolve_unit("MPa"))
        self.assertIs(units.resolve_unit("mmHg"), units.resolve_unit("torr"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert Pa \(pressure\) to m \(length\)"):
            units.convert("1", "Pa", "m")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not pressure"):
            units.convert("1", "bar", "Pa", delta=True)

    def test_cli_pressure(self):
        self.assertEqual(run_cli("1", "atm", "bar").stdout, "1.01325\n")
        self.assertEqual(run_cli("1", "bar", "to", "kPa").stdout, "100\n")
        self.assertEqual(run_cli("1", "atm", "torr").stdout, "760\n")
        listed = run_cli("list", "pressure")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("pressure")))
        self.assertEqual(listed.stdout, run_cli("--list", "pressure").stdout)


class PowerTests(unittest.TestCase):
    def test_exact_power_ratios(self):
        cases = (
            ("1", "kW", "W", "1000"),
            ("1", "MW", "kW", "1000"),
            ("1", "MW", "W", "1000000"),
            ("1", "PS", "W", "735.49875"),
            ("1", "PS", "kW", "0.73549875"),
            ("1", "cv", "W", "735.49875"),
            ("1", "hp", "W", "745.699871582"),
            ("1", "hp", "kW", "0.745699871582"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "power")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_rounded_horsepower_and_btu_per_hour(self):
        self.assertEqual(units.convert("1", "hp", "PS").value, "1.01386966542")
        self.assertEqual(units.convert("1", "BTU/h", "W").value, "0.293071070172")

    def test_power_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("W").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kW").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("MW").factor, Decimal(1000000))
        self.assertEqual(units.resolve_unit("hp").factor, Decimal("745.69987158227022"))
        self.assertEqual(units.resolve_unit("PS").factor, Decimal("735.49875"))
        self.assertEqual(units.resolve_unit("BTUh").factor, Decimal("1055.05585262"))
        self.assertEqual(units.resolve_unit("BTUh").per, Decimal(3600))
        self.assertIs(units.resolve_unit("mw"), units.resolve_unit("MW"))
        self.assertIs(units.resolve_unit("BTU/h"), units.resolve_unit("BTUh"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert W \(power\) to J \(energy\)"):
            units.convert("1", "W", "J")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not power"):
            units.convert("1", "kW", "W", delta=True)

    def test_cli_power(self):
        self.assertEqual(run_cli("1", "hp", "W").stdout, "745.699871582\n")
        self.assertEqual(run_cli("1", "PS", "to", "kW").stdout, "0.73549875\n")
        self.assertEqual(run_cli("1", "MW", "kW").stdout, "1000\n")
        listed = run_cli("list", "power")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("power")))
        self.assertEqual(listed.stdout, run_cli("--list", "power").stdout)


class ForceTests(unittest.TestCase):
    def test_exact_force_ratios(self):
        cases = (
            ("1", "kN", "N", "1000"),
            ("1", "MN", "kN", "1000"),
            ("1", "MN", "N", "1000000"),
            ("1", "N", "dyn", "100000"),
            ("1", "kgf", "N", "9.80665"),
            ("1", "kp", "N", "9.80665"),
            ("1", "tf", "kgf", "1000"),
            ("1", "tf", "kN", "9.80665"),
            ("1", "lbf", "ozf", "16"),
            ("1", "kip", "lbf", "1000"),
            ("1", "lbf", "N", "4.44822161526"),
            ("1", "ozf", "N", "0.278013850954"),
            ("1", "kgf", "lbf", "2.20462262185"),
            ("1", "kn", "km/h", "1.852"),
            ("1", "KN", "km/h", "1.852"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_force_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("N").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kN").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("dyn").factor, Decimal("0.00001"))
        self.assertEqual(units.resolve_unit("kgf").factor, Decimal("9.80665"))
        self.assertEqual(units.resolve_unit("tf").factor, Decimal("9806.65"))
        self.assertEqual(units.resolve_unit("lbf").factor, Decimal("4.4482216152605"))
        self.assertEqual(units.resolve_unit("ozf").factor, Decimal("0.27801385095378125"))
        self.assertEqual(units.resolve_unit("kip").factor, Decimal("4448.2216152605"))
        self.assertIs(units.resolve_unit("kN"), units.resolve_unit("kilonewton"))
        self.assertEqual(units.resolve_unit("kn").symbol, "kn")
        self.assertEqual(units.resolve_unit("KN").symbol, "kn")
        self.assertEqual(units.convert("1", "kN", "N").quantity, "force")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert N \(force\) to kg \(mass\)"):
            units.convert("1", "N", "kg")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not force"):
            units.convert("1", "kN", "N", delta=True)

    def test_cli_force(self):
        self.assertEqual(run_cli("1", "kgf", "N").stdout, "9.80665\n")
        self.assertEqual(run_cli("1", "lbf", "to", "ozf").stdout, "16\n")
        self.assertEqual(run_cli("1", "kN", "N").stdout, "1000\n")
        self.assertEqual(run_cli("1", "kn", "km/h").stdout, "1.852\n")
        listed = run_cli("list", "force")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("force")))
        self.assertEqual(listed.stdout, run_cli("--list", "force").stdout)


class FrequencyTests(unittest.TestCase):
    def test_exact_frequency_ratios(self):
        cases = (
            ("1", "kHz", "Hz", "1000"),
            ("1", "MHz", "kHz", "1000"),
            ("1", "GHz", "MHz", "1000"),
            ("1", "THz", "GHz", "1000"),
            ("1", "MHz", "Hz", "1000000"),
            ("1", "rps", "Hz", "1"),
            ("1", "Hz", "rpm", "60"),
            ("60", "rpm", "Hz", "1"),
            ("1", "kHz", "rpm", "60000"),
            ("120", "rpm", "Hz", "2"),
            ("120", "bpm", "Hz", "2"),
            ("1", "bpm", "rpm", "1"),
            ("1", "cps", "Hz", "1"),
            ("1", "rev/min", "Hz", "0.0166666666667"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "frequency")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_frequency_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("Hz").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kHz").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("MHz").factor, Decimal(1000000))
        self.assertEqual(units.resolve_unit("GHz").factor, Decimal(1000000000))
        self.assertEqual(units.resolve_unit("THz").factor, Decimal(1000000000000))
        self.assertEqual(units.resolve_unit("rps").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("rps").per, Decimal(1))
        self.assertEqual(units.resolve_unit("rpm").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("rpm").per, Decimal(60))
        self.assertEqual(units.resolve_unit("bpm").per, Decimal(60))
        self.assertIs(units.resolve_unit("mhz"), units.resolve_unit("MHz"))
        self.assertIs(units.resolve_unit("revolutions per minute"), units.resolve_unit("rpm"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert Hz \(frequency\) to s \(time\)"):
            units.convert("1", "Hz", "s")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not frequency"):
            units.convert("1", "kHz", "Hz", delta=True)

    def test_cli_frequency(self):
        self.assertEqual(run_cli("60", "rpm", "Hz").stdout, "1\n")
        self.assertEqual(run_cli("1", "kHz", "to", "Hz").stdout, "1000\n")
        self.assertEqual(run_cli("--precision", "4", "1", "rpm", "Hz").stdout, "0.0167\n")
        listed = run_cli("list", "frequency")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("frequency")))
        self.assertEqual(listed.stdout, run_cli("--list", "frequency").stdout)


class AngleTests(unittest.TestCase):
    def test_exact_angle_ratios(self):
        cases = (
            ("360", "deg", "turn", "1"),
            ("1", "turn", "deg", "360"),
            ("90", "deg", "gon", "100"),
            ("1", "gon", "deg", "0.9"),
            ("1", "deg", "amin", "60"),
            ("1", "amin", "asec", "60"),
            ("1", "deg", "asec", "3600"),
            ("1", "turn", "gon", "400"),
            ("200", "gon", "turn", "0.5"),
            ("180", "deg", "rad", "3.14159265359"),
            ("1", "rad", "deg", "57.2957795131"),
            ("1", "turn", "rad", "6.28318530718"),
            ("1", "rad", "turn", "0.159154943092"),
            ("1", "asec", "rad", "0.0000048481368111"),
            ("1", "amin", "deg", "0.0166666666667"),
            ("45", "degrees", "radians", "0.785398163397"),
            ("1", "′", "asec", "60"),
            ("1", "rev", "degrees", "360"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "angle")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_right_angle_in_radians_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("90", "deg", "rad").value, "1.57079632679")

    def test_angle_definitions_and_rejections(self):
        degree = units.resolve_unit("deg")
        self.assertEqual(units.resolve_unit("rad").factor, Decimal(1))
        with localcontext() as ctx:
            ctx.prec = 160
            self.assertEqual(units.resolve_unit("amin").factor * 60, degree.factor)
            self.assertEqual(units.resolve_unit("asec").factor * 60, units.resolve_unit("amin").factor)
            self.assertEqual(units.resolve_unit("gon").factor, degree.factor * Decimal("0.9"))
            self.assertEqual(units.resolve_unit("turn").factor, degree.factor * 360)
        for symbol in ("rad", "deg", "amin", "asec", "gon", "turn"):
            self.assertEqual(units.resolve_unit(symbol).per, Decimal(1))
        self.assertIs(units.resolve_unit("grad"), units.resolve_unit("gon"))
        self.assertIs(units.resolve_unit("arcmin"), units.resolve_unit("amin"))
        self.assertIs(units.resolve_unit("″"), units.resolve_unit("asec"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert rad \(angle\) to m \(length\)"):
            units.convert("1", "rad", "m")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not angle"):
            units.convert("1", "deg", "rad", delta=True)

    def test_cli_angle(self):
        self.assertEqual(run_cli("180", "deg", "rad").stdout, "3.14159265359\n")
        self.assertEqual(run_cli("360", "deg", "to", "turn").stdout, "1\n")
        self.assertEqual(run_cli("--precision", "2", "1", "rad", "deg").stdout, "57.30\n")
        listed = run_cli("list", "angle")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("angle")))
        self.assertEqual(listed.stdout, run_cli("--list", "angle").stdout)


class TorqueTests(unittest.TestCase):
    def test_exact_torque_ratios(self):
        cases = (
            ("1", "kN·m", "N·m", "1000"),
            ("1", "N·m", "N·cm", "100"),
            ("1", "kgf·m", "N·m", "9.80665"),
            ("1", "kgf·cm", "N·m", "0.0980665"),
            ("100", "kgf·cm", "kgf·m", "1"),
            ("12", "lbf·in", "lbf·ft", "1"),
            ("1", "lbf·ft", "lbf·in", "12"),
            ("16", "ozf·in", "lbf·in", "1"),
            ("1", "N·m", "dyn·cm", "10000000"),
            ("1", "lbf·in", "N·m", "0.112984829028"),
            ("1", "ozf·in", "N·m", "0.00706155181423"),
            ("1", "lbf·ft", "kgf·m", "0.138254954376"),
            ("1", "kgf·m", "lbf·ft", "7.23301385121"),
            ("1", "Nm", "N·m", "1"),
            ("1", "N-m", "N·cm", "100"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_pound_force_foot_in_newton_metres_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "lbf·ft", "N·m").value, "1.35581794833")

    def test_torque_definitions_and_rejections(self):
        pound = Decimal("0.45359237") * Decimal("9.80665")
        self.assertEqual(units.resolve_unit("N·m").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kN·m").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("N·cm").factor, Decimal("0.01"))
        self.assertEqual(units.resolve_unit("kgf·m").factor, Decimal("9.80665"))
        self.assertEqual(units.resolve_unit("kgf·cm").factor, Decimal("0.0980665"))
        self.assertEqual(units.resolve_unit("lbf·ft").factor, pound * Decimal("0.3048"))
        self.assertEqual(units.resolve_unit("lbf·in").factor, pound * Decimal("0.0254"))
        self.assertEqual(units.resolve_unit("ozf·in").factor, pound / 16 * Decimal("0.0254"))
        self.assertEqual(units.resolve_unit("dyn·cm").factor, Decimal("1e-7"))
        for unit in units.list_units("torque"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("Nm"), units.resolve_unit("N·m"))
        self.assertEqual(units.resolve_unit("nm").symbol, "nm")
        self.assertEqual(units.resolve_unit("NM").symbol, "nm")
        self.assertEqual(units.convert("1", "N·m", "N·cm").quantity, "torque")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert N·m \(torque\) to N \(force\)"):
            units.convert("1", "N·m", "N")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not torque"):
            units.convert("1", "N·m", "kN·m", delta=True)

    def test_cli_torque(self):
        self.assertEqual(run_cli("1", "lbf·ft", "N·m").stdout, "1.35581794833\n")
        self.assertEqual(run_cli("1", "kgf·m", "to", "N·m").stdout, "9.80665\n")
        self.assertEqual(run_cli("1", "Nm", "N·cm").stdout, "100\n")
        self.assertEqual(run_cli("1", "nm", "m").stdout, "0.000000001\n")
        listed = run_cli("list", "torque")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("torque")))
        self.assertEqual(listed.stdout, run_cli("--list", "torque").stdout)


class DensityTests(unittest.TestCase):
    def test_exact_density_ratios(self):
        cases = (
            ("1", "g/cm3", "kg/m3", "1000"),
            ("1", "g/mL", "g/cm3", "1"),
            ("1", "kg/L", "g/cm3", "1"),
            ("1", "g/L", "kg/m3", "1"),
            ("1", "t/m3", "kg/m3", "1000"),
            ("1000", "kg/m3", "g/cm3", "1"),
            ("1", "g/cc", "kg/m³", "1000"),
            ("1", "SG", "g/cm3", "1"),
            ("1", "SG", "kg/m3", "1000"),
            ("1", "lb/ft3", "kg/m3", "16.018463374"),
            ("1", "lb/in3", "kg/m3", "27679.9047102"),
            ("1", "lb/gal", "kg/m3", "119.826427317"),
            ("1", "lb/gal", "g/mL", "0.119826427317"),
            ("1", "ppg", "lb/gal", "1"),
            ("1", "oz/gal", "g/mL", "0.00748915170731"),
            ("1", "lb/ft3", "lb/gal", "0.133680555556"),
            ("1", "g/cm3", "lb/gal", "8.34540445202"),
            ("8.34", "lb/gal", "g/cm3", "0.999352403823"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "density")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_water_density_in_pounds_per_cubic_foot_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "g/cm3", "lb/ft3").value, "62.4279605761")

    def test_density_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("kg/m3").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("g/cm3").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("g/mL").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("g/L").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("kg/L").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("t/m3").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("SG").factor, Decimal(1000))
        with localcontext() as ctx:
            ctx.prec = 160
            pound = Decimal("0.45359237")
            inch = Decimal("0.0254")
            foot = inch * 12
            gallon = Decimal(231) * inch ** 3
            self.assertEqual(units.resolve_unit("lb/ft3").factor, pound / foot ** 3)
            self.assertEqual(units.resolve_unit("lb/in3").factor, pound / inch ** 3)
            self.assertEqual(units.resolve_unit("lb/gal").factor, pound / gallon)
            self.assertEqual(units.resolve_unit("oz/gal").factor, pound / 16 / gallon)
        for unit in units.list_units("density"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("g/cc"), units.resolve_unit("g/cm3"))
        with self.assertRaisesRegex(units.UnitError, r"cannot convert kg/m3 \(density\) to kg \(mass\)"):
            units.convert("1", "kg/m3", "kg")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not density"):
            units.convert("1", "g/cm3", "kg/m3", delta=True)

    def test_cli_density(self):
        self.assertEqual(run_cli("1", "g/cm3", "kg/m3").stdout, "1000\n")
        self.assertEqual(run_cli("1", "lb/gal", "to", "g/mL").stdout, "0.119826427317\n")
        self.assertEqual(run_cli("--precision", "2", "1", "lb/ft3", "kg/m3").stdout, "16.02\n")
        listed = run_cli("list", "density")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("density")))
        self.assertEqual(listed.stdout, run_cli("--list", "density").stdout)


class LuminanceTests(unittest.TestCase):
    def test_exact_luminance_ratios(self):
        cases = (
            ("1", "cd/cm2", "cd/m2", "10000"),
            ("1", "stilb", "cd/m2", "10000"),
            ("1", "sb", "cd/cm2", "1"),
            ("1", "cd/mm2", "cd/m2", "1000000"),
            ("1", "nit", "cd/m2", "1"),
            ("1", "cd/m²", "nit", "1"),
            ("1", "cd/m2", "cd/cm2", "0.0001"),
            ("1", "cd/in2", "cd/ft2", "144"),
            ("144", "cd/ft2", "cd/in2", "1"),
            ("1", "cd/m2", "cd/ft2", "0.09290304"),
            ("1", "lam", "fL", "929.0304"),
            ("1", "lambert", "asb", "10000"),
            ("1", "mlam", "lam", "0.001"),
            ("1000", "millilambert", "lambert", "1"),
            ("1", "lam", "cd/cm2", "0.318309886184"),
            ("1", "lam", "cd/m2", "3183.09886184"),
            ("1", "fL", "cd/ft2", "0.318309886184"),
            ("1", "foot-lambert", "cd/m2", "3.42625909964"),
            ("1", "asb", "cd/m2", "0.318309886184"),
            ("1", "cd/m2", "apostilb", "3.14159265359"),
            ("1", "blondel", "cd/m2", "0.318309886184"),
            ("1", "cd/in2", "cd/m2", "1550.00310001"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "luminance")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_candela_per_square_foot_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "cd/ft2", "cd/m2").value, "10.7639104167")

    def test_luminance_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("cd/m2").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("cd/cm2").factor, Decimal(10000))
        self.assertEqual(units.resolve_unit("cd/mm2").factor, Decimal(1000000))
        pi = Decimal(
            "3.14159265358979323846264338327950288419716939937510"
            "58209749445923078164062862089986280348253421170679"
            "821480865132823066470938446095"
        )
        with localcontext() as ctx:
            ctx.prec = 160
            foot2 = (Decimal("0.0254") * 12) ** 2
            inch2 = Decimal("0.0254") ** 2
            self.assertEqual(units.resolve_unit("cd/ft2").factor, Decimal(1) / foot2)
            self.assertEqual(units.resolve_unit("cd/in2").factor, Decimal(1) / inch2)
            self.assertEqual(units.resolve_unit("asb").factor, Decimal(1) / pi)
            self.assertEqual(units.resolve_unit("lam").factor, Decimal(10000) / pi)
            self.assertEqual(units.resolve_unit("mlam").factor, Decimal(10) / pi)
            self.assertEqual(units.resolve_unit("fL").factor, Decimal(1) / (pi * foot2))
        for unit in units.list_units("luminance"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("nit"), units.resolve_unit("cd/m2"))
        self.assertIs(units.resolve_unit("stilb"), units.resolve_unit("cd/cm2"))
        self.assertEqual(units.resolve_unit("fL").symbol, "fL")
        self.assertEqual(units.resolve_unit("FL").symbol, "fL")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert cd/m2 \(luminance\) to m2 \(area\)"):
            units.convert("1", "cd/m2", "m2")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not luminance"):
            units.convert("1", "cd/m2", "nit", delta=True)

    def test_cli_luminance(self):
        self.assertEqual(run_cli("1", "sb", "cd/m2").stdout, "10000\n")
        self.assertEqual(run_cli("1", "lam", "to", "fL").stdout, "929.0304\n")
        self.assertEqual(run_cli("--precision", "2", "1", "cd/ft2", "cd/m2").stdout, "10.76\n")
        listed = run_cli("list", "luminance")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("luminance")))
        self.assertEqual(listed.stdout, run_cli("--list", "luminance").stdout)


class IlluminanceTests(unittest.TestCase):
    def test_exact_illuminance_ratios(self):
        cases = (
            ("1", "klx", "lx", "1000"),
            ("1", "lx", "mlx", "1000"),
            ("1000", "mlx", "lx", "1"),
            ("1", "ph", "lx", "10000"),
            ("1", "lm/cm2", "ph", "1"),
            ("1", "lm/mm2", "lx", "1000000"),
            ("1", "lm/m2", "lx", "1"),
            ("1", "lux", "lm/m²", "1"),
            ("1", "fc", "lm/ft2", "1"),
            ("1", "lx", "fc", "0.09290304"),
            ("1", "lm/in2", "fc", "144"),
            ("144", "fc", "lm/in2", "1"),
            ("1", "lm/in2", "lx", "1550.00310001"),
            ("1", "phot", "lm/cm²", "1"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "illuminance")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_foot_candle_in_lux_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "fc", "lx").value, "10.7639104167")

    def test_illuminance_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("lx").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("klx").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("mlx").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("ph").factor, Decimal(10000))
        self.assertEqual(units.resolve_unit("lm/mm2").factor, Decimal(1000000))
        with localcontext() as ctx:
            ctx.prec = 160
            foot2 = (Decimal("0.0254") * 12) ** 2
            inch2 = Decimal("0.0254") ** 2
            self.assertEqual(units.resolve_unit("fc").factor, Decimal(1) / foot2)
            self.assertEqual(units.resolve_unit("lm/in2").factor, Decimal(1) / inch2)
        for unit in units.list_units("illuminance"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("lux"), units.resolve_unit("lx"))
        self.assertIs(units.resolve_unit("lm/m2"), units.resolve_unit("lx"))
        self.assertIs(units.resolve_unit("phot"), units.resolve_unit("ph"))
        self.assertEqual(units.resolve_unit("fc").symbol, "fc")
        self.assertEqual(units.resolve_unit("FC").symbol, "fc")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert lx \(illuminance\) to cd/m2 \(luminance\)"):
            units.convert("1", "lx", "cd/m2")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not illuminance"):
            units.convert("1", "lx", "fc", delta=True)

    def test_cli_illuminance(self):
        self.assertEqual(run_cli("1", "ph", "lx").stdout, "10000\n")
        self.assertEqual(run_cli("1", "fc", "to", "lx").stdout, "10.7639104167\n")
        self.assertEqual(run_cli("--precision", "2", "1", "fc", "lx").stdout, "10.76\n")
        listed = run_cli("list", "illuminance")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("illuminance")))
        self.assertEqual(listed.stdout, run_cli("--list", "illuminance").stdout)


class FluxTests(unittest.TestCase):
    def test_exact_flux_ratios(self):
        cases = (
            ("1", "klm", "lm", "1000"),
            ("1", "lm", "mlm", "1000"),
            ("1000", "mlm", "lm", "1"),
            ("1", "cd·sr", "lm", "1"),
            ("1", "cd sr", "lumen", "1"),
            ("1", "candela-steradian", "lumens", "1"),
            ("1", "mscp", "lm", "12.5663706144"),
            ("1", "spherical candlepower", "lm", "12.5663706144"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "flux")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_lumen_in_mean_spherical_candlepower_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "lm", "mscp").value, "0.0795774715459")

    def test_flux_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("lm").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("klm").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("mlm").factor, Decimal("0.001"))
        pi = Decimal(
            "3.14159265358979323846264338327950288419716939937510"
            "58209749445923078164062862089986280348253421170679"
            "821480865132823066470938446095"
        )
        with localcontext() as ctx:
            ctx.prec = 160
            self.assertEqual(units.resolve_unit("mscp").factor, Decimal(4) * pi)
        for unit in units.list_units("flux"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("lumen"), units.resolve_unit("lm"))
        self.assertIs(units.resolve_unit("cd-sr"), units.resolve_unit("lm"))
        self.assertEqual(units.resolve_unit("mscp").symbol, "mscp")
        self.assertEqual(units.resolve_unit("MSCP").symbol, "mscp")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert lm \(flux\) to lx \(illuminance\)"):
            units.convert("1", "lm", "lx")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not flux"):
            units.convert("1", "lm", "klm", delta=True)

    def test_cli_flux(self):
        self.assertEqual(run_cli("1", "klm", "lm").stdout, "1000\n")
        self.assertEqual(run_cli("1", "mscp", "to", "lm").stdout, "12.5663706144\n")
        self.assertEqual(run_cli("--precision", "2", "1", "mscp", "lm").stdout, "12.57\n")
        listed = run_cli("list", "flux")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("flux")))
        self.assertEqual(listed.stdout, run_cli("--list", "flux").stdout)


class FlowTests(unittest.TestCase):
    def test_exact_flow_ratios(self):
        cases = (
            ("1", "m3/s", "L/s", "1000"),
            ("1", "L/s", "mL/s", "1000"),
            ("1", "L/s", "L/min", "60"),
            ("1", "L/min", "L/h", "60"),
            ("1", "mL/s", "mL/min", "60"),
            ("1", "m3/h", "L/h", "1000"),
            ("1", "L/s", "m3/h", "3.6"),
            ("1", "m³/s", "m3/h", "3600"),
            ("1", "gpm", "L/min", "3.785411784"),
            ("1", "gal/min", "lpm", "3.785411784"),
            ("1", "cfs", "L/s", "28.316846592"),
            ("1", "ft3/s", "m3/s", "0.028316846592"),
            ("1", "cfm", "L/min", "28.316846592"),
            ("60", "cfm", "cfs", "1"),
            ("1", "cfs", "cfm", "60"),
            ("1", "cfs", "gpm", "448.831168831"),
            ("1", "L/h", "L/min", "0.0166666666667"),
            ("1", "cumecs", "L/s", "1000"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "flow")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_cubic_foot_per_second_in_gallons_per_minute_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "cfs", "gpm").value, "448.831168831")

    def test_flow_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("m3/s").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("m3/s").per, Decimal(1))
        self.assertEqual(units.resolve_unit("L/s").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("mL/s").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("L/min").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("L/min").per, Decimal(60))
        self.assertEqual(units.resolve_unit("mL/min").per, Decimal(60))
        self.assertEqual(units.resolve_unit("m3/h").per, Decimal(3600))
        self.assertEqual(units.resolve_unit("L/h").per, Decimal(3600))
        self.assertEqual(units.resolve_unit("gpm").factor, units.resolve_unit("gal").factor)
        self.assertEqual(units.resolve_unit("gpm").per, Decimal(60))
        self.assertEqual(units.resolve_unit("cfs").factor, units.resolve_unit("ft3").factor)
        self.assertEqual(units.resolve_unit("cfs").per, Decimal(1))
        self.assertEqual(units.resolve_unit("cfm").factor, units.resolve_unit("cfs").factor)
        self.assertEqual(units.resolve_unit("cfm").per, Decimal(60))
        for unit in units.list_units("flow"):
            self.assertGreater(unit.factor, 0)
        self.assertIs(units.resolve_unit("gal/min"), units.resolve_unit("gpm"))
        self.assertIs(units.resolve_unit("ft3/s"), units.resolve_unit("cfs"))
        self.assertIs(units.resolve_unit("ft3/min"), units.resolve_unit("cfm"))
        self.assertEqual(units.resolve_unit("L/s").symbol, "L/s")
        self.assertEqual(units.resolve_unit("l/s").symbol, "L/s")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert L/s \(flow\) to L \(volume\)"):
            units.convert("1", "L/s", "L")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not flow"):
            units.convert("1", "L/s", "L/min", delta=True)

    def test_cli_flow(self):
        self.assertEqual(run_cli("1", "L/s", "L/min").stdout, "60\n")
        self.assertEqual(run_cli("1", "gpm", "to", "L/min").stdout, "3.785411784\n")
        self.assertEqual(run_cli("--precision", "2", "1", "cfs", "L/s").stdout, "28.32\n")
        listed = run_cli("list", "flow")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("flow")))
        self.assertEqual(listed.stdout, run_cli("--list", "flow").stdout)


class ViscosityTests(unittest.TestCase):
    def test_exact_viscosity_ratios(self):
        cases = (
            ("1", "P", "Pa·s", "0.1"),
            ("1", "Pa·s", "P", "10"),
            ("1", "cP", "Pa·s", "0.001"),
            ("1", "cP", "mPa·s", "1"),
            ("1", "mPa·s", "cP", "1"),
            ("1", "P", "cP", "100"),
            ("1", "Pa·s", "cP", "1000"),
            ("1", "poise", "centipoise", "100"),
            ("1", "N·s/m2", "Pa·s", "1"),
            ("1", "psi·s", "psf·s", "144"),
            ("144", "psf·s", "psi·s", "1"),
            ("1", "reyn", "psi·s", "1"),
            ("1", "psi·s", "Pa·s", "6894.75729317"),
            ("1", "lbf·s/ft2", "psf·s", "1"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "viscosity")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_psi_second_in_pascal_seconds_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "psi·s", "Pa·s").value, "6894.75729317")

    def test_viscosity_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("Pa·s").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("mPa·s").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("P").factor, Decimal("0.1"))
        self.assertEqual(units.resolve_unit("cP").factor, Decimal("0.001"))
        self.assertEqual(units.resolve_unit("psi·s").factor, units.resolve_unit("lbf").factor)
        self.assertEqual(units.resolve_unit("psi·s").per, units.resolve_unit("in2").factor)
        self.assertEqual(units.resolve_unit("psf·s").factor, units.resolve_unit("lbf").factor)
        self.assertEqual(units.resolve_unit("psf·s").per, units.resolve_unit("ft2").factor)
        for symbol in ("Pa·s", "mPa·s", "P", "cP"):
            self.assertEqual(units.resolve_unit(symbol).per, Decimal(1))
        self.assertIs(units.resolve_unit("poise"), units.resolve_unit("P"))
        self.assertIs(units.resolve_unit("reyn"), units.resolve_unit("psi·s"))
        self.assertIs(units.resolve_unit("dyn·s/cm2"), units.resolve_unit("P"))
        self.assertEqual(units.resolve_unit("cP").symbol, "cP")
        self.assertEqual(units.resolve_unit("CP").symbol, "cP")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert Pa·s \(viscosity\) to Pa \(pressure\)"):
            units.convert("1", "Pa·s", "Pa")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not viscosity"):
            units.convert("1", "cP", "P", delta=True)

    def test_cli_viscosity(self):
        self.assertEqual(run_cli("1", "cP", "mPa·s").stdout, "1\n")
        self.assertEqual(run_cli("1", "P", "to", "cP").stdout, "100\n")
        self.assertEqual(run_cli("--precision", "2", "1", "psi·s", "Pa·s").stdout, "6894.76\n")
        listed = run_cli("list", "viscosity")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("viscosity")))
        self.assertEqual(listed.stdout, run_cli("--list", "viscosity").stdout)


class KinematicTests(unittest.TestCase):
    def test_exact_kinematic_ratios(self):
        cases = (
            ("1", "cm2/s", "m2/s", "0.0001"),
            ("1", "mm2/s", "m2/s", "0.000001"),
            ("1", "m2/s", "cm2/s", "10000"),
            ("1", "m2/s", "mm2/s", "1000000"),
            ("1", "Stk", "cm2/s", "1"),
            ("1", "stokes", "m2/s", "0.0001"),
            ("1", "cSt", "mm2/s", "1"),
            ("1", "centistokes", "m2/s", "0.000001"),
            ("1", "Stk", "cSt", "100"),
            ("1", "cm2/s", "mm2/s", "100"),
            ("1", "ft2/s", "m2/s", "0.09290304"),
            ("1", "ft2/s", "in2/s", "144"),
            ("144", "in2/s", "ft2/s", "1"),
            ("1", "in2/s", "m2/s", "0.00064516"),
            ("1", "m²/s", "cm2/s", "10000"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "kinematic")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_square_metre_per_second_in_square_feet_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "m2/s", "ft2/s").value, "10.7639104167")

    def test_kinematic_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("m2/s").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("cm2/s").factor, Decimal("0.0001"))
        self.assertEqual(units.resolve_unit("mm2/s").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("Stk").factor, Decimal("0.0001"))
        self.assertEqual(units.resolve_unit("cSt").factor, Decimal("0.000001"))
        self.assertEqual(units.resolve_unit("ft2/s").factor, units.resolve_unit("ft2").factor)
        self.assertEqual(units.resolve_unit("in2/s").factor, units.resolve_unit("in2").factor)
        for unit in units.list_units("kinematic"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("stokes"), units.resolve_unit("Stk"))
        self.assertIs(units.resolve_unit("centistokes"), units.resolve_unit("cSt"))
        self.assertEqual(units.resolve_unit("cSt").symbol, "cSt")
        self.assertEqual(units.resolve_unit("CST").symbol, "cSt")
        self.assertEqual(units.resolve_unit("st").symbol, "st")
        self.assertEqual(units.resolve_unit("ST").symbol, "st")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert m2/s \(kinematic\) to m2 \(area\)"):
            units.convert("1", "m2/s", "m2")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert cSt \(kinematic\) to cP \(viscosity\)"):
            units.convert("1", "cSt", "cP")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not kinematic"):
            units.convert("1", "cSt", "Stk", delta=True)

    def test_cli_kinematic(self):
        self.assertEqual(run_cli("1", "cSt", "mm2/s").stdout, "1\n")
        self.assertEqual(run_cli("1", "Stk", "to", "cSt").stdout, "100\n")
        self.assertEqual(run_cli("--precision", "5", "1", "ft2/s", "m2/s").stdout, "0.09290\n")
        listed = run_cli("list", "kinematic")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("kinematic")))
        self.assertEqual(listed.stdout, run_cli("--list", "kinematic").stdout)


class ConductivityTests(unittest.TestCase):
    def test_exact_conductivity_ratios(self):
        cases = (
            ("1", "W/cmK", "W/mK", "100"),
            ("1", "W/mK", "W/cmK", "0.01"),
            ("1", "kW/mK", "W/mK", "1000"),
            ("1", "W/mK", "kW/mK", "0.001"),
            ("1", "W/(m·K)", "W/mK", "1"),
            ("1", "W/(m·°C)", "W/mK", "1"),
            ("1", "W/(m·C)", "watt per metre kelvin", "1"),
            ("1", "calcm", "W/mK", "418.4"),
            ("1", "cal/(s·cm·C)", "W/cmK", "4.184"),
            ("100", "W/mK", "W/cmK", "1"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "conductivity")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_imperial_and_food_calorie_rates_round_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "Btuft", "W/mK").value, "1.73073466637")
        self.assertEqual(units.convert("1", "kcalm", "W/mK").value, "1.16222222222")

    def test_conductivity_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("W/mK").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("W/cmK").factor, Decimal(100))
        self.assertEqual(units.resolve_unit("kW/mK").factor, Decimal(1000))
        self.assertEqual(units.resolve_unit("calcm").factor, Decimal("418.4"))
        btu = Decimal("1055.05585262")
        with localcontext() as ctx:
            ctx.prec = 160
            foot = Decimal("0.0254") * 12
            self.assertEqual(
                units.resolve_unit("Btuft").factor,
                btu / Decimal(3600) / foot * Decimal(9) / Decimal(5),
            )
            self.assertEqual(units.resolve_unit("kcalm").factor, Decimal(4184) / Decimal(3600))
        for unit in units.list_units("conductivity"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("W/(m·K)"), units.resolve_unit("W/mK"))
        self.assertIs(units.resolve_unit("W/(m·C)"), units.resolve_unit("W/mK"))
        self.assertEqual(units.resolve_unit("kW/mK").symbol, "kW/mK")
        self.assertEqual(units.resolve_unit("KW/MK").symbol, "kW/mK")
        with self.assertRaisesRegex(units.UnitError, r"cannot convert W/mK \(conductivity\) to W \(power\)"):
            units.convert("1", "W/mK", "W")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not conductivity"):
            units.convert("1", "W/cmK", "W/mK", delta=True)

    def test_cli_conductivity(self):
        self.assertEqual(run_cli("1", "W/cmK", "W/mK").stdout, "100\n")
        self.assertEqual(run_cli("1", "calcm", "to", "W/mK").stdout, "418.4\n")
        self.assertEqual(run_cli("--precision", "2", "1", "Btuft", "W/mK").stdout, "1.73\n")
        listed = run_cli("list", "conductivity")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("conductivity")))
        self.assertEqual(listed.stdout, run_cli("--list", "conductivity").stdout)


class ResistivityTests(unittest.TestCase):
    def test_exact_resistivity_ratios(self):
        cases = (
            ("1", "mK/W", "cmK/W", "100"),
            ("1", "cmK/W", "mK/W", "0.01"),
            ("1", "mK/W", "mmK/W", "1000"),
            ("1", "mmK/W", "mK/W", "0.001"),
            ("1", "cmK/W", "mmK/W", "10"),
            ("1", "m·K/W", "mK/W", "1"),
            ("1", "m·°C/W", "mK/W", "1"),
            ("1", "ftBtu", "mK/W", "0.577789316543"),
            ("1", "mhcal", "mK/W", "0.860420650096"),
            ("1", "cmcal", "mK/W", "0.00239005736138"),
            ("1", "ft·h·°F/BTU", "ftBtu", "1"),
            ("1", "m·h·°C/kcal", "mhcal", "1"),
        )
        for value, src, dst, expected in cases:
            with self.subTest(value=value, src=src, dst=dst):
                result = units.convert(value, src, dst)
                self.assertEqual(result.quantity, "resistivity")
                self.assertEqual(result.value, expected)
                self.assertEqual(result.amount, Decimal(expected))
                self.assertEqual(units.convert(result.value, dst, src).value, value)

    def test_foot_hour_fahrenheit_per_btu_rounds_to_twelve_digits(self):
        self.assertEqual(units.convert("1", "ftBtu", "mK/W").value, "0.577789316543")

    def test_resistivity_definitions_and_rejections(self):
        self.assertEqual(units.resolve_unit("mK/W").factor, Decimal(1))
        self.assertEqual(units.resolve_unit("cmK/W").factor, Decimal("0.01"))
        self.assertEqual(units.resolve_unit("mmK/W").factor, Decimal("0.001"))
        btu = Decimal("1055.05585262")
        with localcontext() as ctx:
            ctx.prec = 160
            foot = Decimal("0.0254") * 12
            btu_conductivity = btu / Decimal(3600) / foot * Decimal(9) / Decimal(5)
            self.assertEqual(units.resolve_unit("ftBtu").factor, Decimal(1) / btu_conductivity)
            self.assertEqual(
                units.resolve_unit("mhcal").factor,
                Decimal(1) / (Decimal(4184) / Decimal(3600)),
            )
            self.assertEqual(units.resolve_unit("cmcal").factor, Decimal(1) / Decimal("418.4"))
        for unit in units.list_units("resistivity"):
            self.assertEqual(unit.per, Decimal(1))
        self.assertIs(units.resolve_unit("m·K/W"), units.resolve_unit("mK/W"))
        self.assertIs(units.resolve_unit("m·°C/W"), units.resolve_unit("mK/W"))
        self.assertEqual(units.resolve_unit("mK/W").symbol, "mK/W")
        self.assertEqual(units.resolve_unit("MK/W").symbol, "mK/W")
        with self.assertRaisesRegex(
            units.UnitError,
            r"cannot convert mK/W \(resistivity\) to W/mK \(conductivity\)",
        ):
            units.convert("1", "mK/W", "W/mK")
        with self.assertRaisesRegex(units.UnitError, "delta applies to temperature only, not resistivity"):
            units.convert("1", "mK/W", "cmK/W", delta=True)

    def test_cli_resistivity(self):
        self.assertEqual(run_cli("1", "mK/W", "cmK/W").stdout, "100\n")
        self.assertEqual(run_cli("1", "ftBtu", "to", "mK/W").stdout, "0.577789316543\n")
        self.assertEqual(run_cli("--precision", "2", "1", "ftBtu", "mK/W").stdout, "0.58\n")
        listed = run_cli("list", "resistivity")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, units.render_units(units.list_units("resistivity")))
        self.assertEqual(listed.stdout, run_cli("--list", "resistivity").stdout)


class CliTests(unittest.TestCase):
    def test_cli_runs_all_40_conversions(self):
        self.assertEqual(len(CONVERSIONS), 40)
        for value, src, dst, expected in CONVERSIONS:
            with self.subTest(value=value, src=src, dst=dst):
                completed = run_cli(value, src, dst)
                self.assertEqual(completed.returncode, 0, completed.stderr)
                self.assertEqual(completed.stdout, expected + "\n")
                self.assertEqual(completed.stderr, "")

    def test_cli_options_json_and_negative_values(self):
        self.assertEqual(run_cli("3", "ft", "to", "yd").stdout, "1\n")
        self.assertEqual(run_cli("1", "kilometer", "TO", "m").stdout, "1000\n")
        self.assertEqual(run_cli("--", "-40", "C", "F").stdout, "-40\n")
        self.assertEqual(run_cli("-40", "C", "F").stdout, "-40\n")
        self.assertEqual(run_cli("-.5", "km", "m").stdout, "-500\n")
        self.assertEqual(run_cli("--precision", "2", "100", "F", "C").stdout, "37.78\n")
        self.assertEqual(run_cli("--precision=2", "98.6", "F", "C").stdout, "37.00\n")
        self.assertEqual(run_cli("--sig", "4", "100", "F", "C").stdout, "37.78\n")
        self.assertEqual(run_cli("--delta", "1", "C", "F").stdout, "1.8\n")
        self.assertEqual(run_cli("--delta", "0", "C", "F").stdout, "0\n")
        flagged = run_cli("-40", "C", "F", "--json")
        self.assertEqual(flagged.returncode, 0, flagged.stderr)
        self.assertEqual(json.loads(flagged.stdout)["value"], "-40")
        formatted = run_cli("--format", "json", "1", "lb", "kg")
        self.assertEqual(
            json.loads(formatted.stdout),
            json.loads(units.render_json(units.convert("1", "lb", "kg"))),
        )
        both = run_cli("--json", "--format", "json", "1", "km", "m")
        self.assertEqual(json.loads(both.stdout)["value"], "1000")

    def test_cli_list_version_and_help(self):
        listed = run_cli("--list")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, EXPECTED_LIST)
        temperature = run_cli("--list", "temperature")
        self.assertEqual(
            temperature.stdout,
            "temperature\n  C  celsius\n  F  fahrenheit\n  K  kelvin\n",
        )
        as_json = run_cli("--json", "--list", "time")
        symbols = [item["symbol"] for item in json.loads(as_json.stdout)]
        self.assertEqual(symbols, ["ns", "us", "ms", "s", "min", "h", "d", "wk"])
        version = run_cli("--version")
        self.assertEqual(version.returncode, 0)
        self.assertEqual(version.stdout, "units.py 0.1.0\n")
        help_text = run_cli("--help")
        self.assertEqual(help_text.returncode, 0)
        self.assertIn("--delta", help_text.stdout)
        self.assertIn("--precision", help_text.stdout)
        self.assertIn("list [QUANTITY]", help_text.stdout)
        self.assertIn("VALUE FROM TO", help_text.stdout)

    def test_cli_errors_go_to_stderr(self):
        cases = (
            ((), "expected VALUE FROM TO"),
            (("1", "km"), "expected VALUE FROM TO"),
            (("1", "km", "m", "extra"), "expected VALUE FROM TO"),
            (("1", "m", "kg"), "cannot convert m (length) to kg (mass)"),
            (("abc", "m", "cm"), "invalid number: abc"),
            (("1", "furlong", "m"), "unknown unit: furlong"),
            (("--delta", "1", "m", "ft"), "delta applies to temperature only, not length"),
            (("--list", "conductance"), "unknown quantity: conductance"),
            (("--list", "length", "1"), "--list does not take a conversion"),
            (("--delta", "--list"), "--delta does not apply to --list"),
            (("--precision", "2", "--list"), "--list does not take rounding options"),
            (("--json", "--format", "text", "1", "km", "m"), "--json conflicts with --format text"),
            (("--precision", "-1", "1", "m", "cm"), "precision must be a non-negative integer"),
            (("--sig", "0", "1", "m", "cm"), "sig must be a positive integer"),
        )
        for args, message in cases:
            with self.subTest(args=args):
                completed = run_cli(*args)
                self.assertEqual(completed.returncode, 2, completed.stderr)
                self.assertEqual(completed.stdout, "")
                self.assertIn(message, completed.stderr)
                self.assertIn("units.py: error:", completed.stderr)

    def test_precision_flag(self):
        self.assertEqual(run_cli("100", "F", "C", "--precision", "2").stdout, "37.78\n")
        self.assertEqual(run_cli("--precision", "0", "100", "F", "C").stdout, "38\n")
        self.assertEqual(run_cli("--precision", "3", "1", "km", "m").stdout, "1000.000\n")
        self.assertEqual(run_cli("--precision", "4", "--delta", "1", "F", "C").stdout, "0.5556\n")
        rounded = run_cli("--json", "--precision", "2", "98.6", "F", "C")
        self.assertEqual(rounded.returncode, 0, rounded.stderr)
        self.assertEqual(json.loads(rounded.stdout)["value"], "37.00")
        self.assertEqual(json.loads(rounded.stdout)["input"], "98.6")
        missing = run_cli("--precision")
        self.assertEqual(missing.returncode, 2)
        self.assertEqual(missing.stdout, "")
        self.assertIn("--precision", missing.stderr)

    def test_list_command(self):
        listed = run_cli("list")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(listed.stdout, EXPECTED_LIST)
        self.assertEqual(listed.stdout, run_cli("--list").stdout)
        self.assertEqual(run_cli("LIST").stdout, EXPECTED_LIST)
        for quantity in units.QUANTITIES:
            with self.subTest(quantity=quantity):
                completed = run_cli("list", quantity)
                self.assertEqual(completed.returncode, 0, completed.stderr)
                self.assertEqual(completed.stdout, units.render_units(units.list_units(quantity)))
                self.assertEqual(completed.stdout, run_cli("--list", quantity).stdout)
        self.assertEqual(
            run_cli("list", "TIME").stdout,
            units.render_units(units.list_units("time")),
        )
        as_json = run_cli("list", "mass", "--json")
        self.assertEqual(as_json.returncode, 0, as_json.stderr)
        self.assertEqual(
            [item["symbol"] for item in json.loads(as_json.stdout)],
            ["ug", "mg", "g", "kg", "t", "oz", "lb", "st"],
        )
        self.assertEqual(
            run_cli("--format", "json", "list", "temperature").stdout,
            units.render_units_json(units.list_units("temperature")),
        )

    def test_list_command_errors(self):
        cases = (
            (("list", "conductance"), "unknown quantity: conductance"),
            (("list", "length", "mass"), "list takes at most one quantity"),
            (("list", "--precision", "2"), "list does not take rounding options"),
            (("--precision", "2", "list"), "list does not take rounding options"),
            (("--sig", "4", "list", "time"), "list does not take rounding options"),
            (("--delta", "list"), "--delta does not apply to list"),
            (("list", "--list"), "list was given twice"),
        )
        for args, message in cases:
            with self.subTest(args=args):
                completed = run_cli(*args)
                self.assertEqual(completed.returncode, 2, completed.stderr)
                self.assertEqual(completed.stdout, "")
                self.assertIn(message, completed.stderr)
                self.assertIn("units.py: error:", completed.stderr)

    def test_main_matches_the_script(self):
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            status = units.main(["-40", "C", "F"])
        self.assertEqual(status, 0)
        self.assertEqual(stdout.getvalue(), "-40\n")
        self.assertEqual(stderr.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
