// Measure each original image once; use CSS placement, never resample the artwork.
const boundsCache = new Map();
const pendingImages = new WeakSet();
const readyImages = new Set();
let fitFrame = 0;
function boundsOf(image) {
  if (boundsCache.has(image.src)) return boundsCache.get(image.src);
  const width=image.naturalWidth, height=image.naturalHeight;
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  context.drawImage(image,0,0);
  const pixels=context.getImageData(0,0,width,height).data;
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]>=40){
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const bounds=right>=left?{left,top,right:right+1,bottom:bottom+1,width,height}:null;
  boundsCache.set(image.src,bounds);return bounds;
}

function flushPortraits() {
  fitFrame = 0;
  const measured = [];
  for (const image of readyImages) {
    const pane = image.parentElement;
    if (!image.isConnected || !pane || !image.naturalWidth) continue;
    const height = pane.clientHeight;
    measured.push([image, height ? pane.clientWidth / height : .88]);
  }
  readyImages.clear();
  for (const [image, ratio] of measured) {
    try {
      const bounds = boundsOf(image);
      if (!bounds || ratio <= 0) continue;
      const scale = Math.min(.96 * ratio / (bounds.right - bounds.left), .80 / (bounds.bottom - bounds.top));
      const placement = {
        left: (ratio - (bounds.left + bounds.right) * scale) / (2 * ratio) * 100,
        top: (.84 - bounds.bottom * scale) * 100,
        width: bounds.width * scale / ratio * 100,
        height: bounds.height * scale * 100,
      };
      for (const [key, value] of Object.entries(placement)) {
        image.style.setProperty(`--portrait-${key}`, `${value}%`);
      }
      image.dataset.portraitBounds = JSON.stringify(bounds);
      image.classList.add('fitted-hand-portrait');
    } catch { /* An unreadable image retains its normal CSS placement. */ }
  }
}

export function fitCardPortraits(root, selector) {
  root.querySelectorAll(selector).forEach(image=>{
    const fit = () => {
      readyImages.add(image);
      if (!fitFrame) fitFrame = requestAnimationFrame(flushPortraits);
    };
    if(image.complete)fit();
    else if(!pendingImages.has(image)) {
      pendingImages.add(image);
      image.addEventListener('load',()=>{pendingImages.delete(image);fit();},{once:true});
    }
  });
}

export function fitBattleHandPortraits(hand) {
  fitCardPortraits(hand, 'img.slot-portrait');
}
