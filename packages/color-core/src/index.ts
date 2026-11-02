/**
 * color-core public API — the ONLY import surface.
 * Everything here is pure and dependency-free.
 */

export { COLOR_SCIENCE_VERSION } from "./version.ts";

export {
  clamp, clamp01, lerp, mat3Apply, mat3Mul, mat3Invert, mat3Diag, mulberry32,
  type Vec3, type Mat3,
} from "./math.ts";

export {
  srgbToLinear, linearToSrgb, gammaToLinear, linearToGamma,
  linearToACEScct, acescctToLinear,
} from "./transfer.ts";

export {
  PRIMARIES, D65, SPACES, transform, rgbToXyzMatrix, xyzToRgbMatrix,
  adaptationMatrix, rgbToLab, labToRgb, labToRgbUnclamped, labToLch, lchToLab,
  type SpaceId, type Primaries, type Chromaticity, type Lab, type LCh,
} from "./spaces.ts";

export { deltaE2000, deltaE76 } from "./ciede2000.ts";

export {
  sampleLut, applyLut, applyLutBuffer, makeLut, lutIndex, isInGamut, gamutMap,
  type Lut3D, type Interp, type SampleOptions,
} from "./lut.ts";

export { writeCube, readCube, type CubeWriteOptions, type CubeReadResult } from "./cube.ts";

export {
  goldenSet, validateLut, checkBudget, reportToCsv, BUDGETS,
  type DeltaEReport, type Budget, type BudgetResult, type WorstCase,
} from "./validate.ts";

export { demoLook, identity, DEFAULT_LOOK, type LookParams } from "./demo-look.ts";
