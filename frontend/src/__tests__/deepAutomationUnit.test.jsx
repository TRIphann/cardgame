// Deep-automation unit suite (locked by the 5-day scheduled workflow).
// Covers the pure data contracts that sit under every E2E flow: room
// normalization (REST + SignalR shapes), HandArc interaction semantics,
// and modal focus-trap behaviour. These tests must stay green even when
// the browser suite is skipped — they are the fast safety net.
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import {
  normalizeRoom,
  normalizeRestRoom,
} from "@shared/realtime/roomNormalize.js";
import { HandArc } from "@pages/game/HandArc.jsx";
import { useModalA11y } from "@shared/hooks/useModalA11y.js";

describe("deep: normalizeRoom (SignalR PascalCase payload)", () => {
  const signalrRoom = () => ({
    Id: "room-1",
    Code: "ABC234",
    HostId: "m-host",
    Status: "playing",
    Members: [
      { Id: "m-host", Name: "Alice", IsHost: true, IsReady: true, IsBot: false },
      { Id: "m-bob", Name: "Bob", IsHost: false, IsReady: true, IsBot: false },
      { Id: "m-bot", Name: "Bot", IsHost: false, IsReady: true, IsBot: true },
    ],
    GameState: {
      CurrentTurnMemberId: "m-host",
      AttackCounter: 0,
      HandCounts: { "m-host": 99 },
      Hands: {
        "m-host": ["skip", "defuse"],
        "m-bob": ["attack"],
        "m-bot": [],
      },
      Alive: { "m-host": true, "m-bob": true, "m-bot": true },
      TurnTimeLimitSec: 10,
      DiscardCount: 2,
    },
  });

  it("maps members to camelCase and preserves order", () => {
    const out = normalizeRoom(signalrRoom(), "m-host");
    expect(out.members.map((m) => m.id)).toEqual(["m-host", "m-bob", "m-bot"]);
    expect(out.members[0]).toMatchObject({ name: "Alice", isHost: true });
  });

  it("recomputes handCounts from Hands (stale HandCounts ignored)", () => {
    const out = normalizeRoom(signalrRoom(), "m-host");
    expect(out.gameState.handCounts).toEqual({
      "m-host": 2,
      "m-bob": 1,
      "m-bot": 0,
    });
  });

  it("populates myHand for the viewer", () => {
    const out = normalizeRoom(signalrRoom(), "m-bob");
    expect(out.myHand).toEqual(["attack"]);
  });

  it("falls back to the first human hand when viewerId is unknown", () => {
    const out = normalizeRoom(signalrRoom(), undefined);
    expect(out.myHand).toEqual(["skip", "defuse"]);
    expect(out._viewerId).toBe("m-host");
  });

  it("returns null for null/undefined input", () => {
    expect(normalizeRoom(null, "x")).toBeNull();
    expect(normalizeRoom(undefined, "x")).toBeNull();
  });

  it("drops error envelopes instead of returning a fake room", () => {
    expect(normalizeRoom({ code: "room_not_found" }, "x")).toBeNull();
    expect(normalizeRoom({ message: "boom" }, "x")).toBeNull();
  });

  it("passes through already-camelCase REST payloads untouched", () => {
    const rest = { id: "r2", members: [{ id: "m1" }] };
    expect(normalizeRoom(rest, "m1")).toBe(rest);
  });

  it("tolerates a SignalR room with no GameState", () => {
    const room = signalrRoom();
    delete room.GameState;
    const out = normalizeRoom(room, "m-host");
    expect(out.gameState).toBeNull();
    expect(out.members).toHaveLength(3);
  });
});

describe("deep: normalizeRestRoom (REST DTO shape)", () => {
  const restRoom = () => ({
    Id: "room-9",
    Code: "XYZ789",
    HostId: "m-host",
    Status: "playing",
    Members: [
      { Id: "m-host", Name: "Alice", IsHost: true, IsReady: true },
      { Id: "m-bob", Name: "Bob", IsHost: false, IsReady: true },
    ],
    MyHand: ["future", "nope"],
    GameState: {
      CurrentTurnMemberId: "m-bob",
      HandCounts: { "m-host": 2, "m-bob": 1 },
      Hands: { "m-host": ["future", "nope"], "m-bob": ["skip"] },
      TurnTimeLimitSec: 0,
    },
  });

  it("converts PascalCase members and keeps MyHand authoritative", () => {
    const out = normalizeRestRoom(restRoom(), "m-host");
    expect(out.id).toBe("room-9");
    expect(out.myHand).toEqual(["future", "nope"]);
    expect(out._viewerId).toBe("m-host");
    expect(out.members[1].hand).toEqual(["skip"]);
  });

  it("defaults turnTimeLimitSec to the unified 10s rule when backend sends 0", () => {
    const out = normalizeRestRoom(restRoom(), "m-host");
    expect(out.gameState.turnTimeLimitSec).toBe(10);
  });

  it("returns null for empty input", () => {
    expect(normalizeRestRoom(null, "m")).toBeNull();
    expect(normalizeRestRoom(undefined, "m")).toBeNull();
  });

  it("passes through already-camelCase payloads", () => {
    const camel = { id: "r", members: [] };
    expect(normalizeRestRoom(camel, "m")).toBe(camel);
  });
});

describe("deep: HandArc interaction", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("renders one labelled button per card with data-card-key", () => {
    render(<HandArc hand={["skip", "attack", "defuse"]} onSelectCard={() => {}} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.dataset.cardKey)).toEqual([
      "skip",
      "attack",
      "defuse",
    ]);
    for (const b of buttons) expect(b.getAttribute("aria-label")).toBeTruthy();
  });

  it("empty hand renders the empty state, not zero buttons", () => {
    render(<HandArc hand={[]} onSelectCard={() => {}} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(/Không có lá nào/)).toBeInTheDocument();
  });

  it("clicking a card reports its index and key (middle card included)", () => {
    const seen = [];
    render(
      <HandArc
        hand={["skip", "attack", "skip"]}
        onSelectCard={(idx, key) => seen.push([idx, key])}
      />,
    );
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    fireEvent.click(buttons[2]);
    expect(seen).toEqual([
      [1, "attack"],
      [2, "skip"],
    ]);
  });

  it("selectedIndex marks exactly one card selected", () => {
    render(
      <HandArc hand={["skip", "attack"]} selectedIndex={1} onSelectCard={() => {}} />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons[0].className).not.toContain("hand-card--selected");
    expect(buttons[1].className).toContain("hand-card--selected");
  });

  it("focus reveals the tooltip (keyboard parity with hover)", () => {
    render(<HandArc hand={["future"]} onSelectCard={() => {}} />);
    const card = screen.getByRole("button");
    const tip = card.querySelector(".hand-card__tooltip");
    expect(tip.className).not.toContain("hand-card__tooltip--visible");
    fireEvent.focus(card);
    expect(tip.className).toContain("hand-card__tooltip--visible");
    fireEvent.blur(card);
    expect(tip.className).not.toContain("hand-card__tooltip--visible");
  });

  it("duplicate keys keep stable occurrence identities (no remount churn)", () => {
    const { rerender } = render(
      <HandArc hand={["skip", "skip", "skip"]} onSelectCard={() => {}} />,
    );
    const first = screen.getAllByRole("button")[0];
    rerender(<HandArc hand={["skip", "skip"]} onSelectCard={() => {}} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    // Same DOM node for the surviving first occurrence.
    expect(screen.getAllByRole("button")[0]).toBe(first);
  });
});

function ModalProbe({ onEscape }) {
  const ref = useRef(null);
  useModalA11y(ref, { onEscape });
  return (
    <div ref={ref} role="dialog" aria-label="probe">
      <button type="button">First</button>
      <button type="button">Last</button>
    </div>
  );
}

describe("deep: useModalA11y focus trap", () => {
  it("auto-focuses the first focusable element on mount", () => {
    render(<ModalProbe onEscape={() => {}} />);
    expect(document.activeElement.textContent).toBe("First");
  });

  it("Escape invokes onEscape exactly once per keydown", () => {
    let calls = 0;
    render(<ModalProbe onEscape={() => calls++} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(calls).toBe(1);
  });

  it("Tab from the last element wraps to the first (and Shift+Tab wraps back)", () => {
    render(<ModalProbe onEscape={() => {}} />);
    const [first, last] = screen.getAllByRole("button");
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    first.focus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("Tab in the middle is left alone (no forced trap mid-list)", () => {
    render(<ModalProbe onEscape={() => {}} />);
    const [first] = screen.getAllByRole("button");
    first.focus();
    fireEvent.keyDown(first, { key: "Tab" });
    // jsdom has no default tab order; the trap must NOT yank focus to Last.
    expect(document.activeElement).toBe(first);
  });
});
