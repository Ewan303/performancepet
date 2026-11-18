const { currentMonitor, getCurrentWindow } = window.__TAURI__.window;
const { PhysicalPosition } = window.__TAURI__.dpi;

const petWindow = getCurrentWindow();
const pet = document.querySelector("#pet");
var isFalling = false;

function showError(message, error) {
  console.error(message, error);
}