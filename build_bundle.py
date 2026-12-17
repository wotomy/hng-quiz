"""비공개 Gist 에 올릴 시험 내용 묶음을 bundle/ 에 만든다.

새 회차를 넣었을 때: build_index.py, build_regions.py 를 돌린 뒤 이 파일을 실행하고,
PC 폴더에서 연 퀴즈나 보기 통계 페이지의 '데이터베이스 업데이트' 버튼을 누른다(바뀐 파일만 올라간다).
버튼이 읽는 것은 bundle/manifest.js(파일별 내용 지문)와 *.json.js 이고, *.json 은 직접 골라 올릴 때 쓴다.
bundle/ 은 공개 저장소에 올리지 않는다.
"""
import base64
import hashlib
import io
import json
import os
import re

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "bundle")
MANIFEST = {}


def save(name, value):
    path = os.path.join(OUT, f"hng-content-{name}.json")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        f.write(text)
    # 더블클릭으로 연 페이지는 json 을 읽지 못하므로 js 로도 둔다. 지문은 git blob SHA-1 (Gist raw_url 에 들어 있는 값)
    file = os.path.basename(path)
    raw = text.encode("utf-8")
    MANIFEST[file] = hashlib.sha1(b"blob %d\0" % len(raw) + raw).hexdigest()
    with open(path + ".js", "w", encoding="utf-8", newline="\n") as f:
        f.write(f"window.HNG_BUNDLE = {{ name: {json.dumps(file)}, text: {json.dumps(text, ensure_ascii=False)} }};\n")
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
    with open(os.path.join(OUT, "manifest.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write("window.HNG_MANIFEST = " + json.dumps(MANIFEST, indent=1) + ";\n")


if __name__ == "__main__":
    main()
