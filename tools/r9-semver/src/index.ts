export { parse, format, valid, type SemVer } from "./version.ts";
export { compare, eq, neq, gt, gte, lt, lte, type VersionInput } from "./compare.ts";
export { bump, type Release } from "./bump.ts";
export { covers, intersectRanges, satisfies, versionDrift, type Drift } from "./range.ts";
export { suggestRange, type SuggestReason, type Suggestion } from "./suggest.ts";
export { explainDependency, type Explanation } from "./why.ts";
export { pinRanges, type Pin } from "./pin.ts";
export { findLicenses, isDenied, type LicenseStatus, type LicenseUse } from "./licenses.ts";
