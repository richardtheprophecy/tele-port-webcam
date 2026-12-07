"use strict";

// Tele-Port: webcam + MediaPipe hand gestures + distinct video effects.
// Video is processed locally in the visitor's browser. VIP is a simulation.
const $ = (id) => document.getElementById(id);
const camera = $("camera");
const canvas = $("filterCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const portal = $("portal");
const statusText = $("status");
const connection = $("connection");
const portalLabel = $("portal-label");
const startButton = $("start");
const manualButton = $("manual");
const resetButton = $("reset");
const reducedMotion = $("reduce-motion");
const ripple = $("portal-ripple");
const particleLayer = $("portal-particles");
const effectButtons = Array.from(document.querySelectorAll(".effect-btn"));

canvas.width = 640;
canvas.height = 480;
const W = canvas.width;
const H = canvas.height;
const EFFECTS = ["normal", "psychedelic", "liquid", "glitch", "dream"];
const NAMES = {
  normal: "Normal", psychedelic: "Psychedelic", liquid: "Liquid Mirror",
  glitch: "Digital Glitch", dream: "Dreamwave"
};
let activeEffect = "normal";
let active = false;
let stream = null;
let hands = null;
let running = false;
let tracking = false;
let trackingBusy = false;
let lastTrack = 0;
let lastDraw = 0;
let particleTimer = null;
let consecutivePalm = 0;
let consecutiveRelease = 0;
let gestureReady = true;
let frameHandle = null;
let trackHandle = null;

const systemReduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const motionReduced = () => reducedMotion.checked || systemReduceMotion.matches;

function setStatus(message) { statusText.textContent = message; }

function setEffect(name, fromGesture = false) {
  if (!EFFECTS.includes(name)) return;
  activeEffect = name;
  effectButtons.forEach((b) => {
    const selected = b.dataset.effect === name;
    b.classList.toggle("selected", selected);
    b.setAttribute("aria-pressed", String(selected));
  });
  portal.dataset.effect = name;
  if (fromGesture) {
    setStatus(`${NAMES[name]} effect! Lower your hand, then raise it to switch again.`);
    burstRipple();
  }
}
function nextEffect() {
  const index = EFFECTS.indexOf(activeEffect);
  setEffect(EFFECTS[(index + 1) % EFFECTS.length], true);
}
effectButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setEffect(button.dataset.effect);
    if (running) setStatus(`${NAMES[activeEffect]} filter selected.`);
  });
});

function burstRipple() {
  if (motionReduced()) return;
  ripple.classList.remove("ripple-animate");
  void ripple.offsetWidth;
  ripple.classList.add("ripple-animate");
}
function spawnParticle() {
  if (motionReduced() || !active) return;
  const p = document.createElement("span");
  p.className = "particle";
  const size = 4 + Math.random() * 8;
  p.style.cssText = `left:${25 + Math.random() * 50}%;top:${35 + Math.random() * 40}%;width:${size}px;height:${size}px`;
  particleLayer.appendChild(p);
  p.addEventListener("animationend", () => p.remove(), { once: true });
  setTimeout(() => p.remove(), 3500);
}
function stopParticles() {
  if (particleTimer !== null) clearInterval(particleTimer);
  particleTimer = null;
  particleLayer.replaceChildren();
}
function updateParticles() {
  stopParticles();
  if (active && !motionReduced()) particleTimer = setInterval(spawnParticle, 200);
}
function activatePortal() {
  if (active) return;
  active = true;
  portal.classList.add("active");
  connection.textContent = "Connected to VIP Stage (Simulation)";
  portalLabel.textContent = "STAGE 2 → VIP";
  resetButton.disabled = false;
  setStatus("Portal activated! Lower your hand, then raise it again to change filters.");
  burstRipple();
  updateParticles();
}
function resetPortal() {
  active = false;
  portal.classList.remove("active");
  connection.textContent = "Portal Standby";
  portalLabel.textContent = "STAGE 2";
  resetButton.disabled = true;
  consecutivePalm = 0;
  consecutiveRelease = 0;
  gestureReady = false; // require an actual release before the next gesture
  setEffect("normal");
  stopParticles();
  ripple.classList.remove("ripple-animate");
  setStatus("Lower your hand, then raise an open palm to activate the portal.");
}
manualButton.addEventListener("click", () => {
  if (!active) activatePortal();
  else nextEffect();
});
resetButton.addEventListener("click", resetPortal);
reducedMotion.addEventListener("change", () => {
  document.body.classList.toggle("reduce-motion", motionReduced());
  updateParticles();
});
if (systemReduceMotion.addEventListener) systemReduceMotion.addEventListener("change", () => {
  document.body.classList.toggle("reduce-motion", motionReduced());
  updateParticles();
});
document.body.classList.toggle("reduce-motion", motionReduced());

// Four fingers extended relative to their knuckles (orientation-independent).
function palmOpen(points) {
  const wrist = points[0];
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return [[8, 6], [12, 10], [16, 14], [20, 18]].filter(([tip, mid]) =>
    distance(points[tip], wrist) > distance(points[mid], wrist) * 1.13
  ).length >= 4;
}
function handleHands(results) {
  const detected = (results.multiHandLandmarks || []).some(palmOpen);
  if (!detected) {
    consecutivePalm = 0;
    consecutiveRelease++;
    if (consecutiveRelease >= 4) gestureReady = true;
    return;
  }
  consecutiveRelease = 0;
  if (!gestureReady) return;
  consecutivePalm++;
  if (consecutivePalm < 5) return;
  consecutivePalm = 0;
  gestureReady = false;
  if (!active) activatePortal();
  else nextEffect();
}

startButton.addEventListener("click", async () => {
  startButton.disabled = true;
  setStatus("Starting camera...");
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access requires HTTPS or localhost.");
    }
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    camera.srcObject = stream;
    await camera.play();
    running = true;
    manualButton.disabled = false;
    manualButton.textContent = "Activate / Next Filter";
    startButton.textContent = "Camera Active";
    if (frameHandle === null) frameHandle = requestAnimationFrame(renderVideo);
    setStatus("Loading hand tracking...");
    if (typeof Hands !== "function") {
      setStatus("Hand tracking couldn't load. Use the manual button or select filters below.");
      return;
    }
    hands = new Hands({ locateFile: (name) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${name}` });
    hands.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.6 });
    hands.onResults(handleHands);
    tracking = true;
    trackHandle = requestAnimationFrame(trackHands);
    setStatus("Raise an open hand toward the camera to activate the portal.");
  } catch (error) {
    console.error("Tele-Port camera:", error);
    setStatus(`Camera unavailable: ${error.message}`);
    startButton.disabled = false;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }
});
async function trackHands(timestamp) {
  if (!tracking || !running) { trackHandle = null; return; }
  trackHandle = requestAnimationFrame(trackHands);
  if (trackingBusy || camera.readyState < 2 || timestamp - lastTrack < 100) return;
  lastTrack = timestamp;
  trackingBusy = true;
  try {
    await hands.send({ image: camera });
  } catch (error) {
    console.error("MediaPipe tracking:", error);
    tracking = false;
    setStatus("Hand tracking stopped. Manual activation and filter buttons still work.");
  } finally {
    trackingBusy = false;
  }
}

// Offscreen source used for stable video cropping + glitch effects.
const source = document.createElement("canvas");
source.width = W;
source.height = H;
const sourceCtx = source.getContext("2d");
function renderVideo(timestamp) {
  if (!running) { frameHandle = null; return; }
  frameHandle = requestAnimationFrame(renderVideo);
  if (timestamp - lastDraw < 33 || camera.readyState < 2) return;
  lastDraw = timestamp;
  const vw = camera.videoWidth, vh = camera.videoHeight;
  if (!vw || !vh) return;
  const scale = Math.max(W / vw, H / vh);
  const sw = W / scale, sh = H / scale;
  const sx = (vw - sw) / 2, sy = (vh - sh) / 2;
  const reduced = motionReduced();
  sourceCtx.clearRect(0, 0, W, H);
  sourceCtx.save();
  sourceCtx.translate(W, 0);
  sourceCtx.scale(-1, 1);
  sourceCtx.drawImage(camera, sx, sy, sw, sh, 0, 0, W, H);
  sourceCtx.restore();

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.clearRect(0, 0, W, H);

  if (activeEffect === "psychedelic") {
    // High contrast base + conspicuous magenta/cyan displaced ghost images.
    ctx.filter = "saturate(250%) contrast(145%) hue-rotate(75deg)";
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.65;
    ctx.filter = "sepia(1) saturate(600%) hue-rotate(275deg)";
    ctx.drawImage(source, reduced ? 5 : 16, 0);
    ctx.globalAlpha = 0.55;
    ctx.filter = "sepia(1) saturate(600%) hue-rotate(145deg)";
    ctx.drawImage(source, reduced ? -5 : -16, 0);
  } else if (activeEffect === "dream") {
    // Dreamy bright soft-focus double exposure, with lavender wash.
    ctx.filter = "brightness(115%) saturate(125%)";
    ctx.drawImage(source, 0, 0);
    ctx.globalAlpha = 0.50;
    ctx.filter = "blur(7px) hue-rotate(65deg) brightness(150%)";
    ctx.drawImage(source, reduced ? 0 : 22, 0);
    ctx.globalAlpha = 0.40;
    ctx.filter = "blur(11px) hue-rotate(300deg) brightness(140%)";
    ctx.drawImage(source, reduced ? 0 : -22, 0);
  } else if (activeEffect === "liquid" && !reduced) {
    for (let y = 0; y < H; y += 4) {
      const band = Math.min(4, H - y);
      const shift = Math.sin(y * 0.035 + timestamp * 0.003) * 35;
      ctx.drawImage(source, 0, y, W, band, shift, y, W, band);
    }
  } else if (activeEffect === "glitch" && !reduced) {
    ctx.filter = "contrast(160%) saturate(190%)";
    ctx.drawImage(source, 0, 0);
    for (let y = 0; y < H; y += 12) {
      if (Math.random() < 0.75) continue;
      const band = Math.min(12, H - y);
      const shift = (Math.random() - 0.5) * 145;
      ctx.drawImage(source, 0, y, W, band, shift, y, W, band);
    }
  } else {
    ctx.drawImage(source, 0, 0);
  }

  // End effects without leaking their transparency/filter settings into later frames.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  if (activeEffect === "dream") {
    const glow = ctx.createRadialGradient(W * .5, H * .4, 8, W * .5, H * .4, W * .72);
    glow.addColorStop(0, "rgba(255,190,240,.08)");
    glow.addColorStop(.6, "rgba(185,110,255,.12)");
    glow.addColorStop(1, "rgba(92,65,215,.36)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }
}
window.addEventListener("pagehide", () => {
  tracking = false; running = false;
  if (frameHandle !== null) cancelAnimationFrame(frameHandle);
  if (trackHandle !== null) cancelAnimationFrame(trackHandle);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stopParticles();
});
