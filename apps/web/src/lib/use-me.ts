"use client";

import { useEffect, useState } from "react";
import type { MeResponse } from "@internal-tool/shared";
import { api } from "./api";

export type MeState =
  | { status: "loading" }
  | { status: "signed_out" }
  | { status: "error" }
  | { status: "ready"; me: MeResponse };

// The signed-in user, member record and access role (GET /api/v1/me). Pages use it to
// show only the controls the viewer may use; the API still checks every request.
export function useMe(): MeState {
  const [state, setState] = useState<MeState>({ status: "loading" });
  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await api.api.v1.me.$get();
        if (ignore) return;
        if (res.ok) setState({ status: "ready", me: (await res.json()) as MeResponse });
        else setState({ status: res.status === 401 ? "signed_out" : "error" });
      } catch {
        if (!ignore) setState({ status: "error" });
      }
    })();
    return () => {
      ignore = true;
    };
  }, []);
  return state;
}
