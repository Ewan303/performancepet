const { currentMonitor, getCurrentWindow } = window.__TAURI__.window;
const { LogicalPosition, PhysicalPosition } = window.__TAURI__.dpi;
const { invoke } = window.__TAURI__.core;

const petWindow = getCurrentWindow();
const pet = document.querySelector("#pet");
const speechNode = document.querySelector("#pet-speech");
const usageNodes = {
  cpu: document.querySelector("#cpu-usage"),
  ram: document.querySelector("#ram-usage"),
  disk: document.querySelector("#disk-usage"),
  network: document.querySelector("#network-usage"),
};

const petStates = Object.freeze({
  IDLE: "idle",
  GRABBED: "grabbed",
  FALLING: "falling",
  WALKING: "walking",
});

const transitions = {
  [petStates.IDLE]: {
    grab: petStates.GRABBED,
    startFalling: petStates.FALLING,
    startWalking: petStates.WALKING,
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
  [petStates.WALKING]: {
    grab: petStates.GRABBED,
    stopWalking: petStates.IDLE,
    forceIdle: petStates.IDLE,
  },
};

const animationByState = {
  [petStates.IDLE]: "idle",
  [petStates.GRABBED]: "grabbed",
  [petStates.FALLING]: "falling",
  [petStates.WALKING]: "walk",
};
const speechByState = {
  [petStates.IDLE]: "KEEPING A W4TCHFUL EY3 OF YOUR SYSTEM!!1! ^ᴗ^",
  [petStates.GRABBED]: "I 4M BEING GRABBED!1!1! o-o",
  [petStates.FALLING]: " °ㅁ°  °ㅁ°  °ㅁ° I AM FALLING,,.",
  [petStates.WALKING]: "TAKING A STROLL 4ROUND YOUR SYST3M!1! ^v^ ^v^",
};
const danceSpeech = "WO0H0O!1! ᕕ( ᐛ )ᕗ ᕕ( ᐛ )ᕗ";
const shrugSpeech = "I DON'T KNOW THAT KEY!1! S0Z!1! 乁(ツ)ㄏ";
const pausedSpeech = "HER3 4RE YOUR STATS!!1 (REPRESS R TO UNFREEZE ME!1! z_z)";
let bubbleScreenCenterX = null;
const frameNumberStep = 3;

function getRandomDialogueColor() {
  const amount = Math.random();
  const red = Math.round(140 + (176 - 140) * amount);
  const green = Math.round(230 + (187 - 230) * amount);
  const blue = Math.round(200 + (205 - 200) * amount);
  return `rgb(${red}, ${green}, ${blue})`;
}

function setDialogue(text) {
  const dialogue = document.createDocumentFragment();
  for (const character of Array.from(text)) {
    if (/\s/u.test(character)) {
      dialogue.appendChild(document.createTextNode(character));
      continue;
    }

    const letter = document.createElement("span");
    letter.textContent = character;
    letter.style.color = getRandomDialogueColor();
    dialogue.appendChild(letter);
  }
  speechNode.replaceChildren(dialogue);
}

function getFramePath(animation, frameNumber) {
  const fileName = String(frameNumber).padStart(4, "0");
  return `./assets/${animation}/${fileName}.png`;
}

function loadFrame(path) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(path);
    image.onerror = () => reject(new Error(`Could not load animation frame: ${path}`));
    image.src = path;
  });
}

async function loadAnimationFrames(animation) {
  const animationFrames = [];

  for (let frameNumber = 0; ; frameNumber += frameNumberStep) {
    const framePath = getFramePath(animation, frameNumber);
    try {
      animationFrames.push(await loadFrame(framePath));
    } catch (error) {
      if (animationFrames.length === 0) throw error;
      break;
    }
  }

  return animationFrames;
}

const loadedAnimations = new Map();
let activeAnimation = animationByState[petStates.IDLE];
let frameIndex = 0;
let ticksOnFrame = 0;
let ticksPerFrame = 6;
let grabTilt = 0;
let frames = [getFramePath(activeAnimation, 0)];
pet.src = frames[0];

function setActiveAnimation(animation) {
  activeAnimation = animation;
  frames = loadedAnimations.get(animation) || [getFramePath(animation, 0)];
  frameIndex = 0;
  ticksOnFrame = 0;
  ticksPerFrame =
    animation === "walk" || animation === "idunno" || animation === "dance" ? 3 : 6;
  pet.src = frames[frameIndex];
}

for (const animation of new Set([...Object.values(animationByState), "dance", "idunno"])) {
  void loadAnimationFrames(animation)
    .then((animationFrames) => {
      loadedAnimations.set(animation, animationFrames);
      if (activeAnimation === animation) setActiveAnimation(animation);
    })
    .catch((error) => {
      showError(`Could not load "${animation}" animation`, error);
    });
}

let petState = petStates.IDLE;
document.body.dataset.petState = petState;
let scheduledWalk = null;
let movementPaused = false;
let dancing = false;
let shrugging = false;
let shrugTimeout = null;
let speechBubbleHidden = false;

function updatePetPresentation() {
  const animation = shrugging
    ? "idunno"
    : dancing
      ? "dance"
      : animationByState[petState];
  const dialogue = shrugging
    ? shrugSpeech
    : dancing
      ? danceSpeech
      : movementPaused && petState === petStates.IDLE
        ? pausedSpeech
        : speechByState[petState];

  setActiveAnimation(animation);
  setDialogue(dialogue);
}

updatePetPresentation();

function clearScheduledWalk() {
  if (scheduledWalk !== null) {
    window.clearTimeout(scheduledWalk);
    scheduledWalk = null;
  }
}

function scheduleRandomWalk() {
  clearScheduledWalk();
  if (movementPaused || dancing || shrugging) return;

  const delay = 3000 + Math.random() * 6000;
  scheduledWalk = window.setTimeout(() => {
    scheduledWalk = null;
    void startRandomWalk();
  }, delay);
}

async function updateBubbleSide() {
  try {
    const [monitor, position, scaleFactor] = await Promise.all([
      currentMonitor(),
      petWindow.outerPosition(),
      petWindow.scaleFactor(),
    ]);
    if (!monitor) throw new Error("The pet window is not on a monitor.");

    const petBounds = pet.getBoundingClientRect();
    const screenCenterX = monitor.position.x + monitor.size.width / 2;
    bubbleScreenCenterX = screenCenterX / scaleFactor;
    const petCenterX = position.x + (petBounds.left + petBounds.width / 2) * scaleFactor;
    const nextSide = petCenterX < screenCenterX ? "right" : "left";
    if (document.body.dataset.bubbleSide === nextSide) return;

    const previousPetCenter = petBounds.left + petBounds.width / 2;
    document.body.dataset.bubbleSide = nextSide;
    const nextPetBounds = pet.getBoundingClientRect();
    const nextPetCenter = nextPetBounds.left + nextPetBounds.width / 2;
    const positionShiftX = Math.round((previousPetCenter - nextPetCenter) * scaleFactor);
    if (positionShiftX !== 0) {
      await petWindow.setPosition(
        new PhysicalPosition(position.x + positionShiftX, position.y),
      );
    }
  } catch (error) {
    showError("Could not position the system speech bubble", error);
  }
}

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

  updatePetPresentation();
  if (petState !== petStates.GRABBED) {
    grabTilt = 0;
    pet.style.setProperty("--pet-tilt", "0deg");
  }

  if (petState === petStates.IDLE) {
    void updateBubbleSide().then(() => {
      if (
        (event === "land" || event === "stopWalking") &&
        !movementPaused &&
        !dancing &&
        !shrugging
      ) {
        scheduleRandomWalk();
      }
    });
  } else {
    clearScheduledWalk();
  }

  return true;
}

setInterval(() => {
  if (frames.length < 2) return;

  ticksOnFrame += 1;
  if (ticksOnFrame < ticksPerFrame) return;

  ticksOnFrame = 0;
  frameIndex = (frameIndex + 1) % frames.length;
  pet.src = frames[frameIndex];
}, 3000 / 60);

var grabbedPointerId = null;
var grabPointerStart = null;
var previousPointerPosition = null;
var grabPointerDelta = null;
var grabMotionX = 0;
var grabMotionY = 0;
var pointerHasMoved = false;
var grabAnchor = null;
var interpolatedPosition = null;
var grabAnimationFrame = null;

function stopGrabLoop() {
  if (grabAnimationFrame !== null) {
    cancelAnimationFrame(grabAnimationFrame);
    grabAnimationFrame = null;
  }
}

function resumeFallingAfterGrab() {
  if (movementPaused) {
    if (petState === petStates.GRABBED) sendPetEvent("forceIdle");
    return;
  }

  if (petState === petStates.GRABBED && sendPetEvent("release")) {
    void fallToTaskbar();
  }
}

async function followPointer() {
  grabAnimationFrame = null;
  if (
    petState !== petStates.GRABBED ||
    !grabPointerStart ||
    !grabPointerDelta ||
    !grabAnchor ||
    !interpolatedPosition
  ) {
    return;
  }

  if (!pointerHasMoved) {
    grabAnimationFrame = requestAnimationFrame(() => {
      void followPointer();
    });
    return;
  }

  const pointerX = grabPointerStart.x + grabPointerDelta.x;
  const nextBubbleSide =
    bubbleScreenCenterX === null || pointerX < bubbleScreenCenterX ? "right" : "left";
  if (document.body.dataset.bubbleSide !== nextBubbleSide) {
    const previousAnchorX = grabAnchor.x;
    document.body.dataset.bubbleSide = nextBubbleSide;
    const petBounds = pet.getBoundingClientRect();
    grabAnchor = {
      x: petBounds.left + petBounds.width / 2,
      y: petBounds.top,
    };
    const positionShiftX = previousAnchorX - grabAnchor.x;
    interpolatedPosition.x += positionShiftX;
    try {
      await petWindow.setPosition(
        new LogicalPosition(interpolatedPosition.x, interpolatedPosition.y),
      );
    } catch (error) {
      showError("Could not reposition the pet speech bubble", error);
      if (petState === petStates.GRABBED) {
        grabbedPointerId = null;
        resumeFallingAfterGrab();
      }
      return;
    }
  }

  const targetX =
    pointerX - grabAnchor.x;
  const targetY = grabPointerStart.y + grabPointerDelta.y - grabAnchor.y;
  const easing = 0.6;
  const nextX = Math.round(interpolatedPosition.x + (targetX - interpolatedPosition.x) * easing);
  const nextY = Math.round(interpolatedPosition.y + (targetY - interpolatedPosition.y) * easing);
  const targetTilt = Math.max(
    -18,
    Math.min(18, -grabMotionX * 2.5 - grabMotionY * 0.8),
  );
  grabMotionX = 0;
  grabMotionY = 0;
  grabTilt += (targetTilt - grabTilt) * 0.45;
  pet.style.setProperty("--pet-tilt", `${grabTilt.toFixed(2)}deg`);

  if (nextX !== interpolatedPosition.x || nextY !== interpolatedPosition.y) {
    interpolatedPosition = { x: nextX, y: nextY };
    try {
      await petWindow.setPosition(new LogicalPosition(nextX, nextY));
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
  if (shrugTimeout !== null) {
    window.clearTimeout(shrugTimeout);
    shrugTimeout = null;
  }
  shrugging = false;
  dancing = false;
  if (!sendPetEvent("grab")) return;

  grabbedPointerId = event.pointerId;
  grabPointerStart = { x: event.screenX, y: event.screenY };
  previousPointerPosition = { ...grabPointerStart };
  grabPointerDelta = { x: 0, y: 0 };
  grabMotionX = 0;
  grabMotionY = 0;
  pointerHasMoved = false;

  try {
    document.body.setPointerCapture(event.pointerId);
    await updateBubbleSide();
    if (petState !== petStates.GRABBED || grabbedPointerId !== event.pointerId) return;

    const petBounds = pet.getBoundingClientRect();
    grabAnchor = {
      x: petBounds.left + petBounds.width / 2,
      y: petBounds.top,
    };
    const grabPosition = new LogicalPosition(
      event.screenX - grabAnchor.x,
      event.screenY - grabAnchor.y,
    );
    await petWindow.setPosition(grabPosition);
    if (petState !== petStates.GRABBED || grabbedPointerId !== event.pointerId) return;

    interpolatedPosition = {
      x: grabPosition.x,
      y: grabPosition.y,
    };
    grabTilt = 0;
    pet.style.setProperty("--pet-tilt", "0deg");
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
  if (!grabPointerDelta) return;
  if (!previousPointerPosition) return;
  const movementX = event.screenX - previousPointerPosition.x;
  const movementY = event.screenY - previousPointerPosition.y;
  previousPointerPosition = { x: event.screenX, y: event.screenY };
  if (movementX === 0 && movementY === 0) return;
  grabPointerDelta.x += movementX;
  grabPointerDelta.y += movementY;
  grabMotionX = movementX;
  grabMotionY = movementY;
  pointerHasMoved = true;
});

function releaseGrab(event) {
  if (event.pointerId !== grabbedPointerId) return;
  grabbedPointerId = null;
  stopGrabLoop();
  resumeFallingAfterGrab();
}

document.addEventListener("pointerup", releaseGrab);
document.addEventListener("pointercancel", releaseGrab);

async function startRandomWalk() {
  if (petState !== petStates.IDLE || movementPaused || dancing || shrugging) return;

  try {
    const [monitor, position, size] = await Promise.all([
      currentMonitor(),
      petWindow.outerPosition(),
      petWindow.outerSize(),
    ]);
    if (!monitor) throw new Error("The pet window is not on a monitor.");
    if (petState !== petStates.IDLE || movementPaused || dancing || shrugging) return;

    const workArea = monitor.workArea;
    const left = workArea.position.x;
    const right = Math.max(left, left + workArea.size.width - size.width);
    if (right === left) {
      scheduleRandomWalk();
      return;
    }

    const targetX = Math.round(left + Math.random() * (right - left));
    const targetY = Math.max(
      workArea.position.y,
      workArea.position.y + workArea.size.height - size.height,
    );
    let x = position.x;
    let previousTime = performance.now();
    const speed = 120;
    document.body.dataset.walkDirection = targetX < position.x ? "left" : "right";
    if (!sendPetEvent("startWalking")) return;

    const walkFrame = async (time) => {
      if (petState !== petStates.WALKING) return;

      const deltaSeconds = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      const distance = targetX - x;
      x += Math.sign(distance) * Math.min(Math.abs(distance), speed * deltaSeconds);

      try {
        await petWindow.setPosition(new PhysicalPosition(Math.round(x), targetY));
      } catch (error) {
        showError("Could not move the pet while walking", error);
        if (petState === petStates.WALKING) sendPetEvent("stopWalking");
        return;
      }

      if (petState !== petStates.WALKING) return;
      if (Math.round(x) === targetX) {
        sendPetEvent("stopWalking");
        return;
      }

      requestAnimationFrame((nextTime) => {
        void walkFrame(nextTime);
      });
    };

    requestAnimationFrame((time) => {
      void walkFrame(time);
    });
  } catch (error) {
    showError("Could not start pet walking", error);
    if (petState === petStates.WALKING) sendPetEvent("stopWalking");
    else if (petState === petStates.IDLE) scheduleRandomWalk();
  }
}

async function fallToTaskbar() {
  if (
    petState !== petStates.FALLING ||
    movementPaused ||
    dancing ||
    shrugging
  ) {
    return;
  }

  try {
    const [monitor, position, size] = await Promise.all([
      currentMonitor(),
      petWindow.outerPosition(),
      petWindow.outerSize(),
    ]);
    if (!monitor) throw new Error("The pet window is not on a monitor.");
    if (
      petState !== petStates.FALLING ||
      movementPaused ||
      dancing ||
      shrugging
    ) {
      return;
    }

    const workAreaBottom = monitor.workArea.position.y + monitor.workArea.size.height;
    const targetY = Math.max(monitor.workArea.position.y, workAreaBottom - size.height);
    let y = position.y;
    let velocity = 0;
    let previousTime = performance.now();
    const gravity = 2200;

    const fallFrame = async (time) => {
      if (
        petState !== petStates.FALLING ||
        movementPaused ||
        dancing ||
        shrugging
      ) {
        return;
      }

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

function resumePetMovement() {
  if (
    movementPaused ||
    dancing ||
    shrugging ||
    petState !== petStates.IDLE
  ) {
    return;
  }

  if (sendPetEvent("startFalling")) void fallToTaskbar();
}

function toggleMovementPause() {
  movementPaused = !movementPaused;
  if (movementPaused) {
    clearScheduledWalk();
    grabbedPointerId = null;
    stopGrabLoop();
    if (petState !== petStates.IDLE) sendPetEvent("forceIdle");
    else updatePetPresentation();
    return;
  }

  updatePetPresentation();
  resumePetMovement();
}

function toggleDance() {
  dancing = !dancing;
  if (dancing) {
    clearScheduledWalk();
    grabbedPointerId = null;
    stopGrabLoop();
    if (petState !== petStates.IDLE) sendPetEvent("forceIdle");
    else updatePetPresentation();
    return;
  }

  updatePetPresentation();
  resumePetMovement();
}

function triggerShrug() {
  if (shrugTimeout !== null) window.clearTimeout(shrugTimeout);
  shrugging = true;
  clearScheduledWalk();
  grabbedPointerId = null;
  stopGrabLoop();
  if (petState !== petStates.IDLE) sendPetEvent("forceIdle");
  else updatePetPresentation();

  const shrugFrames = loadedAnimations.get("idunno");
  const frameCount = shrugFrames ? shrugFrames.length : 14;
  shrugTimeout = window.setTimeout(() => {
    shrugTimeout = null;
    shrugging = false;
    updatePetPresentation();
    resumePetMovement();
  }, frameCount * 3 * (3000 / 60));
}

function toggleSpeechBubble() {
  speechBubbleHidden = !speechBubbleHidden;
  document.body.dataset.bubbleHidden = String(speechBubbleHidden);
}

window.addEventListener("keydown", (event) => {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;

  const key = event.key.toLowerCase();
  if (key === "r") {
    event.preventDefault();
    toggleMovementPause();
    return;
  }
  if (key === "d") {
    event.preventDefault();
    toggleDance();
    return;
  }
  if (key === "h") {
    event.preventDefault();
    toggleSpeechBubble();
    return;
  }
  if (["shift", "control", "alt", "meta", "capslock", "numlock"].includes(key)) return;

  triggerShrug();
});

function showError(message, error) {
  console.error(message, error);
}

async function updateSystemUsage() {
  try {
    const usage = await invoke("get_system_usage");
    usageNodes.cpu.textContent = `${usage.cpuPercent.toFixed(1)}%`;
    usageNodes.ram.textContent = `${usage.ramPercent.toFixed(1)}%`;
    usageNodes.disk.textContent = `${usage.diskPercent.toFixed(1)}%`;
    usageNodes.network.textContent =
      `D ${usage.downloadKbps.toFixed(1)} / U ${usage.uploadKbps.toFixed(1)} KB/s`;
  } catch (error) {
    showError("Could not retrieve system usage", error);
  }

  window.setTimeout(() => {
    void updateSystemUsage();
  }, 1000);
}

async function initializePet() {
  await updateBubbleSide();
  sendPetEvent("startFalling");
  await fallToTaskbar();
}

void updateSystemUsage();
void initializePet();