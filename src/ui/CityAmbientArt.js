import frames from '../data/cityRiverFrames.json';

export function cityRiverArt() {
  const { width, height, x, y, frameWidth, frameHeight, columns, rows, frameMs } = frames;
  const atlasWidth = columns * frameWidth;
  const atlasHeight = rows * frameHeight;
  return `
    <svg class="city-flowing-river" viewBox="0 0 1635 962" preserveAspectRatio="xMidYMin slice"
         aria-hidden="true" focusable="false" style="--river-columns:${columns};--river-rows:${rows};
         --river-row-time:${columns * frameMs}ms;--river-cycle:${columns * rows * frameMs}ms;
         --river-travel-x:-${atlasWidth}px;--river-travel-y:-${atlasHeight}px">
      <g transform="scale(${1635 / width} ${962 / height})">
        <svg x="${x}" y="${y}" width="${frameWidth}" height="${frameHeight}" overflow="hidden">
          <g class="city-river-rows"><image class="city-river-columns" href="/background/city-river-frames.webp"
             width="${atlasWidth}" height="${atlasHeight}"/></g>
        </svg>
      </g>
    </svg>`;
}

// Water and light coordinates were sampled on a 660 × 370 study of the painting.
export function cityAmbientArt() {
  const lamps = [[82,158,12],[102,297,8],[333,36,12],[550,76,5],[362,315,9],[604,342,10],[635,219,7]];
  return `
    <defs>
      <radialGradient id="city-lamp-light"><stop stop-color="#fff8ac" stop-opacity=".87"/><stop offset=".38" stop-color="#ffd35c" stop-opacity=".59"/><stop offset="1" stop-color="#ffa82e" stop-opacity="0"/></radialGradient>
    </defs>
    <g class="city-ambient-art" transform="scale(2.477273 2.6)">
      ${lamps.map(([cx,cy,r],i)=>`<circle class="city-window-light" cx="${cx}" cy="${cy}" r="${r}" fill="url(#city-lamp-light)" style="--phase:-${i*1.17}s;--period:${3.8+i*.36}s"/>`).join('')}
    </g>
    <g class="city-owl-head">
      ${[1438,1460].map(x => `<g transform="translate(${x} 60)"><g class="city-owl-eye">
        <ellipse rx="8.2" ry="7.3" fill="#613516"/><ellipse rx="7.4" ry="6.4" fill="#f9dda0"/>
        <g class="city-owl-pupil"><ellipse rx="3.4" ry="5" fill="#9c6025"/>
          <ellipse rx="2.8" ry="4.4" fill="#2d2117"/><circle cx="1" cy="-2" r="1.1" fill="#fff7cf"/>
        </g>
      </g></g>`).join('')}
    </g>`;
}
