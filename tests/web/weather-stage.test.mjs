import assert from "node:assert/strict";
import test from "node:test";
import { conditions, period } from "../../web/avatar-preview/weather-stage.mjs";

test("weather codes map to the documented condition buckets", () => {
  assert.deepEqual(conditions(0), ["clear", "晴"]);
  assert.deepEqual(conditions(2), ["cloudy", "多云"]);
  assert.deepEqual(conditions(45), ["fog", "雾"]);
  assert.deepEqual(conditions(71), ["snow", "雪"]);
  assert.deepEqual(conditions(61), ["rain", "雨"]);
  assert.deepEqual(conditions(95), ["rain", "雷雨"]);
  assert.deepEqual(conditions(4), ["unknown", "暂无天气"]);
});

test("period boundaries handle night, dawn, day and sunset", () => {
  assert.equal(period(0, 390, 1110), "night");
  assert.equal(period(390, 390, 1110), "dawn");
  assert.equal(period(600, 390, 1110), "day");
  assert.equal(period(1050, 390, 1110), "sunset");
  assert.equal(period(1140, 390, 1110), "night");
});
