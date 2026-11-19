const { currentMonitor, getCurrentWindow } = window.__TAURI__.window;
const { PhysicalPosition } = window.__TAURI__.dpi;

const petWindow = getCurrentWindow();
const pet = document.querySelector("#pet");
pet.src = "./assets/idle/0001.png";

const petStates = Object.freeze({
  IDLE: "idle",
  GRABBED: "grabbed",
  FALLING: "falling",
});

const transitions = {
  [petStates.IDLE]: {
    grab: petStates.GRABBED,
    startFalling: petStates.FALLING,
  },
  [petStates.GRABBED]: {
    release: petStates.FALLING,
    startFalling: petStates.FALLING,
    forceIdle: petStates.IDLE,
  },
  [petStates.FALLING]: {
    grab: petStates.GRABBED,
    land: petStates.IDLE,
    fallFailed: petStates.IDLE,
    forceIdle: petStates.IDLE,
  },
};

const frames = [
  "./assets/idle/0001.png",
  "./assets/idle/0006.png",
  "./assets/idle/0012.png",
  "./assets/idle/0018.png",
];

let frameIndex = 0;
let ticksOnFrame = 0;
const ticksPerFrame = 6;
let petState = petStates.IDLE;
document.body.dataset.petState = petState;

function sendPetEvent(event) {
  const stateTransitions = transitions[petState];
  if (!Object.prototype.hasOwnProperty.call(stateTransitions, event)) {
    console.warn(`Ignored pet event "${event}" while in "${petState}" state.`);
    return false;
  }

  const previousState = petState;
  petState = stateTransitions[event];
  document.body.dataset.petState = petState;
  console.info(`Pet state: ${previousState} -> ${petState}`);

  if (petState === petStates.IDLE) {
    frameIndex = 0;
    ticksOnFrame = 0;
    pet.src = frames[frameIndex];
  }

  return true;
}

setInterval(() => {
  if (petState !== petStates.IDLE) return;

  ticksOnFrame += 1;
  if (ticksOnFrame < ticksPerFrame) return;

  ticksOnFrame = 0;
  frameIndex = (frameIndex + 1) % frames.length;
  pet.src = frames[frameIndex];
}, 3000 / 60);

var grabbedPointerId = null;
var grabScaleFactor = 1;
var grabOffset = null;
var latestPointerPosition = null;
var interpolatedPosition = null;
var grabAnimationFrame = null;

function stopGrabLoop() {
  if (grabAnimationFrame !== null) {
    cancelAnimationFrame(grabAnimationFrame);
    grabAnimationFrame = null;
  }
}

function resumeFallingAfterGrab() {
  if (petState === petStates.GRABBED && sendPetEvent("release")) {
    void fallToTaskbar();
  }
}

async function followPointer() {
  grabAnimationFrame = null;
  if (
    petState !== petStates.GRABBED ||
    !latestPointerPosition ||
    !grabOffset ||
    !interpolatedPosition
  ) {
    return;
  }

  const targetX = latestPointerPosition.x * grabScaleFactor - grabOffset.x;
  const targetY = latestPointerPosition.y * grabScaleFactor - grabOffset.y;
  const easing = 0.22;
  const nextX = Math.round(interpolatedPosition.x + (targetX - interpolatedPosition.x) * easing);
  const nextY = Math.round(interpolatedPosition.y + (targetY - interpolatedPosition.y) * easing);

  if (nextX !== interpolatedPosition.x || nextY !== interpolatedPosition.y) {
    interpolatedPosition = { x: nextX, y: nextY };
    try {
      await petWindow.setPosition(new PhysicalPosition(nextX, nextY));
    } catch (error) {
      showError("Could not move the grabbed pet window", error);
      if (petState === petStates.GRABBED) {
        grabbedPointerId = null;
        resumeFallingAfterGrab();
      }
      return;
    }
  }

  if (petState === petStates.GRABBED) {
    grabAnimationFrame = requestAnimationFrame(() => {
      void followPointer();
    });
  }
}

async function startGrab(event) {
  if (!sendPetEvent("grab")) return;

  grabbedPointerId = event.pointerId;
  latestPointerPosition = { x: event.screenX, y: event.screenY };

  try {
    document.body.setPointerCapture(event.pointerId);
    const [position, scaleFactor] = await Promise.all([
      petWindow.outerPosition(),
      petWindow.scaleFactor(),
    ]);

    if (petState !== petStates.GRABBED || grabbedPointerId !== event.pointerId) return;

    grabScaleFactor = scaleFactor;
    grabOffset = {
      x: event.screenX * scaleFactor - position.x,
      y: event.screenY * scaleFactor - position.y,
    };
    interpolatedPosition = { x: position.x, y: position.y };
    grabAnimationFrame = requestAnimationFrame(() => {
      void followPointer();
    });
  } catch (error) {
    showError("Could not start grabbing the pet window", error);
    grabbedPointerId = null;
    resumeFallingAfterGrab();
  }
}

document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  void startGrab(event);
});

document.addEventListener("pointermove", (event) => {
  if (event.pointerId !== grabbedPointerId) return;
  latestPointerPosition = { x: event.screenX, y: event.screenY };
});

function releaseGrab(event) {
  if (event.pointerId !== grabbedPointerId) return;
  grabbedPointerId = null;
  stopGrabLoop();
  resumeFallingAfterGrab();
}

document.addEventListener("pointerup", releaseGrab);
document.addEventListener("pointercancel", releaseGrab);

async function fallToTaskbar() {
  try {
    const [monitor, position, size] = await Promise.all([
      currentMonitor(),
      petWindow.outerPosition(),
      petWindow.outerSize(),
    ]);
    if (!monitor) throw new Error("The pet window is not on a monitor.");

    const workAreaBottom = monitor.workArea.position.y + monitor.workArea.size.height;
    const targetY = Math.max(monitor.workArea.position.y, workAreaBottom - size.height);
    let y = position.y;
    let velocity = 0;
    let previousTime = performance.now();
    const gravity = 2200;

    const fallFrame = async (time) => {
      if (petState !== petStates.FALLING) return;

      const deltaSeconds = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      velocity += gravity * deltaSeconds;
      y = Math.min(y + velocity * deltaSeconds, targetY);

      try {
        await petWindow.setPosition(new PhysicalPosition(position.x, Math.round(y)));
      } catch (error) {
        showError("Could not move the pet while falling", error);
        if (petState === petStates.FALLING) sendPetEvent("fallFailed");
        return;
      }

      if (petState !== petStates.FALLING) return;
      if (y >= targetY) {
        sendPetEvent("land");
        return;
      }

      requestAnimationFrame((nextTime) => {
        void fallFrame(nextTime);
      });
    };

    requestAnimationFrame((time) => {
      void fallFrame(time);
    });
  } catch (error) {
    showError("Could not start pet gravity", error);
    if (petState === petStates.FALLING) sendPetEvent("fallFailed");
  }
}

window.addEventListener("keydown", (event) => {
  if (
    event.key.toLowerCase() !== "r" ||
    event.repeat ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey
  ) {
    return;
  }

  if (petState === petStates.IDLE) return;
  event.preventDefault();
  grabbedPointerId = null;
  stopGrabLoop();
  sendPetEvent("forceIdle");
});

function showError(message, error) {
  console.error(message, error);
}

sendPetEvent("startFalling");
void fallToTaskbar();