// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { exchange, MAX_STEPS, type AssistantEvent, type MessagesClient } from "../src/agent/assistant";
import type { Page } from "../src/agent/tools";
import type { PartId } from "../src/ui/journals";

const page = (calls: unknown[][], share: PartId = "1"): Page => ({
  hasStructure: () => true,
  describe: () => ({ file: "x.cif", format: "CIF", cell: "a = 10.4", elements: [], bonds: [], pairs: [{ between: "Nb–Nb", distances: [3.01, 3.07, 4.32] }], cells: "", view: "", canvas: "", journal: "", moments: "none", angles: "", orbitals: "none", settings: {} }),
  applySettings: () => [],
  setElement: () => null,
  addBonds: (a, b, d) => (calls.push(["add", a, b, d]), null),
  changeBonds: (p, c) => (calls.push(["change", p, c]), null),
  removeBonds: () => null,
  setView: () => null,
  setCells: () => null,
  useJournal: (r) => (calls.push(["journal", r]), { applied: "" }),
  journalShare: () => share,
  setMoments: () => ({ applied: "" }),
  clearMoments: () => null,
  markAngles: () => ({ applied: "" }),
  clearAngles: () => null,
  saveStructure: () => ({ applied: "" }),
  setOrbitals: () => ({ applied: "" }),
  removeOrbitals: () => null,
});

/** A model that answers from a script, and records what it was sent. */
function scripted(replies: Anthropic.ContentBlock[][]) {
  const sent: Anthropic.MessageCreateParamsNonStreaming[] = [];
  let i = 0;
  const client: MessagesClient = {
    messages: {
      stream: (params) => {
        sent.push(structuredClone(params));
        const content = replies[Math.min(i++, replies.length - 1)]!;
        const message = { id: `m${i}`, type: "message", role: "assistant", model: "fake", content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } as unknown as Anthropic.Message;
        return { finalMessage: async () => message };
      },
    },
  };
  return { client, sent };
}
const tool = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input }) as unknown as Anthropic.ContentBlock;
const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as Anthropic.ContentBlock;

describe("an exchange with the assistant", () => {
  it("carries out the model's tool calls on the page and sends each answer back, until it answers in words", async () => {
    const calls: unknown[][] = [];
    const { client, sent } = scripted([
      [tool("t1", "describe_figure", {})],
      [tool("t2", "add_bonds", { between: "Nb-Nb", up_to: 3.2 }), tool("t3", "change_bonds", { between: "Nb-Nb", fill_triangles: true, triangle_colour: "#2f6fd6" })],
      [text("Done: Nb–Nb bonds up to 3.2 Å with their triangles filled in blue (Structure › Bonds, Visual › Bonds).")],
    ]);
    const events: AssistantEvent[] = [];
    const history = await exchange(client, "fake", [], "Show the Nb4 clusters in blue", page(calls), (e) => events.push(e));
    expect(calls).toEqual([
      ["add", "Nb", "Nb", 3.2],
      ["change", "Nb-Nb", { fillTriangles: true, triangleColour: "#2f6fd6" }],
    ]);
    expect(sent.length).toBe(3);
    expect(sent[0]!.tools!.map((t) => (t as { name: string }).name)).toContain("describe_figure");
    // Each tool call's answer is in the next request, matched by id.
    const lastSent = sent[2]!.messages[sent[2]!.messages.length - 1]!;
    expect((lastSent.content as { tool_use_id: string }[]).map((r) => r.tool_use_id)).toEqual(["t2", "t3"]);
    expect(events.filter((e) => e.kind === "tool").map((e) => (e as { name: string }).name)).toEqual(["describe_figure", "add_bonds", "change_bonds"]);
    expect(events[events.length - 1]).toEqual({ kind: "text", text: "Done: Nb–Nb bonds up to 3.2 Å with their triangles filled in blue (Structure › Bonds, Visual › Bonds)." });
    // The conversation goes on from here: user, assistant, results, assistant, results, assistant.
    expect(history.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
  });

  it("stops after MAX_STEPS calls and still answers every call, so the conversation can go on", async () => {
    const { client } = scripted([[tool("loop", "describe_figure", {})]]);
    const events: AssistantEvent[] = [];
    const history = await exchange(client, "fake", [], "loop", page([]), (e) => events.push(e));
    expect(events.filter((e) => e.kind === "tool").length).toBe(MAX_STEPS);
    expect(events[events.length - 1]!.kind).toBe("stopped");
    const last = history[history.length - 1]!;
    expect(last.role).toBe("user");
    expect((last.content as { is_error: boolean }[])[0]!.is_error).toBe(true);
  });

  it("a reply with no words and no tool call (all in its thinking) is asked once for the answer in words", async () => {
    const thinking = { type: "thinking", thinking: "the answer is...", signature: "" } as unknown as Anthropic.ContentBlock;
    const { client, sent } = scripted([[thinking], [text("I can change colours (Visual › Atoms).")]]);
    const events: AssistantEvent[] = [];
    await exchange(client, "fake", [], "What can you do?", page([]), (e) => events.push(e));
    expect(sent.length).toBe(2);
    expect(events.filter((e) => e.kind === "text").map((e) => (e as { text: string }).text)).toEqual(["I can change colours (Visual › Atoms)."]);
    // Asked once only: a second empty reply ends the exchange.
    const again = scripted([[thinking]]);
    await exchange(again.client, "fake", [], "x", page([]), () => undefined);
    expect(again.sent.length).toBe(2);
  });

  it("says plainly when the model answered without changing anything", async () => {
    const { client } = scripted([[tool("t1", "describe_figure", {})], [text("I have changed the colour to blue.")]]);
    const events: AssistantEvent[] = [];
    await exchange(client, "fake", [], "Make the arrows blue", page([]), (e) => events.push(e));
    expect(events[events.length - 1]).toEqual({ kind: "stopped", reason: "Nothing on the figure was changed." });
  });

  it("stops at once when the user stops it", async () => {
    const { client, sent } = scripted([[text("never")]]);
    const controller = new AbortController();
    controller.abort();
    const events: AssistantEvent[] = [];
    await exchange(client, "fake", [], "x", page([]), (e) => events.push(e), controller.signal);
    expect(sent.length).toBe(0);
    expect(events).toEqual([{ kind: "stopped", reason: "Stopped." }]);
  });

  it("Ask mode: each change waits for the user; a declined change is not made and the model is told; looking is never asked", async () => {
    const calls: unknown[][] = [];
    const { client, sent } = scripted([
      [tool("t1", "describe_figure", {})],
      [tool("t2", "add_bonds", { between: "Nb-Nb", up_to: 3.2 }), tool("t3", "change_bonds", { between: "Nb-Nb", colour: "#2f6fd6" })],
      [text("I added the Nb–Nb bonds; the blue colour was declined.")],
    ]);
    const asked: string[] = [];
    const events: AssistantEvent[] = [];
    await exchange(client, "fake", [], "Nb–Nb bonds in blue", page(calls), (e) => events.push(e), undefined, async (c) => {
      asked.push(c.words);
      return c.name === "add_bonds";
    });
    expect(asked).toEqual(["add bonds: between Nb-Nb, up to 3.2", "change bonds: between Nb-Nb, colour #2f6fd6"]);
    expect(calls).toEqual([["add", "Nb", "Nb", 3.2]]);
    const results = (sent[2]!.messages.at(-1)!.content as { content: string }[]).map((r) => r.content);
    expect(results[1]).toMatch(/declined/);
    expect(events.some((e) => e.kind === "working" && e.what === "Thinking…")).toBe(true);
    expect(events.some((e) => e.kind === "tool" && e.result.startsWith("Declined: change bonds"))).toBe(true);
  });

  it("use_journal stays at full width unless the user's message asks for a share (the user's rule, 2026-12-01)", async () => {
    const run = async (ask: string, share: PartId = "1") => {
      const calls: unknown[][] = [];
      const { client, sent } = scripted([[tool("j", "use_journal", { journal: "Physical Review B", width: "1/2" })], [text("Done.")]]);
      await exchange(client, "fake", [], ask, page(calls, share), () => {});
      const answer = JSON.stringify(sent[1]!.messages.at(-1));
      return { calls, answer };
    };
    const unasked = await run("Size the figure for PRB");
    expect(unasked.calls).toEqual([["journal", { journal: "Physical Review B", width: "full" }]]);
    expect(unasked.answer).toMatch(/Kept at full width/);
    const asked = await run("Size the figure for PRB, half width");
    expect(asked.calls).toEqual([["journal", { journal: "Physical Review B", width: "1/2" }]]);
    expect(asked.answer).not.toMatch(/Kept at full width/);
    // Half asked for in an earlier message: the figure is at 1/2, and the model passes 1/2 again with a new journal.
    const earlier = await run("switch to PRB", "1/2");
    expect(earlier.calls).toEqual([["journal", { journal: "Physical Review B", width: "1/2" }]]);
    expect(earlier.answer).not.toMatch(/Kept at/);
  });
});
