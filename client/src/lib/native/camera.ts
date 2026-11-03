/**
 * Bridge to the native KinoraCamera plugin (ios/App/App/KinoraCameraPlugin.swift).
 *
 * The native side runs an AVCaptureSession, shows the live preview behind a
 * transparent web view, captures Apple ProRAW / Bayer RAW / HEIF, and develops
 * RAW with Core Image's RAW filter with Apple's tone curve, sharpening and local
 * tone mapping switched off: untouched scene light, one stop darker so
 * highlights keep their headroom (the Lab restores it via sourceGain).
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

export type Lens = "wide" | "ultraWide" | "tele";
export type CaptureFormat = "proraw" | "bayer" | "heif";

export interface CameraCapabilities {
  lenses: Lens[];
  front: boolean;
  proRaw: boolean;
  bayerRaw: boolean;
  heif: boolean;
  iso: { min: number; max: number };
  shutter: { min: number; max: number }; // seconds
  exposureBias: { min: number; max: number };
  manualFocus: boolean;
  /**
   * What the live feed (and video) carries: Apple Log on iPhones that record it
   * (iPhone 15 Pro and later), otherwise Rec.709 video. Older app builds omit it.
   */
  liveInputSpace?: "apple-log" | "rec709";
  /** Whether this build can record video with the look baked in. */
  video?: boolean;
}

export interface CaptureResult {
  /** Developed, scene-linear photo (sRGB-encoded PNG) for the Lab. */
  developedPath: string;
  /** The untouched original: .dng for RAW, .heic otherwise. */
  originalPath: string;
  format: CaptureFormat;
  width: number;
  height: number;
  /** Exposure gain the Lab should restore (2 = one stop of headroom kept). */
  gain: number;
  raw: boolean;
  /** True when a graded copy (through the still cube) was also saved to Photos. */
  gradedSaved?: boolean;
}

export interface ManualControls {
  iso?: number;
  shutter?: number;          // seconds
  exposureBias?: number;     // EV
  autoExposure?: boolean;
  focus?: number;            // lens position 0 (near) .. 1 (far)
  autoFocus?: boolean;
  whiteBalanceLock?: boolean;
}

export interface ControlState {
  iso: number; shutter: number; exposureBias: number; focus: number; whiteBalanceLocked: boolean;
}

/** A colour cube for Core Image: RGBA float32 (red fastest), base64. */
export interface CubeData { size: number; data: string }

export interface RecordingResult {
  /** The graded movie in Documents/Kinora (also saved to Photos). */
  path: string;
  duration: number;
  width: number;
  height: number;
}

interface KinoraCameraPlugin {
  start(o: { lens?: Lens; position?: "back" | "front"; appleLog?: boolean }): Promise<CameraCapabilities>;
  stop(): Promise<void>;
  /** Live look: camera codes (in `inputSpace`) to sRGB display codes. */
  setLiveLut(o: CubeData & { inputSpace: "apple-log" | "rec709" }): Promise<void>;
  /** Cubes for the graded still saved with RAW and HEIF shots (developed sRGB in, sRGB out). */
  setStillLut(o: CubeData & { kind: "raw" | "heif" }): Promise<void>;
  /** Off = "See it after": the viewfinder shows the plain feed. */
  setLiveLookEnabled(o: { enabled: boolean }): Promise<void>;
  capture(o: { format: CaptureFormat; saveGraded?: boolean }): Promise<CaptureResult>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<RecordingResult>;
  setControls(o: ManualControls): Promise<ControlState>;
  saveToPhotos(o: { data: string; fileName: string }): Promise<void>;
}

export const KinoraCamera = registerPlugin<KinoraCameraPlugin>("KinoraCamera");

/** True inside the iPhone app, where the native RAW camera replaces the browser camera. */
export const isNativeCamera = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("KinoraCamera");

/** Read a file the native side wrote, as a Blob. */
export async function readNativeFile(path: string): Promise<Blob> {
  const res = await fetch(Capacitor.convertFileSrc(path));
  if (!res.ok) throw new Error("The photo couldn't be read from the camera.");
  return res.blob();
}

/** Save an exported photo or video to the Photos app. */
export async function saveToPhotos(blob: Blob, fileName: string) {
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  await KinoraCamera.saveToPhotos({ data, fileName });
}
