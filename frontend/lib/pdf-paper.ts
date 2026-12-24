/** A4 display sheet, independent of the source file's native media box. */
export function a4PageLayout(page: any, scale: number, rotation: number) {
  const turned = ((rotation % 180) + 180) % 180 !== 0;
  const width = (turned ? 841.88976378 : 595.27559055) * scale;
  const height = (turned ? 595.27559055 : 841.88976378) * scale;
  const native = page.getViewport({ scale: 1, rotation });
  const fit = Math.min(width / native.width, height / native.height);
  const viewport = page.getViewport({ scale: fit, rotation });
  return { width, height, viewport, x: (width - viewport.width) / 2, y: (height - viewport.height) / 2 };
}
