import assert from "node:assert/strict";
import test from "node:test";

import { isFEMisc, isWS } from "../make/helpers/unicode-kind.mjs";

test("Latin presentation forms use the non-overriding Western subset", () => {
  for (const c of "ﬀﬁﬂﬃﬄﬅﬆ") {
    assert.ok(isWS(c.codePointAt(0)), c);
  }
});

test("Western marks and letterlike symbols can fall back to the regional font", () => {
  for (const cp of [0x20de, 0x210a]) {
    assert.ok(isWS(cp));
    assert.ok(!isFEMisc(cp));
  }
});

test("Regional punctuation keeps its override priority", () => {
  for (const c of "·“”。，（）！？") {
    assert.ok(!isWS(c.codePointAt(0)), c);
  }
});
