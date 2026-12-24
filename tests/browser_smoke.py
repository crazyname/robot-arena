"""M2 production UI smoke, complete real-time round, reward, garage, reload and replay.
Only visible DOM cues and ordinary taps control the player; no rule-state injection,
clock acceleration or forced outcomes. This is a scripted UI playthrough, not human-user research.
"""
from playwright.sync_api import sync_playwright, expect, TimeoutError as PlaywrightTimeout
from pathlib import Path
import json, os, time
evidence = Path(os.environ.get("EVIDENCE_DIR", "../robot-arena-m2-evidence"))
evidence.mkdir(parents=True, exist_ok=True)
report, complete = [], {}
url = os.environ.get("PREVIEW_URL", "http://127.0.0.1:4177/")
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    version = browser.version
    for width, height in [(320, 568), (430, 932), (390, 844)]:
        page = browser.new_page(viewport={"width":width,"height":height}, device_scale_factor=1, is_mobile=True, has_touch=True)
        errors, failures = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda request: failures.append(request.url))
        page.goto(url, wait_until="networkidle")
        start = page.get_by_role("button", name="开赛", exact=True)
        expect(start).to_be_visible()
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        expect(page.locator("canvas")).to_have_attribute("data-art-missing", "0")
        home = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,button:document.querySelector('#start').getBoundingClientRect().toJSON()})""")
        assert home["width"] <= width and home["height"] <= height, home
        assert home["button"]["height"] >= 44 and home["button"]["bottom"] <= height, home
        page.screenshot(path=str(evidence / f"{width}x{height}_home.png"))
        start.tap()
        expect(page.get_by_role("button", name="加速", exact=True)).to_be_visible()
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        match = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,canvas:document.querySelector('canvas').getBoundingClientRect().toJSON(),controls:[...document.querySelectorAll('.skill')].map(e=>e.getBoundingClientRect().toJSON())})""")
        assert match["width"] <= width and match["height"] <= height, match
        assert match["canvas"]["height"] > 155, match
        for control in match["controls"]:
            assert control["height"] >= 44 and control["bottom"] <= height, match
        page.screenshot(path=str(evidence / f"{width}x{height}_match.png"))
        page.get_by_role("button", name="暂停", exact=True).tap()
        expect(page.get_by_role("button", name="继续", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="加速", exact=True)).to_be_disabled()
        timer = page.locator("#timer").inner_text()
        snapshot = page.locator("canvas").evaluate("el => el.toDataURL()")
        page.wait_for_timeout(1100)
        assert page.locator("#timer").inner_text() == timer
        assert page.locator("canvas").evaluate("el => el.toDataURL()") == snapshot
        page.get_by_role("button", name="继续", exact=True).tap()
        expect(page.get_by_role("button", name="加速", exact=True)).to_be_enabled()
        if width != 390:
            for kind in ("boost", "shield"):
                page.locator("#"+kind).tap()
                expect(page.locator("#"+kind+"-detail")).to_have_text("生效中")
            page.wait_for_function("Number(document.querySelector('#contacts')?.textContent) > 0", timeout=10000)
            assert page.locator("canvas").evaluate("el => el.toDataURL()") != snapshot
            page.screenshot(path=str(evidence / f"{width}x{height}_actual_contact.png"))
            page.get_by_role("button", name="返回首页").tap()
            expect(start).to_be_visible()
            start.tap()
            expect(page.locator("#contacts")).to_have_text("0")
            expect(page.locator("#boost")).to_be_enabled()
            page.get_by_role("button", name="返回首页").tap()
            expect(start).to_be_visible()
        else:
            round_start=time.monotonic()
            taps=[]
            pictures=set()
            prior_contacts=0
            while not page.locator("#outcome").count():
                assert time.monotonic()-round_start < 180, "real-time playthrough exceeded 180s"
                observed=page.evaluate("""() => {
                  const cue=document.querySelector('#cue');
                  const contacts=document.querySelector('#contacts');
                  return cue&&contacts ? {cue:cue.dataset.cue,contacts:Number(contacts.textContent)} : null;
                }""")
                if observed is None:
                    page.wait_for_timeout(100)
                    continue
                cue=observed["cue"]
                contacts=observed["contacts"]
                if cue in ("boost","shield") and page.locator("#"+cue).is_enabled():
                    # Small observation/reaction delay, ordinary touch, no hidden state.
                    page.wait_for_timeout(400)
                    if page.locator("#"+cue).count() and page.locator("#"+cue).is_enabled():
                        elapsed=round(time.monotonic()-round_start,2)
                        try:
                            page.locator("#"+cue).tap(timeout=900)
                        except PlaywrightTimeout:
                            if page.locator("#outcome").count(): break
                            continue
                        taps.append({"seconds":elapsed,"skill":cue,"visibleCue":cue})
                        if cue not in pictures:
                            try:
                                expect(page.locator("#"+cue+"-detail")).to_have_text("生效中", timeout=700)
                                page.screenshot(path=str(evidence / f"390x844_actual_{cue}.png"))
                                pictures.add(cue)
                            except AssertionError:
                                pass
                if contacts > prior_contacts:
                    prior_contacts=contacts
                    if "contact" not in pictures:
                        page.screenshot(path=str(evidence / "390x844_actual_contact.png"))
                        pictures.add("contact")
                page.wait_for_timeout(140)
            wall=round(time.monotonic()-round_start,3)
            expect(page.get_by_role("region",name="真实对局结算")).to_be_visible()
            settlement=page.evaluate("""() => ({
              width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,
              outcome:document.querySelector('#outcome').textContent,
              reason:document.querySelector('#result-reason').textContent,
              player:document.querySelector('#final-player').textContent,
              rival:document.querySelector('#final-rival').textContent,
              contacts:Number(document.querySelector('#result-contacts').textContent),
              boosts:Number(document.querySelector('#result-boosts').textContent),
              shields:Number(document.querySelector('#result-shields').textContent),
              blocks:Number(document.querySelector('#result-blocks').textContent),
              reward:Number(document.querySelector('#reward-scrap').textContent.replace('+','')),
              scrap:Number(document.querySelector('#result-scrap').textContent),
              nextStage:Number(document.querySelector('#next-stage').textContent)
            })""")
            assert settlement["width"] <= width and settlement["height"] <= height, settlement
            assert settlement["contacts"] > 0 and settlement["boosts"] > 0 and settlement["shields"] > 0, settlement
            pp=int(settlement["player"].rstrip("%")); rp=int(settlement["rival"].rstrip("%"))
            assert ((pp>=rp and "胜利" in settlement["outcome"]) or (pp<=rp and "惜败" in settlement["outcome"]) or
                    (pp==rp and "平局" in settlement["outcome"])), settlement
            page.screenshot(path=str(evidence / "390x844_actual_result.png"))
            expected_reward=28 if "胜利" in settlement["outcome"] else 16 if "平局" in settlement["outcome"] else 12
            assert settlement["reward"] == expected_reward and settlement["scrap"] == expected_reward, settlement
            assert settlement["nextStage"] == (2 if "胜利" in settlement["outcome"] else 1), settlement
            expect(page.locator("#storage-status")).to_contain_text("已保存到本机")
            page.locator("#result-garage").tap()
            expect(page.locator("#garage-scrap")).to_have_text(str(expected_reward))
            expect(page.locator("#equip-tires-swift")).to_be_enabled()
            old_mobility=int(page.locator("#stat-mobility").inner_text())
            page.locator("#equip-tires-swift").tap()
            expect(page.locator("#part-tires-swift")).to_contain_text("已装备")
            new_mobility=int(page.locator("#stat-mobility").inner_text())
            assert new_mobility > old_mobility
            expect(page.locator("#loadout-budget")).to_have_text("13/14")
            page.locator("#upgrade-tires-swift").tap()
            expect(page.locator("#vehicle-level")).to_have_text("2")
            expect(page.locator("#part-tires-swift")).to_contain_text("Lv.2")
            remaining=expected_reward-12
            expect(page.locator("#garage-scrap")).to_have_text(str(remaining))
            page.screenshot(path=str(evidence / "390x844_actual_garage.png"),full_page=True)
            page.reload(wait_until="networkidle")
            expect(start).to_be_visible()
            expect(page.locator("#home-scrap")).to_have_text(str(remaining))
            expect(page.locator("#home-stage")).to_contain_text("第"+str(settlement["nextStage"])+"关")
            expect(page.locator("#storage-status")).to_contain_text("已读取本地存档")
            page.locator("#garage").tap()
            expect(page.locator("#part-tires-swift")).to_contain_text("已装备")
            expect(page.locator("#part-tires-swift")).to_contain_text("Lv.2")
            expect(page.locator("#vehicle-level")).to_have_text("2")
            expected_durability=int(page.locator("#stat-durability").inner_text())
            page.locator("#garage-start").tap()
            expect(page.locator("#contacts")).to_have_text("0")
            expect(page.locator("#boost")).to_be_enabled()
            assert int(page.locator("#player-hp").get_attribute("max")) == expected_durability
            page.get_by_role("button",name="返回首页").tap()
            expect(start).to_be_visible()
            expect(page.locator("#home-scrap")).to_have_text(str(remaining))
            settlement["garage"]={"equipped":"tires-swift","level":2,"resourceSpent":12,"remaining":remaining,
                                  "mobilityBefore":old_mobility,"mobilityAfterEquip":new_mobility,
                                  "reloaded":True,"nextMatchDurability":expected_durability}
            complete={"wallSecondsAfterPause":wall,"inputTaps":taps,"settlement":settlement,
                      "method":"real-time UI-only visible cues and 400ms reaction-delay touch inputs (scripted, not human tester)"}
            print("M2 complete UI round and garage:", json.dumps(complete,ensure_ascii=False),flush=True)
        assert not errors and not failures, (errors,failures)
        report.append({"viewport":f"{width}x{height}", "home":home,"match":match,
                       "checks":"home, actual canvas, pause freeze, resume, skill, contact, return, restart","errors":errors})
        page.close()
    browser.close()
(evidence / "browser-smoke.json").write_text(json.dumps({"chromium":version,"results":report,"completeRound":complete},ensure_ascii=False,indent=2))
print(json.dumps({"chromium":version,"viewports":[r["viewport"] for r in report],"passed":len(report)},ensure_ascii=False),flush=True)
