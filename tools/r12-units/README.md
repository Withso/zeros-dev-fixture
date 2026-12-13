# units

Convert length, mass, temperature, time, speed, volume, area, data, energy, pressure, power, force, frequency, angle, torque, density, luminance, illuminance, flux, flow, viscosity, kinematic, conductivity, and resistivity.
Python 3.10 or newer is required, and the tool uses only the standard library.

From the repository root:

```sh
python3 -m unittest discover -s tools/r12-units/tests -v
python3 tools/r12-units/units.py 1 km m
python3 tools/r12-units/units.py 98.6 F C
python3 tools/r12-units/units.py --delta 1 C F
python3 tools/r12-units/units.py 60 mph km/h
python3 tools/r12-units/units.py 1 gal L
python3 tools/r12-units/units.py 1 ha m2
python3 tools/r12-units/units.py 1 MiB MB
python3 tools/r12-units/units.py 1 kWh MJ
python3 tools/r12-units/units.py 1 atm bar
python3 tools/r12-units/units.py 1 hp W
python3 tools/r12-units/units.py 1 kgf N
python3 tools/r12-units/units.py 60 rpm Hz
python3 tools/r12-units/units.py 180 deg rad
python3 tools/r12-units/units.py 1 lbf·ft N·m
python3 tools/r12-units/units.py 1 g/cm3 kg/m3
python3 tools/r12-units/units.py 1 sb cd/m2
python3 tools/r12-units/units.py 1 fc lx
python3 tools/r12-units/units.py 1 mscp lm
python3 tools/r12-units/units.py 1 gpm L/min
python3 tools/r12-units/units.py 1 cP Pa·s
python3 tools/r12-units/units.py 1 cSt mm2/s
python3 tools/r12-units/units.py 1 W/cmK W/mK
python3 tools/r12-units/units.py 1 mK/W cmK/W
```

A value and two unit names are enough. `to` is optional, so `3 ft to yd` and
`3 ft yd` are the same conversion. Names are case-insensitive. `--version`
prints `units.py` and the version.

## Examples

One kilometre in metres:

```text
1000
```

Body temperature, 98.6 F, in celsius:

```text
37
```

One hundred fahrenheit, rounded to two decimal places:

```sh
python3 tools/r12-units/units.py --precision 2 100 F C
```

```text
37.78
```

One pound in kilograms:

```sh
python3 tools/r12-units/units.py --json 1 lb kg
```

```json
{
  "delta": false,
  "from": "lb",
  "input": "1",
  "quantity": "mass",
  "to": "kg",
  "value": "0.45359237"
}
```

`input` and `value` are decimal strings, so trailing zeros from `--precision`
stay exact. JSON booleans record whether the conversion was a temperature interval.

## Options

```text
units.py [options] VALUE FROM TO
units.py [options] VALUE FROM to TO
units.py [options] list [QUANTITY]
```

| Option | Meaning |
| --- | --- |
| `--precision N` | Exactly N digits after the decimal point, N from 0 to 100. |
| `--sig N` | N significant digits, N from 1 to 40. The default is 12. |
| `--format text` or `--format json` | Text is the default. `--json` is `--format json`. |
| `--delta` | Convert a temperature interval instead of a point on the scale. |
| `list [QUANTITY]` | List units and exit. The quantity is `length`, `mass`, `temperature`, `time`, `speed`, `volume`, `area`, `data`, `energy`, `pressure`, `power`, `force`, `frequency`, `angle`, `torque`, `density`, `luminance`, `illuminance`, `flux`, `flow`, `viscosity`, `kinematic`, `conductivity`, or `resistivity`. `--list` is the same command. |
| `--version` | Print `units.py 0.1.0`. |

`--precision` and `--sig` cannot be combined. Options may come before or after
the value. A leading minus belongs to the number: `-40 C F` is minus forty
celsius in fahrenheit.

## Rounding

Arithmetic uses decimal numbers. Ties round away from zero.

With no rounding flag, the result keeps 12 significant digits and drops
trailing zeros after the decimal point: `1 mi km` prints `1.609344`, and
`100 F C` prints `37.7777777778`. `--precision 2` prints `37.78` for that
same conversion and `37.00` for `98.6 F C`. `--precision 0` prints an integer.

## Units

Length is based on the metre. The inch is exactly 0.0254 m, and the foot, yard,
and mile are 12 inches, 3 feet, and 1760 yards. The nautical mile is the
international nautical mile, 1852 m.

| Unit | Symbol | Metres |
| --- | --- | --- |
| nanometre | nm | 0.000000001 |
| micrometre | um | 0.000001 |
| millimetre | mm | 0.001 |
| centimetre | cm | 0.01 |
| metre | m | 1 |
| kilometre | km | 1000 |
| inch | in | 0.0254 |
| foot | ft | 0.3048 |
| yard | yd | 0.9144 |
| mile | mi | 1609.344 |
| nautical mile | nmi | 1852 |

Mass is based on the kilogram. The pound is the international avoirdupois pound,
exactly 0.45359237 kg. The ounce is 1/16 pound and the stone is 14 pounds.
The tonne is the metric tonne, 1000 kg.

| Unit | Symbol | Kilograms |
| --- | --- | --- |
| microgram | ug | 0.000000001 |
| milligram | mg | 0.000001 |
| gram | g | 0.001 |
| kilogram | kg | 1 |
| tonne | t | 1000 |
| ounce | oz | 0.028349523125 |
| pound | lb | 0.45359237 |
| stone | st | 6.35029318 |

Temperature points use the usual offsets. Kelvin is the absolute scale.

| From | To |
| --- | --- |
| C | F = C * 9/5 + 32, K = C + 273.15 |
| F | C = (F - 32) * 5/9, K = C + 273.15 |
| K | C = K - 273.15, F = C * 9/5 + 32 |

`--delta` converts an interval. A change of 1 C is a change of 1 K and a change
of 1.8 F. Zero celsius is 32 fahrenheit as a point, and a change of 0 C is a
change of 0 F.

Time is based on the second. A minute is 60 seconds, an hour is 60 minutes, a
day is 24 hours, and a week is 7 days. Leap seconds are not a separate unit.

| Unit | Symbol | Seconds |
| --- | --- | --- |
| nanosecond | ns | 0.000000001 |
| microsecond | us | 0.000001 |
| millisecond | ms | 0.001 |
| second | s | 1 |
| minute | min | 60 |
| hour | h | 3600 |
| day | d | 86400 |
| week | wk | 604800 |

Speed is based on metres per second. A kilometre per hour is 1000 m / 3600 s,
a mile per hour uses the mile defined above, and a knot is one nautical mile
per hour.

| Unit | Symbol | Metres per second |
| --- | --- | --- |
| metre per second | m/s | 1 |
| centimetre per second | cm/s | 0.01 |
| foot per second | ft/s | 0.3048 |
| kilometre per hour | km/h | 1000/3600 |
| mile per hour | mph | 0.44704 |
| knot | kn | 1852/3600 |

Sixty miles per hour is 96.56064 kilometres per hour:

```sh
python3 tools/r12-units/units.py 60 mph km/h
```

```text
96.56064
```

Volume is based on the cubic metre. A litre is exactly 0.001 m³, so a
millilitre and a cubic centimetre are the same size. The gallon, quart, pint,
cup, and fluid ounce are US liquid measures: a gallon is 231 cubic inches, and
the smaller units divide that gallon by 4, 8, 16, and 128.

| Unit | Symbol | Cubic metres |
| --- | --- | --- |
| cubic metre | m3 | 1 |
| litre | L | 0.001 |
| millilitre | mL | 0.000001 |
| cubic centimetre | cm3 | 0.000001 |
| cubic inch | in3 | 0.000016387064 |
| cubic foot | ft3 | 0.028316846592 |
| US fluid ounce | floz | gallon/128 |
| US cup | cup | gallon/16 |
| US pint | pt | gallon/8 |
| US quart | qt | gallon/4 |
| US gallon | gal | 0.003785411784 |

One US gallon is 3.785411784 litres:

```sh
python3 tools/r12-units/units.py 1 gal L
```

```text
3.785411784
```

Area is based on the square metre. A hectare is 10,000 m². Square inches,
feet, yards, and miles use the lengths above. An acre is the international
acre, 43,560 square feet, which is 640 to the square mile.

| Unit | Symbol | Square metres |
| --- | --- | --- |
| square millimetre | mm2 | 0.000001 |
| square centimetre | cm2 | 0.0001 |
| square metre | m2 | 1 |
| hectare | ha | 10000 |
| square kilometre | km2 | 1000000 |
| square inch | in2 | 0.00064516 |
| square foot | ft2 | 0.09290304 |
| square yard | yd2 | 0.83612736 |
| acre | ac | 4046.8564224 |
| square mile | mi2 | 2589988.110336 |

One hectare is 10,000 square metres:

```sh
python3 tools/r12-units/units.py 1 ha m2
```

```text
10000
```

Data is based on the byte. Decimal prefixes are powers of 1000, and binary
prefixes are powers of 1024. A megabyte is 1,000,000 bytes. A mebibyte is
1,048,576 bytes. Bits are spelled `bit`, `kbit`, `Mbit`, and `Gbit`. Names
ignore case, so `MB` and `mb` are both the megabyte, and a bare `B` is not a
unit.

| Unit | Symbol | Bytes |
| --- | --- | --- |
| bit | bit | 0.125 |
| byte | byte | 1 |
| kilobit | kbit | 125 |
| megabit | Mbit | 125000 |
| gigabit | Gbit | 125000000 |
| kilobyte | kB | 1000 |
| megabyte | MB | 1000000 |
| gigabyte | GB | 1000000000 |
| terabyte | TB | 1000000000000 |
| kibibyte | KiB | 1024 |
| mebibyte | MiB | 1048576 |
| gibibyte | GiB | 1073741824 |
| tebibyte | TiB | 1099511627776 |

One mebibyte is 1.048576 megabytes:

```sh
python3 tools/r12-units/units.py 1 MiB MB
```

```text
1.048576
```

Energy is based on the joule. A thermochemical calorie is exactly 4.184 J, so
a kilocalorie is 4184 J. A watt hour is 3600 J, and a kilowatt hour is 3.6 MJ.
The BTU is the International Table BTU, exactly 1055.05585262 J. Names ignore
case, so `calorie` and `Calorie` are both the 4.184 J calorie. Food calories
are `kcal`.

| Unit | Symbol | Joules |
| --- | --- | --- |
| joule | J | 1 |
| kilojoule | kJ | 1000 |
| megajoule | MJ | 1000000 |
| calorie | cal | 4.184 |
| kilocalorie | kcal | 4184 |
| watt hour | Wh | 3600 |
| kilowatt hour | kWh | 3600000 |
| British thermal unit | BTU | 1055.05585262 |

One kilowatt hour is 3.6 megajoules:

```sh
python3 tools/r12-units/units.py 1 kWh MJ
```

```text
3.6
```

Pressure is based on the pascal. A bar is 100,000 Pa. One standard atmosphere
is exactly 101,325 Pa, which is 760 torr. A torr and a millimetre of mercury
are the same size. An inch of mercury is 25.4 torr. Pounds per square inch
use the pound-force from standard gravity, 9.80665 m/s², divided by one
square inch. Names ignore case, so `MPa` is the megapascal.

| Unit | Symbol | Pascals |
| --- | --- | --- |
| pascal | Pa | 1 |
| hectopascal | hPa | 100 |
| kilopascal | kPa | 1000 |
| megapascal | MPa | 1000000 |
| bar | bar | 100000 |
| millibar | mbar | 100 |
| atmosphere | atm | 101325 |
| torr | torr | 101325/760 |
| inch of mercury | inHg | 25.4 torr |
| pound-force per square inch | psi | 6894.75729317 |

One atmosphere is 1.01325 bar:

```sh
python3 tools/r12-units/units.py 1 atm bar
```

```text
1.01325
```

Power is based on the watt. A kilowatt is 1000 W and a megawatt is 1000 kW.
Mechanical horsepower is 550 ft·lbf/s. Metric horsepower, also written `PS`
or `cv`, is 75 kgf·m/s, which is 735.49875 W. `BTUh` is one International
Table BTU per hour. Names ignore case, so `MW` is the megawatt.

| Unit | Symbol | Watts |
| --- | --- | --- |
| watt | W | 1 |
| kilowatt | kW | 1000 |
| megawatt | MW | 1000000 |
| horsepower | hp | 745.69987158227022 |
| metric horsepower | PS | 735.49875 |
| BTU per hour | BTUh | 1055.05585262/3600 |

One mechanical horsepower is 745.699871582 W when shown to 12 significant digits:

```sh
python3 tools/r12-units/units.py 1 hp W
```

```text
745.699871582
```

Force is based on the newton. A kilogram-force is standard gravity, 9.80665 N,
and a tonne-force is 1000 kilogram-force. A pound-force uses the same
pound and standard gravity as psi. One kip is 1000 pound-force. A dyne is
0.00001 N. The spelling `kN` is a kilonewton. `kn` and `KN` remain the
nautical knot.

| Unit | Symbol | Newtons |
| --- | --- | --- |
| newton | N | 1 |
| kilonewton | kN | 1000 |
| meganewton | MN | 1000000 |
| dyne | dyn | 0.00001 |
| kilogram-force | kgf | 9.80665 |
| tonne-force | tf | 9806.65 |
| pound-force | lbf | 4.4482216152605 |
| ounce-force | ozf | 0.27801385095378125 |
| kip | kip | 4448.2216152605 |

One kilogram-force is 9.80665 N:

```sh
python3 tools/r12-units/units.py 1 kgf N
```

```text
9.80665
```

Frequency is based on the hertz, one cycle per second. Decimal prefixes are
powers of 1000, so a kilohertz is 1000 Hz and a megahertz is 1000 kHz. A
revolution per minute and a beat per minute are each 1/60 Hz. Names ignore
case, so `MHz` and `mhz` are both the megahertz.

| Unit | Symbol | Hertz |
| --- | --- | --- |
| hertz | Hz | 1 |
| kilohertz | kHz | 1000 |
| megahertz | MHz | 1000000 |
| gigahertz | GHz | 1000000000 |
| terahertz | THz | 1000000000000 |
| revolution per second | rps | 1 |
| revolution per minute | rpm | 1/60 |
| beat per minute | bpm | 1/60 |

Sixty revolutions per minute is 1 hertz:

```sh
python3 tools/r12-units/units.py 60 rpm Hz
```

```text
1
```

Angle is based on the radian. Pi is stored to 130 decimal places. A degree is
1/180 of pi radians, an arcminute is 1/60 degree, and an arcsecond is 1/60
arcminute. A gradian is 0.9 degrees, so a right angle is 100 gradians. A turn
is 360 degrees. `′` is an arcminute and `″` is an arcsecond.

| Unit | Symbol | Radians |
| --- | --- | --- |
| radian | rad | 1 |
| degree | deg | pi/180 |
| arcminute | amin | degree/60 |
| arcsecond | asec | degree/3600 |
| gradian | gon | 0.9 degrees |
| turn | turn | 360 degrees |

A half turn is 180 degrees, which prints as pi to 12 significant digits:

```sh
python3 tools/r12-units/units.py 180 deg rad
```

```text
3.14159265359
```

Torque is based on the newton-metre. A kilogram-force metre is standard
gravity, 9.80665 N·m. A pound-force foot is the pound-force times one foot,
and a pound-force inch is that same force times one inch. One newton-metre is
10,000,000 dyne centimetres. The spelling `Nm` is a newton-metre. `nm` and
`NM` remain the nanometre. A hyphen is ignored, so `N-m` is also a
newton-metre, while `n-m` is still a nanometre.

| Unit | Symbol | Newton-metres |
| --- | --- | --- |
| newton-metre | N·m | 1 |
| kilonewton-metre | kN·m | 1000 |
| newton-centimetre | N·cm | 0.01 |
| kilogram-force metre | kgf·m | 9.80665 |
| kilogram-force centimetre | kgf·cm | 0.0980665 |
| pound-force foot | lbf·ft | 1.3558179483314004 |
| pound-force inch | lbf·in | 0.1129848290276167 |
| ounce-force inch | ozf·in | 0.00706155181422604375 |
| dyne centimetre | dyn·cm | 0.0000001 |

One pound-force foot is 1.35581794833 N·m when shown to 12 significant digits:

```sh
python3 tools/r12-units/units.py 1 lbf·ft N·m
```

```text
1.35581794833
```

Density is based on the kilogram per cubic metre. A gram per cubic centimetre,
a gram per millilitre, and a kilogram per litre are the same size, 1000 kg/m³.
A gram per litre is 1 kg/m³. A tonne per cubic metre is 1000 kg/m³. Pounds per
cubic foot, per cubic inch, and per gallon use the pound and the volumes
defined above. Specific gravity uses 1 g/cm³ as its reference, so a specific
gravity of 1 is 1000 kg/m³. `ppg` is pounds per gallon.

| Unit | Symbol | Kilograms per cubic metre |
| --- | --- | --- |
| kilogram per cubic metre | kg/m3 | 1 |
| gram per cubic centimetre | g/cm3 | 1000 |
| gram per millilitre | g/mL | 1000 |
| gram per litre | g/L | 1 |
| kilogram per litre | kg/L | 1000 |
| tonne per cubic metre | t/m3 | 1000 |
| pound per cubic foot | lb/ft3 | pound / cubic foot |
| pound per cubic inch | lb/in3 | pound / cubic inch |
| pound per gallon | lb/gal | pound / US gallon |
| ounce per gallon | oz/gal | ounce / US gallon |
| specific gravity | SG | 1000 |

One gram per cubic centimetre is 1000 kilograms per cubic metre:

```sh
python3 tools/r12-units/units.py 1 g/cm3 kg/m3
```

```text
1000
```

Luminance is based on the candela per square metre. A nit is that same unit.
A candela per square centimetre, also called a stilb, is 10000 cd/m². A
candela per square millimetre is 1000000 cd/m². Candelas per square foot and
per square inch use the areas already defined. A lambert is 1/π candela per
square centimetre, so it is 10000/π cd/m². A millilambert is 1/1000 lambert.
A foot-lambert is 1/π candela per square foot. An apostilb, also called a
blondel, is 1/π cd/m². Pi is the same 130-digit value used for angles.

| Unit | Symbol | Candelas per square metre |
| --- | --- | --- |
| candela per square metre | cd/m2 | 1 |
| candela per square centimetre | cd/cm2 | 10000 |
| candela per square millimetre | cd/mm2 | 1000000 |
| candela per square foot | cd/ft2 | 1 / square foot |
| candela per square inch | cd/in2 | 1 / square inch |
| lambert | lam | 10000/pi |
| millilambert | mlam | 10/pi |
| foot-lambert | fL | 1 / (pi * square foot) |
| apostilb | asb | 1/pi |

One stilb is 10000 candelas per square metre:

```sh
python3 tools/r12-units/units.py 1 sb cd/m2
```

```text
10000
```

Illuminance is based on the lux, one lumen per square metre. A kilolux is
1000 lux and a millilux is 0.001 lux. A phot is one lumen per square
centimetre, 10000 lux. A lumen per square millimetre is 1000000 lux. A
foot-candle is one lumen per square foot, and a lumen per square inch uses
the square inch already defined. Lux and luminance stay separate: one lux is
not one candela per square metre.

| Unit | Symbol | Lux |
| --- | --- | --- |
| lux | lx | 1 |
| kilolux | klx | 1000 |
| millilux | mlx | 0.001 |
| phot | ph | 10000 |
| lumen per square millimetre | lm/mm2 | 1000000 |
| foot-candle | fc | 1 / square foot |
| lumen per square inch | lm/in2 | 1 / square inch |

One foot-candle is 10.7639104167 lux when shown to 12 significant digits:

```sh
python3 tools/r12-units/units.py 1 fc lx
```

```text
10.7639104167
```

Flux is luminous flux, based on the lumen. One lumen is one candela steradian.
A kilolumen is 1000 lm and a millilumen is 0.001 lm. One mean spherical
candlepower is the flux from one candela emitted uniformly over a sphere,
exactly 4π lumens. Pi is the same 130-digit value used for angles. Flux and
illuminance stay separate: a lumen is not a lux.

| Unit | Symbol | Lumens |
| --- | --- | --- |
| lumen | lm | 1 |
| kilolumen | klm | 1000 |
| millilumen | mlm | 0.001 |
| mean spherical candlepower | mscp | 4 pi |

One mean spherical candlepower is 12.5663706144 lumens when shown to 12 significant digits:

```sh
python3 tools/r12-units/units.py 1 mscp lm
```

```text
12.5663706144
```

Flow is volumetric flow, based on the cubic metre per second. A litre per
second is 0.001 m³/s. Litres and millilitres per minute are those volumes per
60 seconds, and cubic metres and litres per hour are per 3600 seconds. A
gallon per minute uses the US liquid gallon. Cubic feet per second and per
minute use the cubic foot already defined. `gpm`, `cfs`, and `cfm` are those
short names. `lpm` is litres per minute.

| Unit | Symbol | Cubic metres per second |
| --- | --- | --- |
| cubic metre per second | m3/s | 1 |
| litre per second | L/s | 0.001 |
| millilitre per second | mL/s | 0.000001 |
| litre per minute | L/min | 0.001/60 |
| millilitre per minute | mL/min | 0.000001/60 |
| cubic metre per hour | m3/h | 1/3600 |
| litre per hour | L/h | 0.001/3600 |
| gallon per minute | gpm | US gallon / 60 |
| cubic foot per second | cfs | cubic foot |
| cubic foot per minute | cfm | cubic foot / 60 |

One US gallon per minute is 3.785411784 litres per minute:

```sh
python3 tools/r12-units/units.py 1 gpm L/min
```

```text
3.785411784
```

Viscosity here is dynamic viscosity, based on the pascal-second. One poise is
0.1 Pa·s. One centipoise and one millipascal-second are the same size, 0.001
Pa·s, which is about the dynamic viscosity of water. A poise is also one dyne
second per square centimetre. A pound-force second per square inch, also
called a reyn, uses the same pound-force and square inch as psi. A
pound-force second per square foot uses the square foot, so one psi·s is 144
of those.

| Unit | Symbol | Pascal-seconds |
| --- | --- | --- |
| pascal-second | Pa·s | 1 |
| millipascal-second | mPa·s | 0.001 |
| poise | P | 0.1 |
| centipoise | cP | 0.001 |
| pound-force second per square inch | psi·s | psi |
| pound-force second per square foot | psf·s | pound-force / square foot |

One centipoise is 0.001 pascal-seconds:

```sh
python3 tools/r12-units/units.py 1 cP Pa·s
```

```text
0.001
```

Kinematic viscosity is based on the square metre per second. A square
centimetre per second is 0.0001 m²/s, and a square millimetre per second is
0.000001 m²/s. One stokes is one square centimetre per second. One centistokes
is one square millimetre per second, so one stokes is 100 centistokes. Square
feet and square inches per second use the areas already defined. The symbol
is `Stk`, not `St`, because `st` and `ST` remain the stone. Kinematic
viscosity and dynamic viscosity stay separate: a centistokes is not a
centipoise.

| Unit | Symbol | Square metres per second |
| --- | --- | --- |
| square metre per second | m2/s | 1 |
| square centimetre per second | cm2/s | 0.0001 |
| square millimetre per second | mm2/s | 0.000001 |
| stokes | Stk | 0.0001 |
| centistokes | cSt | 0.000001 |
| square foot per second | ft2/s | square foot |
| square inch per second | in2/s | square inch |

One centistokes is one square millimetre per second:

```sh
python3 tools/r12-units/units.py 1 cSt mm2/s
```

```text
1
```

Conductivity is thermal conductivity, based on the watt per metre kelvin. A
temperature interval of one degree celsius is one kelvin, so `W/(m·°C)` is the
same size as `W/(m·K)`. One watt per centimetre kelvin is 100 W/(m·K), and one
kilowatt per metre kelvin is 1000. One thermochemical calorie per second per
centimetre per degree celsius is 418.4 W/(m·K). A kilocalorie per hour per
metre uses 4184 J and 3600 s. A BTU per hour per foot per degree fahrenheit
uses the International Table BTU, the foot, and a fahrenheit interval of 5/9
kelvin. Names ignore case, so `kW/mK` is the kilowatt form.

| Unit | Symbol | Watts per metre kelvin |
| --- | --- | --- |
| watt per metre kelvin | W/mK | 1 |
| watt per centimetre kelvin | W/cmK | 100 |
| kilowatt per metre kelvin | kW/mK | 1000 |
| calorie per second centimetre | calcm | 418.4 |
| kilocalorie per hour metre | kcalm | 4184/3600 |
| BTU per hour foot fahrenheit | Btuft | BTU / hour / foot * 9/5 |

One watt per centimetre kelvin is 100 watts per metre kelvin:

```sh
python3 tools/r12-units/units.py 1 W/cmK W/mK
```

```text
100
```

Resistivity is thermal resistivity, based on the metre kelvin per watt. It is
the inverse of thermal conductivity, and the two do not convert into each
other. A temperature interval of one degree celsius is one kelvin, so
`m·°C/W` is the same size as `m·K/W`. One centimetre kelvin per watt is 0.01
m·K/W, and one millimetre kelvin per watt is 0.001. The foot, kilocalorie,
and calorie units are the inverses of the conductivity units `Btuft`, `kcalm`,
and `calcm`.

| Unit | Symbol | Metre kelvins per watt |
| --- | --- | --- |
| metre kelvin per watt | mK/W | 1 |
| centimetre kelvin per watt | cmK/W | 0.01 |
| millimetre kelvin per watt | mmK/W | 0.001 |
| foot hour fahrenheit per BTU | ftBtu | 1 / Btuft |
| metre hour celsius per kilocalorie | mhcal | 3600/4184 |
| centimetre second celsius per calorie | cmcal | 1/418.4 |

One metre kelvin per watt is 100 centimetre kelvins per watt:

```sh
python3 tools/r12-units/units.py 1 mK/W cmK/W
```

```text
100
```

Accepted names include the symbol, the singular and plural, and the other
common spelling: `meter` or `metre`, `feet`, `lbs`, `celsius`, `centigrade`,
`kph`, `knots`, `liter`, `cc`, `hectare`, `acre`, `megabyte`, `joule`,
`pascal`, `watt`, `newton`, `hertz`, `degree`, `newton-metre`, `density`, `nit`, `stilb`, `lambert`, `lux`, `phot`, `lumen`, `gpm`, `cfm`, `poise`, `stokes`, and `metre kelvin per watt`.
Degree marks and micro signs are accepted, including `°C`, `℃`, `°F`, `℉`,
`μm`, `µm`, `μs`, and `µs`. Spaces and hyphens are ignored, so `metric ton`,
`nautical mile`, and `degrees celsius` work. `mcg` is a microgram. `msec`,
`usec`, and `nsec` are the milli-, micro-, and nanosecond.

`units.py list` prints the catalog. `units.py list temperature` prints:

```text
temperature
  C  celsius
  F  fahrenheit
  K  kelvin
```

## Numbers

A number is an optional sign, digits, an optional fraction, and an optional
exponent: `12`, `-40`, `-.5`, `+5`, `1.609344`, `1e3`. `1,000` is not a number.
The exponent must be from -999 through 999, and 0 is allowed.
Pass a decimal string or an integer to the library. Binary floats are rejected
so a value such as one tenth is not changed by binary rounding.

## Output

Text output is the converted number and a newline. JSON is an object with
`quantity`, `from`, `to`, `input`, `value`, and `delta`, indented and followed
by a newline. `--format text` with `--json` is an error. The same unit on both
sides returns the parsed number after the usual rounding.

## Exit status

| Exit status | Meaning |
| --- | --- |
| `0` | The conversion or listing ran. |
| `2` | Invalid arguments, number, unit, or quantity. The message is on stderr and stdout is empty. |

Errors are prefixed with `units.py: error:`.

## Library

`units.convert(value, from_unit, to_unit, precision=None, sig=None, delta=False)`
returns a `Conversion`. `value` is the rounded decimal text and `amount` is that
same number as a `Decimal`. `list_units(quantity=None)` returns the catalog.
`resolve_unit(name)` returns one `Unit`. `render_json`, `render_units`, and
`render_units_json` format those results. `UnitError` is the expected failure.
`main(argv)` returns the exit status.

```python
import sys
sys.path.insert(0, "tools/r12-units")
import units

print(units.convert("1", "mi", "km").value)  # 1.609344
```

A scale unit's `factor / per` is the exact size in metres, kilograms, seconds,
metres per second, cubic metres, square metres, bytes, joules, pascals, watts,
newtons, hertz, radians, newton-metres, kilograms per cubic metre, candelas per square metre, lux, lumens, cubic metres per second, pascal-seconds, square metres per second, watts per metre kelvin, or metre kelvins per watt. `per` is 3600 for units defined per hour and 60 for
revolutions per minute and beats per minute. Every other scale unit uses 1.
Temperature units have no factor.

## Limitations

The converter covers length, mass, temperature, time, speed, volume, area,
data, energy, pressure, power, force, frequency, angle, torque, density, luminance, illuminance, flux, flow, viscosity, kinematic, conductivity, and resistivity. Decimal byte prefixes are powers of 1000, and binary
prefixes are powers of 1024. The ounce and pound are international
avoirdupois mass units. The tonne is 1000 kg. Gallons, quarts, pints, cups,
and fluid ounces are US liquid measures. A calorie is the thermochemical
calorie, and food calories are kilocalories. Temperatures below absolute zero
are converted as numbers on the scale. The default result stops at 12
significant digits; pass `--sig` or `--precision` for another size.
