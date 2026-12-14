"""비공개 Gist 에 올릴 시험 내용 묶음을 bundle/ 에 만든다.

새 회차를 넣었을 때: build_index.py, build_regions.py 를 돌린 뒤 이 파일을 실행하고,
퀴즈 페이지의 '시험 내용 올리기'에서 bundle/ 의 파일을 모두 고른다(안 바뀐 파일은 건너뛴다).
bundle/ 은 공개 저장소에 올리지 않는다.
"""
import base64
import io
import json
import os
import re

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "bundle")


def save(name, value):
    path = os.path.join(OUT, f"hng-content-{name}.json")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(path)
    print(f"{os.path.basename(path)}  {size / 1e6:.1f} MB")
    if size > 9_500_000:
        print("  주의: 10MB 가 넘는 파일은 Gist 에서 읽지 못할 수 있어요")


def main():
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(ROOT, "choices_index.js"), encoding="utf-8") as f:
        text = f.read()
    data = json.loads(text[text.index("{"):text.rindex("}") + 1])
    save("data", data)

    paths = {x["image"] for x in data["items"] if x.get("image")}
    for q in data["questions"]:
        if q["choice_type"] == "image":
            paths.update(q["choices"])
    images = {}
    for p in sorted(paths):
        buf = io.BytesIO()
        Image.open(os.path.join(ROOT, p)).convert("RGBA").save(buf, "WEBP", quality=85, method=6)
        images[p] = "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()
    save("images", images)

    rounds = {}
    for name in sorted(os.listdir(os.path.join(ROOT, "questions"))):
        m = re.fullmatch(r"(\d+)_(\d+)\.webp", name)
        if m:
            with open(os.path.join(ROOT, "questions", name), "rb") as f:
                rounds.setdefault(m[1], {})[m[2]] = base64.b64encode(f.read()).decode()
    for r, v in rounds.items():
        save(f"q{r}", v)
        if len(v) != 50:
            print(f"  주의: {r}회 문항 그림이 {len(v)}장이에요")


if __name__ == "__main__":
    main()
