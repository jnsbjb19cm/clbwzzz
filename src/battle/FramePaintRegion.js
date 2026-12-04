// Keep animation geometry in full-frame coordinates. The atlas supplies exact
// nonzero-alpha bounds with a transparent border for bilinear sampling.
export function drawFrameRegion(ctx, sheet, frame, sx, sy, sw, sh, dx, dy, dw, dh, paint) {
  const bounds = frame.paintBounds;
  if (bounds && (frame.paintAt || ctx.globalCompositeOperation === 'source-over')) {
    const x = Math.max(sx, frame.x + bounds[0]);
    const y = Math.max(sy, frame.y + bounds[1]);
    const right = Math.min(sx + sw, frame.x + bounds[2]);
    const bottom = Math.min(sy + sh, frame.y + bounds[3]);
    if (right <= x || bottom <= y) {
      // Some blend modes use transparent source pixels to clear the target.
      if (frame.paintAt && ctx.globalCompositeOperation !== 'source-over') {
        ctx.drawImage(sheet, 0, 0, 1, 1, dx, dy, dw, dh);
      }
      return;
    }
    const scaleX = dw / sw;
    const scaleY = dh / sh;
    dx += (x - sx) * scaleX;
    dy += (y - sy) * scaleY;
    sx = frame.paintAt ? frame.paintAt[0] + (x - frame.x - bounds[0]) : x;
    sy = frame.paintAt ? frame.paintAt[1] + (y - frame.y - bounds[1]) : y;
    sw = right - x;
    sh = bottom - y;
    dw = sw * scaleX;
    dh = sh * scaleY;
  }
  if (paint) paint(ctx, sheet, sx, sy, sw, sh, dx, dy, dw, dh);
  else ctx.drawImage(sheet, sx, sy, sw, sh, dx, dy, dw, dh);
}
