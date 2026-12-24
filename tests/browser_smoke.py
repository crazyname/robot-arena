from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import json
import os
evidence = Path(os.environ.get("EVIDENCE_DIR", "../robot-arena-a00-evidence"))
evidence.mkdir(parents=True, exist_ok=True)
report = []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    version = browser.version
    for width, height in [(390, 844), (320, 568), (430, 932)]:
        page = browser.new_page(viewport={"width":width,"height":height}, device_scale_factor=1, is_mobile=True, has_touch=True)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(os.environ.get("PREVIEW_URL", "http://127.0.0.1:4177/"), wait_until="networkidle")
        start = page.get_by_role("button", name="开赛预览")
        expect(start).to_be_visible()
        home = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,viewport:innerHeight,sw:document.querySelector('canvas').width,sh:document.querySelector('canvas').height,button:document.querySelector('#start').getBoundingClientRect().toJSON()})""")
        assert home["width"] <= width and home["height"] <= height, home
        assert home["button"]["height"] >= 44 and home["button"]["bottom"] <= height, home
        assert home["sw"] > 0 and home["sh"] > 0, home
        page.screenshot(path=str(evidence / f"{width}x{height}_home.png"))
        start.tap()
        expect(page.get_by_role("button", name="加速 发送指令")).to_be_visible()
        page.get_by_role("button", name="加速 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收加速指令 #1")
        page.get_by_role("button", name="护盾 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收护盾指令 #2")
        match = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,viewport:innerHeight,canvas:document.querySelector('canvas').getBoundingClientRect().toJSON(),controls:[...document.querySelectorAll('.skill')].map(e=>e.getBoundingClientRect().toJSON())})""")
        assert match["width"] <= width and match["height"] <= height, match
        assert match["canvas"]["height"] > 180, match
        for control in match["controls"]:
            assert control["height"] >= 44 and control["bottom"] <= height, match
        page.screenshot(path=str(evidence / f"{width}x{height}_match.png"))
        page.get_by_role("button", name="暂停", exact=True).tap()
        expect(page.get_by_role("button", name="继续", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="加速 发送指令")).to_be_disabled()
        timer = page.locator("#timer").inner_text()
        page.wait_for_timeout(1100)
        assert page.locator("#timer").inner_text() == timer
        page.get_by_role("button", name="继续", exact=True).tap()
        expect(page.get_by_role("button", name="加速 发送指令")).to_be_enabled()
        page.get_by_role("button", name="返回工坊").tap()
        expect(start).to_be_visible()
        start.tap()
        page.get_by_role("button", name="加速 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收加速指令 #1")
        assert not errors, errors
        report.append({"viewport":f"{width}x{height}", "home":home,"match":match,"checks":"home, boost, shield, pause, resume, return, restart", "errors":errors})
        page.close()
    browser.close()
(evidence / "browser-smoke.json").write_text(json.dumps({"chromium":version,"results":report},ensure_ascii=False,indent=2))
print(json.dumps({"chromium":version,"viewports":[r["viewport"] for r in report],"passed":len(report),"checks":report[0]["checks"]},ensure_ascii=False))
