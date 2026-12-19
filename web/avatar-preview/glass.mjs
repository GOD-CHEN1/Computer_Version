const stage = document.querySelector("#stage");
const root = document.documentElement;
const backdrop = document.createElement("div");
backdrop.className = "glass-backdrop";
backdrop.setAttribute("aria-hidden", "true");
document.body.prepend(backdrop);
const original = new Image();
original.src = "/assets/scene/listening-room-v1/room.png";
let last;

// Only sample the displayed local scenery asset, never the video or portrait.
function tones(image) {
  const tile = document.createElement("canvas");
  tile.width = 32;
  tile.height = 24;
  const ctx = tile.getContext("2d");
  ctx.drawImage(image, 0, 0, 32, 24);
  const data = ctx.getImageData(0, 0, 32, 24).data;
  const bins = Array(24).fill(0);
  let light = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i+1], b = data[i+2];
    const high = Math.max(r,g,b), low = Math.min(r,g,b);
    const spread = high - low;
    light += (.2126*r + .7152*g + .0722*b);
    if (spread < 7 || high < 18) continue;
    const h = high === r ? (g-b)/spread : high === g ? 2+(b-r)/spread : 4+(r-g)/spread;
    bins[Math.round((h+6)*4)%24] += spread * (1 - Math.abs(high+low-255)/340);
  }
  const peak = bins.indexOf(Math.max(...bins));
  const alt = bins.map((weight,i) => Math.abs(peak-i) < 3 || Math.abs(peak-i)>21 ? 0 : weight);
  const hue = bins[peak] ? peak*15 : 210;
  const secondary = Math.max(...alt) > bins[peak]*.085 ? alt.indexOf(Math.max(...alt))*15 : hue+32;
  return {hue, secondary, dark:light/(32*24) < 85};
}
async function update() {
  const photo = stage.querySelector(".scenery-layer img") || original;
  if (photo === last) return;
  last = photo;
  try {
    await photo.decode();
    if (last !== photo) return;
    const {hue,secondary,dark} = tones(photo);
    root.style.setProperty("--h", hue);
    root.style.setProperty("--h2", secondary);
    root.dataset.glass = dark ? "night" : "light";
    const surface = document.createElement("div");
    surface.className = "glass-wash";
    surface.style.setProperty("--photo", 'url("' + photo.src + '")');
    const outgoing = backdrop.lastElementChild;
    backdrop.append(surface);
    if (outgoing) setTimeout(()=>outgoing.remove(), 900);
  } catch { /* Keep the previous wash if an asset is unavailable. */ }
}
new MutationObserver(update).observe(stage, {childList:true});
update();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let pending = false;
document.addEventListener("pointermove", e => {
  if (pending || reduced.matches || e.pointerType !== "mouse" ||
      ["off","reduce"].includes(document.body.dataset.motion)) return;
  pending = true;
  requestAnimationFrame(()=>{
    pending = false;
    root.style.setProperty("--glint", (e.clientX / innerWidth * 100).toFixed(1)+"%");
  });
}, {passive:true});
