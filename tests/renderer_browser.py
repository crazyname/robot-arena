"""A03 smoke on actual production entry + dev-only rendering fixture; not gameplay validation."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json, os
evidence = Path(os.environ.get("EVIDENCE_DIR", "../robot-arena-a03-evidence"))
evidence.mkdir(parents=True, exist_ok=True)
production, fixture = [], {}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    version = browser.version
    for w,h in [(390,844),(320,568),(430,932)]:
        page = browser.new_page(viewport={"width":w,"height":h}, device_scale_factor=1, is_mobile=True, has_touch=True)
        errors, failures = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda request: failures.append(request.url))
        page.goto(os.environ.get("PREVIEW_URL", "http://127.0.0.1:4183/"), wait_until="networkidle")
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        expect(page.locator("canvas")).to_have_attribute("data-art-missing", "0")
        home = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,canvas:document.querySelector('canvas').getBoundingClientRect().toJSON()})""")
        assert home["width"] <= w and home["height"] <= h, home
        assert home["canvas"]["height"] > 110, home
        page.screenshot(path=str(evidence/f"{w}x{h}_M0_home.png"))
        page.get_by_role("button",name="开赛预览").tap()
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        match = page.evaluate("""() => ({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,canvas:document.querySelector('canvas').getBoundingClientRect().toJSON()})""")
        assert match["width"] <= w and match["height"] <= h, match
        assert match["canvas"]["height"] > 180, match
        before = page.locator("canvas").evaluate("el => el.toDataURL()")
        page.get_by_role("button",name="加速 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收加速指令 #1")
        page.get_by_role("button",name="护盾 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收护盾指令 #2")
        # M0 acceptance must not invent actual rule-driven visual state.
        assert before == page.locator("canvas").evaluate("el => el.toDataURL()")
        page.screenshot(path=str(evidence/f"{w}x{h}_M0_match.png"))
        page.get_by_role("button",name="暂停",exact=True).tap()
        expect(page.get_by_role("button",name="继续",exact=True)).to_be_visible()
        timer = page.locator("#timer").inner_text()
        page.wait_for_timeout(1100)
        assert page.locator("#timer").inner_text() == timer
        page.get_by_role("button",name="继续",exact=True).tap()
        page.get_by_role("button",name="返回工坊").tap()
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        page.get_by_role("button",name="开赛预览").tap()
        expect(page.locator("canvas")).to_have_attribute("data-art-state", "ready")
        page.get_by_role("button",name="加速 发送指令").tap()
        expect(page.get_by_role("status")).to_contain_text("已接收加速指令 #1")
        assert not errors and not failures, (errors,failures)
        production.append({"viewport":f"{w}x{h}","home":home,"match":match,"artState":"ready","artMissing":0,"previewNoInventedEffects":True,"errors":errors})
        page.close()

    page = browser.new_page(viewport={"width":390,"height":844}, device_scale_factor=1, is_mobile=True,has_touch=True)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(os.environ.get("DEV_URL","http://127.0.0.1:4184/"),wait_until="networkidle")
    page.evaluate("""async () => {
      const {createArenaRenderer}=await import('/src/render/arena.ts');
      const {createPreviewConfig}=await import('/src/content/catalog/preview.ts');
      const {previewKernel}=await import('/src/core/previewKernel.ts');
      document.body.innerHTML='<main style="padding:14px;background:#f9ebd1;color:#302e2d;min-height:100vh"><p style="font:700 15px system-ui;margin:8px 0">A03 · independent render fixture</p><p style="font-size:12px;margin:6px 0 18px">Synthetic immutable frames · NOT a rule simulation</p><canvas id="fixture" style="display:block;width:100%;height:440px;border-radius:12px"></canvas></main>';
      const canvas=document.querySelector('#fixture');
      const conf=createPreviewConfig('fixture');
      const initial=previewKernel.initialize(conf);
      const renderer=createArenaRenderer(canvas,conf.actors,undefined,{reducedMotion:false});
      const actors=initial.actors.map((a,i)=>({...a,position:{x:i?224:136,y:220},heading:i?Math.PI:0,
        velocity:{x:0,y:0},boostUntil:0,shieldUntil:0}));
      const frame={tick:20,arena:conf.arena,actors,events:[]};
      renderer.update(frame);
      window.fixture={conf,renderer,canvas,frame,actors,createArenaRenderer};
    }""")
    expect(page.locator('#fixture')).to_have_attribute("data-art-state","ready")
    page.screenshot(path=str(evidence/"fixture_idle.png"))
    checks=page.evaluate("""() => {
      const {renderer,canvas,frame,actors}=window.fixture;
      const base=canvas.toDataURL();
      const commandAccepted={...frame,events:[{kind:'commandAccepted',tick:20,command:{actorId:'player',tick:20,seq:1,kind:'boost'}}]};
      renderer.update(commandAccepted); const acceptedIsIdle=canvas.toDataURL()===base;
      const boost={...frame,tick:21,actors:actors.map((a,i)=>i===0?{...a,boostUntil:50}:a),events:[]};
      const before=JSON.stringify(boost);renderer.update(boost);const immutable=JSON.stringify(boost)===before;
      const boostedChanged=canvas.toDataURL()!==base;
      const shieldHit={...boost,tick:22,actors:boost.actors.map((a,i)=>i===1?{...a,shieldUntil:50}:a),events:[
        {kind:'contact',tick:22,actors:['player','rival'],intensity:'heavy',position:{x:180,y:220}},
        {kind:'shieldBlocked',tick:22,actorId:'rival',sourceActorId:'player'},
        {kind:'durabilityChanged',tick:22,actorId:'player',delta:-5}]};
      renderer.update(shieldHit);const effect=canvas.toDataURL();renderer.update(shieldHit);
      window.fixture.shieldHit=shieldHit;
      return {acceptedIsIdle,immutable,boostedChanged,contactChanged:effect!==base,duplicateStable:canvas.toDataURL()===effect};
    }""")
    assert all(checks.values()),checks
    page.screenshot(path=str(evidence/"fixture_contact_shield_boost.png"))
    fixture=page.evaluate("""async () => {
      const {renderer,canvas,frame,actors,shieldHit,createArenaRenderer,conf}=window.fixture;
      renderer.update({...frame,tick:100,events:[]});
      const expired=canvas.toDataURL(); renderer.update({...frame,tick:101,events:[]});
      const expiryStable=canvas.toDataURL()===expired;
      const durations=[];
      for(let i=0;i<300;i++){
        const t=performance.now();
        renderer.update({...frame,tick:102+i,actors:actors.map((a,j)=>({...a,position:{x:180+Math.cos(i/27+j*Math.PI)*75,y:220+Math.sin(i/27+j*Math.PI)*100},heading:i/27+j*Math.PI/2}))});
        durations.push(performance.now()-t);
      }
      // Read one pixel to flush final draw; per-update measurements are CPU/API time, not FPS.
      canvas.getContext('2d').getImageData(0,0,1,1);
      const ordered=durations.slice().sort((a,b)=>a-b);
      const stats={meanMs:durations.reduce((a,b)=>a+b,0)/durations.length,p95Ms:ordered[Math.floor(.95*ordered.length)],maxMs:Math.max(...durations)};
      const after=canvas.toDataURL();renderer.close();renderer.update(shieldHit);const closedStable=canvas.toDataURL()===after;
      const reduced=createArenaRenderer(canvas,conf.actors,undefined,{reducedMotion:true});reduced.update(shieldHit);
      for(let i=0;i<30&&canvas.dataset.artState!=='ready';i++)await new Promise(r=>requestAnimationFrame(r));
      const reducedReady=canvas.dataset.artState==='ready';
      const reducedImage=canvas.toDataURL(); reduced.close();
      return {expiryStable,closedStable,reducedReady,benchmark:stats,updates:durations.length,reducedRendered:reducedImage!==after};
    }""")
    assert fixture["expiryStable"] and fixture["closedStable"] and fixture["reducedReady"] and fixture["reducedRendered"],fixture
    assert not errors,errors
    fixture["eventChecks"]=checks;fixture["pageErrors"]=errors
    page.screenshot(path=str(evidence/"fixture_reduced_motion.png"))
    browser.close()
(evidence/"renderer-browser.json").write_text(json.dumps({"chromium":version,"production":production,"fixture":fixture},ensure_ascii=False,indent=2))
print(json.dumps({"chromium":version,"viewports":[r["viewport"] for r in production],"fixture":fixture},ensure_ascii=False))
