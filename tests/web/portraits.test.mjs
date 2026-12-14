import assert from "node:assert/strict";
import test from "node:test";
import { cropBounds } from "../../web/avatar-preview/photo-editor.mjs";
import { faces } from "../../web/avatar-preview/sculpt.mjs";
import { loadResource, makeEditor, restore, recipe, starter } from "../../web/avatar-preview/human.mjs";
import { existsSync } from "node:fs";
import { framing, mouthGap, savedPreset, paintCharacter } from "../../web/avatar-preview/portraits.mjs";
import { readFileSync } from "node:fs";

test("only known bundled appearances survive reload", () => {
  for (const id of ["he", "yu", "qiu", "psyche", "lin", "tang", "custom"]) assert.equal(savedPreset(id), id);
  for (const id of [null, "photo", "constructor", "https://example.com/a", ""]) {
    assert.equal(savedPreset(id), "psyche");
  }
});

test("mouth stays within range and closes on interruption", () => {
  assert.equal(mouthGap({ state: "interrupted", mouthLevel: 1 }), 0);
  assert.equal(mouthGap({ mouthLevel: -1 }), 0);
  assert.equal(mouthGap({ mouth: "wide", mouthLevel: 0 }), 0);
  assert.equal(mouthGap({ mouthLevel: .47 }), .47);
  assert.equal(mouthGap({ mouth: "round" }), .72);
  assert.equal(mouthGap({ mouthLevel: 2 }), 1);
});

test("portrait crop covers the output even after extreme dragging", () => {
  for (const [w, h] of [[440, 1200], [1200, 440], [1024, 1024], [768, 960]]) {
    for (const z of [1, 1.15, 3.5]) {
      for (const d of [-10000, 0, 10000]) {
        const b = cropBounds(w, h, z, d, -d);
        assert.ok(b.x <= .001 && b.y <= .001);
        assert.ok(b.x + b.w >= 767.99 && b.y + b.h >= 959.99);
        assert.ok(Math.abs(b.w / b.h - w / h) < .00001);
      }
    }
  }
});

test("all character art is local and has separate animated eyes and mouth", () => {
  for (const id of ["he", "yu", "qiu"]) {
    const svg = readFileSync(new URL("../../web/avatar-preview/characters/" + id + ".svg", import.meta.url), "utf8");
    assert.match(svg, /Pablo Stanley/);
    assert.doesNotMatch(svg, /<script|<image|translate\(76 90\)|translate\(78 134\)/);
  }
  function draw(pose) {
    const shapes = [];
    const context = new Proxy({ canvas: { width: 1086, height: 1448 } }, {
      get(obj, key) { return obj[key] ?? ((...args) => shapes.push([key, ...args])); },
    });
    paintCharacter(context, {}, pose);
    return shapes;
  }
  assert.notDeepEqual(draw({}), draw({ eyelid: "closed" }));
  assert.notDeepEqual(draw({}), draw({ mouthLevel: .5 }));
  assert.notDeepEqual(draw({}), draw({ expression: "concern" }));
});

test("lens keeps hair in frame and places eyes near the same height", () => {
  for (const [base, face] of Object.entries(faces)) {
    const near = framing(base, 72);
    const far = framing(base, 0);
    assert.ok(far.top + far.height >= 100);
    assert.ok(near.height > far.height * 1.6);
    assert.ok(near.top + near.height * face.y / 1448 > 35);
    assert.ok(near.top + near.height * face.y / 1448 < 42);
    assert.ok(framing(base, 100).top + framing(base, 100).height * face.chin / 1448 < 86);
  }
});

const root = new URL("../../web/avatar-preview/forge/human/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", root)));
const editor = makeEditor(manifest);

test("3D loading retries transient failures once, without retrying missing assets", async () => {
  for (const scenario of [503, "disconnect", "broken-body"]) {
    let calls = 0;
    const blob = await loadResource("/local", async (_, opts) => {
      assert.equal(opts.mode, "same-origin");
      assert.equal(opts.redirect, "error");
      if (++calls === 2) return new Response("loaded");
      if (scenario === "disconnect") throw Error();
      if (scenario === "broken-body") return { ok:true, blob:async () => { throw Error(); } };
      return new Response(null, { status:scenario });
    });
    assert.equal(await blob.text(), "loaded");
    assert.equal(calls, 2);
  }
  for (const status of [404, 500]) {
    let calls = 0;
    await assert.rejects(loadResource("/local", async () => {
      calls++;
      return new Response(null, { status });
    }));
    assert.equal(calls, status === 404 ? 1 : 2);
  }
});

test("3D library ships all active meshes, materials, eyes and thumbnails locally", () => {
  const check = file => assert.ok(existsSync(new URL(file, root)), file);
  check(manifest.body.file);
  check(manifest.shapes.file);
  for (const p of manifest.proxies) {
    for (const f of [p.file, p.preview, p.texture].filter(Boolean)) check(f);
  }
  for (const skin of manifest.skins) check("skins/" + skin.id + "_1k.webp");
  for (const eye of manifest.eyes) check("eyes/" + eye + ".webp");
  assert.equal(editor.allowed.hair.length, 19);
  assert.equal(editor.allowed.outfit.length, 33);
  assert.equal(editor.allowed.eyebrows.length, 12);
  assert.equal(editor.allowed.eyes.length, 9);
  assert.equal(editor.sections.find(g => g.id === "skin").controls[0].options.length, 13);
});

test("both independent 3D characters support the entire hair catalog, clothes and face controls", () => {
  for (const male of [false, true]) {
    const base = starter(editor, male);
    assert.equal(base.gender, Number(male));
    for (const section of editor.sections) for (const control of section.controls) {
      const ids = control.kind === "slider" ? [control.max] : control.kind === "color"
        ? control.colors : control.options.map(item => item.id);
      for (const value of ids) {
        const config = editor.normalize(control.apply(base, value));
        const result = restore(editor, JSON.parse(JSON.stringify(recipe(editor, config))));
        assert.equal(control.value(result), control.value(config), section.id + "." + control.id + "=" + value);
        assert.ok(result.clothes.some(id => editor.allowed.outfit.includes(id)));
      }
    }
  }
});

test("saved recipes cannot supply asset URLs or unbounded numbers", () => {
  const c = restore(editor, { "hair.style": "http://example.org/x", "hair.color": "bad",
    "outfit.style":null, "body.age":1000, "face.jaw":Infinity, male:"bad", photo:"image" });
  assert.deepEqual(recipe(editor,c), recipe(editor,starter(editor,false)));
});
