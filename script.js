
/* TELE-PORT INTERACTIVE WEBCAM PROTOTYPE */

// HTML Elements

const camera = document.getElementById("camera");
const portal = document.getElementById("portal");
const statusText = document.getElementById("status");
const connection = document.getElementById("connection");
const portalLabel = document.getElementById("portal-label");

const startButton = document.getElementById("start");
const manualButton = document.getElementById("manual");
const resetButton = document.getElementById("reset");
const reduceMotion = document.getElementById("reduce-motion");

const ripple = document.getElementById("portal-ripple");
const particlesContainer =
  document.getElementById("portal-particles");

const filterCanvas = document.getElementById("filterCanvas");
const ctx = filterCanvas.getContext("2d");

filterCanvas.width = 640;
filterCanvas.height = 480;


// Variables

let hands;
let stream;

let cameraRunning = false;
let portalActive = false;
let processing = false;

let openPalmFrames = 0;
let releaseFrames = 0;
let gestureArmed = true;

let lastTrackingTime = 0;
let lastFilterTime = 0;

let particleInterval = null;
let currentEffect = "normal";

let trackedFrameScheduled = false;
let trackingRunning = false;
let renderFrameScheduled = false;


// Filter Sequence

const effectOrder = [
  "normal",
  "psychedelic",
  "liquid",
  "glitch",
  "dream"
];

const effectNames = {
  normal: "Normal",
  psychedelic: "Psychedelic",
  liquid: "Liquid Mirror",
  glitch: "Digital Glitch",
  dream: "Dreamwave"
};


// FILTER SELECTION

function selectEffect(effect, gesture = false) {
  currentEffect = effect;

  document.querySelectorAll(".effect-btn").forEach(button => {
    const selected = button.dataset.effect === effect;

    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  if (gesture) {
    statusText.textContent =
      `${effectNames[effect]} filter active. ` +
      "Lower your hand, then raise it again to change filters.";

    triggerRipple();
  }
}


// Move to the Next Filter

function nextEffect() {
  const current = effectOrder.indexOf(currentEffect);

  const next =
    effectOrder[(current + 1) % effectOrder.length];

  selectEffect(next, true);
}


// Manual Filter Buttons

document.querySelectorAll(".effect-btn").forEach(button => {
  button.addEventListener("click", () => {
    selectEffect(button.dataset.effect);
  });
});


// REDUCED MOTION

function motionReduced() {
  return reduceMotion.checked ||
    window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
}


// PORTAL RIPPLE

function triggerRipple() {
  if (motionReduced()) return;

  ripple.classList.remove("ripple-animate");

  void ripple.offsetWidth;

  ripple.classList.add("ripple-animate");
}


// PARTICLE EFFECTS

function createParticle() {
  if (motionReduced()) return;

  const particle = document.createElement("div");

  particle.className = "particle";

  const size = 5 + Math.random() * 7;

  particle.style.left =
    `${35 + Math.random() * 30}%`;

  particle.style.top =
    `${45 + Math.random() * 18}%`;

  particle.style.width = `${size}px`;
  particle.style.height = `${size}px`;

  particlesContainer.appendChild(particle);

  setTimeout(() => {
    particle.remove();
  }, 3000);
}


// Stop Particles

function stopParticles() {
  if (particleInterval !== null) {
    clearInterval(particleInterval);
  }

  particleInterval = null;

  particlesContainer.replaceChildren();
}


// ACTIVATE PORTAL

function activatePortal() {
  if (portalActive) return;

  portalActive = true;

  portal.classList.add("active");

  connection.textContent =
    "Connected to VIP Stage (Simulation)";

  portalLabel.textContent = "STAGE 2 → VIP";

  statusText.textContent =
    "Portal activated! Lower your hand, " +
    "then raise it again to switch filters.";

  resetButton.disabled = false;

  triggerRipple();
  stopParticles();

  if (!motionReduced()) {
    particleInterval = setInterval(createParticle, 180);
  }
}


// RESET PORTAL

function resetPortal() {
  portalActive = false;

  openPalmFrames = 0;
  releaseFrames = 0;
  gestureArmed = false;

  selectEffect("normal");

  portal.classList.remove("active");

  connection.textContent = "Portal Standby";
  portalLabel.textContent = "STAGE 2";

  statusText.textContent =
    "Lower your hand, then raise an open palm " +
    "to activate the portal.";

  resetButton.disabled = true;

  stopParticles();

  ripple.classList.remove("ripple-animate");
}


// HAND DETECTION

function isOpenPalm(points) {
  const wrist = points[0];

  const distance = (a, b) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const fingers = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18]
  ];

  return fingers.filter(([tip, joint]) =>
    distance(points[tip], wrist) >
    distance(points[joint], wrist) * 1.12
  ).length >= 4;
}


// HANDLE HAND GESTURES

function onHandResults(results) {
  const palmVisible =
    (results.multiHandLandmarks || []).some(isOpenPalm);

  // No Open Palm Detected
  if (!palmVisible) {
    openPalmFrames = 0;
    releaseFrames++;

    if (releaseFrames >= 4) {
      gestureArmed = true;

      if (!portalActive) {
        statusText.textContent =
          "Raise an open palm to activate the portal.";
      }
    }

    return;
  }

  releaseFrames = 0;

  if (!gestureArmed) return;

  openPalmFrames++;

  // Require several frames to confirm gesture
  if (openPalmFrames < 6) return;

  gestureArmed = false;
  openPalmFrames = 0;

  // First palm activates portal
  if (!portalActive) {
    activatePortal();
  }

  // Later palms change filters
  else {
    nextEffect();
  }
}


// START WEBCAM

startButton.addEventListener("click", async () => {
  startButton.disabled = true;

  statusText.textContent = "Starting camera...";

  try {
    stream =
      await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });

    camera.srcObject = stream;

    await camera.play();

    cameraRunning = true;

    manualButton.disabled = false;

    startButton.textContent = "Camera Active";

    statusText.textContent = "Loading hand tracking...";

    // Start live video filters
    if (!renderFrameScheduled) {
      renderFrameScheduled = true;
      requestAnimationFrame(renderVideoFilter);
    }

    // Check MediaPipe
    if (typeof Hands !== "function") {
      statusText.textContent =
        "Hand tracking unavailable. Use manual activation.";
      return;
    }

    try {
      hands = new Hands({
        locateFile: file =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
      });

      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 0,
        minDetectionConfidence: 0.6,
        minTrackingConfidence: 0.6
      });

      hands.onResults(onHandResults);

      statusText.textContent =
        "Raise an open hand toward your webcam.";

      trackingRunning = true;

      if (!trackedFrameScheduled) {
        trackedFrameScheduled = true;

        requestAnimationFrame(trackHands);
      }

    } catch (error) {
      console.error(
        "MediaPipe initialization failed:",
        error
      );

      statusText.textContent =
        "Hand tracking unavailable. Use manual activation.";
    }

  } catch (error) {
    console.error("Camera error:", error);

    statusText.textContent =
      `Camera error: ${error.message}`;

    startButton.disabled = false;
  }
});


// PROCESS CAMERA FRAMES FOR HAND TRACKING

async function trackHands(timestamp) {
  if (!cameraRunning || !trackingRunning) {
    trackedFrameScheduled = false;
    return;
  }

  requestAnimationFrame(trackHands);

  if (processing || camera.readyState < 2) return;

  // Approximately 10 hand-tracking frames per second
  if (timestamp - lastTrackingTime < 100) return;

  lastTrackingTime = timestamp;
  processing = true;

  try {
    await hands.send({ image: camera });

  } catch (error) {
    console.error("Hand tracking error:", error);

    statusText.textContent =
      "Hand tracking unavailable. Use manual activation.";

    trackingRunning = false;

  } finally {
    processing = false;
  }
}


// BUTTON CONTROLS

manualButton.addEventListener("click", activatePortal);

resetButton.addEventListener("click", resetPortal);


// REDUCED MOTION CONTROL

reduceMotion.addEventListener("change", () => {
  document.body.classList.toggle(
    "reduce-motion",
    reduceMotion.checked
  );

  if (reduceMotion.checked) {
    stopParticles();
  }

  else if (
    portalActive &&
    !motionReduced() &&
    particleInterval === null
  ) {
    particleInterval = setInterval(createParticle, 180);
  }
});


// LIVE VIDEO FILTERS

function renderVideoFilter(timestamp) {
  if (!cameraRunning) {
    renderFrameScheduled = false;
    return;
  }

  requestAnimationFrame(renderVideoFilter);

  // Approximately 30 FPS
  if (
    timestamp - lastFilterTime < 33 ||
    camera.readyState < 2
  ) {
    return;
  }

  lastFilterTime = timestamp;

  const w = filterCanvas.width;
  const h = filterCanvas.height;

  const vw = camera.videoWidth;
  const vh = camera.videoHeight;

  if (!vw || !vh) return;

  // Crop video to fit portal
  const scale = Math.max(w / vw, h / vh);

  const sw = w / scale;
  const sh = h / scale;

  const sx = (vw - sw) / 2;
  const sy = (vh - sh) / 2;

  const reduced = motionReduced();

  ctx.clearRect(0, 0, w, h);

  ctx.save();

  // Mirror the webcam
  ctx.translate(w, 0);
  ctx.scale(-1, 1);

  ctx.filter = "none";


  // PSYCHEDELIC FILTER

  if (currentEffect === "psychedelic") {
    ctx.filter =
      "hue-rotate(145deg) " +
      "saturate(280%) contrast(135%)";
  }


  // DREAMWAVE FILTER

  else if (currentEffect === "dream") {
    ctx.filter =
      "hue-rotate(45deg) " +
      "saturate(140%) brightness(125%) blur(2px)";
  }


  // DIGITAL GLITCH COLOR EFFECT

  else if (currentEffect === "glitch") {
    ctx.filter = "contrast(150%) saturate(180%)";
  }


  // LIQUID MIRROR AND DIGITAL GLITCH DISTORTION

  if (
    (currentEffect === "liquid" ||
     currentEffect === "glitch") &&
    !reduced
  ) {
    const strip =
      currentEffect === "liquid" ? 5 : 12;

    for (let y = 0; y < h; y += strip) {
      const bandHeight = Math.min(strip, h - y);

      const sourceY =
        sy + (y / h) * sh;

      const sourceH =
        (bandHeight / h) * sh;

      let shift;

      if (currentEffect === "liquid") {
        // Wavy liquid distortion
        shift =
          Math.sin(
            y * 0.035 + timestamp * 0.003
          ) * 24;
      }

      else {
        // Random glitch distortion
        shift =
          Math.random() > 0.85
            ? (Math.random() - 0.5) * 100
            : 0;
      }

      ctx.drawImage(
        camera,
        sx,
        sourceY,
        sw,
        sourceH,
        shift,
        y,
        w,
        bandHeight
      );
    }
  }

  // NORMAL / COLOR FILTERED VIDEO

  else {
    ctx.drawImage(
      camera,
      sx,
      sy,
      sw,
      sh,
      0,
      0,
      w,
      h
    );
  }

  ctx.restore();
}


// STOP WEBCAM WHEN LEAVING PAGE

window.addEventListener("pagehide", () => {
  if (stream) {
    stream.getTracks().forEach(track => track.stop());
  }

  stopParticles();
});
