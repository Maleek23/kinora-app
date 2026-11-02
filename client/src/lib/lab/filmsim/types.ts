/**
 * Shapes of the converted datasheet data.
 * Film data and pipeline adapted from spectral_film_lut by Jan Lohse (MIT).
 */

export type DensityMeasure = "status_a" | "status_m" | "apd" | "absolute" | "bw";

/** One film stock as read from its datasheet (spectra on the shared 10 nm grid). */
export interface RawFilm {
  id: string;
  name: string;
  densityMeasure: DensityMeasure;
  stage: string | null;
  filmType: string | null;
  iso: number | null;
  exposureBase: number;
  lad: number[] | null;
  colorMasking: number | null;
  /** Lamp the stock is meant to be viewed/projected under (reversal stocks). */
  projectionKelvin?: number;
  /** log10 spectral sensitivity per layer (R, G, B order; one layer for B&W). */
  logSensitivity: number[][];
  /** Characteristic curves per layer as [log exposure, density] points. */
  curves: [number, number][][];
  /** Normalised dye spectral density per layer, if the datasheet has it. */
  spectralDensity?: number[][];
  dMinSd?: number[];
  dRefSd?: number[];
  dMinEstimated?: boolean;
}

export interface FilmDataFile {
  source: string;
  shared: {
    wavelengths: number[];
    /** Densitometer responses per channel (R, G, B), each normalised to sum 1. */
    statusA: number[][];
    statusM: number[][];
    /** Academy printing density per channel (R, G, B), each normalised to sum 1. */
    apd: number[][];
    /** The APD reference printer lamp. */
    printerLightApd: number[];
  };
  films: Record<string, RawFilm>;
}
