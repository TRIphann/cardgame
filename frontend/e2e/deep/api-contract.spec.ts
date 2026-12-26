import { test, expect } from '@playwright/test';

/**
 * Deep API-contract automation (scheduled every 5 days — see
 * .github/workflows/deep-automation.yml).
 *
 * Drives the REAL REST surface via the APIRequestContext (no UI): room
 * lifecycle, validation/domain error codes + HTTP status mapping,
 * snapshot/marketing of hands, sequential + parallel abuse, and
 * idempotent/no-op safety of leave & heartbeat.
 *
 * Error contract (DomainExceptionMiddleware):
 *   invalid_name 400 · invalid_code 400 · room_full 409 · not_host 403
 *   member_not_found 404 · room_not_found 404 · cannot_kick_host 400
 *   not_your_turn 403 · action_pending 409 · game_already_started 409
 *   cannot_start 400
 */

const API_URL = process.env.ARCANA_API_BASE_URL || 'http://localhost:5000';

test.describe.configure({ retries: 1 });

test.describe('Deep API contract — validation & domain errors', () => {
  test('create room: blank / whitespace / missing name is rejected (no 500)', async ({ request }) => {
    for (const body of [{ hostName: '' }, { hostName: '   ' }, {}, { hostName: null }]) {
      const res = await request.post(`${API_URL}/api/rooms`, { data: body });
      expect(res.status(), JSON.stringify(body)).toBeLessThan(500);
      expect(res.status()).toBeGreaterThanOrEqual(400);
    }
  });

  test('create room: success payload shape is stable', async ({ request }) => {
    const name = `Deep${Date.now()}`;
    const res = await request.post(`${API_URL}/api/rooms`, { data: { hostName: name } });
    expect(res.ok()).toBeTruthy();
    const room = await res.json();
    expect(room.id).toBeTruthy();
    expect(room.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(room.status).toBe('waiting');
    expect(room.hostName).toBe(name);
    expect(room.members).toHaveLength(1);
    expect(room.members[0]).toMatchObject({ name, isHost: true });
    expect(room.hostId).toBe(room.members[0].id);
    expect(room.maxPlayers).toBeGreaterThanOrEqual(3);
  });

  test('create room: names are trimmed and unicode names survive round-trip', async ({ request }) => {
    const res = await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: '  Nguyễn Văn Ả 🚀  ' },
    });
    expect(res.ok()).toBeTruthy();
    const room = await res.json();
    expect(room.hostName).toBe('Nguyễn Văn Ả 🚀');
    const snap = await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`);
    expect(snap.ok()).toBeTruthy();
    expect((await snap.json()).members[0].name).toBe('Nguyễn Văn Ả 🚀');
  });

  test('join: unknown / malformed codes never 500', async ({ request }) => {
    for (const code of ['!!!!!!', 'abc', '', 'ZZZZZZ-not-real', '12345', 'I0O1AA']) {
      const res = await request.post(`${API_URL}/api/rooms/join`, {
        data: { code, playerName: 'Probe' },
      });
      expect(res.status(), `code=${code}`).toBeLessThan(500);
      expect(res.status()).toBeGreaterThanOrEqual(400);
    }
  });

  test('join: blank player name is rejected', async ({ request }) => {
    const created = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'HostJoin' },
    })).json();
    const res = await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: created.code, playerName: '   ' },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.Code ?? body.code ?? body.error ?? '').toContain('invalid_name');
  });

  test('join: duplicate display names get distinct member ids', async ({ request }) => {
    const created = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'HostTwin' },
    })).json();
    const j1 = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: created.code, playerName: 'Twin' },
    })).json();
    const j2 = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: created.code, playerName: 'Twin' },
    })).json();
    const twins = j2.members.filter((m: any) => m.name === 'Twin');
    expect(twins).toHaveLength(2);
    expect(new Set(twins.map((m: any) => m.id)).size).toBe(2);
    expect(j1.members.some((m: any) => m.name === 'Twin')).toBeTruthy();
  });

  test('snapshot: unknown room is 404 room_not_found; malformed id never 500', async ({ request }) => {
    const res = await request.get(`${API_URL}/api/rooms/does-not-exist-12345/snapshot`);
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain('room_not_found');

    const weird = await request.get(`${API_URL}/api/rooms/%2F%2Fevil/snapshot`);
    expect(weird.status()).toBeLessThan(500);
  });

  test('heartbeat: known member 204; unknown member 404; unknown room does not 500', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'HbHost' },
    })).json();

    const ok = await request.post(`${API_URL}/api/rooms/${room.id}/heartbeat`, {
      data: { memberId: room.hostId },
    });
    expect([200, 204]).toContain(ok.status());

    const unknownMember = await request.post(`${API_URL}/api/rooms/${room.id}/heartbeat`, {
      data: { memberId: 'ghost-member' },
    });
    expect(unknownMember.status()).toBe(404);

    const unknownRoom = await request.post(`${API_URL}/api/rooms/nope-404/heartbeat`, {
      data: { memberId: 'x' },
    });
    expect(unknownRoom.status()).toBeLessThan(500);
  });

  test('ready: host cannot toggle own ready (not_host 403); member can; ghost member 404', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'ReadyHost' },
    })).json();
    const joined = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'ReadyP2' },
    })).json();
    const p2 = joined.members.find((m: any) => m.name === 'ReadyP2');

    const hostRes = await request.post(`${API_URL}/api/rooms/${room.id}/ready`, {
      data: { memberId: room.hostId, isReady: true },
    });
    expect(hostRes.status()).toBe(403);
    expect(JSON.stringify(await hostRes.json())).toContain('not_host');

    const on = await request.post(`${API_URL}/api/rooms/${room.id}/ready`, {
      data: { memberId: p2.id, isReady: true },
    });
    expect(on.ok()).toBeTruthy();
    expect((await on.json()).isReady).toBe(true);

    const off = await request.post(`${API_URL}/api/rooms/${room.id}/ready`, {
      data: { memberId: p2.id, isReady: false },
    });
    expect((await off.json()).isReady).toBe(false);

    const ghost = await request.post(`${API_URL}/api/rooms/${room.id}/ready`, {
      data: { memberId: 'ghost', isReady: true },
    });
    expect(ghost.status()).toBe(404);
  });

  test('kick: non-host cannot kick; host cannot kick self; ghost room fails cleanly', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'KickHost' },
    })).json();
    const joined = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'Kickee' },
    })).json();
    const kickee = joined.members.find((m: any) => m.name === 'Kickee');

    const asGuest = await request.post(`${API_URL}/api/rooms/${room.id}/kick`, {
      data: { hostId: kickee.id, targetMemberId: room.hostId },
    });
    expect(asGuest.status()).toBeGreaterThanOrEqual(400);
    expect(asGuest.status()).toBeLessThan(500);

    const selfKick = await request.post(`${API_URL}/api/rooms/${room.id}/kick`, {
      data: { hostId: room.hostId, targetMemberId: room.hostId },
    });
    expect(selfKick.status()).toBeLessThan(500);
    expect(selfKick.status()).toBeGreaterThanOrEqual(400);

    const ok = await request.post(`${API_URL}/api/rooms/${room.id}/kick`, {
      data: { hostId: room.hostId, targetMemberId: kickee.id },
    });
    expect(ok.ok()).toBeTruthy();
    expect((await ok.json()).members.map((m: any) => m.id)).not.toContain(kickee.id);

    const ghostRoom = await request.post(`${API_URL}/api/rooms/ghost-room/kick`, {
      data: { hostId: 'h', targetMemberId: 't' },
    });
    expect(ghostRoom.status()).toBeLessThan(500);
  });

  test('start: needs >=3 players, only host, cannot double-start', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'StartHost' },
    })).json();
    const joined = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'StartP2' },
    })).json();
    const p2 = joined.members.find((m: any) => m.name === 'StartP2');

    // 2 players only → cannot_start 400.
    const tooFew = await request.post(`${API_URL}/api/rooms/${room.id}/start`, {
      data: { hostId: room.hostId },
    });
    expect(tooFew.status()).toBe(400);
    expect(JSON.stringify(await tooFew.json())).toContain('cannot_start');

    await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'StartP3' },
    });

    // Non-host start → forbidden.
    const asGuest = await request.post(`${API_URL}/api/rooms/${room.id}/start`, {
      data: { hostId: p2.id },
    });
    expect(asGuest.status()).toBe(403);

    const ok = await request.post(`${API_URL}/api/rooms/${room.id}/start`, {
      data: { hostId: room.hostId },
    });
    expect(ok.ok(), await ok.text()).toBeTruthy();
    const started = await ok.json();
    expect(started.status).toBe('playing');
    expect(started.gameState).toBeTruthy();
    expect(started.gameState.startedAt).toBeTruthy();

    // Double start → 409 game_already_started.
    const again = await request.post(`${API_URL}/api/rooms/${room.id}/start`, {
      data: { hostId: room.hostId },
    });
    expect(again.status()).toBe(409);

    // Late join after start → rejected (room_full 409 family), never 500,
    // and the latecomer must not appear in the room.
    const late = await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'Latecomer' },
    });
    expect(late.status()).toBeLessThan(500);
    if (late.ok()) {
      const body = await late.json();
      expect(body.members.map((m: any) => m.name)).not.toContain('Latecomer');
    } else {
      expect([400, 409]).toContain(late.status());
    }
  });

  test('leave: is idempotent and host-leave is a safe no-op', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'LeaveHost' },
    })).json();
    const joined = await (await request.post(`${API_URL}/api/rooms/join`, {
      data: { code: room.code, playerName: 'Leaver' },
    })).json();
    const leaver = joined.members.find((m: any) => m.name === 'Leaver');

    for (let i = 0; i < 3; i++) {
      const res = await request.post(
        `${API_URL}/api/rooms/${room.id}/members/${leaver.id}/leave`,
      );
      expect(res.status(), `leave attempt ${i}`).toBeLessThan(500);
    }
    const snap = await (await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)).json();
    expect(snap.members.map((m: any) => m.id)).not.toContain(leaver.id);

    const hostLeave = await request.post(
      `${API_URL}/api/rooms/${room.id}/members/${room.hostId}/leave`,
    );
    expect(hostLeave.status()).toBeLessThan(500);
    const snap2 = await (await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)).json();
    expect(snap2.members.map((m: any) => m.id)).toContain(room.hostId);
  });

  test('game guards: off-turn draw, foreign card, nope spam and ghost room never 500/succeed', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'GuardHost' },
    })).json();
    const members: any[] = [room.members[0]];
    for (const name of ['GuardP2', 'GuardP3']) {
      const j = await (await request.post(`${API_URL}/api/rooms/join`, {
        data: { code: room.code, playerName: name },
      })).json();
      members.push(j.members.find((m: any) => m.name === name));
    }
    await request.post(`${API_URL}/api/rooms/${room.id}/start`, { data: { hostId: room.hostId } });

    const snap = await (await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)).json();
    const turnId = snap.gameState.currentTurnMemberId;
    expect(turnId).toBeTruthy();
    const offTurn = members.find((m: any) => m.id !== turnId);

    // Off-turn draw must be rejected (not_your_turn 403 family).
    const draw = await request.post(`${API_URL}/api/rooms/${room.id}/game/draw-card`, {
      data: { memberId: offTurn.id },
    });
    expect(draw.status()).toBeLessThan(500);
    expect(draw.ok(), 'off-turn draw must not succeed').toBeFalsy();

    // Playing a card you do not own must be rejected.
    const play = await request.post(`${API_URL}/api/rooms/${room.id}/game/play-card`, {
      data: { memberId: turnId, cardKey: 'card-that-does-not-exist-xyz' },
    });
    expect(play.status()).toBeLessThan(500);
    expect(play.ok()).toBeFalsy();

    // Nope with no pending action must be rejected.
    const nope = await request.post(`${API_URL}/api/rooms/${room.id}/game/nope`, {
      data: { memberId: offTurn.id },
    });
    expect(nope.status()).toBeLessThan(500);
    expect(nope.ok()).toBeFalsy();

    // Ghost room game calls must fail cleanly.
    const ghostDraw = await request.post(`${API_URL}/api/rooms/ghost-room/game/draw-card`, {
      data: { memberId: 'x' },
    });
    expect(ghostDraw.status()).toBeLessThan(500);
    expect(ghostDraw.ok()).toBeFalsy();
  });

  test('concurrency: 8 parallel joins all land with unique ids; 20 parallel snapshots are consistent', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'RaceHost' },
    })).json();

    const joins = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        request.post(`${API_URL}/api/rooms/join`, {
          data: { code: room.code, playerName: `Racer${i}` },
        }),
      ),
    );
    // Room capacity may legitimately reject some; every response must be a
    // clean 2xx or 4xx (never 500) and successes must be unique members.
    const successes = joins.filter((r) => r.ok());
    for (const r of joins) expect(r.status()).toBeLessThan(500);
    expect(successes.length).toBeGreaterThanOrEqual(2);

    const snap = await (await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)).json();
    const ids = snap.members.map((m: any) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(room.hostId);

    const snaps = await Promise.all(
      Array.from({ length: 20 }, () => request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)),
    );
    const signatures = new Set<string>();
    for (const s of snaps) {
      expect(s.ok()).toBeTruthy();
      const body = await s.json();
      signatures.add(`${body.members.length}:${body.status}`);
    }
    expect(signatures.size).toBe(1);
  });

  test('snapshot privacy: viewer only receives own hand; strangers receive none', async ({ request }) => {
    const room = await (await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 'PrivHost' },
    })).json();
    for (const name of ['PrivP2', 'PrivP3']) {
      await request.post(`${API_URL}/api/rooms/join`, {
        data: { code: room.code, playerName: name },
      });
    }
    await request.post(`${API_URL}/api/rooms/${room.id}/start`, { data: { hostId: room.hostId } });

    const asHost = await (await request.get(
      `${API_URL}/api/rooms/${room.id}/snapshot?memberId=${room.hostId}`,
    )).json();
    const hostHand =
      asHost.gameState?.myHand ?? asHost.myHand ?? asHost.gameState?.hands?.[room.hostId];
    expect(Array.isArray(hostHand)).toBeTruthy();
    expect(hostHand.length).toBeGreaterThanOrEqual(1);

    // A different member's snapshot must never leak the host's exact hand list
    // as their own myHand.
    const members = asHost.members;
    const other = members.find((m: any) => m.id !== room.hostId);
    const asOther = await (await request.get(
      `${API_URL}/api/rooms/${room.id}/snapshot?memberId=${other.id}`,
    )).json();
    const otherHand =
      asOther.gameState?.myHand ?? asOther.myHand ?? asOther.gameState?.hands?.[other.id];
    expect(Array.isArray(otherHand)).toBeTruthy();
    expect(otherHand).not.toEqual(hostHand);

    // No memberId → no private hand payload at the top level.
    const anon = await (await request.get(`${API_URL}/api/rooms/${room.id}/snapshot`)).json();
    expect(anon.myHand ?? null).toBeFalsy();
  });

  test('stress: 25 rooms created in parallel all get unique 6-char codes', async ({ request }) => {
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        request.post(`${API_URL}/api/rooms`, { data: { hostName: `Bulk${i}` } }),
      ),
    );
    const codes = new Set<string>();
    const ids = new Set<string>();
    for (const r of results) {
      expect(r.ok()).toBeTruthy();
      const body = await r.json();
      expect(body.code).toMatch(/^[A-Z0-9]{6}$/);
      codes.add(body.code);
      ids.add(body.id);
    }
    expect(codes.size).toBe(25);
    expect(ids.size).toBe(25);
  });

  test('robustness: malformed JSON body and wrong content shape never 500', async ({ request }) => {
    const bad = await request.post(`${API_URL}/api/rooms`, {
      data: '{not-json',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(bad.status()).toBeLessThan(500);

    const wrongType = await request.post(`${API_URL}/api/rooms`, {
      data: { hostName: 12345 },
    });
    expect(wrongType.status()).toBeLessThan(500);

    const arrayBody = await request.post(`${API_URL}/api/rooms/join`, {
      data: ['x'],
    });
    expect(arrayBody.status()).toBeLessThan(500);
  });
});
