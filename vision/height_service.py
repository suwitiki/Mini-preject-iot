"""วัดความสูงวัตถุจากภาพ LIVE CAMERA โดยใช้ไม้บรรทัดในภาพเป็นตัวเทียบขนาด

ดึงภาพจาก backend/server/camera-service.js (ต้องรันอยู่) จึงไม่แย่งเปิดกล้องซ้ำ
เว็บเรียกผ่าน nginx ที่ /api/vision/ (ดู nginx/default.conf)

  python vision/height_service.py      (หรือดับเบิลคลิก start-height.cmd)

HTTP (port 8091):
  GET  /stream               ภาพสด MJPEG พร้อมเส้นและตัวเลขความสูง
  GET  /status               ค่าตั้ง + ความสูงล่าสุด + ขนาดภาพ
  POST /config               แก้ค่าตั้ง เช่น {"ruler": {"p1": [x, y], "p2": [x, y], "cm": 10}}
  POST /background           เก็บภาพฉากเปล่า (โหมด box)
  POST /calibrate            {"cm": 12.5} = วัตถุที่กล้องเห็นตอนนี้สูงจริงเท่านี้ (ใช้แทน/ร่วมกับไม้บรรทัด)
  POST /capture              วัด + แคปภาพเก็บลง vision/captures/ + บันทึกลง vision/data/heights.csv
  GET  /history?days=7       ประวัติความสูง
  GET  /captures/<วัน>/<ไฟล์>  ภาพที่แคปไว้

Env: CAMERA_URL (http://127.0.0.1:8090/stream), VISION_HOST (0.0.0.0), VISION_PORT (8091)
"""
import csv
import json
import os
import re
import statistics
import sys
import threading
import time
import urllib.request
from collections import deque
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import cv2
import numpy as np

ROOT = Path(__file__).parent
CONFIG_PATH = ROOT / "config.json"
BACKGROUND_PATH = ROOT / "data" / "background.png"
CSV_PATH = ROOT / "data" / "heights.csv"
CAPTURE_DIR = ROOT / "captures"
CSV_FIELDS = ["timestamp", "height_cm", "pixel_height", "cm_per_px", "mode", "source", "image"]

CAMERA_URL = os.environ.get("CAMERA_URL", "http://127.0.0.1:8090/stream")
HOST = os.environ.get("VISION_HOST", "0.0.0.0")
PORT = int(os.environ.get("VISION_PORT", "8091"))
IDLE_SECONDS = 5  # ไม่มีใครใช้ภาพเกินนี้ = เลิกดึงภาพ เพื่อให้ camera-service ปิดกล้อง
SMOOTH_FRAMES = 10  # ค่าบนภาพสด = มัธยฐานของกี่เฟรมล่าสุด
CAPTURE_FRAMES = 15  # ตอนบันทึกใช้มัธยฐานของกี่เฟรม
WARMUP_FRAMES = 25  # กล้องเพิ่งเปิดยังปรับแสงไม่นิ่ง: ไม่ใช้กี่เฟรมแรกตอนถ่ายฉากเปล่า / บันทึก
MAX_OBJECT_RATIO = 0.6  # วัตถุกินพื้นที่เกินสัดส่วนนี้ของกรอบ = ฉากเปลี่ยนทั้งภาพ (แสง / กล้องขยับ) ไม่ใช่วัตถุ

DEFAULT_CONFIG = {
    # จุดสองจุดบนไม้บรรทัด (พิกัดพิกเซลในภาพ) และระยะจริงระหว่างสองจุดนั้น
    "ruler": None,  # {"p1": [x, y], "p2": [x, y], "cm": 10}
    # ค่าจริงที่ผู้ใช้ใส่ตอนกล้องเห็นวัตถุ [{"px": พิกเซล, "cm": ซม.}] — มีแล้วจะใช้แทนไม้บรรทัด
    "samples": [],
    # เส้นฐาน = ผิวโต๊ะ / ผิวดิน ความสูงวัดจากเส้นนี้ขึ้นไป (None = ใช้ขอบล่างของวัตถุ)
    "baseline_y": None,
    # กรอบที่ใช้หาวัตถุ [x, y, w, h] (None = ทั้งภาพ)
    "roi": None,
    # box = เทียบกับภาพฉากเปล่า (สิ่งของ) · plant = หาสีเขียว (ต้นอ่อน)
    "mode": "box",
    "diff_threshold": 30,
    "green": {"h_low": 35, "h_high": 85, "s_min": 60, "v_min": 40},
    # วัตถุชิ้นเล็กกว่าสัดส่วนนี้ของกรอบถือเป็นสัญญาณรบกวน
    "min_area_ratio": 0.002,
    # แคป + บันทึกอัตโนมัติทุกกี่นาที (0 = ปิด)
    "interval_min": 60,
}


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if CONFIG_PATH.exists():
        cfg.update(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
    return cfg


def save_config(cfg):
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")


# ---------- วัดความสูงจากภาพหนึ่งเฟรม ----------

MAX_SAMPLES = 20


def cm_per_px(cfg):
    samples = cfg.get("samples") or []
    if samples:
        # เส้นตรงผ่านจุดกำเนิดที่ใกล้ทุกค่าจริงที่สุด (least squares): ใส่ค่าจริงยิ่งหลายครั้ง สเกลยิ่งนิ่ง
        return sum(s["px"] * s["cm"] for s in samples) / sum(s["px"] ** 2 for s in samples)
    ruler = cfg["ruler"]
    if not ruler:
        return None
    px = float(np.hypot(ruler["p2"][0] - ruler["p1"][0], ruler["p2"][1] - ruler["p1"][1]))
    return ruler["cm"] / px if px >= 5 else None


def scale_error_cm(cfg):
    """Average |calculated - real| over the samples, or None with fewer than 2 samples."""
    samples = cfg.get("samples") or []
    if len(samples) < 2:
        return None
    scale = cm_per_px(cfg)
    return sum(abs(s["px"] * scale - s["cm"]) for s in samples) / len(samples)


def draw_virtual_ruler(view, scale, bottom_y):
    """Vertical ruler at the right edge (labels on its left), 0 cm at bottom_y: tick every 1 cm, label every 5 cm."""
    x = view.shape[1] - 12
    step = 1 if 1 / scale >= 4 else 5  # ขีด 1 ซม. ชิดกันเกินไป = ขีดทุก 5 ซม.
    cv2.line(view, (x, bottom_y), (x, 0), (255, 255, 255), 2)
    cm = 0
    while (y := int(round(bottom_y - cm / scale))) >= 0:
        major = cm % 5 == 0
        cv2.line(view, (x - (14 if major else 7), y), (x, y), (255, 255, 255), 2 if major else 1)
        if major:
            cv2.putText(view, str(cm), (x - 40, y + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 3, cv2.LINE_AA)
            cv2.putText(view, str(cm), (x - 40, y + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
        cm += step


def segment(roi_img, cfg, bg_roi):
    """Binary mask of the object inside the ROI, or None when box mode has no background yet."""
    blur = cv2.GaussianBlur(roi_img, (5, 5), 0)
    if cfg["mode"] == "box":
        if bg_roi is None or bg_roi.shape != blur.shape:
            return None
        diff = cv2.absdiff(blur, bg_roi).max(axis=2)
        # แสงทั้งภาพสว่าง/มืดลงเล็กน้อย: หักส่วนที่ทุกพิกเซลเปลี่ยนเท่ากันออก
        diff = cv2.subtract(diff, int(np.median(diff)))
        mask = np.where(diff > cfg["diff_threshold"], 255, 0).astype(np.uint8)
    else:
        g = cfg["green"]
        hsv = cv2.cvtColor(blur, cv2.COLOR_BGR2HSV)
        mask = cv2.inRange(hsv, (g["h_low"], g["s_min"], g["v_min"]), (g["h_high"], 255, 255))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    return cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)


def roi_rect(cfg, w, h):
    if not cfg["roi"]:
        return 0, 0, w, h
    x, y, rw, rh = cfg["roi"]
    x, y = max(0, min(x, w - 1)), max(0, min(y, h - 1))
    return x, y, max(1, min(rw, w - x)), max(1, min(rh, h - y))


def measure(frame, cfg, background):
    """Measure one frame; px is None when nothing was found.

    message is Thai for the web page, note is the same in English for the video overlay
    (OpenCV's built-in fonts cannot draw Thai)."""
    h, w = frame.shape[:2]
    rx, ry, rw, rh = roi_rect(cfg, w, h)
    bg_roi = None if background is None else background[ry:ry + rh, rx:rx + rw]
    result = {"top": None, "bottom": None, "px": None, "contours": [], "roi": (rx, ry, rw, rh), "message": "", "note": ""}

    mask = segment(frame[ry:ry + rh, rx:rx + rw], cfg, bg_roi)
    if mask is None:
        result.update(message="กด 'ถ่ายฉากเปล่า' ตอนยังไม่วางวัตถุ", note="Capture empty scene first")
        return result
    # ไม่นับส่วนที่อยู่ต่ำกว่าเส้นฐาน (โต๊ะ / กระถาง)
    if cfg["baseline_y"] is not None:
        mask[max(0, cfg["baseline_y"] - ry):, :] = 0
    if cfg["mode"] == "box" and cv2.countNonZero(mask) > MAX_OBJECT_RATIO * rw * rh:
        result.update(message="ภาพเปลี่ยนทั้งกรอบ (แสงหรือกล้องขยับ) — เอาวัตถุออกแล้วถ่ายฉากเปล่าใหม่",
                      note="Scene changed - capture empty scene again")
        return result

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    kept = [c for c in contours if cv2.contourArea(c) >= cfg["min_area_ratio"] * rw * rh]
    if not kept:
        result.update(message="ไม่พบวัตถุ", note="No object found")
        return result

    if cfg["mode"] == "box":
        # สิ่งของ = ชิ้นใหญ่สุดชิ้นเดียว ไม่ให้เงา / ขอบจอ / สายไฟที่ขยับนิดหน่อยดึงยอดขึ้นไป
        # (ต้นอ่อนใบแยกกันเป็นหลายชิ้น จึงรวมทุกชิ้น — ใช้กรอบวัดกันของอื่นแทน)
        kept = [max(kept, key=cv2.contourArea)]
    pts = np.vstack(kept)
    top = int(pts[:, 0, 1].min()) + ry
    bottom = cfg["baseline_y"] if cfg["baseline_y"] is not None else int(pts[:, 0, 1].max()) + ry
    result.update(top=top, bottom=bottom, contours=kept)
    if bottom > top:
        result["px"] = bottom - top
    return result


def annotate(frame, cfg, m, height_cm, note="", px=None):
    view = frame.copy()
    h, w = view.shape[:2]
    rx, ry, rw, rh = m["roi"]
    if cfg["roi"]:
        cv2.rectangle(view, (rx, ry), (rx + rw, ry + rh), (255, 200, 0), 2)
    if m["contours"]:
        cv2.drawContours(view, m["contours"], -1, (0, 255, 0), 2, offset=(rx, ry))
    if cfg["baseline_y"] is not None:
        cv2.line(view, (0, cfg["baseline_y"]), (w, cfg["baseline_y"]), (0, 0, 255), 1)
    if cfg["ruler"]:
        p1, p2 = tuple(cfg["ruler"]["p1"]), tuple(cfg["ruler"]["p2"])
        cv2.line(view, p1, p2, (255, 0, 255), 2)
        for p in (p1, p2):
            cv2.circle(view, p, 5, (255, 0, 255), -1)
    if m["px"]:
        cv2.line(view, (rx, m["top"]), (rx + rw, m["top"]), (0, 200, 255), 2)
        cv2.line(view, (rx, m["bottom"]), (rx + rw, m["bottom"]), (0, 200, 255), 2)

    scale = cm_per_px(cfg)
    if scale:
        bottom = m["bottom"] if m["bottom"] is not None else cfg["baseline_y"]
        draw_virtual_ruler(view, scale, h - 1 if bottom is None else bottom)

    # ตัวเลขใหญ่ข้างยอดวัตถุ: เป็น ซม. เมื่อมีสเกล ยังไม่มีสเกลแสดงเป็นพิกเซลไปก่อน
    if m["px"] and px:
        label = f"{height_cm:.1f} cm" if height_cm is not None else f"{px:.0f} px"
        bx, _, bw, _ = cv2.boundingRect(np.vstack(m["contours"]))
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 1.2, 3)
        lx = bx + rx + bw + 10 if bx + rx + bw + 10 + tw < w - 50 else max(4, bx + rx - tw - 10)
        ly = min(max(m["top"] + th + 6, 75), h - 4)  # ไม่ทับข้อความมุมซ้ายบน (2 บรรทัดแรก)
        cv2.putText(view, label, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 7, cv2.LINE_AA)
        cv2.putText(view, label, (lx, ly), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 255), 3, cv2.LINE_AA)

    if height_cm is not None:
        lines = [(f"Height: {height_cm:.1f} cm", (0, 255, 0))]
    elif px and not scale:
        lines = [(f"Height: {px:.0f} px - enter real height for cm", (0, 200, 255))]
    elif not scale:
        lines = [("Set scale first", (0, 0, 255))]
    else:
        lines = [("Height: --", (200, 200, 200))]
    if note:
        lines.append((note, (255, 255, 255)))
    for i, (text, color) in enumerate(lines):
        y = 32 + i * 30
        cv2.putText(view, text, (12, y), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(view, text, (12, y), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2, cv2.LINE_AA)
    return view


# ---------- ดึงภาพจาก camera-service เฉพาะตอนมีคนต้องการ ----------

class BadRequest(ValueError):
    """Invalid input from the web page (answered with HTTP 400)."""


class Vision:
    def __init__(self):
        self.lock = threading.Condition()
        self.cfg = load_config()
        self.background = self._load_background()
        self.frame = None  # ภาพล่าสุด (BGR)
        self.jpeg = None  # ภาพล่าสุดพร้อมเส้นวัด (JPEG)
        self.frame_id = 0
        self.warm_id = 0  # frame_id ที่ถือว่ากล้องปรับแสงนิ่งแล้ว
        self.last = None  # ผลวัดของเฟรมล่าสุด
        self.recent = deque(maxlen=SMOOTH_FRAMES)  # พิกเซลความสูงของเฟรมล่าสุดๆ
        self.error = ""
        self.wanted_until = 0.0
        self.reader = None
        self.next_capture_at = None
        self.capture_lock = threading.Lock()

    @staticmethod
    def _load_background():
        if not BACKGROUND_PATH.exists():
            return None
        img = cv2.imread(str(BACKGROUND_PATH))
        return None if img is None else cv2.GaussianBlur(img, (5, 5), 0)

    def height_cm(self, px):
        scale = cm_per_px(self.cfg)
        return None if px is None or scale is None else round(px * scale, 2)

    def want(self, seconds=IDLE_SECONDS):
        """Keep frames coming for at least `seconds` more; starts the reader if it stopped."""
        with self.lock:
            self.wanted_until = max(self.wanted_until, time.monotonic() + seconds)
            if self.reader is None:
                self.warm_id = self.frame_id + WARMUP_FRAMES
                self.reader = threading.Thread(target=self._read_loop, daemon=True)
                self.reader.start()

    def _read_loop(self):
        while True:
            # ตัดสินใจเลิกภายใต้ lock เดียวกับ want() ไม่งั้นคำขอที่มาตอนกำลังเลิกจะไม่ได้ภาพ
            with self.lock:
                if time.monotonic() >= self.wanted_until:
                    self.frame = self.jpeg = self.last = None
                    self.recent.clear()
                    self.reader = None
                    return
            try:
                with urllib.request.urlopen(CAMERA_URL, timeout=10) as stream:
                    with self.lock:
                        self.warm_id = self.frame_id + WARMUP_FRAMES
                    buffer = b""
                    while time.monotonic() < self.wanted_until:
                        chunk = stream.read1(65536)
                        if not chunk:
                            raise ConnectionError("camera-service ปิดสตรีม")
                        buffer += chunk
                        # ตัด JPEG ออกจากสตรีมที่ markers เริ่ม/จบ เหมือน camera-service.js
                        while True:
                            start = buffer.find(b"\xff\xd8")
                            end = -1 if start < 0 else buffer.find(b"\xff\xd9", start + 2)
                            if end < 0:
                                buffer = b"" if start < 0 else buffer[start:]
                                break
                            jpg, buffer = buffer[start:end + 2], buffer[end + 2:]
                            frame = cv2.imdecode(np.frombuffer(jpg, np.uint8), cv2.IMREAD_COLOR)
                            if frame is not None:
                                self._process(frame)
            except Exception as err:  # camera-service ไม่ได้รัน / กล้องหลุด: ลองใหม่จนกว่าจะเลิกต้องการภาพ
                with self.lock:
                    self.error = f"ต่อกล้องไม่ได้ ({CAMERA_URL}) — เปิด start-camera.cmd ก่อน: {err}"
                    self.frame = self.jpeg = self.last = None
                    self.recent.clear()
                    self.lock.notify_all()
                time.sleep(2)

    def _process(self, frame):
        with self.lock:
            cfg, background = self.cfg, self.background
        m = measure(frame, cfg, background)
        with self.lock:
            if m["px"] is None:
                self.recent.clear()
            else:
                self.recent.append(m["px"])
            px = statistics.median(self.recent) if self.recent else None
            ok, jpg = cv2.imencode(".jpg", annotate(frame, cfg, m, self.height_cm(px), m["note"], px),
                                   [cv2.IMWRITE_JPEG_QUALITY, 80])
            self.frame, self.last, self.error = frame, m, ""
            if ok:
                self.jpeg = jpg.tobytes()
            self.frame_id += 1
            self.lock.notify_all()

    def wait_frame(self, after_id, timeout=10):
        """Block until a frame newer than after_id arrives.

        Returns (id, frame, measurement, annotated jpeg) read together, or None on timeout."""
        deadline = time.monotonic() + timeout
        with self.lock:
            while self.frame_id <= after_id or self.frame is None or self.jpeg is None:
                left = deadline - time.monotonic()
                if left <= 0:
                    return None
                self.lock.wait(left)
            return self.frame_id, self.frame, self.last, self.jpeg

    # ---------- คำสั่งจากเว็บ ----------

    def status(self):
        with self.lock:
            px = statistics.median(self.recent) if self.recent else None
            return {
                "config": self.cfg,
                "cmPerPx": cm_per_px(self.cfg),
                "scaleErrorCm": scale_error_cm(self.cfg),
                "pixelHeight": px,
                "hasBackground": self.background is not None,
                "frame": None if self.frame is None else {"width": self.frame.shape[1], "height": self.frame.shape[0]},
                "heightCm": self.height_cm(px),
                "message": self.error or (self.last or {}).get("message", ""),
                "nextCaptureAt": self.next_capture_at,
            }

    def add_sample(self, cm):
        """The object the camera sees now is really `cm` tall: remember it to fine-tune the scale."""
        if not isinstance(cm, (int, float)) or not 0 < cm <= 200:
            raise BadRequest("ความสูงจริงต้องอยู่ระหว่าง 0–200 ซม.")
        with self.lock:
            if len(self.recent) < 5:
                raise BadRequest("ยังไม่เห็นวัตถุนิ่งพอ — รอให้เส้นเขียวจับวัตถุได้สักครู่แล้วลองใหม่")
            px = float(statistics.median(self.recent))
            cfg = json.loads(json.dumps(self.cfg))
        cfg["samples"] = (cfg.get("samples") or [])[-(MAX_SAMPLES - 1):] + [{"px": px, "cm": float(cm)}]
        with self.lock:
            self.cfg = cfg
        save_config(cfg)

    def update_config(self, changes):
        with self.lock:
            cfg = json.loads(json.dumps(self.cfg))
        cfg.update(validate_config(changes, cfg))
        with self.lock:
            interval_changed = cfg["interval_min"] != self.cfg["interval_min"]
            self.cfg = cfg
            self.recent.clear()
        save_config(cfg)
        if interval_changed:
            self.schedule()

    def next_frames(self, count, want_seconds):
        """Yield (frame, measurement) for the next `count` frames that arrive after this call."""
        self.want(want_seconds)
        with self.lock:
            after = self.frame_id
        while after < self.warm_id:
            got = self.wait_frame(after)
            if got is None:
                raise RuntimeError(self.error or "ไม่ได้รับภาพจากกล้อง")
            after = got[0]
        for _ in range(count):
            got = self.wait_frame(after)
            if got is None:
                raise RuntimeError(self.error or "ไม่ได้รับภาพจากกล้อง")
            after, frame, m, _ = got
            yield frame, m

    def capture_background(self):
        # ข้ามภาพที่ค้างใน buffer: ใช้ภาพที่มาถึงหลังกดปุ่มสัก 3 เฟรม
        for frame, _ in self.next_frames(3, IDLE_SECONDS):
            pass
        BACKGROUND_PATH.parent.mkdir(exist_ok=True)
        cv2.imwrite(str(BACKGROUND_PATH), frame)
        with self.lock:
            self.background = cv2.GaussianBlur(frame, (5, 5), 0)
            self.recent.clear()

    def capture(self, source):
        """Measure over CAPTURE_FRAMES frames, save the photo and append a row to heights.csv."""
        with self.capture_lock:
            with self.lock:
                cfg = self.cfg
            pxs, frame, m = [], None, None
            for frame, m in self.next_frames(CAPTURE_FRAMES, 30):
                if m["px"] is not None:
                    pxs.append(m["px"])

            # เจอวัตถุไม่ถึงครึ่งของเฟรม = ค่าไม่นิ่ง ไม่บันทึกความสูง แต่ยังเก็บภาพไว้
            px = statistics.median(pxs) if len(pxs) * 2 >= CAPTURE_FRAMES else None
            height = self.height_cm(px)
            now = datetime.now().astimezone()
            folder = CAPTURE_DIR / now.strftime("%Y-%m-%d")
            folder.mkdir(parents=True, exist_ok=True)
            name = now.strftime("%H%M%S")
            cv2.imwrite(str(folder / f"{name}.jpg"), frame)
            cv2.imwrite(str(folder / f"{name}_measured.jpg"),
                        annotate(frame, cfg, m, height, now.strftime("%Y-%m-%d %H:%M:%S"), px))

            row = {
                "timestamp": now.isoformat(timespec="seconds"),
                "height_cm": "" if height is None else height,
                "pixel_height": "" if px is None else px,
                "cm_per_px": "" if cm_per_px(cfg) is None else round(cm_per_px(cfg), 6),
                "mode": cfg["mode"],
                "source": source,
                "image": f"{now:%Y-%m-%d}/{name}.jpg",
            }
            CSV_PATH.parent.mkdir(exist_ok=True)
            new_file = not CSV_PATH.exists()
            with CSV_PATH.open("a", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=CSV_FIELDS)
                if new_file:
                    writer.writeheader()
                writer.writerow(row)
            print(f"[{row['timestamp']}] {source}: {height if height is not None else '--'} cm → captures/{row['image']}")
            if height is not None:
                message = ""
            elif cm_per_px(cfg) is None:
                message = "ยังไม่ได้ตั้งสเกล (ใส่ความสูงจริง หรือไม้บรรทัด) — ภาพถูกเก็บไว้แล้ว"
            else:
                message = m["message"] or "วัดไม่ได้ — ภาพถูกเก็บไว้แล้ว"
            return history_row(row) | {"message": message}

    def schedule(self):
        with self.lock:
            minutes = self.cfg["interval_min"]
            self.next_capture_at = None if not minutes else \
                (datetime.now().astimezone() + timedelta(minutes=minutes)).isoformat(timespec="seconds")

    def auto_capture_loop(self):
        self.schedule()
        while True:
            time.sleep(5)
            with self.lock:
                due = self.next_capture_at
            if due and datetime.now().astimezone() >= datetime.fromisoformat(due):
                self.schedule()
                try:
                    self.capture("auto")
                except Exception as err:
                    print(f"แคปอัตโนมัติไม่สำเร็จ: {err}")


def validate_config(changes, cfg):
    """Return only the known, well-formed keys of changes; raises ValueError otherwise."""
    out = {}

    def point(value):
        if not (isinstance(value, list) and len(value) == 2 and all(isinstance(v, (int, float)) for v in value)):
            raise BadRequest("จุดต้องเป็น [x, y]")
        return [int(round(v)) for v in value]

    for key, value in changes.items():
        if key == "ruler":
            if value is None:
                out[key] = None
                continue
            cm = value.get("cm") if isinstance(value, dict) else None
            if not isinstance(cm, (int, float)) or not 0 < cm <= 200:
                raise BadRequest("ระยะบนไม้บรรทัดต้องอยู่ระหว่าง 0–200 ซม.")
            out[key] = {"p1": point(value.get("p1")), "p2": point(value.get("p2")), "cm": float(cm)}
        elif key == "baseline_y":
            out[key] = None if value is None else point([0, value])[1]
        elif key == "roi":
            if value is None:
                out[key] = None
                continue
            if not (isinstance(value, list) and len(value) == 4):
                raise BadRequest("กรอบต้องเป็น [x, y, w, h]")
            x, y, w, h = point(value[:2]) + point(value[2:])
            if w < 10 or h < 10:
                raise BadRequest("กรอบเล็กเกินไป")
            out[key] = [x, y, w, h]
        elif key == "mode":
            if value not in ("box", "plant"):
                raise BadRequest("mode ต้องเป็น box หรือ plant")
            out[key] = value
        elif key == "interval_min":
            if not isinstance(value, int) or not 0 <= value <= 1440:
                raise BadRequest("ช่วงเวลาแคปต้องอยู่ระหว่าง 0–1440 นาที")
            out[key] = value
        elif key == "samples":
            if value != []:
                raise BadRequest("samples ล้างได้อย่างเดียว (ส่ง [])")
            out[key] = []
        elif key == "diff_threshold":
            if not isinstance(value, int) or not 1 <= value <= 255:
                raise BadRequest("diff_threshold ต้องอยู่ระหว่าง 1–255")
            out[key] = value
        else:
            raise BadRequest(f"ไม่รู้จักค่า {key}")
    return out


def history_row(row):
    return {
        "timestamp": row["timestamp"],
        "heightCm": float(row["height_cm"]) if row["height_cm"] != "" else None,
        "mode": row["mode"],
        "source": row["source"],
        "image": row["image"],
    }


def read_history(days):
    if not CSV_PATH.exists():
        return []
    since = datetime.now().astimezone() - timedelta(days=days)
    with CSV_PATH.open(newline="", encoding="utf-8") as f:
        return [history_row(r) for r in csv.DictReader(f) if datetime.fromisoformat(r["timestamp"]) >= since]


# ---------- HTTP ----------

vision = Vision()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # เงียบ: /stream กับ /status ถูกเรียกบ่อย
        pass

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/stream":
            return self.stream()
        if url.path == "/status":
            return self.send_json(200, vision.status())
        if url.path == "/history":
            try:
                days = min(max(float(parse_qs(url.query).get("days", ["7"])[0]), 0.01), 3650)
            except ValueError:
                return self.send_json(400, {"error": "days ต้องเป็นตัวเลข"})
            return self.send_json(200, {"rows": read_history(days)})
        match = re.fullmatch(r"/captures/(\d{4}-\d{2}-\d{2})/(\d{6}(?:_measured)?\.jpg)", url.path)
        if match:
            file = CAPTURE_DIR / match[1] / match[2]
            if file.is_file():
                body = file.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                return self.wfile.write(body)
        self.send_json(404, {"error": "ไม่พบ"})

    def do_POST(self):
        # เว็บอื่นส่ง application/json ข้ามโดเมนไม่ได้ถ้าไม่ผ่าน CORS preflight (ซึ่งเราไม่อนุญาต)
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return self.send_json(415, {"error": "ต้องส่ง body เป็น JSON"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(min(length, 16384)) or b"{}")
            if not isinstance(body, dict):
                raise ValueError("JSON ต้องเป็น object")
        except ValueError as err:
            return self.send_json(400, {"error": f"JSON ไม่ถูกต้อง: {err}"})
        try:
            path = urlparse(self.path).path
            if path == "/config":
                vision.update_config(body)
                return self.send_json(200, vision.status())
            if path == "/calibrate":
                vision.add_sample(body.get("cm"))
                return self.send_json(200, vision.status())
            if path == "/background":
                vision.capture_background()
                return self.send_json(200, vision.status())
            if path == "/capture":
                return self.send_json(200, vision.capture("manual"))
            self.send_json(404, {"error": "ไม่พบ"})
        except BadRequest as err:
            self.send_json(400, {"error": str(err)})
        except RuntimeError as err:
            self.send_json(503, {"error": str(err)})

    def stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        after = 0
        try:
            while True:
                vision.want()
                got = vision.wait_frame(after, timeout=15)
                if got is None:  # กล้องไม่มา: จบสตรีม ให้เว็บสลับไปใช้ภาพสำรอง
                    return
                after, _, _, jpg = got
                self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(jpg))
                self.wfile.write(jpg + b"\r\n")
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass


if __name__ == "__main__":
    # หน้าต่าง cmd / log ที่ไม่ใช่ UTF-8 พิมพ์ภาษาไทยไม่ได้ และจะทำให้คำขอนั้นล้ม
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    threading.Thread(target=vision.auto_capture_loop, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"HEIGHT พร้อม: http://{HOST}:{PORT}/stream (ภาพจาก {CAMERA_URL}) — เปิดหน้าต่างนี้ทิ้งไว้")
    print(f"ภาพที่แคปเก็บที่ {CAPTURE_DIR}")
    server.serve_forever()
