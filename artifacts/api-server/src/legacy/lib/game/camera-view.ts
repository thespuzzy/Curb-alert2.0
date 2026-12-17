export type CameraView = "third" | "first";
export const CAMERA_VIEW_STORAGE_KEY = "tweaker_perspective";
/** Legacy overhead preferences are intentionally not supported. */
export function sanitizeCameraView(value: unknown): CameraView {
  return value === "first" ? "first" : "third";
}
