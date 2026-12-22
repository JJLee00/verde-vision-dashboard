// Browsers report trackpad pixels, wheel lines or whole pages. Bound one
// event so accelerated mouse wheels cannot skip across the entire design.
export function wheelZoom(event: Pick<WheelEvent, "deltaMode" | "deltaY">, rate = 0.0015) {
  const { deltaMode, deltaY } = event;
  const pixels = deltaMode === 1 ? deltaY * 32 : deltaMode === 2 ? Math.sign(deltaY) * 100 : deltaY;
  return Math.max(-0.18, Math.min(0.18, pixels * rate));
}
