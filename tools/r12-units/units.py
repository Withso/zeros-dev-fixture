#!/usr/bin/env python3
"""Convert length, mass, temperature, time, speed, volume, area, data, energy, pressure, power, force, frequency, angle, torque, density, luminance, illuminance, flux, flow, viscosity, kinematic, conductivity, and resistivity.

Temperatures are points on a scale. Use --delta for a temperature interval.
Results are plain decimals, rounded half up. See tools/r12-units/README.md.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
import unicodedata
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext


__version__ = "0.1.0"
__all__ = [
    "QUANTITIES",
    "Conversion",
    "Unit",
    "UnitError",
    "convert",
    "format_number",
    "list_units",
    "main",
    "render_json",
    "render_units",
    "render_units_json",
    "resolve_unit",
]

QUANTITIES = (
    "length",
    "mass",
    "temperature",
    "time",
    "speed",
    "volume",
    "area",
    "data",
    "energy",
    "pressure",
    "power",
    "force",
    "frequency",
    "angle",
    "torque",
    "density",
    "luminance",
    "illuminance",
    "flux",
    "flow",
    "viscosity",
    "kinematic",
    "conductivity",
    "resistivity",
)

# International yard and pound (1959): 1 in = 0.0254 m, 1 lb = 0.45359237 kg.
# The nautical mile is the international nautical mile, 1852 m.
_INCH_M = Decimal("0.0254")
_FOOT_M = Decimal(12) * _INCH_M
_YARD_M = Decimal(3) * _FOOT_M
_MILE_M = Decimal(1760) * _YARD_M
_NAUTICAL_MILE_M = Decimal(1852)
# US liquid gallon is exactly 231 cubic inches.
_CUBIC_INCH_M3 = _INCH_M ** 3
_CUBIC_FOOT_M3 = _FOOT_M ** 3
_GALLON_M3 = Decimal(231) * _CUBIC_INCH_M3
_QUART_M3 = _GALLON_M3 / Decimal(4)
_PINT_M3 = _GALLON_M3 / Decimal(8)
_CUP_M3 = _GALLON_M3 / Decimal(16)
_FLUID_OUNCE_M3 = _GALLON_M3 / Decimal(128)
# International acre: 43560 square feet.
_SQUARE_INCH_M2 = _INCH_M ** 2
_SQUARE_FOOT_M2 = _FOOT_M ** 2
_SQUARE_YARD_M2 = _YARD_M ** 2
_SQUARE_MILE_M2 = _MILE_M ** 2
_ACRE_M2 = Decimal(43560) * _SQUARE_FOOT_M2
# Decimal prefixes are powers of 1000. Binary prefixes are powers of 1024.
_KIBIBYTE = Decimal(1024)
_MEBIBYTE = _KIBIBYTE ** 2
_GIBIBYTE = _KIBIBYTE ** 3
_TEBIBYTE = _KIBIBYTE ** 4
# Thermochemical calorie is exactly 4.184 J. The BTU is the International Table BTU.
_CALORIE_J = Decimal("4.184")
_KILOCALORIE_J = Decimal(1000) * _CALORIE_J
_WATT_HOUR_J = Decimal(3600)
_KILOWATT_HOUR_J = Decimal(1000) * _WATT_HOUR_J
_BTU_J = Decimal("1055.05585262")

_POUND_KG = Decimal("0.45359237")
_OUNCE_KG = _POUND_KG / Decimal(16)
_STONE_KG = _POUND_KG * Decimal(14)
# Standard gravity makes one pound-force 0.45359237 kg * 9.80665 m/s^2.
_STANDARD_GRAVITY = Decimal("9.80665")
_POUND_FORCE_N = _POUND_KG * _STANDARD_GRAVITY
_OUNCE_FORCE_N = _POUND_FORCE_N / Decimal(16)
_KILOPOUND_FORCE_N = _POUND_FORCE_N * Decimal(1000)
_KILOGRAM_FORCE_N = _STANDARD_GRAVITY
_TONNE_FORCE_N = _STANDARD_GRAVITY * Decimal(1000)
_NEWTON_CENTIMETRE = Decimal("0.01")
_KILOGRAM_FORCE_METRE = _KILOGRAM_FORCE_N
_KILOGRAM_FORCE_CENTIMETRE = _KILOGRAM_FORCE_N * _NEWTON_CENTIMETRE
_POUND_FORCE_FOOT = _POUND_FORCE_N * _FOOT_M
_POUND_FORCE_INCH = _POUND_FORCE_N * _INCH_M
_OUNCE_FORCE_INCH = _OUNCE_FORCE_N * _INCH_M
_DYNE_CENTIMETRE = Decimal("1e-7")
# Density is kilograms per cubic metre. Customary units divide the mass by the
# volume already defined above, at enough precision for --precision 100.
with localcontext() as _ctx:
    _ctx.prec = 160
    _POUND_PER_FT3 = _POUND_KG / _CUBIC_FOOT_M3
    _POUND_PER_IN3 = _POUND_KG / _CUBIC_INCH_M3
    _POUND_PER_GAL = _POUND_KG / _GALLON_M3
    _OUNCE_PER_GAL = _OUNCE_KG / _GALLON_M3
# Mechanical horsepower is 550 ft·lbf/s. Metric horsepower is 75 kgf·m/s.
_MECHANICAL_HP_W = Decimal(550) * _FOOT_M * _POUND_FORCE_N
_METRIC_HP_W = Decimal(75) * _STANDARD_GRAVITY

_MINUTE_S = Decimal(60)
_HOUR_S = _MINUTE_S * 60
_DAY_S = _HOUR_S * 24
_WEEK_S = _DAY_S * 7

# 130 decimal places. Degrees and the smaller sexagesimal units are fractions of
# this circle, so 360 degrees is one turn without a second rounding of pi.
_PI = Decimal(
    "3.14159265358979323846264338327950288419716939937510"
    "58209749445923078164062862089986280348253421170679"
    "821480865132823066470938446095"
)
with localcontext() as _ctx:
    _ctx.prec = 160
    _DEGREE_RAD = _PI / Decimal(180)
    _ARCMINUTE_RAD = _DEGREE_RAD / Decimal(60)
    _ARCSECOND_RAD = _ARCMINUTE_RAD / Decimal(60)
    _GRADIAN_RAD = _DEGREE_RAD * Decimal("0.9")
    _TURN_RAD = _DEGREE_RAD * Decimal(360)
# Luminance is candelas per square metre. Lambert, millilambert, foot-lambert,
# and apostilb include 1/pi, at enough precision for --precision 100.
with localcontext() as _ctx:
    _ctx.prec = 160
    _CANDELA_PER_SQ_FOOT = Decimal(1) / _SQUARE_FOOT_M2
    _CANDELA_PER_SQ_INCH = Decimal(1) / _SQUARE_INCH_M2
    _APOSTILB = Decimal(1) / _PI
    _LAMBERT = Decimal(10000) / _PI
    _MILLILAMBERT = Decimal(10) / _PI
    _FOOT_LAMBERT = Decimal(1) / (_PI * _SQUARE_FOOT_M2)
    # One mean spherical candlepower emits one candela uniformly over a sphere.
    _MEAN_SPHERICAL_CANDLEPOWER = Decimal(4) * _PI
    # Thermal conductivity. A degree celsius interval equals one kelvin.
    # A degree fahrenheit interval is 5/9 kelvin, so per fahrenheit is 9/5.
    _BTU_PER_FOOT_F = _BTU_J / _HOUR_S / _FOOT_M * Decimal(9) / Decimal(5)
    _KCAL_PER_METRE_C = Decimal(4184) / _HOUR_S
    _FOOT_HOUR_F_PER_BTU = Decimal(1) / _BTU_PER_FOOT_F
    _METRE_HOUR_C_PER_KCAL = Decimal(1) / _KCAL_PER_METRE_C
    _CM_SECOND_C_PER_CAL = Decimal(1) / Decimal("418.4")

_KELVIN_OFFSET = Decimal("273.15")
_DEFAULT_SIG = 12
_MAX_SIG = 40
_MAX_PRECISION = 100
_MAX_EXPONENT = 999
_SHIELD = "\x1e"

_NUMBER_RE = re.compile(r"[+-]?(?:(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)\Z")
_NEGATIVE_NUMBER_RE = re.compile(r"-(?:(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)\Z")
_OPTIONS_WITH_VALUE = {"--precision", "--sig", "--format", "--list"}

_EPILOG = """
examples:
  units.py 1 km m
  units.py 98.6 F C
  units.py --delta 1 C F
  units.py --precision 2 100 F C
  units.py --json 1 lb kg
  units.py 1 m/s km/h
  units.py 1 gal L
  units.py 1 ac m2
  units.py 1 MiB MB
  units.py 1 kWh MJ
  units.py 1 atm bar
  units.py 1 hp W
  units.py 1 kgf N
  units.py 60 rpm Hz
  units.py 180 deg rad
  units.py 1 lbf·ft N·m
  units.py 1 g/cm3 kg/m3
  units.py 1 sb cd/m2
  units.py 1 fc lx
  units.py 1 mscp lm
  units.py 1 gpm L/min
  units.py 1 cP Pa·s
  units.py 1 cSt mm2/s
  units.py 1 W/cmK W/mK
  units.py 1 mK/W cmK/W
  units.py list
  units.py list resistivity

Temperatures are points on a scale: 0 C is 32 F. --delta converts an interval,
where a change of 1 C is a change of 1 K and a change of 1.8 F.
Text output is a plain decimal rounded half up. The default keeps 12
significant digits and drops trailing zeros. --precision N keeps exactly N
digits after the decimal. list prints the catalog, or one quantity.
Speed uses metres per second, including mph, km/h, and knots.
Volume uses cubic metres. Litres are metric, and gallons are US liquid gallons.
Area uses square metres. An acre is 43560 square feet.
Data uses bytes. kB is 1000 bytes and KiB is 1024. Megabits are written Mbit.
Energy uses joules. A calorie is 4.184 J, and a kilowatt hour is 3.6 MJ.
Pressure uses pascals. One atmosphere is 101325 Pa, and one torr is 1/760 of that.
Power uses watts. One metric horsepower is 735.49875 W.
Force uses newtons. kN is a kilonewton; kn is a knot.
Frequency uses hertz. One revolution per minute is 1/60 Hz.
Angle uses radians. 180 degrees is pi radians, and 360 degrees is one turn.
Torque uses newton-metres. Nm is a newton-metre; nm is still a nanometre.
Density uses kilograms per cubic metre. One gram per cubic centimetre is 1000.
Luminance uses candelas per square metre. A stilb is 10000, and a lambert is 10000/pi.
Illuminance uses lux. A phot is 10000 lux, and one foot-candle is one lumen per square foot.
Flux is luminous flux in lumens. One mean spherical candlepower is 4 pi lumens.
Flow is cubic metres per second. gpm is a US gallon per minute, and cfs is a cubic foot per second.
Viscosity is dynamic viscosity in pascal-seconds. One centipoise is 0.001 Pa·s, and one poise is 0.1 Pa·s.
Kinematic viscosity uses square metres per second. One stokes is 0.0001 m2/s. Stk is the stokes; st stays the stone.
Conductivity is thermal conductivity in watts per metre kelvin. One watt per centimetre kelvin is 100.
Resistivity is thermal resistivity in metre kelvins per watt, the inverse of conductivity.
A leading minus is part of the number (-40 C F).
Exit status is 0 on success and 2 when the value or arguments are invalid.
See tools/r12-units/README.md.
""".strip()


class UnitError(Exception):
    """A value, unit, or argument error the user can correct."""


@dataclass(frozen=True)
class Unit:
    """One named unit.

    ``factor / per`` is the size in the quantity's base unit: metres, kilograms,
    seconds, metres per second, cubic metres, square metres, bytes, joules,
    pascals, watts, newtons, hertz, radians, newton-metres, kilograms per
    cubic metre, candelas per square metre, lux, lumens, cubic metres per
    second, pascal-seconds, square metres per second, or watts per metre
    kelvin, or metre kelvins per watt. ``per`` is 3600 when the unit is defined
    per hour and 60 when it is defined per minute. Temperature units have no
    factor because the scales use offsets.
    """

    symbol: str
    name: str
    quantity: str
    factor: Decimal | None
    aliases: tuple[str, ...]
    per: Decimal = Decimal(1)


@dataclass(frozen=True)
class Conversion:
    """A finished conversion.

    ``input`` is the parsed number as a plain decimal. ``value`` is the result
    after rounding, and ``amount`` is that same rounded result as a Decimal.
    ``delta`` is true when a temperature interval was converted.
    """

    quantity: str
    from_unit: str
    to_unit: str
    input: str
    value: str
    amount: Decimal
    delta: bool = False


def _unit(symbol: str, name: str, quantity: str, factor, *aliases: str, per=1) -> Unit:
    if factor is not None and not isinstance(factor, Decimal):
        factor = Decimal(factor)
    if not isinstance(per, Decimal):
        per = Decimal(per)
    return Unit(symbol, name, quantity, factor, aliases, per)


_UNITS: tuple[Unit, ...] = (
    _unit("nm", "nanometre", "length", "1e-9", "nanometer", "nanometres", "nanometers"),
    _unit("um", "micrometre", "length", "1e-6", "micrometer", "micrometres", "micrometers", "µm", "μm"),
    _unit("mm", "millimetre", "length", "1e-3", "millimeter", "millimetres", "millimeters"),
    _unit("cm", "centimetre", "length", "0.01", "centimeter", "centimetres", "centimeters"),
    _unit("m", "metre", "length", "1", "meter", "metres", "meters"),
    _unit("km", "kilometre", "length", "1000", "kilometer", "kilometres", "kilometers"),
    _unit("in", "inch", "length", _INCH_M, "inches"),
    _unit("ft", "foot", "length", _FOOT_M, "feet"),
    _unit("yd", "yard", "length", _YARD_M, "yards"),
    _unit("mi", "mile", "length", _MILE_M, "miles"),
    _unit(
        "nmi",
        "nautical mile",
        "length",
        _NAUTICAL_MILE_M,
        "nautical miles",
        "nautical-mile",
        "nauticalmile",
    ),
    _unit("ug", "microgram", "mass", "1e-9", "micrograms", "µg", "μg", "mcg"),
    _unit("mg", "milligram", "mass", "1e-6", "milligrams", "milligramme", "milligrammes"),
    _unit("g", "gram", "mass", "0.001", "grams", "gramme", "grammes"),
    _unit("kg", "kilogram", "mass", "1", "kilograms"),
    _unit("t", "tonne", "mass", "1000", "tonnes", "metric ton", "metric tons"),
    _unit("oz", "ounce", "mass", _OUNCE_KG, "ounces"),
    _unit("lb", "pound", "mass", _POUND_KG, "pounds", "lbs"),
    _unit("st", "stone", "mass", _STONE_KG, "stones"),
    _unit(
        "C",
        "celsius",
        "temperature",
        None,
        "centigrade",
        "degc",
        "deg c",
        "degree celsius",
        "degrees celsius",
        "°C",
        "℃",
    ),
    _unit(
        "F",
        "fahrenheit",
        "temperature",
        None,
        "degf",
        "deg f",
        "degree fahrenheit",
        "degrees fahrenheit",
        "°F",
        "℉",
    ),
    _unit("K", "kelvin", "temperature", None, "kelvins", "degk", "deg k"),
    _unit("ns", "nanosecond", "time", "1e-9", "nanoseconds", "nsec"),
    _unit("us", "microsecond", "time", "1e-6", "microseconds", "µs", "μs", "usec"),
    _unit("ms", "millisecond", "time", "1e-3", "milliseconds", "msec"),
    _unit("s", "second", "time", "1", "seconds", "sec", "secs"),
    _unit("min", "minute", "time", _MINUTE_S, "minutes"),
    _unit("h", "hour", "time", _HOUR_S, "hours", "hr", "hrs"),
    _unit("d", "day", "time", _DAY_S, "days"),
    _unit("wk", "week", "time", _WEEK_S, "weeks", "wks"),
    _unit(
        "m/s",
        "metre per second",
        "speed",
        "1",
        "mps",
        "meter per second",
        "meters per second",
        "metres per second",
    ),
    _unit(
        "cm/s",
        "centimetre per second",
        "speed",
        "0.01",
        "centimeter per second",
        "centimetres per second",
        "centimeters per second",
    ),
    _unit("ft/s", "foot per second", "speed", _FOOT_M, "fps", "feet per second"),
    _unit(
        "km/h",
        "kilometre per hour",
        "speed",
        "1000",
        "kmh",
        "kph",
        "kilometer per hour",
        "kilometers per hour",
        "kilometres per hour",
        per=_HOUR_S,
    ),
    _unit("mph", "mile per hour", "speed", _MILE_M, "miles per hour", per=_HOUR_S),
    _unit("kn", "knot", "speed", _NAUTICAL_MILE_M, "knots", "kt", per=_HOUR_S),
    _unit(
        "m3",
        "cubic metre",
        "volume",
        "1",
        "cubic meter",
        "cubic metres",
        "cubic meters",
        "m^3",
        "m³",
    ),
    _unit("L", "litre", "volume", "0.001", "liter", "litres", "liters"),
    _unit(
        "mL",
        "millilitre",
        "volume",
        "0.000001",
        "milliliter",
        "millilitres",
        "milliliters",
    ),
    _unit(
        "cm3",
        "cubic centimetre",
        "volume",
        "0.000001",
        "cubic centimeter",
        "cubic centimetres",
        "cubic centimeters",
        "cc",
        "cm^3",
        "cm³",
    ),
    _unit("in3", "cubic inch", "volume", _CUBIC_INCH_M3, "cubic inches", "cu in", "in^3"),
    _unit("ft3", "cubic foot", "volume", _CUBIC_FOOT_M3, "cubic feet", "cu ft", "ft^3"),
    _unit(
        "floz",
        "fluid ounce",
        "volume",
        _FLUID_OUNCE_M3,
        "fluid ounces",
        "fl oz",
        "us fluid ounce",
        "us fluid ounces",
    ),
    _unit("cup", "cup", "volume", _CUP_M3, "cups", "us cup", "us cups"),
    _unit("pt", "pint", "volume", _PINT_M3, "pints", "us pint", "us pints"),
    _unit("qt", "quart", "volume", _QUART_M3, "quarts", "us quart", "us quarts"),
    _unit("gal", "gallon", "volume", _GALLON_M3, "gallons", "us gallon", "us gallons"),
    _unit(
        "mm2",
        "square millimetre",
        "area",
        "1e-6",
        "square millimeter",
        "square millimetres",
        "square millimeters",
        "mm^2",
        "mm²",
    ),
    _unit(
        "cm2",
        "square centimetre",
        "area",
        "0.0001",
        "square centimeter",
        "square centimetres",
        "square centimeters",
        "cm^2",
        "cm²",
    ),
    _unit(
        "m2",
        "square metre",
        "area",
        "1",
        "square meter",
        "square metres",
        "square meters",
        "m^2",
        "m²",
    ),
    _unit("ha", "hectare", "area", "10000", "hectares"),
    _unit(
        "km2",
        "square kilometre",
        "area",
        "1000000",
        "square kilometer",
        "square kilometres",
        "square kilometers",
        "km^2",
        "km²",
    ),
    _unit("in2", "square inch", "area", _SQUARE_INCH_M2, "square inches", "sq in", "in^2"),
    _unit("ft2", "square foot", "area", _SQUARE_FOOT_M2, "square feet", "sq ft", "ft^2"),
    _unit("yd2", "square yard", "area", _SQUARE_YARD_M2, "square yards", "sq yd", "yd^2"),
    _unit("ac", "acre", "area", _ACRE_M2, "acres"),
    _unit("mi2", "square mile", "area", _SQUARE_MILE_M2, "square miles", "sq mi", "mi^2"),
    _unit("bit", "bit", "data", "0.125", "bits"),
    _unit("byte", "byte", "data", "1", "bytes"),
    _unit("kbit", "kilobit", "data", "125", "kilobits"),
    _unit("Mbit", "megabit", "data", "125000", "megabits"),
    _unit("Gbit", "gigabit", "data", "125000000", "gigabits"),
    _unit("kB", "kilobyte", "data", "1000", "kilobytes"),
    _unit("MB", "megabyte", "data", "1000000", "megabytes"),
    _unit("GB", "gigabyte", "data", "1000000000", "gigabytes"),
    _unit("TB", "terabyte", "data", "1000000000000", "terabytes"),
    _unit("KiB", "kibibyte", "data", _KIBIBYTE, "kibibytes"),
    _unit("MiB", "mebibyte", "data", _MEBIBYTE, "mebibytes"),
    _unit("GiB", "gibibyte", "data", _GIBIBYTE, "gibibytes"),
    _unit("TiB", "tebibyte", "data", _TEBIBYTE, "tebibytes"),
    _unit("J", "joule", "energy", "1", "joules"),
    _unit("kJ", "kilojoule", "energy", "1000", "kilojoules"),
    _unit("MJ", "megajoule", "energy", "1000000", "megajoules"),
    _unit("cal", "calorie", "energy", _CALORIE_J, "calories"),
    _unit("kcal", "kilocalorie", "energy", _KILOCALORIE_J, "kilocalories"),
    _unit("Wh", "watt hour", "energy", _WATT_HOUR_J, "watt-hour", "watt hours"),
    _unit("kWh", "kilowatt hour", "energy", _KILOWATT_HOUR_J, "kilowatt-hour", "kilowatt hours"),
    _unit("BTU", "british thermal unit", "energy", _BTU_J, "british thermal units"),
    _unit("Pa", "pascal", "pressure", "1", "pascals"),
    _unit("hPa", "hectopascal", "pressure", "100", "hectopascals"),
    _unit("kPa", "kilopascal", "pressure", "1000", "kilopascals"),
    _unit("MPa", "megapascal", "pressure", "1000000", "megapascals"),
    _unit("bar", "bar", "pressure", "100000", "bars"),
    _unit("mbar", "millibar", "pressure", "100", "millibars"),
    _unit("atm", "atmosphere", "pressure", "101325", "atmospheres"),
    _unit(
        "torr",
        "torr",
        "pressure",
        "101325",
        "torrs",
        "mmHg",
        "millimetre of mercury",
        "millimetres of mercury",
        "millimeter of mercury",
        "millimeters of mercury",
        per=760,
    ),
    _unit(
        "inHg",
        "inch of mercury",
        "pressure",
        Decimal("25.4") * Decimal(101325),
        "inches of mercury",
        per=760,
    ),
    _unit(
        "psi",
        "pound-force per square inch",
        "pressure",
        _POUND_FORCE_N,
        "pounds per square inch",
        "pound per square inch",
        per=_SQUARE_INCH_M2,
    ),
    _unit("W", "watt", "power", "1", "watts"),
    _unit("kW", "kilowatt", "power", "1000", "kilowatts"),
    _unit("MW", "megawatt", "power", "1000000", "megawatts"),
    _unit(
        "hp",
        "horsepower",
        "power",
        _MECHANICAL_HP_W,
        "mechanical horsepower",
        "horsepowers",
    ),
    _unit(
        "PS",
        "metric horsepower",
        "power",
        _METRIC_HP_W,
        "cv",
        "pk",
        "metric horsepowers",
    ),
    _unit(
        "BTUh",
        "BTU per hour",
        "power",
        _BTU_J,
        "BTU/h",
        "btu per hour",
        per=_HOUR_S,
    ),
    _unit("N", "newton", "force", "1", "newtons"),
    _unit("kN", "kilonewton", "force", "1000", "kilonewtons"),
    _unit("MN", "meganewton", "force", "1000000", "meganewtons"),
    _unit("dyn", "dyne", "force", "1e-5", "dynes"),
    _unit("kgf", "kilogram-force", "force", _KILOGRAM_FORCE_N, "kilogram force", "kilopond", "kp"),
    _unit("tf", "tonne-force", "force", _TONNE_FORCE_N, "tonne force", "metric ton force"),
    _unit("lbf", "pound-force", "force", _POUND_FORCE_N, "pound force", "pounds-force", "pounds force"),
    _unit("ozf", "ounce-force", "force", _OUNCE_FORCE_N, "ounce force", "ounces-force", "ounces force"),
    _unit("kip", "kip", "force", _KILOPOUND_FORCE_N, "kips", "kilopound"),
    _unit("Hz", "hertz", "frequency", "1", "cycle per second", "cycles per second", "cps"),
    _unit("kHz", "kilohertz", "frequency", "1000"),
    _unit("MHz", "megahertz", "frequency", "1000000"),
    _unit("GHz", "gigahertz", "frequency", "1000000000"),
    _unit("THz", "terahertz", "frequency", "1000000000000"),
    _unit(
        "rps",
        "revolution per second",
        "frequency",
        "1",
        "revolutions per second",
        "rev/s",
        "r/s",
    ),
    _unit(
        "rpm",
        "revolution per minute",
        "frequency",
        "1",
        "revolutions per minute",
        "rev/min",
        "r/min",
        per=_MINUTE_S,
    ),
    _unit(
        "bpm",
        "beat per minute",
        "frequency",
        "1",
        "beats per minute",
        per=_MINUTE_S,
    ),
    _unit("rad", "radian", "angle", "1", "radians"),
    _unit("deg", "degree", "angle", _DEGREE_RAD, "degrees"),
    _unit(
        "amin",
        "arcminute",
        "angle",
        _ARCMINUTE_RAD,
        "arcminutes",
        "arcmin",
        "minute of arc",
        "minutes of arc",
        "moa",
        "′",
    ),
    _unit(
        "asec",
        "arcsecond",
        "angle",
        _ARCSECOND_RAD,
        "arcseconds",
        "arcsec",
        "second of arc",
        "seconds of arc",
        "″",
    ),
    _unit("gon", "gradian", "angle", _GRADIAN_RAD, "gradians", "grad", "grads"),
    _unit("turn", "turn", "angle", _TURN_RAD, "turns", "revolution", "revolutions", "rev", "circle", "circles"),
    _unit(
        "N·m",
        "newton-metre",
        "torque",
        "1",
        "Nm",
        "N.m",
        "newton metre",
        "newton meter",
        "newton-meter",
        "newton metres",
        "newton meters",
    ),
    _unit(
        "kN·m",
        "kilonewton-metre",
        "torque",
        "1000",
        "kNm",
        "kN.m",
        "kilonewton metre",
        "kilonewton meter",
        "kilonewton-meter",
    ),
    _unit(
        "N·cm",
        "newton-centimetre",
        "torque",
        _NEWTON_CENTIMETRE,
        "N.cm",
        "newton centimetre",
        "newton centimeter",
        "newton centimetres",
        "newton centimeters",
    ),
    _unit(
        "kgf·m",
        "kilogram-force metre",
        "torque",
        _KILOGRAM_FORCE_METRE,
        "kgf.m",
        "kilogram-force meter",
        "kilogram force metre",
    ),
    _unit(
        "kgf·cm",
        "kilogram-force centimetre",
        "torque",
        _KILOGRAM_FORCE_CENTIMETRE,
        "kgf.cm",
        "kilogram-force centimeter",
        "kilogram force centimetre",
    ),
    _unit(
        "lbf·ft",
        "pound-force foot",
        "torque",
        _POUND_FORCE_FOOT,
        "lbf.ft",
        "ft·lbf",
        "ft-lbf",
        "pound-force feet",
        "foot-pound",
        "foot pounds",
    ),
    _unit(
        "lbf·in",
        "pound-force inch",
        "torque",
        _POUND_FORCE_INCH,
        "lbf.in",
        "pound-force inches",
        "inch-pound",
    ),
    _unit(
        "ozf·in",
        "ounce-force inch",
        "torque",
        _OUNCE_FORCE_INCH,
        "ozf.in",
        "ounce-force inches",
    ),
    _unit(
        "dyn·cm",
        "dyne centimetre",
        "torque",
        _DYNE_CENTIMETRE,
        "dyn.cm",
        "dyne centimeter",
        "dyne centimetres",
        "dyne centimeters",
    ),
    _unit(
        "kg/m3",
        "kilogram per cubic metre",
        "density",
        "1",
        "kg/m³",
        "kg/m^3",
        "kilogram per cubic meter",
        "kilograms per cubic metre",
        "kilograms per cubic meter",
    ),
    _unit(
        "g/cm3",
        "gram per cubic centimetre",
        "density",
        "1000",
        "g/cc",
        "g/cm³",
        "g/cm^3",
        "gram per cubic centimeter",
        "grams per cubic centimetre",
        "grams per cubic centimeter",
    ),
    _unit(
        "g/mL",
        "gram per millilitre",
        "density",
        "1000",
        "g/ml",
        "gram per milliliter",
        "grams per millilitre",
        "grams per milliliter",
    ),
    _unit(
        "g/L",
        "gram per litre",
        "density",
        "1",
        "g/l",
        "gram per liter",
        "grams per litre",
        "grams per liter",
    ),
    _unit(
        "kg/L",
        "kilogram per litre",
        "density",
        "1000",
        "kg/l",
        "kilogram per liter",
        "kilograms per litre",
        "kilograms per liter",
    ),
    _unit(
        "t/m3",
        "tonne per cubic metre",
        "density",
        "1000",
        "t/m³",
        "tonne per cubic meter",
        "tonnes per cubic metre",
    ),
    _unit(
        "lb/ft3",
        "pound per cubic foot",
        "density",
        _POUND_PER_FT3,
        "lb/ft³",
        "pounds per cubic foot",
        "pound per cubic feet",
    ),
    _unit(
        "lb/in3",
        "pound per cubic inch",
        "density",
        _POUND_PER_IN3,
        "lb/in³",
        "pounds per cubic inch",
    ),
    _unit(
        "lb/gal",
        "pound per gallon",
        "density",
        _POUND_PER_GAL,
        "ppg",
        "pounds per gallon",
        "pound per US gallon",
    ),
    _unit(
        "oz/gal",
        "ounce per gallon",
        "density",
        _OUNCE_PER_GAL,
        "ounces per gallon",
        "ounce per US gallon",
    ),
    _unit(
        "SG",
        "specific gravity",
        "density",
        "1000",
        "specific gravities",
    ),
    _unit(
        "cd/m2",
        "candela per square metre",
        "luminance",
        "1",
        "cd/m²",
        "cd/m^2",
        "nit",
        "nits",
        "candela per square meter",
        "candelas per square metre",
        "candelas per square meter",
    ),
    _unit(
        "cd/cm2",
        "candela per square centimetre",
        "luminance",
        "10000",
        "cd/cm²",
        "cd/cm^2",
        "stilb",
        "stilbs",
        "sb",
        "candela per square centimeter",
        "candelas per square centimetre",
        "candelas per square centimeter",
    ),
    _unit(
        "cd/mm2",
        "candela per square millimetre",
        "luminance",
        "1000000",
        "cd/mm²",
        "cd/mm^2",
        "candela per square millimeter",
        "candelas per square millimetre",
        "candelas per square millimeter",
    ),
    _unit(
        "cd/ft2",
        "candela per square foot",
        "luminance",
        _CANDELA_PER_SQ_FOOT,
        "cd/ft²",
        "cd/ft^2",
        "candelas per square foot",
        "candela per square feet",
    ),
    _unit(
        "cd/in2",
        "candela per square inch",
        "luminance",
        _CANDELA_PER_SQ_INCH,
        "cd/in²",
        "cd/in^2",
        "candelas per square inch",
    ),
    _unit("lam", "lambert", "luminance", _LAMBERT, "lamberts"),
    _unit("mlam", "millilambert", "luminance", _MILLILAMBERT, "millilamberts"),
    _unit(
        "fL",
        "foot-lambert",
        "luminance",
        _FOOT_LAMBERT,
        "foot lambert",
        "foot-lamberts",
        "foot lamberts",
    ),
    _unit("asb", "apostilb", "luminance", _APOSTILB, "apostilbs", "blondel", "blondels"),
    _unit(
        "lx",
        "lux",
        "illuminance",
        "1",
        "lm/m2",
        "lm/m²",
        "lm/m^2",
        "lumen per square metre",
        "lumen per square meter",
        "lumens per square metre",
        "lumens per square meter",
    ),
    _unit("klx", "kilolux", "illuminance", "1000", "kiloluxes"),
    _unit("mlx", "millilux", "illuminance", "0.001", "milliluxes"),
    _unit(
        "ph",
        "phot",
        "illuminance",
        "10000",
        "phots",
        "lm/cm2",
        "lm/cm²",
        "lm/cm^2",
        "lumen per square centimetre",
        "lumen per square centimeter",
        "lumens per square centimetre",
        "lumens per square centimeter",
    ),
    _unit(
        "lm/mm2",
        "lumen per square millimetre",
        "illuminance",
        "1000000",
        "lm/mm²",
        "lm/mm^2",
        "lumen per square millimeter",
        "lumens per square millimetre",
        "lumens per square millimeter",
    ),
    _unit(
        "fc",
        "foot-candle",
        "illuminance",
        _CANDELA_PER_SQ_FOOT,
        "foot candle",
        "foot-candles",
        "foot candles",
        "lm/ft2",
        "lm/ft²",
        "lm/ft^2",
        "lumen per square foot",
        "lumens per square foot",
        "lumen per square feet",
    ),
    _unit(
        "lm/in2",
        "lumen per square inch",
        "illuminance",
        _CANDELA_PER_SQ_INCH,
        "lm/in²",
        "lm/in^2",
        "lumens per square inch",
    ),
    _unit(
        "lm",
        "lumen",
        "flux",
        "1",
        "lumens",
        "cd·sr",
        "cd sr",
        "cd-sr",
        "candela steradian",
        "candela-steradian",
    ),
    _unit("klm", "kilolumen", "flux", "1000", "kilolumens"),
    _unit("mlm", "millilumen", "flux", "0.001", "millilumens"),
    _unit(
        "mscp",
        "mean spherical candlepower",
        "flux",
        _MEAN_SPHERICAL_CANDLEPOWER,
        "mean spherical candlepowers",
        "spherical candlepower",
        "spherical candlepowers",
    ),
    _unit(
        "m3/s",
        "cubic metre per second",
        "flow",
        "1",
        "m³/s",
        "m^3/s",
        "cumecs",
        "cubic meter per second",
        "cubic metres per second",
        "cubic meters per second",
    ),
    _unit(
        "L/s",
        "litre per second",
        "flow",
        "0.001",
        "l/s",
        "lps",
        "liter per second",
        "litres per second",
        "liters per second",
    ),
    _unit(
        "mL/s",
        "millilitre per second",
        "flow",
        "0.000001",
        "ml/s",
        "milliliter per second",
        "millilitres per second",
        "milliliters per second",
    ),
    _unit(
        "L/min",
        "litre per minute",
        "flow",
        "0.001",
        "l/min",
        "lpm",
        "liter per minute",
        "litres per minute",
        "liters per minute",
        per=_MINUTE_S,
    ),
    _unit(
        "mL/min",
        "millilitre per minute",
        "flow",
        "0.000001",
        "ml/min",
        "milliliter per minute",
        "millilitres per minute",
        "milliliters per minute",
        per=_MINUTE_S,
    ),
    _unit(
        "m3/h",
        "cubic metre per hour",
        "flow",
        "1",
        "m³/h",
        "m^3/h",
        "cubic meter per hour",
        "cubic metres per hour",
        "cubic meters per hour",
        per=_HOUR_S,
    ),
    _unit(
        "L/h",
        "litre per hour",
        "flow",
        "0.001",
        "l/h",
        "liter per hour",
        "litres per hour",
        "liters per hour",
        per=_HOUR_S,
    ),
    _unit(
        "gpm",
        "gallon per minute",
        "flow",
        _GALLON_M3,
        "gal/min",
        "gallons per minute",
        "us gallons per minute",
        per=_MINUTE_S,
    ),
    _unit(
        "cfs",
        "cubic foot per second",
        "flow",
        _CUBIC_FOOT_M3,
        "ft3/s",
        "ft³/s",
        "cu ft/s",
        "cubic feet per second",
    ),
    _unit(
        "cfm",
        "cubic foot per minute",
        "flow",
        _CUBIC_FOOT_M3,
        "ft3/min",
        "ft³/min",
        "cu ft/min",
        "cubic feet per minute",
        per=_MINUTE_S,
    ),
    _unit(
        "Pa·s",
        "pascal-second",
        "viscosity",
        "1",
        "Pa s",
        "Pas",
        "pascal second",
        "pascal seconds",
        "N·s/m2",
        "N·s/m²",
        "N s/m2",
        "newton second per square metre",
        "newton-second per square metre",
    ),
    _unit(
        "mPa·s",
        "millipascal-second",
        "viscosity",
        "0.001",
        "mPa s",
        "mPas",
        "millipascal second",
        "millipascal seconds",
    ),
    _unit(
        "P",
        "poise",
        "viscosity",
        "0.1",
        "poises",
        "dyn·s/cm2",
        "dyn·s/cm²",
        "dyne second per square centimetre",
        "dyne seconds per square centimetre",
    ),
    _unit("cP", "centipoise", "viscosity", "0.001", "centipoises"),
    _unit(
        "psi·s",
        "pound-force second per square inch",
        "viscosity",
        _POUND_FORCE_N,
        "psi s",
        "psi-s",
        "reyn",
        "reyns",
        "lbf·s/in2",
        "lbf·s/in²",
        per=_SQUARE_INCH_M2,
    ),
    _unit(
        "psf·s",
        "pound-force second per square foot",
        "viscosity",
        _POUND_FORCE_N,
        "psf s",
        "lbf·s/ft2",
        "lbf·s/ft²",
        per=_SQUARE_FOOT_M2,
    ),
    _unit(
        "m2/s",
        "square metre per second",
        "kinematic",
        "1",
        "m²/s",
        "m^2/s",
        "square meter per second",
        "square metres per second",
        "square meters per second",
    ),
    _unit(
        "cm2/s",
        "square centimetre per second",
        "kinematic",
        "0.0001",
        "cm²/s",
        "cm^2/s",
        "square centimeter per second",
        "square centimetres per second",
        "square centimeters per second",
    ),
    _unit(
        "mm2/s",
        "square millimetre per second",
        "kinematic",
        "0.000001",
        "mm²/s",
        "mm^2/s",
        "square millimeter per second",
        "square millimetres per second",
        "square millimeters per second",
    ),
    _unit("Stk", "stokes", "kinematic", "0.0001", "stoke"),
    _unit("cSt", "centistokes", "kinematic", "0.000001", "centistoke"),
    _unit(
        "ft2/s",
        "square foot per second",
        "kinematic",
        _SQUARE_FOOT_M2,
        "ft²/s",
        "ft^2/s",
        "sq ft/s",
        "square feet per second",
    ),
    _unit(
        "in2/s",
        "square inch per second",
        "kinematic",
        _SQUARE_INCH_M2,
        "in²/s",
        "in^2/s",
        "sq in/s",
        "square inches per second",
    ),
    _unit(
        "W/mK",
        "watt per metre kelvin",
        "conductivity",
        "1",
        "W/(m·K)",
        "W/(m·C)",
        "W/(m·°C)",
        "W/m·K",
        "watt per meter kelvin",
        "watts per metre kelvin",
        "watts per meter kelvin",
    ),
    _unit(
        "W/cmK",
        "watt per centimetre kelvin",
        "conductivity",
        "100",
        "W/(cm·K)",
        "watt per centimeter kelvin",
        "watts per centimetre kelvin",
    ),
    _unit(
        "kW/mK",
        "kilowatt per metre kelvin",
        "conductivity",
        "1000",
        "kW/(m·K)",
        "kilowatt per meter kelvin",
        "kilowatts per metre kelvin",
    ),
    _unit(
        "calcm",
        "calorie per second centimetre",
        "conductivity",
        "418.4",
        "cal/(s·cm·C)",
        "cal/(s·cm·°C)",
        "calorie per second centimeter",
        "calories per second centimetre",
    ),
    _unit(
        "kcalm",
        "kilocalorie per hour metre",
        "conductivity",
        _KCAL_PER_METRE_C,
        "kcal/(h·m·C)",
        "kcal/(h·m·°C)",
        "kilocalorie per hour meter",
        "kilocalories per hour metre",
    ),
    _unit(
        "Btuft",
        "BTU per hour foot fahrenheit",
        "conductivity",
        _BTU_PER_FOOT_F,
        "BTU/(h·ft·F)",
        "BTU/(h·ft·°F)",
        "btu per hour foot fahrenheit",
        "btu per hour foot degree fahrenheit",
    ),
    _unit(
        "mK/W",
        "metre kelvin per watt",
        "resistivity",
        "1",
        "m·K/W",
        "m·C/W",
        "m·°C/W",
        "meter kelvin per watt",
        "metre kelvins per watt",
        "meters kelvin per watt",
    ),
    _unit(
        "cmK/W",
        "centimetre kelvin per watt",
        "resistivity",
        "0.01",
        "cm·K/W",
        "cm·C/W",
        "centimeter kelvin per watt",
        "centimetres kelvin per watt",
    ),
    _unit(
        "mmK/W",
        "millimetre kelvin per watt",
        "resistivity",
        "0.001",
        "mm·K/W",
        "millimeter kelvin per watt",
        "millimetres kelvin per watt",
    ),
    _unit(
        "ftBtu",
        "foot hour fahrenheit per BTU",
        "resistivity",
        _FOOT_HOUR_F_PER_BTU,
        "ft·h·F/BTU",
        "ft·h·°F/BTU",
        "foot hour degree fahrenheit per BTU",
    ),
    _unit(
        "mhcal",
        "metre hour celsius per kilocalorie",
        "resistivity",
        _METRE_HOUR_C_PER_KCAL,
        "m·h·C/kcal",
        "m·h·°C/kcal",
        "meter hour celsius per kilocalorie",
    ),
    _unit(
        "cmcal",
        "centimetre second celsius per calorie",
        "resistivity",
        _CM_SECOND_C_PER_CAL,
        "cm·s·C/cal",
        "cm·s·°C/cal",
        "centimeter second celsius per calorie",
    ),
)


def _normalize_key(text: str) -> str:
    """Fold case, micro signs, degree marks, spaces, hyphens, and underscores.

    The spelling ``kN`` is a kilonewton. ``kn`` and ``KN`` stay the nautical
    knot, which already used that spelling. ``Nm`` is a newton-metre. ``nm``
    and ``NM`` stay the nanometre.
    """
    if not isinstance(text, str):
        raise UnitError("unit name must be text")
    cleaned = unicodedata.normalize("NFKC", text).strip()
    if not cleaned:
        raise UnitError("unit name is empty")
    compact = "".join(char for char in cleaned if not char.isspace() and char not in "_-")
    if compact == "kN":
        return "kilonewton"
    if compact == "Nm":
        return "newtonmetre"
    cleaned = compact.lower().replace("μ", "u").replace("°", "")
    if not cleaned:
        raise UnitError("unit name is empty")
    return cleaned


def _build_index(catalog: tuple[Unit, ...]) -> dict[str, Unit]:
    index: dict[str, Unit] = {}
    symbols: set[str] = set()
    for unit in catalog:
        if unit.quantity not in QUANTITIES:
            raise RuntimeError(f"unknown quantity on {unit.symbol}: {unit.quantity}")
        if unit.symbol in symbols:
            raise RuntimeError(f"duplicate symbol: {unit.symbol}")
        symbols.add(unit.symbol)
        if unit.quantity == "temperature":
            if unit.factor is not None:
                raise RuntimeError(f"temperature unit {unit.symbol} should not have a factor")
        elif unit.factor is None or not unit.factor.is_finite() or unit.factor <= 0:
            raise RuntimeError(f"bad factor for {unit.symbol}")
        if not unit.per.is_finite() or unit.per <= 0:
            raise RuntimeError(f"bad per for {unit.symbol}")
        for name in (unit.symbol, unit.name, *unit.aliases):
            key = _normalize_key(name)
            other = index.get(key)
            if other is not None and other is not unit:
                raise RuntimeError(f"alias {name!r} for {unit.symbol} clashes with {other.symbol}")
            index[key] = unit
    return index


_BY_KEY = _build_index(_UNITS)


def resolve_unit(name: str) -> Unit:
    """Return the unit named by a symbol or accepted alias."""
    key = _normalize_key(name)
    found = _BY_KEY.get(key)
    if found is not None:
        return found
    matches = difflib.get_close_matches(key, list(_BY_KEY), n=5, cutoff=0.8)
    symbols: list[str] = []
    for match in matches:
        symbol = _BY_KEY[match].symbol
        if symbol not in symbols:
            symbols.append(symbol)
        if len(symbols) == 3:
            break
    hint = f" (did you mean {', '.join(symbols)}?)" if symbols else ""
    visible = name.strip() or name
    raise UnitError(f"unknown unit: {visible}{hint}")


def list_units(quantity: str | None = None) -> tuple[Unit, ...]:
    """Return units in display order, optionally limited to one quantity."""
    if quantity is None:
        return _UNITS
    if not isinstance(quantity, str):
        raise UnitError(f"unknown quantity: {quantity!r}")
    key = quantity.strip().lower()
    if not key:
        return _UNITS
    if key not in QUANTITIES:
        known = ", ".join(QUANTITIES)
        raise UnitError(f"unknown quantity: {quantity.strip()} (expected {known})")
    return tuple(unit for unit in _UNITS if unit.quantity == key)


def _check_precision(precision: int | None) -> None:
    if precision is None:
        return
    if isinstance(precision, bool) or not isinstance(precision, int) or precision < 0:
        raise UnitError("precision must be a non-negative integer")
    if precision > _MAX_PRECISION:
        raise UnitError(f"precision must be at most {_MAX_PRECISION}")


def _check_sig(sig: int | None) -> None:
    if sig is None:
        return
    if isinstance(sig, bool) or not isinstance(sig, int) or sig < 1:
        raise UnitError("sig must be a positive integer")
    if sig > _MAX_SIG:
        raise UnitError(f"sig must be at most {_MAX_SIG}")


def _check_magnitude(value: Decimal) -> None:
    if value != 0 and abs(value.adjusted()) > _MAX_EXPONENT:
        raise UnitError("number is out of range")


def _parse_number_text(text: str) -> Decimal:
    raw = text.strip()
    if not _NUMBER_RE.fullmatch(raw):
        raise UnitError(f"invalid number: {raw if raw else text}")
    try:
        number = Decimal(raw)
    except InvalidOperation as exc:
        raise UnitError(f"invalid number: {raw}") from exc
    if not number.is_finite():
        raise UnitError(f"invalid number: {raw}")
    return number


def parse_number(value: object) -> Decimal:
    """Parse a decimal string, int, or Decimal. Binary floats are rejected."""
    if isinstance(value, bool) or value is None:
        raise UnitError(f"invalid number: {value!r}")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise UnitError("invalid number")
        number = value
    elif isinstance(value, int):
        number = Decimal(value)
    elif isinstance(value, float):
        raise UnitError(f"invalid number: use decimal text for {value!r}")
    elif isinstance(value, str):
        number = _parse_number_text(value)
    else:
        raise UnitError(f"invalid number: {value!r}")
    _check_magnitude(number)
    return number


def _trim(value: Decimal) -> str:
    if not value.is_finite():
        raise UnitError("result is not finite")
    if value == 0:
        return "0"
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    if text in {"", "-0"}:
        return "0"
    return text


def _round_sig(value: Decimal, sig: int) -> Decimal:
    if value == 0:
        return Decimal("0")
    quantum = Decimal(1).scaleb(value.adjusted() - sig + 1)
    return value.quantize(quantum, rounding=ROUND_HALF_UP)


def format_number(value: Decimal, *, precision: int | None = None, sig: int | None = None) -> str:
    """Format a Decimal as a plain number.

    ``precision`` keeps exactly that many digits after the decimal point.
    ``sig`` rounds to significant digits and then drops trailing zeros.
    With neither, the number is trimmed but not rounded.
    """
    _check_precision(precision)
    _check_sig(sig)
    if precision is not None and sig is not None:
        raise UnitError("use either precision or sig, not both")
    if not value.is_finite():
        raise UnitError("result is not finite")
    if precision is not None:
        rounded = value.quantize(Decimal(1).scaleb(-precision), rounding=ROUND_HALF_UP)
        if rounded == 0:
            rounded = Decimal(0)
        return format(rounded, f".{precision}f")
    if sig is not None:
        value = _round_sig(value, sig)
    return _trim(value)


def _to_kelvin(value: Decimal, symbol: str) -> Decimal:
    if symbol == "K":
        return value
    if symbol == "C":
        return value + _KELVIN_OFFSET
    if symbol == "F":
        return (value - Decimal(32)) * Decimal(5) / Decimal(9) + _KELVIN_OFFSET
    raise UnitError(f"unknown temperature unit: {symbol}")


def _from_kelvin(value: Decimal, symbol: str) -> Decimal:
    if symbol == "K":
        return value
    if symbol == "C":
        return value - _KELVIN_OFFSET
    if symbol == "F":
        return (value - _KELVIN_OFFSET) * Decimal(9) / Decimal(5) + Decimal(32)
    raise UnitError(f"unknown temperature unit: {symbol}")


def _temperature_delta(value: Decimal, src: str, dst: str) -> Decimal:
    kelvin = value * Decimal(5) / Decimal(9) if src == "F" else value
    return kelvin * Decimal(9) / Decimal(5) if dst == "F" else kelvin


def _working_precision(amount: Decimal, precision: int | None, sig: int | None) -> int:
    digits = 1 if amount == 0 else len(amount.as_tuple().digits)
    return max(50, digits + 20, (precision or 0) + 5, (sig or _DEFAULT_SIG) + 5)


def _convert_amount(
    amount: Decimal,
    src: Unit,
    dst: Unit,
    delta: bool,
    precision: int | None,
    sig: int | None,
) -> Decimal:
    with localcontext() as ctx:
        ctx.prec = _working_precision(amount, precision, sig)
        ctx.rounding = ROUND_HALF_UP
        if src.quantity == "temperature":
            if delta:
                return _temperature_delta(amount, src.symbol, dst.symbol)
            return _from_kelvin(_to_kelvin(amount, src.symbol), dst.symbol)
        if src.factor is None or dst.factor is None:
            raise UnitError(f"missing factor for {src.symbol} or {dst.symbol}")
        return amount * src.factor * dst.per / (src.per * dst.factor)


def convert(
    value: object,
    from_unit: str,
    to_unit: str,
    *,
    precision: int | None = None,
    sig: int | None = None,
    delta: bool = False,
) -> Conversion:
    """Convert ``value`` from one unit to another.

    ``precision`` keeps exactly that many digits after the decimal point.
    ``sig`` is significant digits. When both are omitted, the result keeps 12
    significant digits and drops trailing zeros. Rounding is half up.
    ``delta`` converts a temperature interval instead of a temperature point.
    """
    if not isinstance(delta, bool):
        raise UnitError("delta must be true or false")
    _check_precision(precision)
    _check_sig(sig)
    if precision is not None and sig is not None:
        raise UnitError("use either precision or sig, not both")
    amount = parse_number(value)
    src = resolve_unit(from_unit)
    dst = resolve_unit(to_unit)
    if src.quantity != dst.quantity:
        raise UnitError(
            f"cannot convert {src.symbol} ({src.quantity}) to {dst.symbol} ({dst.quantity})"
        )
    if delta and src.quantity != "temperature":
        raise UnitError(f"delta applies to temperature only, not {src.quantity}")
    display_sig = _DEFAULT_SIG if precision is None and sig is None else sig
    # Same-unit conversion stays on the parsed number so temperature scales,
    # which divide by 9, do not disturb an identity such as 1 F -> F.
    if src.symbol == dst.symbol:
        raw = amount
    else:
        raw = _convert_amount(amount, src, dst, delta, precision, display_sig)
    _check_magnitude(raw)
    text = format_number(raw, precision=precision, sig=display_sig)
    return Conversion(
        quantity=src.quantity,
        from_unit=src.symbol,
        to_unit=dst.symbol,
        input=format_number(amount),
        value=text,
        amount=Decimal(text),
        delta=delta,
    )


def render_json(result: Conversion) -> str:
    """Serialize a conversion. Numeric fields are decimal strings."""
    payload = {
        "delta": result.delta,
        "from": result.from_unit,
        "input": result.input,
        "quantity": result.quantity,
        "to": result.to_unit,
        "value": result.value,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def render_units(catalog: tuple[Unit, ...] | list[Unit]) -> str:
    """Render a unit catalog as aligned text grouped by quantity."""
    chosen = tuple(catalog)
    if not chosen:
        return "\n"
    width = max(len(unit.symbol) for unit in chosen)
    lines: list[str] = []
    current: str | None = None
    for unit in chosen:
        if unit.quantity != current:
            if current is not None:
                lines.append("")
            lines.append(unit.quantity)
            current = unit.quantity
        lines.append(f"  {unit.symbol:<{width}}  {unit.name}")
    return "\n".join(lines) + "\n"


def render_units_json(catalog: tuple[Unit, ...] | list[Unit]) -> str:
    """Serialize a unit catalog."""
    payload = [
        {"name": unit.name, "quantity": unit.quantity, "symbol": unit.symbol}
        for unit in catalog
    ]
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def _precision_arg(text: str) -> int:
    if not re.fullmatch(r"\d+", text):
        raise argparse.ArgumentTypeError("precision must be a non-negative integer")
    value = int(text)
    if value > _MAX_PRECISION:
        raise argparse.ArgumentTypeError(f"precision must be at most {_MAX_PRECISION}")
    return value


def _sig_arg(text: str) -> int:
    if not re.fullmatch(r"[1-9]\d*", text):
        raise argparse.ArgumentTypeError("sig must be a positive integer")
    value = int(text)
    if value > _MAX_SIG:
        raise argparse.ArgumentTypeError(f"sig must be at most {_MAX_SIG}")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="units.py",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=_EPILOG,
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--precision",
        type=_precision_arg,
        help=f"round to this many decimal places (at most {_MAX_PRECISION})",
    )
    parser.add_argument(
        "--sig",
        type=_sig_arg,
        help=f"round to this many significant digits (default {_DEFAULT_SIG}, at most {_MAX_SIG})",
    )
    parser.add_argument(
        "--format",
        choices=("text", "json"),
        help="output format: text or json (default: text)",
    )
    parser.add_argument("--json", action="store_true", help="write JSON; same as --format json")
    parser.add_argument(
        "--delta",
        action="store_true",
        help="convert a temperature interval instead of a temperature point",
    )
    parser.add_argument(
        "--list",
        nargs="?",
        const="",
        default=None,
        metavar="QUANTITY",
        dest="list_units",
        help=(
            "same as the list command; QUANTITY is length, mass, temperature, "
            "time, speed, volume, area, data, energy, pressure, power, force, "
            "frequency, angle, torque, density, luminance, illuminance, flux, "
            "flow, viscosity, kinematic, conductivity, or resistivity"
        ),
    )
    parser.add_argument(
        "terms",
        nargs="*",
        metavar="VALUE FROM TO",
        help="VALUE FROM TO, or: list [QUANTITY]",
    )
    return parser


def _parse_terms(terms: list[str]) -> tuple[str, str, str]:
    if len(terms) == 4 and terms[2].lower() == "to":
        return terms[0], terms[1], terms[3]
    if len(terms) == 3:
        return terms[0], terms[1], terms[2]
    raise UnitError("expected VALUE FROM TO")


def _split_list_command(terms: list[str]) -> tuple[bool, str]:
    """Return whether terms are the list command, and its optional quantity.

    The quantity is empty when the command lists every unit. A false result
    means the words are a conversion, not a command.
    """
    if not terms or terms[0].lower() != "list":
        return False, ""
    if len(terms) > 2:
        raise UnitError("list takes at most one quantity")
    if len(terms) == 2:
        return True, terms[1]
    return True, ""


def _prepare_argv(argv: list[str]) -> list[str]:
    """Keep a negative number such as -40 from being parsed as a flag."""
    prepared: list[str] = []
    expect_value = False
    for token in argv:
        if not expect_value and _NEGATIVE_NUMBER_RE.fullmatch(token):
            prepared.append(_SHIELD + token)
        else:
            prepared.append(token)
        if expect_value:
            expect_value = False
        elif token in _OPTIONS_WITH_VALUE and "=" not in token:
            expect_value = True
    return prepared


def _unshield(token: str) -> str:
    if token.startswith(_SHIELD) and _NEGATIVE_NUMBER_RE.fullmatch(token[len(_SHIELD) :]):
        return token[len(_SHIELD) :]
    return token


def _output_format(args: argparse.Namespace) -> str:
    if args.json and args.format not in (None, "json"):
        raise UnitError(f"--json conflicts with --format {args.format}")
    if args.json or args.format == "json":
        return "json"
    return "text"


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    if argv is None:
        argv = sys.argv[1:]
    args = parser.parse_args(_prepare_argv(list(argv)))
    try:
        output = _output_format(args)
        terms = [_unshield(term) for term in args.terms]
        list_command, command_quantity = _split_list_command(terms)
        if args.list_units is not None and list_command:
            raise UnitError("list was given twice")
        if list_command or args.list_units is not None:
            if not list_command and terms:
                raise UnitError("--list does not take a conversion")
            if args.delta:
                target = "list" if list_command else "--list"
                raise UnitError(f"--delta does not apply to {target}")
            if args.precision is not None or args.sig is not None:
                target = "list" if list_command else "--list"
                raise UnitError(f"{target} does not take rounding options")
            selected = list_units(command_quantity if list_command else args.list_units)
            text = render_units_json(selected) if output == "json" else render_units(selected)
            sys.stdout.write(text)
            return 0
        value, from_unit, to_unit = _parse_terms(terms)
        result = convert(
            value,
            from_unit,
            to_unit,
            precision=args.precision,
            sig=args.sig,
            delta=args.delta,
        )
        if output == "json":
            sys.stdout.write(render_json(result))
        else:
            sys.stdout.write(result.value + "\n")
    except UnitError as exc:
        print(f"{parser.prog}: error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
