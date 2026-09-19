"""เทรนสเกลของกล้อง (cm ต่อ pixel) จากภาพที่แคปไว้ + ความสูงจริงที่วัดด้วยไม้บรรทัด

วัดภาพเดิมซ้ำด้วยวิธีเดียวกับ height_service.py แล้วหาสเกลที่ทำให้ค่าที่คำนวณได้
ใกล้ค่าจริงที่สุด (least squares ผ่านจุดกำเนิด เหมือนที่บริการใช้กับ samples)

ใช้ยังไง
  ภาพเดียว:
      python vision/calibrate.py --image 2026-09-19/142942.jpg --real 5.5
  หลายภาพ (แม่นกว่า): จดค่าจริงลง vision/data/truth.csv
      image,real_cm
      2026-09-19/142942.jpg,5.5
      2026-09-19/143144.jpg,5.8
      python vision/calibrate.py

  เติม --write เพื่อบันทึกสเกลที่ได้ลง config.json (ปิด height_service ก่อน แล้วเปิดใหม่หลังบันทึก
  ไม่งั้นบริการที่รันอยู่จะเขียนทับด้วยค่าเดิมในหน่วยความจำ)
"""

import argparse
import csv
import json
import sys
from pathlib import Path

import cv2

import height_service as hs

ROOT = Path(__file__).resolve().parent
TRUTH_PATH = ROOT / "data" / "truth.csv"


def capture_modes():
    """โหมดที่ใช้ตอนแคปแต่ละภาพ (จาก heights.csv) เพื่อวัดซ้ำด้วยวิธีเดิม"""
    modes = {}
    if hs.CSV_PATH.exists():
        with hs.CSV_PATH.open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                if row.get("image") and row.get("mode"):
                    modes[row["image"].replace("\\", "/")] = row["mode"]
    return modes


def read_truth(path):
    """[(ชื่อภาพ, ซม.จริง)] จากไฟล์ truth.csv"""
    if not path.exists():
        return []
    rows = []
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            image = (row.get("image") or "").strip().replace("\\", "/")
            real = (row.get("real_cm") or "").strip()
            if not image or not real:
                continue
            rows.append((image, float(real)))
    return rows


def pixel_height(image_name, cfg, background, modes):
    """ความสูงเป็นพิกเซลของภาพนั้น หรือ (None, เหตุผล)"""
    path = hs.CAPTURE_DIR / image_name
    frame = cv2.imread(str(path))
    if frame is None:
        return None, f"เปิดภาพไม่ได้: {path}"
    cfg = dict(cfg, mode=modes.get(image_name, cfg["mode"]))
    m = hs.measure(frame, cfg, background)
    if m["px"] is None:
        return None, m["message"] or "วัดไม่ได้"
    return m["px"], cfg["mode"]


def fit_scale(pairs):
    """สเกลที่ทำให้ px*scale ใกล้ cm จริงที่สุด (เส้นตรงผ่านจุดกำเนิด)"""
    return sum(px * cm for px, cm in pairs) / sum(px * px for px, cm in pairs)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--image", help="ชื่อภาพใน captures/ เช่น 2026-09-19/142942.jpg")
    parser.add_argument("--real", type=float, help="ความสูงจริงของภาพนั้น (ซม.)")
    parser.add_argument("--truth", type=Path, default=TRUTH_PATH, help=f"ไฟล์ค่าจริง (ค่าเริ่มต้น {TRUTH_PATH})")
    parser.add_argument("--write", action="store_true", help="บันทึกสเกลที่ได้ลง config.json")
    args = parser.parse_args()

    if bool(args.image) != bool(args.real):
        parser.error("--image กับ --real ต้องใส่คู่กัน")

    truth = [(args.image.replace("\\", "/"), args.real)] if args.image else read_truth(args.truth)
    if not truth:
        print(f"ยังไม่มีค่าจริงให้เทรน — ใส่ --image/--real หรือจดลง {args.truth}")
        print("รูปแบบไฟล์:\n  image,real_cm\n  2026-09-19/142942.jpg,5.5")
        return 1

    cfg = hs.load_config()
    background = hs.Vision._load_background()
    modes = capture_modes()
    current = hs.cm_per_px(cfg)

    frame_size = None
    pairs, skipped = [], []
    print(f"{'ภาพ':<28}{'โหมด':<7}{'พิกเซล':>8}{'จริง(ซม.)':>11}")
    for name, real_cm in truth:
        px, info = pixel_height(name, cfg, background, modes)
        if px is None:
            skipped.append((name, info))
            continue
        if frame_size is None:
            img = cv2.imread(str(hs.CAPTURE_DIR / name))
            frame_size = (img.shape[1], img.shape[0])
        pairs.append((px, real_cm))
        print(f"{name:<28}{info:<7}{px:>8.1f}{real_cm:>11.2f}")

    for name, why in skipped:
        print(f"ข้าม {name}: {why}")
    if not pairs:
        print("วัดภาพไหนไม่ได้เลย — ตรวจโหมด/ฉากเปล่า/กรอบวัดก่อน")
        return 1

    scale = fit_scale(pairs)
    errors = [abs(px * scale - cm) for px, cm in pairs]
    print(f"\nสเกลที่เทรนได้ : {scale:.6f} ซม./พิกเซล  (จาก {len(pairs)} ภาพ)")
    print(f"คลาดเคลื่อนเฉลี่ย: {sum(errors) / len(errors):.2f} ซม.  สูงสุด {max(errors):.2f} ซม.")
    if current:
        old_errors = [abs(px * current - cm) for px, cm in pairs]
        print(f"สเกลเดิมใน config: {current:.6f} ซม./พิกเซล  คลาดเคลื่อนเฉลี่ย {sum(old_errors) / len(old_errors):.2f} ซม."
              f"  (ค่าที่อ่านได้ต่างจากของจริง {scale / current:.2f} เท่า)")

    ruler = cfg.get("ruler")
    if ruler and frame_size:
        w, h = frame_size
        if any(not (0 <= x < w and 0 <= y < h) for x, y in (ruler["p1"], ruler["p2"])):
            print(f"\n⚠ ไม้บรรทัดใน config อยู่นอกภาพ {w}x{h} ({ruler['p1']} → {ruler['p2']}) — สเกลเดิมจึงผิด")

    if not args.write:
        print("\n(ยังไม่บันทึก — เติม --write เพื่อเขียนลง config.json)")
        return 0

    cfg["samples"] = [{"px": float(px), "cm": float(cm)} for px, cm in pairs][-hs.MAX_SAMPLES:]
    hs.save_config(cfg)
    print(f"\nบันทึกลง {hs.CONFIG_PATH} แล้ว ({len(cfg['samples'])} ค่าจริง)")
    print("ปิดแล้วเปิด start-height.cmd ใหม่ เพื่อให้บริการอ่านค่าที่บันทึกไป")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    raise SystemExit(main())
