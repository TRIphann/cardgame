// useGameChannel — hooks a React component up to the GameHub realtime
// channel. When the server broadcasts "room-updated" for any room, the
// server has ALREADY pushed the full snapshot (gameState, members, etc.)
// in the payload — clients just use the snapshot and call onUpdate. No
// extra Firestore read required.
//
// Latency: server pushes within ~50ms of mutation. Polling fallback fires
// every FALLBACK_POLL_MS if the hub disconnects so we never get stuck.

import { useEffect, useRef, useState } from "react";
import * as signalR from "@microsoft/signalr";
import { API_BASE_URL, API_HUB_URL } from "@config/env.js";
import { roomsApi } from "@shared/api/roomsApi.js";

const FALLBACK_POLL_MS = 1500; // Reduced from 3000 for more responsive updates
const HUB_RETRY_MS = 3000;     // Reduced from 5000 for faster reconnection
const IMMEDIATE_POLL_DELAY_MS = 50; // first poll fires almost immediately

import { normalizeRoom } from "./roomNormalize.js";

function hubUrl() {
  // REST proxies through Netlify but the SignalR hub talks WebSockets, which
  // Netlify redirect rules can't proxy. We send the hub straight to the
  // Render URL (`API_HUB_URL`), keeping the REST API on a same-origin path.
  const base = (API_HUB_URL || API_BASE_URL).replace(/\/+$/, "");
  return `${base}/hubs/game`;
}

export function useGameChannel({ roomId, memberId, onUpdate, onToast, enabled, testMode }) {
  const [connected, setConnected] = useState(false);
  const connRef = useRef(null);
  const pollTimerRef = useRef(null);
  const retryTimerRef = useRef(null);

  // Keep callback refs in sync so listeners installed by startHub always see
  // the freshest onUpdate/onToast without rebuilding the SignalR connection
  // on every render.
  const onUpdateRef = useRef(onUpdate);
  const onToastRef = useRef(onToast);
  useEffect(() => { onUpdateRef.current = onUpdate; }, [onUpdate]);
  useEffect(() => { onToastRef.current = onToast; }, [onToast]);

  useEffect(() => {
    if (!enabled || !roomId) return undefined;
    let disposed = false;

    const safeFetch = async () => {
      try {
        const data = testMode
          ? await roomsApi.snapshotTest(roomId)
          : await roomsApi.snapshotWithViewer(roomId, memberId);
        return data;
      } catch (_) {
        return null;
      }
    };

    const startPoll = () => {
      if (pollTimerRef.current) return;
      let useInterval = false;
      const tick = async () => {
        if (disposed) return;
        const data = await safeFetch();
        if (!disposed && data) onUpdateRef.current?.(data);
      };
      // First poll fires nearly immediately so the UI doesn't sit on a
      // spinner for the 3s fallback interval after a fresh mount. Subsequent
      // polls use the slower interval.
      pollTimerRef.current = setTimeout(() => {
        if (disposed) return;
        pollTimerRef.current = setInterval(tick, FALLBACK_POLL_MS);
        useInterval = true;
        tick();
      }, IMMEDIATE_POLL_DELAY_MS);
      void useInterval;
    };

    const stopPoll = () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const stopRetry = () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const startHub = async () => {
      stopRetry();
      try {
        const conn = new signalR.HubConnectionBuilder()
          .withUrl(hubUrl())
          .withAutomaticReconnect([1000, 2000, 5000, 10000])
          .configureLogging(signalR.LogLevel.Warning)
          .build();

        conn.on("room-updated", (payload) => {
          const data = payload?.snapshot ?? payload;
          if (data && !disposed) {
            const normalized = normalizeRoom(data, memberId);
            if (normalized) onUpdateRef.current?.(normalized);
          }
        });

        conn.on("room-snapshot", (data) => {
          if (data && !disposed) {
            const normalized = normalizeRoom(data, memberId);
            if (normalized) onUpdateRef.current?.(normalized);
          }
        });

        conn.on("room-toast", (payload) => {
          if (!payload || disposed) return;
          const text = payload.text;
          const excludes = Array.isArray(payload.excludeMemberIds) ? payload.excludeMemberIds : [];
          if (memberId && excludes.includes(memberId)) return;
          if (typeof text === "string" && text.length > 0) {
            onToastRef.current?.(text);
          }
        });

        conn.onreconnecting(() => {
          if (disposed) return;
          setConnected(false);
          startPoll();
        });
        conn.onreconnected(() => {
          if (disposed) return;
          setConnected(true);
          stopPoll();
          conn.invoke("JoinRoom", roomId, memberId).catch(() => {});
        });
        conn.onclose(() => {
          if (disposed) return;
          setConnected(false);
          startPoll();
        });

        await conn.start();
        if (disposed) {
          await conn.stop();
          return;
        }
        connRef.current = conn;
        await conn.invoke("JoinRoom", roomId, memberId);
        setConnected(true);
        stopPoll();
      } catch (_) {
        if (!disposed) {
          startPoll();
          retryTimerRef.current = setTimeout(() => {
            if (!disposed) startHub();
          }, HUB_RETRY_MS);
        }
      }
    };

    startPoll();
    startHub();

    return () => {
      disposed = true;
      stopPoll();
      stopRetry();
      if (connRef.current) {
        try {
          connRef.current.invoke("LeaveRoom", roomId).catch(() => {});
        } catch (_) {}
        connRef.current.stop().catch(() => {});
        connRef.current = null;
      }
    };
  }, [enabled, roomId, memberId]);

  return { connected };
}