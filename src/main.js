const { currentMonitor, getCurrentWindow } = window.__TAURI__.window;
const { PhysicalPosition } = window.__TAURI__.dpi;

const petWindow = getCurrentWindow();
const pet = document.querySelector("#pet");
pet.src = "./assets/idle/0001.png";
var isFalling = false;

const frames = [
  "./assets/idle/0001.png",
  "./assets/idle/0006.png",
  "./assets/idle/0012.png",
  "./assets/idle/0018.png",
];

let frameIndex = 0;
let ticksOnFrame = 0;
const ticksPerFrame = 6;

setInterval(() => {
  ticksOnFrame += 1;
  if (ticksOnFrame < ticksPerFrame) return;

  ticksOnFrame = 0;
  frameIndex = (frameIndex + 1) % frames.length;
  pet.src = frames[frameIndex];
}, 3000 / 60);

function showError(message, error) {
  console.error(message, error);
}