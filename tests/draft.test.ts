// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang
import { describe, expect, it } from "vitest";
import { draftAge } from "../src/ui/draft";

describe("the age shown with a kept figure", () => {
  it("reads as minutes, then hours, then a date", () => {
    const now = Date.UTC(2026, 10, 30, 12);
    expect(draftAge(now - 20_000, now)).toBe("just now");
    expect(draftAge(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(draftAge(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(draftAge(now - 3 * 86_400_000, now)).toMatch(/2026/);
  });
});
