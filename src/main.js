import './style.css';
import frontUrl from './assets/stills/front.jpg';
import sideUrl from './assets/stills/side.jpg';
import backUrl from './assets/stills/back.jpg';
import cutawayUrl from './assets/stills/cutaway.jpg';

const byId = (id) => document.getElementById(id);
const canvas = byId('car');

export function liteMode() {
  document.body.className = 'lite';
  byId('lite').hidden = false;
  const poster = byId('poster');
  poster.style.backgroundSize = 'contain';
  poster.style.backgroundRepeat = 'no-repeat';
  poster.style.backgroundImage = `url(${frontUrl})`;
  for (const id of ['performance', 'cutUI', 'zoom']) byId(id).hidden = true;
  const stills = { front: frontUrl, side: sideUrl, back: backUrl, cutaway: cutawayUrl };
  for (const button of document.querySelectorAll('[data-pic]')) {
    button.onclick = () => {
      poster.style.backgroundImage = `url(${stills[button.dataset.pic]})`;
    };
  }
}

const gl = canvas.getContext('webgl2', {
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
});

if (gl) {
  import('./experience.js')
    .then((m) => m.start(canvas, gl, liteMode))
    .catch(() => liteMode());
} else {
  liteMode();
}
