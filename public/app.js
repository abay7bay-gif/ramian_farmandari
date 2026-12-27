const video = document.getElementById("camera");
const canvas = document.getElementById("capture");
const startBtn = document.getElementById("start");
const stopBtn = document.getElementById("stop");
const statusEl = document.getElementById("status");

let stream = null;
let cancelled = false;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));

function setStatus(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function stopCamera() {
  cancelled = true;
  if (stream) {
    stream.getTracks().forEach(track => track.stop());
  }
  stream = null;
  if (video) {
    video.pause();
    video.srcObject = null;
  }
  if (startBtn) {
    startBtn.disabled = false;
    startBtn.classList.remove("is-hidden");
    startBtn.style.display = "";
  }
  if (stopBtn) stopBtn.disabled = true;
}

async function waitForVideoReady() {
  if (!video) throw new Error("المان ویدیو پیدا نشد.");
  if (video.videoWidth && video.videoHeight) return;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("تصویر دوربین آماده نشد.")), 5000);
    const onReady = () => {
      if (video.videoWidth && video.videoHeight) {
        clearTimeout(timer);
        resolve();
      }
    };
    video.addEventListener("loadedmetadata", onReady, { once: true });
    video.addEventListener("canplay", onReady, { once: true });
  });
}

async function takeJpeg({ maxWidth = null, quality = 0.80 } = {}) {
  await waitForVideoReady();
  await nextFrame();

  const srcWidth = video.videoWidth;
  const srcHeight = video.videoHeight;

  let targetWidth = srcWidth;
  let targetHeight = srcHeight;
  if (maxWidth && srcWidth > maxWidth) {
    const ratio = maxWidth / srcWidth;
    targetWidth = Math.round(srcWidth * ratio);
    targetHeight = Math.round(srcHeight * ratio);
  }

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);

  return await new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error("ساخت فایل JPEG ناموفق بود."))),
      "image/jpeg",
      quality
    );
  });
}

async function uploadPhoto(blob, number) {
  const form = new FormData();
  form.append("photo", blob, `selfie-${number}.jpg`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch("/api/upload", {
      method: "POST",
      body: form,
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

if (startBtn) {
  startBtn.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("مرورگر دسترسی به دوربین را پشتیبانی نمی‌کند یا صفحه HTTPS/localhost نیست.");
      return;
    }

    cancelled = false;
    startBtn.disabled = true;
    startBtn.classList.add("is-hidden");
    if (stopBtn) stopBtn.disabled = false;

    try {
      setStatus("در حال درخواست اجازه دوربین…");
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

      video.srcObject = stream;
      await video.play().catch(() => {});
      await waitForVideoReady();
      await nextFrame();

      const uploads = [];

      if (!cancelled) {
        setStatus("در حال ثبت عکس ۱ از ۳…");
        const firstBlob = await takeJpeg({ maxWidth: 1280, quality: 0.65 });
        if (!cancelled) uploads.push(uploadPhoto(firstBlob, 1));
      }

      for (let i = 2; i <= 3; i++) {
        if (cancelled) break;
        setStatus(`در حال ثبت عکس ${i} از ۳…`);
        await wait(150);
        if (cancelled) break;

        const blob = await takeJpeg({ maxWidth: null, quality: 0.80 });
        if (cancelled) break;
        uploads.push(uploadPhoto(blob, i));
      }

      const results = await Promise.allSettled(uploads);
      const failed = results.filter(r => r.status === "rejected").length;

      if (!cancelled) {
        setStatus(
          failed === 0
            ? "فرایند تمام شد؛ ۳ عکس ارسال شد."
            : `ارسال با ${failed} خطا انجام شد.`
        );
      }
    } catch (error) {
      console.error("Camera/Upload error:", error);
      setStatus(error?.message || "خطا در دسترسی به دوربین یا ارسال عکس.");
    } finally {
      stopCamera();
    }
  });
}

if (stopBtn) {
  stopBtn.addEventListener("click", () => {
    stopCamera();
    setStatus("فرایند توسط کاربر متوقف شد.");
  });
}