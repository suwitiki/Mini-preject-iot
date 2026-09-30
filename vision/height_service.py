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
                             + ส่งความสูงและ Day ลงตาราง plant_growth (Ai/growth_db.py)
  GET  /history?days=7       ประวัติความสูง
  GET  /captures/<วัน>/<ไฟล์>  ภาพที่แคปไว้
  GET  /predict?day=3        AI: เรียนรู้การโตรายวันจากข้อมูลเก่าทุกรอบใน plant_growth แล้วบวกต่อจากความสูงล่าสุดของต้นรอบนี้
                             (หรือของ Day ที่ระบุ) ทำนาย 3 วันข้างหน้า และบอกว่าถึงเป้าหมายหรือยัง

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
AI_DIR = ROOT.parent / "Ai"
MODEL_PATH = AI_DIR / "sunflower_poly_model.pkl"
TARGET_CM = 10.0  # เป้าหมายสำรอง: ใช้เมื่อยังไม่ได้ตั้ง target_cm ในแผง HEIGHT SETUP (ตรงกับ Ai/predict_poly.py)
PREDICT_DAYS = 3
CSV_FIELDS = ["timestamp", "height_cm", "pixel_height", "cm_per_px", "mode", "source", "image"]

CAMERA_URL = os.environ.get("CAMERA_URL", "http://127.0.0.1:8090/stream")
HOST = os.environ.get("VISION_HOST", "0.0.0.0")
PORT = int(os.environ.get("VISION_PORT", "8091"))
IDLE_SECONDS = 5  # ไม่มีใครใช้ภาพเกินนี้ = เลิกดึงภาพ เพื่อให้ camera-service ปิดกล้อง
SMOOTH_FRAMES = 25  # ค่าบนภาพสด = มัธยฐานของกี่เฟรมล่าสุด
CAPTURE_FRAMES = 15  # ตอนบันทึกใช้มัธยฐานของกี่เฟรม
WARMUP_FRAMES = 25  # กล้องเพิ่งเปิดยังปรับแสงไม่นิ่ง: ไม่ใช้กี่เฟรมแรกตอนถ่ายฉากเปล่า / บันทึก
MAX_OBJECT_RATIO = 0.6  # วัตถุกินพื้นที่เกินสัดส่วนนี้ของกรอบ = ฉากเปลี่ยนทั้งภาพ (แสง / กล้องขยับ) ไม่ใช่วัตถุ
MISS_TOLERANCE = 5  # หาวัตถุไม่เจอกี่เฟรมติดกันจึงทิ้งค่าที่สะสมไว้ (พลาดแวบเดียวไม่ควรทำให้ตัวเลขกระโดด)
DEADBAND_CM = 0.2  # ค่าที่วัดได้เปลี่ยนน้อยกว่านี้ = ยังไม่ขยับตัวเลขที่แสดง กันเลขทศนิยมวิ่งไปมา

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
    # ต้นอ่อนย้อนแสงสีออกเหลืองอมเขียว (hue ~30-45) ไม่ใช่เขียวสด ช่วงจึงต้องคลุมลงมาถึงโทนเหลือง
    # แต่ h_low 25 / s_min 40 กว้างเกินไป: วงกบไม้กับผนังที่โดนแดดเข้าช่วงนี้ด้วย มาสก์เลยลามขึ้นไป
    # ทั้งภาพเป็นครั้งคราว (วัดได้ ~269 พิกเซล = สูงกว่าความจริง 5 เท่า) — 30/60 คือขอบที่ยังจับ
    # ใบครบแต่ไม่ติดฉากหลัง
    "green": {"h_low": 30, "h_high": 85, "s_min": 60, "v_min": 40},
    # วัตถุชิ้นเล็กกว่าสัดส่วนนี้ของกรอบถือเป็นสัญญาณรบกวน
    "min_area_ratio": 0.005,
    # ยอดวัตถุ = เส้นที่มีพิกเซลอยู่เหนือมันกี่ % (ไม่ใช่พิกเซลสูงสุดจุดเดียว) ยิ่งมากยิ่งนิ่งแต่วัดได้เตี้ยลง
    "top_percentile": 0.5,
    # ความสูงของทั้งกลุ่ม: ไล่ดูยอดทีละคอลัมน์ในภาพ แล้วเอาเปอร์เซ็นไทล์นี้ของความสูงทุกคอลัมน์
    # 50 = ค่ากลาง (ต้นทั่วไปในถาด) · 100 = ต้นที่สูงสุด · 75 = ค่อนข้างสูงแต่ไม่โดนต้นโดดดึง
    "height_percentile": 50,
    # โหมด plant: ก้อนที่ลอยห่างจากต้นเกินสัดส่วนนี้ของความสูงกรอบ ไม่นับเป็นส่วนของต้น
    "max_gap_ratio": 0.05,
    # แคป + บันทึกอัตโนมัติทุกกี่นาที (0 = ปิด)
    "interval_min": 60,
    # เป้าหมายความสูงของต้น (ซม.) · 0 = ไม่ตั้ง · วาดเป็นเส้นประเหนือเส้นฐานบนภาพสดและภาพที่แคปเก็บ
    "target_cm": 0,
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


def ruler_out_of_frame(cfg, frame):
    """ข้อความเตือนเมื่อจุดไม้บรรทัดที่บันทึกไว้อยู่นอกภาพจริง (สเกลที่ได้จะผิด) ปกติคืนค่าว่าง"""
    ruler = cfg.get("ruler")
    if not ruler or frame is None:
        return ""
    h, w = frame.shape[:2]
    if all(0 <= x < w and 0 <= y < h for x, y in (ruler["p1"], ruler["p2"])):
        return ""
    return (f"ไม้บรรทัดที่ตั้งไว้ {tuple(ruler['p1'])}→{tuple(ruler['p2'])} อยู่นอกภาพ {w}x{h} "
            "— สเกลไม่ถูกต้อง ให้ตั้งไม้บรรทัดใหม่บนภาพสด หรือใส่ความสูงจริงแล้วกดปรับเทียบ")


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


def rooted_contours(kept, gap):
    """เก็บเฉพาะก้อนที่ไล่ต่อกันลงมาถึงก้อนที่ลงไปต่ำสุด โดยยอมให้ขาดช่วงได้ไม่เกิน gap พิกเซล

    ต้นอ่อนแตกเป็นหลายก้อนก็จริง แต่ทุกก้อนจะซ้อนแนวตั้งไล่ลงมาถึงโคน ส่วนเศษเขียวที่ลอยอยู่
    เหนือต้น (แสงสะท้อน ใบไม้ปลิว ขอบกระถาง) จะมีช่องว่างคั่น — และมันโผล่คนละที่ทุกเฟรม
    จึงเป็นตัวการหลักที่ทำให้ยอดกระตุก"""
    boxes = [cv2.boundingRect(c) for c in kept]
    order = sorted(range(len(kept)), key=lambda i: boxes[i][1] + boxes[i][3], reverse=True)
    chosen, chain_top = {order[0]}, boxes[order[0]][1]
    while True:
        grew = False
        for i in order:
            if i not in chosen and boxes[i][1] + boxes[i][3] >= chain_top - gap:
                chosen.add(i)
                chain_top = min(chain_top, boxes[i][1])
                grew = True
        if not grew:
            return [kept[i] for i in sorted(chosen)]


def edge_rows(mask, percentile):
    """แถวบนสุด/ล่างสุดของวัตถุใน mask แบบทนสัญญาณรบกวน หรือ None เมื่อไม่มีพิกเซลเลย

    ไล่จากขอบเข้ามาจนพิกเซลสะสมถึง percentile% ของทั้งหมด แทนการใช้พิกเซลสุดขั้วจุดเดียว:
    ค่าสุดขั้วขึ้นกับพิกเซลเดียว พิกเซลเขียวหลุดมาจุดเดียว (ใบไหว แสงวูบ noise จาก JPEG)
    ก็ดึงยอดขึ้นไปทั้งเส้น ค่าที่ได้จึงกระตุกทุกเฟรมโดยที่ต้นไม่ได้ขยับ"""
    per_row = np.count_nonzero(mask, axis=1)
    total = int(per_row.sum())
    if total == 0:
        return None
    need = max(1.0, total * percentile / 100.0)
    top = int(np.searchsorted(np.cumsum(per_row), need))
    bottom = len(per_row) - 1 - int(np.searchsorted(np.cumsum(per_row[::-1]), need))
    return top, max(top, bottom)


def canopy_top(mask, percentile):
    """แถวยอดของทั้งกลุ่มใน mask หรือ None เมื่อไม่มีพิกเซลเลย

    ยอดแบบ edge_rows คือยอดของต้นที่สูงที่สุดต้นเดียว ถาดที่มีหลายต้นเลยได้ค่าของต้นโดดเสมอ
    ที่นี่หายอดของแต่ละคอลัมน์ (แถวแรกที่มีพิกเซล) แล้วเอาเปอร์เซ็นไทล์ของความสูง:
    percentile% ของคอลัมน์ที่มีต้นอยู่จะเตี้ยกว่าหรือเท่ากับเส้นที่ได้"""
    cols = mask.any(axis=0)
    if not cols.any():
        return None
    tops = mask[:, cols].argmax(axis=0)  # แถวแรกที่ไม่เป็นศูนย์ของแต่ละคอลัมน์ (เลขน้อย = สูง)
    return int(round(np.percentile(tops, 100 - percentile)))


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

    # ทั้งสองโหมดเก็บทุกชิ้นที่ไล่ต่อกันลงมาถึงโคน แล้วตัดเศษที่ลอยอยู่เหนือวัตถุทิ้ง
    # (ต้นอ่อนใบแยกกันเป็นหลายชิ้นอยู่แล้ว ส่วนโหมด box วัตถุสีเข้มที่บางช่วงพาดฉากหลังสีเข้มพอกัน
    # จะต่างจากฉากเปล่าไม่ถึง diff_threshold ตรงนั้น มาสก์เลยขาดเป็นสองท่อน — เดิมเลือกท่อนใหญ่สุด
    # ท่อนเดียวจึงวัดได้แค่ครึ่งล่าง)
    kept = rooted_contours(kept, cfg.get("max_gap_ratio", DEFAULT_CONFIG["max_gap_ratio"]) * rh)
    # เติมรูปร่างที่เก็บไว้กลับเป็นพิกเซลก่อน: จุดใน contour คือมุมที่ CHAIN_APPROX_SIMPLE เหลือไว้
    # เอามาหาเปอร์เซ็นไทล์ตรงๆ ไม่ได้ เพราะแต่ละจุดไม่ได้แทนพื้นที่เท่ากัน
    solid = np.zeros(mask.shape, np.uint8)
    cv2.drawContours(solid, kept, -1, 255, cv2.FILLED)
    edges = edge_rows(solid, cfg.get("top_percentile", DEFAULT_CONFIG["top_percentile"]))
    if edges is None:
        result.update(message="ไม่พบวัตถุ", note="No object found")
        return result
    top = canopy_top(solid, cfg.get("height_percentile", DEFAULT_CONFIG["height_percentile"]))
    top = min(max(top, edges[0]), edges[1]) + ry
    bottom = cfg["baseline_y"] if cfg["baseline_y"] is not None else edges[1] + ry
    result.update(top=top, bottom=bottom, contours=kept)
    if bottom > top:
        result["px"] = bottom - top
    return result


def target_line_y(cfg, m):
    """เส้นเป้าหมาย: อยู่เหนือเส้นฐานเท่ากับ target_cm (None = ยังตั้งไม่ครบ ไม่มีสเกลหรือไม่มีเส้นฐาน)"""
    target = cfg.get("target_cm") or 0
    scale = cm_per_px(cfg)
    base = cfg["baseline_y"] if cfg["baseline_y"] is not None else (m or {}).get("bottom")
    if not target or not scale or base is None:
        return None
    return int(round(base - target / scale))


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

    # เป้าหมายความสูง: เส้นประ (เส้นยอด/เส้นฐานเป็นเส้นทึบ จะได้ไม่สับสน) + ป้ายบอกว่าถึงหรือยัง
    target_y = target_line_y(cfg, m)
    if target_y is not None and 0 <= target_y < h:
        reached = height_cm is not None and height_cm >= cfg["target_cm"]
        color = (0, 220, 0) if reached else (255, 128, 0)
        for x0 in range(0, w, 26):
            cv2.line(view, (x0, target_y), (min(x0 + 14, w - 1), target_y), color, 2)
        text = f"Target {cfg['target_cm']:.1f} cm" + (" - reached" if reached else "")
        ty = target_y - 8 if target_y > 24 else target_y + 22
        cv2.putText(view, text, (12, ty), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(view, text, (12, ty), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2, cv2.LINE_AA)

    scale = cm_per_px(cfg)
    if scale:
        bottom = m["bottom"] if m["bottom"] is not None else cfg["baseline_y"]
        draw_virtual_ruler(view, scale, h - 1 if bottom is None else bottom)

    # ตัวเลขใหญ่ข้างยอดวัตถุ: เป็น ซม. เมื่อมีสเกล ยังไม่มีสเกลแสดงเป็นพิกเซลไปก่อน
    if m["px"] and px:
        label = f"{height_cm:.1f} cm" if height_cm is not None else f"{px:.0f} px"
        # เฟรมที่หลุดชั่วคราวไม่มี contour แต่ยังมีค่าที่ smooth ไว้: วางป้ายอิงกรอบแทน
        bx, bw = cv2.boundingRect(np.vstack(m["contours"]))[::2] if m["contours"] else (0, rw)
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
        self.last = None  # ผลวัดดิบของเฟรมล่าสุด (ใช้ตอนบันทึก)
        self.shown = None  # ผลวัดที่ใช้วาด/แสดงผล = ค่าที่ smooth แล้ว
        self.recent = deque(maxlen=SMOOTH_FRAMES)  # (ขอบบน, ขอบล่าง) ของเฟรมล่าสุดๆ
        self.misses = 0  # หาวัตถุไม่เจอติดกันมากี่เฟรม
        self.shown_cm = None  # ตัวเลขที่กำลังแสดง (ขยับตาม deadband ไม่ใช่ทุกเฟรม)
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

    def _reset_smoothing(self):
        """ทิ้งค่าที่สะสมไว้ทั้งหมด (ต้องถือ self.lock) — ใช้เมื่อฉาก สเกล หรือกรอบเปลี่ยน"""
        self.recent.clear()
        self.misses = 0
        self.shown = None
        self.shown_cm = None

    def _smoothed(self):
        """(ขอบบน, ขอบล่าง, ความสูงพิกเซล) = มัธยฐานหลายเฟรม หรือ None (ต้องถือ self.lock)

        เฉลี่ยที่ "ตำแหน่งขอบ" ไม่ใช่ที่ผลต่าง เส้นที่วาดจึงมาจากค่าเดียวกับตัวเลข
        และนิ่งเท่ากัน — เดิมเส้นวาดจากเฟรมดิบเลยกระตุกกว่าตัวเลขและชี้ไม่ตรงกัน"""
        if not self.recent:
            return None
        top = int(statistics.median(t for t, _ in self.recent))
        bottom = int(statistics.median(b for _, b in self.recent))
        return (top, bottom, bottom - top) if bottom > top else None

    def _display_cm(self, cm):
        """ตัวเลขที่แสดง: ขยับเมื่อต่างจากเดิมตั้งแต่ DEADBAND_CM ขึ้นไป (ต้องถือ self.lock)

        ต้นไม้โตช้ากว่าสัญญาณรบกวนมาก การให้เลขนิ่งจนกว่าจะเปลี่ยนจริงจึงอ่านง่ายกว่า
        ค่าจะไม่ตกค้าง เพราะการโตสะสมไปเรื่อยๆ จนข้าม deadband เอง"""
        if cm is None or self.shown_cm is None or abs(cm - self.shown_cm) >= DEADBAND_CM:
            self.shown_cm = cm
        return self.shown_cm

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
                    self._reset_smoothing()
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
                    self._reset_smoothing()
                    self.lock.notify_all()
                time.sleep(2)

    def _process(self, frame):
        with self.lock:
            cfg, background = self.cfg, self.background
        m = measure(frame, cfg, background)
        with self.lock:
            if m["px"] is None:
                # พลาดแวบเดียว (ใบไหว แสงวูบ) ไม่ควรล้างของที่สะสมมา ไม่งั้นตัวเลขกระโดดกลับไปตั้งต้นใหม่
                self.misses += 1
                if self.misses >= MISS_TOLERANCE:
                    self._reset_smoothing()
            else:
                self.misses = 0
                self.recent.append((m["top"], m["bottom"]))
            smooth = self._smoothed()
            shown = dict(m)
            if smooth:
                shown["top"], shown["bottom"], shown["px"] = smooth
                if m["px"] is None:
                    shown["message"] = shown["note"] = ""  # ยังยึดค่าเดิมอยู่ ไม่ต้องขึ้น "ไม่พบวัตถุ" แวบเดียว
            px = shown["px"]
            height = self._display_cm(self.height_cm(px))
            ok, jpg = cv2.imencode(".jpg", annotate(frame, cfg, shown, height, shown["note"], px),
                                   [cv2.IMWRITE_JPEG_QUALITY, 80])
            self.frame, self.last, self.shown, self.error = frame, m, shown, ""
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
            smooth = self._smoothed()
            px = None if smooth is None else smooth[2]
            return {
                "config": self.cfg,
                "cmPerPx": cm_per_px(self.cfg),
                "scaleErrorCm": scale_error_cm(self.cfg),
                "pixelHeight": px,
                "hasBackground": self.background is not None,
                "frame": None if self.frame is None else {"width": self.frame.shape[1], "height": self.frame.shape[0]},
                "heightCm": None if px is None else self.shown_cm,
                "message": (self.error or (self.shown or self.last or {}).get("message", "")
                            or ruler_out_of_frame(self.cfg, self.frame)),
                "nextCaptureAt": self.next_capture_at,
            }

    def add_sample(self, cm):
        """The object the camera sees now is really `cm` tall: remember it to fine-tune the scale."""
        if not isinstance(cm, (int, float)) or not 0 < cm <= 200:
            raise BadRequest("ความสูงจริงต้องอยู่ระหว่าง 0–200 ซม.")
        with self.lock:
            smooth = self._smoothed()
            if len(self.recent) < 5 or smooth is None:
                raise BadRequest("ยังไม่เห็นวัตถุนิ่งพอ — รอให้เส้นเขียวจับวัตถุได้สักครู่แล้วลองใหม่")
            px = float(smooth[2])
            cfg = json.loads(json.dumps(self.cfg))
        cfg["samples"] = (cfg.get("samples") or [])[-(MAX_SAMPLES - 1):] + [{"px": px, "cm": float(cm)}]
        with self.lock:
            self.cfg = cfg
            self.shown_cm = None  # สเกลเปลี่ยน ตัวเลขที่ค้างอยู่ใน deadband ใช้เทียบต่อไม่ได้
        save_config(cfg)

    def update_config(self, changes):
        with self.lock:
            cfg = json.loads(json.dumps(self.cfg))
            frame = self.frame
        changes = validate_config(changes, cfg)
        if changes.get("ruler") and frame is not None:
            h, w = frame.shape[:2]
            for point in (changes["ruler"]["p1"], changes["ruler"]["p2"]):
                if not (0 <= point[0] < w and 0 <= point[1] < h):
                    raise BadRequest(f"จุด {tuple(point)} อยู่นอกภาพ {w}x{h} — คลิกบนภาพสดอีกครั้ง")
        cfg.update(changes)
        if changes.get("ruler"):
            # ลากไม้บรรทัดใหม่ = ตั้งสเกลใหม่ทั้งอัน ค่าจริงเก่าที่ค้างอยู่ต้องทิ้ง ไม่งั้น cm_per_px()
            # หยิบ samples ไปใช้ก่อนเสมอ ไม้บรรทัดที่เพิ่งลากจะไม่มีผลเลยโดยไม่มีอะไรบอก
            cfg["samples"] = []
        with self.lock:
            interval_changed = cfg["interval_min"] != self.cfg["interval_min"]
            self.cfg = cfg
            self._reset_smoothing()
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
            self._reset_smoothing()

    def capture(self, source):
        """Measure over CAPTURE_FRAMES frames, save the photo and append a row to heights.csv."""
        with self.capture_lock:
            with self.lock:
                cfg = self.cfg
            pxs, tops, bottoms, frame, m = [], [], [], None, None
            for frame, m in self.next_frames(CAPTURE_FRAMES, 30):
                if m["px"] is not None:
                    pxs.append(m["px"])
                    tops.append(m["top"])
                    bottoms.append(m["bottom"])

            # เจอวัตถุไม่ถึงครึ่งของเฟรม = ค่าไม่นิ่ง ไม่บันทึกความสูง แต่ยังเก็บภาพไว้
            enough = len(pxs) * 2 >= CAPTURE_FRAMES
            px = statistics.median(pxs) if enough else None
            height = self.height_cm(px)
            # เส้นในภาพที่เก็บต้องมาจากมัธยฐานชุดเดียวกับตัวเลข ไม่ใช่ขอบของเฟรมสุดท้ายเฟรมเดียว
            shown = dict(m)
            if enough:
                shown.update(top=int(statistics.median(tops)), bottom=int(statistics.median(bottoms)), px=px)
            now = datetime.now().astimezone()
            folder = CAPTURE_DIR / now.strftime("%Y-%m-%d")
            folder.mkdir(parents=True, exist_ok=True)
            name = now.strftime("%H%M%S")
            cv2.imwrite(str(folder / f"{name}.jpg"), frame)
            cv2.imwrite(str(folder / f"{name}_measured.jpg"),
                        annotate(frame, cfg, shown, height, now.strftime("%Y-%m-%d %H:%M:%S"), px))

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

            # กดแคปเอง + วัดได้ = ส่งความสูงและ Day ลงตาราง plant_growth ด้วย
            # (แคปอัตโนมัติทุก interval_min ไม่ส่ง ไม่งั้นได้วันละหลายสิบแถว) · ฐานข้อมูลล่มก็ยังเก็บภาพ/CSV ไว้
            growth, db_error = None, ""
            if height is not None and source == "manual":
                try:
                    growth = growth_db().save_growth(height, now.replace(tzinfo=None))
                    print(f"  → plant_growth id {growth['id']} (Day {growth['day']})")
                except Exception as err:
                    db_error = f"บันทึกลงฐานข้อมูลไม่สำเร็จ: {err}"
                    print(f"  → {db_error}")

            if height is not None:
                message = db_error
            elif cm_per_px(cfg) is None:
                message = "ยังไม่ได้ตั้งสเกล (ใส่ความสูงจริง หรือไม้บรรทัด) — ภาพถูกเก็บไว้แล้ว"
            else:
                message = m["message"] or "วัดไม่ได้ — ภาพถูกเก็บไว้แล้ว"
            return history_row(row) | {"message": message, "growth": growth}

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
        elif key == "target_cm":
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= 200:
                raise BadRequest("เป้าหมายความสูงต้องอยู่ระหว่าง 0–200 ซม. (0 = ไม่ตั้ง)")
            out[key] = float(value)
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
        elif key == "green":
            # ช่วงสีต้องปรับตามแสงจริงหน้างาน (ต้นอ่อนซีดกับวงกบไม้สีใกล้กันมาก) เลยต้องแก้ได้
            # จากเว็บ ไม่ใช่ต้องแก้ config.json แล้วปิดเปิดบริการใหม่ทุกครั้ง
            if not isinstance(value, dict):
                raise BadRequest("green ต้องเป็น {h_low, h_high, s_min, v_min}")
            out[key] = dict(cfg["green"])
            for name, limit in (("h_low", 179), ("h_high", 179), ("s_min", 255), ("v_min", 255)):
                if name not in value:
                    continue
                if not isinstance(value[name], int) or not 0 <= value[name] <= limit:
                    raise BadRequest(f"{name} ต้องเป็นจำนวนเต็ม 0–{limit}")
                out[key][name] = value[name]
            if out[key]["h_low"] >= out[key]["h_high"]:
                raise BadRequest("h_low ต้องน้อยกว่า h_high")
        elif key == "top_percentile":
            if not isinstance(value, (int, float)) or not 0 <= value <= 20:
                raise BadRequest("top_percentile ต้องอยู่ระหว่าง 0–20")
            out[key] = float(value)
        elif key == "height_percentile":
            if not isinstance(value, (int, float)) or not 1 <= value <= 100:
                raise BadRequest("height_percentile ต้องอยู่ระหว่าง 1–100")
            out[key] = float(value)
        elif key == "max_gap_ratio":
            if not isinstance(value, (int, float)) or not 0 <= value <= 1:
                raise BadRequest("max_gap_ratio ต้องอยู่ระหว่าง 0–1")
            out[key] = float(value)
        elif key == "min_area_ratio":
            if not isinstance(value, (int, float)) or not 0 < value <= 0.5:
                raise BadRequest("min_area_ratio ต้องอยู่ระหว่าง 0–0.5")
            out[key] = float(value)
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


# ---------- AI ทำนายการเติบโต: train ใหม่จากข้อมูลเก่าในตาราง plant_growth ทุกครั้งที่กดวิเคราะห์ ----------
# AI เรียนรู้ว่า "ต้นอายุเท่านี้ โตวันละกี่ ซม." จากทุกรอบปลูก (growth_db.growth_rates) แล้วบวกการโตรายวันนั้น
# ต่อจากความสูงจริงของต้นรอบนี้ · ไม่เอาความสูงของแต่ละรอบมาเฉลี่ยรวมกัน (ต้นแต่ละรอบสูงไม่เท่ากัน)

MIN_TRAIN_RATES = 3  # polynomial ยกกำลัง 2 ต้องมีการโตรายวันอย่างน้อย 3 ช่วง


def fit_curve(rates):
    """Degree-2 polynomial: age (Day + time of day) → growth cm/day, same model as Ai/train_poly.py."""
    import pandas as pd
    from sklearn.linear_model import LinearRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import PolynomialFeatures

    ages, growth = zip(*rates)
    model = Pipeline([("poly", PolynomialFeatures(degree=2)), ("regression", LinearRegression())])
    model.fit(pd.DataFrame({"Day": ages}), list(growth))
    model.age_range_ = (min(ages), max(ages))  # เก็บใน .pkl ด้วย: predict_poly.py ใช้ช่วงเดียวกัน
    return model


def daily_growth(model, ages):
    """Growth cm/day at `ages`.

    อายุที่เลยช่วงข้อมูลที่เรียนมา ใช้อัตราการโตที่ขอบช่วงแทน: เส้นโค้งยกกำลัง 2 ที่ลากเกินข้อมูลจะพุ่งขึ้น/ดิ่งลงเร็วมาก
    ต้นไม้ไม่เตี้ยลง: เส้นโค้งที่ลงต่ำกว่า 0 = โต 0
    """
    import pandas as pd

    lo, hi = model.age_range_
    ages = [min(max(a, lo), hi) for a in ages]
    return [max(0.0, float(g)) for g in model.predict(pd.DataFrame({"Day": ages}))]


def model_error(rates):
    """Average error of the predicted growth, in cm/day, or None with only MIN_TRAIN_RATES periods.

    ทดสอบทีละช่วง: train จากช่วงอื่นทั้งหมด แล้วทำนายช่วงนั้น เทียบกับที่โตจริง
    (เทียบกับข้อมูลที่ใช้ train เองไม่ได้ เพราะ 3 ช่วงเส้นโค้งผ่านทุกจุดพอดี จะได้ ±0 ทั้งที่ทำนายยังคลาดอยู่)
    """
    if len(rates) <= MIN_TRAIN_RATES:
        return None
    errors = [
        abs(daily_growth(fit_curve(rates[:i] + rates[i + 1:]), [age])[0] - growth)
        for i, (age, growth) in enumerate(rates)
    ]
    return round(sum(errors) / len(errors), 2)


def train_model(rows):
    """Fit daily growth on every planting round in `rows` (see growth_db.growth_rates).

    Returns (model, average error in cm/day or None), or None with fewer than MIN_TRAIN_RATES periods.
    Also saves it to MODEL_PATH so Ai/predict_poly.py uses the same model.
    sklearn/pandas are imported here so measuring height still works without them.
    """
    rates = growth_db().growth_rates(rows)
    if len(rates) < MIN_TRAIN_RATES:
        return None
    try:
        import joblib
        model = fit_curve(rates)
    except ImportError:
        raise RuntimeError("ยังไม่ได้ติดตั้งไลบรารี AI — รัน pip install -r vision/requirements.txt")
    try:
        joblib.dump(model, MODEL_PATH)
    except OSError as err:  # บันทึกไฟล์ไม่ได้ก็ยังทำนายได้
        print(f"บันทึก {MODEL_PATH} ไม่สำเร็จ: {err}")
    return model, model_error(rates)


def growth_db():
    """Ai/growth_db.py (reads the project's .env itself): plant_growth on the database."""
    if str(AI_DIR) not in sys.path:
        sys.path.insert(0, str(AI_DIR))
    import growth_db

    return growth_db


def growth_row(day=None):
    """Latest plant_growth measurement (of `day` if given) and cm/day since the day before, from the database."""
    rows = growth_db().fetch_growth()  # อ่านใหม่ทุกครั้ง: ข้อมูลที่เพิ่มในฐานข้อมูลใช้ได้ทันที
    if day is not None:
        rows = [r for r in rows if r["day"] <= day]
        if not rows or rows[-1]["day"] != day:
            raise BadRequest(f"ไม่มี Day {day} ในตาราง plant_growth")
    row = rows[-1]
    # เทียบกับค่าแรกของวันก่อนหน้า หารด้วยเวลาที่ผ่านไปจริง: ถ้าเทียบกับค่าสุดท้ายของเมื่อวาน
    # ค่าที่วัดห่างกันไม่กี่ชั่วโมง/วัดคลาดนิดเดียว จะทำให้ได้ ~0 cm/วัน ทั้งที่ต้นยังโตอยู่
    before = [r for r in rows if r["day"] < row["day"]]
    rate = 0.0
    if before:
        prev_day = before[-1]["day"]
        first = next(r for r in before if r["day"] == prev_day)
        days = (row["recorded_at"] - first["recorded_at"]).total_seconds() / 86400
        if days > 0:
            rate = (row["height"] - first["height"]) / days
    return row, round(rate, 2)


def predict(day=None, target=None):
    row, rate = growth_row(day)  # ต้นรอบนี้
    # เป้าหมายที่ตั้งในแผง HEIGHT SETUP (ข้อ 5) · ยังไม่ได้ตั้ง (0/None) = ใช้ค่าสำรอง TARGET_CM
    height, target = row["height"], float(target or 0) or TARGET_CM
    ready = height >= target
    result = {
        "day": row["day"],
        "date": row["recorded_at"].isoformat(),
        "heightCm": height,
        "growthRate": rate,
        "targetCm": target,
        "ready": ready,
        "predictions": [],
        "reachDay": None,
        "daysRemaining": None,
    }
    db = growth_db()
    # ข้อมูลเก่าทุกรอบในฐานข้อมูล + ต้นรอบนี้ถึง Day ที่ดูอยู่ (ดูวันเก่าย้อนหลัง ไม่เอาค่าหลังจากวันนั้นมาใช้)
    current = db.plant()
    history = [r for r in db.fetch_all_growth() if r["plant_id"] != current or r["day"] <= row["day"]]
    trained = train_model(history)
    if trained is None:
        result["aiNote"] = f"ข้อมูลเก่าในฐานข้อมูลยังไม่พอให้ AI ทำนาย — ต้องมีการโตรายวันอย่างน้อย {MIN_TRAIN_RATES} ช่วง"
        return result
    model, result["modelMaeCm"] = trained
    start = row["recorded_at"].date()
    now = db.age(row)
    # โตวันที่ n = อัตราการโตตอนกลางวันนั้น (อายุ now + n - 0.5) × 1 วัน บวกสะสมต่อจากความสูงจริงล่าสุด
    growth = daily_growth(model, [now + n - 0.5 for n in range(1, PREDICT_DAYS + 1)])
    result["avgGrowthCm"] = round(sum(growth) / len(growth), 2)
    result["predictions"] = []
    for n, g in enumerate(growth, 1):
        height += g
        result["predictions"].append(
            {"day": row["day"] + n, "date": (start + timedelta(days=n)).isoformat(), "heightCm": round(height, 2)}
        )
    reach = None if ready else next((p for p in result["predictions"] if p["heightCm"] >= target), None)
    result["reachDay"] = reach and reach["day"]
    result["daysRemaining"] = reach and reach["day"] - row["day"]
    return result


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
            # ?watch=1 = backend/server/plant-watch.js เฝ้าต้นพืชตอนไม่มีใครเปิดเว็บ: อ่านกล้องต่อไปอีก 30 วินาที
            if parse_qs(url.query).get("watch") == ["1"]:
                vision.want(30)
            return self.send_json(200, vision.status())
        if url.path == "/history":
            try:
                days = min(max(float(parse_qs(url.query).get("days", ["7"])[0]), 0.01), 3650)
            except ValueError:
                return self.send_json(400, {"error": "days ต้องเป็นตัวเลข"})
            return self.send_json(200, {"rows": read_history(days)})
        if url.path == "/predict":
            try:
                day = parse_qs(url.query).get("day", [None])[0]
                return self.send_json(
                    200, predict(None if day in (None, "") else int(day), vision.cfg.get("target_cm")))
            except ValueError as err:  # BadRequest ด้วย
                return self.send_json(400, {"error": str(err) if isinstance(err, BadRequest) else "day ต้องเป็นตัวเลข"})
            except RuntimeError as err:
                return self.send_json(503, {"error": str(err)})
            except Exception as err:  # เช่น query ฐานข้อมูลพัง: ตอบเป็น JSON แทนการตัดการเชื่อมต่อ (nginx จะกลายเป็น 502)
                print(f"/predict ผิดพลาด: {err!r}")
                return self.send_json(500, {"error": f"AI ผิดพลาด: {err}"})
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
