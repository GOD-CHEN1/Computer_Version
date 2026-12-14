const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const WIDTH = 768;
const HEIGHT = 960;

export function cropBounds(width, height, zoom, dx, dy) {
  const scale = Math.max(WIDTH / width, HEIGHT / height) * zoom;
  const w = width * scale;
  const h = height * scale;
  return { w, h, x: clamp((WIDTH - w) / 2 + dx, WIDTH - w, 0),
    y: clamp((HEIGHT - h) / 2 + dy, HEIGHT - h, 0) };
}

// The editor aligns a short seam with the lips. During playback, displace the
// lower lip along a curved opening, fading to zero displacement at its edges.
export function paintPhoto(c, image, lips, opening) {
  const scale = c.canvas.width * .89 / WIDTH;
  c.save();
  c.translate((c.canvas.width - WIDTH * scale) / 2, (c.canvas.height - HEIGHT * scale) / 2);
  c.scale(scale, scale);
  c.shadowColor = "#352d2638";
  c.shadowBlur = 32;
  c.shadowOffsetY = 15;
  c.drawImage(image, -9, -9, WIDTH + 18, HEIGHT + 18);
  c.shadowColor = "transparent";
  c.globalCompositeOperation = "source-atop";
  c.fillStyle = "#fff9eb";
  c.fillRect(-10, -10, WIDTH + 20, HEIGHT + 20);
  c.globalCompositeOperation = "source-over";
  c.drawImage(image, 0, 0);
  if (lips.enabled && opening > .02) {
    const y = Math.round(HEIGHT * lips.y);
    const radius = Math.round(WIDTH * lips.width / 2);
    animateLips(c, image, WIDTH/2, y, radius, 0, opening);
  }
  c.restore();
}

export function animateLips(c, image, center, mid, radius, arc, opening) {
  const depth = Math.ceil(radius * .82);
  for (let x = -radius; x < radius; x += 2) {
    const gap = Math.round((1 - (x / radius) ** 2) * radius * .29 * opening);
    if (gap < 1) continue;
    const left = center + x;
    const y = Math.round(mid - arc * (x/radius)**2);
    c.fillStyle = "#522d2d";
    c.fillRect(left, y, 2, gap);
    if (gap > 6) {
      c.fillStyle = "#ad6261";
      c.fillRect(left, y + Math.floor(gap * .77), 2, Math.ceil(gap * .23));
    }
    c.drawImage(image, left, y, 2, depth, left, y + gap, 2, depth - gap);
  }
}

export function bindPhotoEditor(trigger, apply) {
  const el = (id) => document.getElementById(id);
  const dialog = el("portrait-dialog");
  const input = el("portrait-input");
  const pick = el("pick-image");
  const confirm = el("apply-photo");
  const error = el("photo-error");
  const area = el("crop-area");
  const canvas = el("photo-crop");
  const c = canvas.getContext("2d");
  const zoom = el("photo-scale");
  const lipY = el("lip-y");
  const lipWidth = el("lip-width");
  const enabled = el("lip-enabled");
  const guide = el("lip-guide");
  let source, drag, controller, version = 0, dx = 0, dy = 0;

  function showError(text = "") {
    error.hidden = !text;
    error.textContent = text;
  }
  function reset() {
    version++;
    controller?.abort();
    controller = drag = undefined;
    source?.close();
    source = undefined;
    input.value = "";
    c.clearRect(0, 0, WIDTH, HEIGHT);
    area.hidden = confirm.disabled = true;
    pick.disabled = area.inert = false;
    pick.textContent = "选择照片";
    confirm.textContent = "生成并使用";
    showError();
  }
  function refresh() {
    if (!source || controller) return;
    const { x, y, w, h } = cropBounds(source.width, source.height, zoom.valueAsNumber / 100, dx, dy);
    dx = x - (WIDTH - w) / 2;
    dy = y - (HEIGHT - h) / 2;
    c.fillStyle = "#e4e9dc";
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.drawImage(source, x, y, w, h);
    guide.style.width = lipWidth.value + "%";
    guide.style.top = lipY.value + "%";
    guide.hidden = !enabled.checked;
    lipY.disabled = lipWidth.disabled = !enabled.checked;
  }

  trigger.addEventListener("click", () => {
    reset();
    dialog.showModal();
    pick.focus();
  });
  el("crop-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", reset);
  window.addEventListener("pagehide", () => { dialog.close(); reset(); });
  pick.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    reset();
    const ticket = version;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      return showError("请选用不超过 8 MB 的 JPG、PNG 或 WebP。");
    }
    pick.disabled = true;
    try {
      const bitmap = await createImageBitmap(file);
      if (ticket !== version) { bitmap.close(); return; }
      if (Math.min(bitmap.width, bitmap.height) < 128 || bitmap.width * bitmap.height > 24e6) {
        bitmap.close();
        return showError("请选用短边至少 128 像素、不超过 2400 万像素的照片。");
      }
      source = bitmap;
      dx = 0;
      dy = Math.max(0, (bitmap.height * WIDTH / bitmap.width - HEIGHT) / 2);
      zoom.value = "100";
      lipY.value = "59";
      lipWidth.value = "18";
      enabled.checked = true;
      pick.textContent = "重新选择照片";
      area.hidden = confirm.disabled = false;
      refresh();
    } catch {
      if (ticket === version) showError("无法打开照片，请换一张重试。");
    } finally {
      if (ticket === version) pick.disabled = false;
    }
  });

  for (const field of [zoom, lipY, lipWidth, enabled]) field.addEventListener("input", refresh);
  canvas.addEventListener("pointerdown", (e) => {
    if (controller) return;
    canvas.setPointerCapture(e.pointerId);
    drag = e;
  });
  canvas.addEventListener("lostpointercapture", () => { drag = null; });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || controller || event.pointerId !== drag.pointerId) return;
    const scale = WIDTH / canvas.getBoundingClientRect().width;
    dx += (event.clientX - drag.clientX) * scale;
    dy += (event.clientY - drag.clientY) * scale;
    drag = event;
    refresh();
  });
  canvas.addEventListener("keydown", (event) => {
    const move = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[event.key];
    if (!move || controller) return;
    event.preventDefault();
    dx += move[0];
    dy += move[1];
    refresh();
  });

  confirm.addEventListener("click", async () => {
    if (!source || controller) return;
    const ticket = version;
    const lips = { enabled: enabled.checked, y: lipY.valueAsNumber / 100, width: lipWidth.valueAsNumber / 100 };
    controller = new AbortController();
    const request = controller;
    const { signal } = request;
    const timeout = setTimeout(() => request.abort(), 12000);
    pick.disabled = confirm.disabled = area.inert = true;
    confirm.textContent = "正在生成…";
    showError();
    try {
      const body = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", .94));
      if (ticket !== version || !dialog.open) return;
      if (!body) throw Error();
      const response = await fetch("/api/avatars/generate", {
        method: "POST", body, signal, cache: "no-store", redirect: "error", mode: "same-origin",
      });
      if (ticket !== version) return;
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        if (ticket === version) showError(result?.error?.message || "生成失败，请刷新页面后重试。");
        return;
      }
      const image = await createImageBitmap(await response.blob());
      if (ticket !== version || !dialog.open) { image.close(); return; }
      apply(image, lips);
      dialog.close();
    } catch {
      if (ticket === version) showError("暂时无法生成，请检查连接后重试。");
    } finally {
      clearTimeout(timeout);
      if (ticket === version) {
        controller = undefined;
        pick.disabled = confirm.disabled = area.inert = false;
        confirm.textContent = "生成并使用";
      }
    }
  });
}
