import { afterEach, describe, expect, it, spyOn } from "bun:test";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StageActions } from "../src/components/StageActions";

const semester = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Fall 2026",
  term: "fall" as const,
  year: 2026,
  startsOn: "2026-08-17",
  endsOn: "2026-12-11",
  isCurrent: true,
  execRoundDoneAt: null,
  recruitingDoneAt: null,
};

const preview = (blockers: string[] = []) => ({
  step: "exec",
  emails: [
    { kind: "exec_rejection", label: "Exec rejections", recipientCount: 2 },
    { kind: "invite", label: "Exec invites (new accounts)", recipientCount: 1 },
  ],
  blockers,
  warnings: [],
  notes: [],
  alreadyDone: false,
});

describe("Exec round done", () => {
  let restore = () => {};
  afterEach(() => restore());

  function setup(blockers: string[] = []) {
    let resolvePreview: (r: Response) => void = () => {};
    const spy = spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/preview")) {
        return new Promise<Response>((resolve) => {
          resolvePreview = resolve;
        });
      }
      return Response.json({ execRejections: 2, invited: 1, failed: 0 });
    }) as unknown as typeof fetch);
    restore = () => spy.mockRestore();
    const onChanged = () => {};
    render(
      React.createElement(StageActions, {
        semester,
        stage: "exec_round",
        isSuperuser: true,
        isExec: true,
        onChanged,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Exec round done…" }));
    return { spy, resolve: () => resolvePreview(Response.json(preview(blockers))) };
  }

  it("is hidden from non-superusers", () => {
    render(
      React.createElement(StageActions, {
        semester,
        stage: "exec_round",
        isSuperuser: false,
        isExec: false,
        onChanged: () => {},
      })
    );
    expect(screen.queryByRole("button", { name: "Exec round done…" })).toBeNull();
  });

  it("shows other exec Accept all but not Exec round done", () => {
    render(
      React.createElement(StageActions, {
        semester,
        stage: "exec_round",
        isSuperuser: false,
        isExec: true,
        onChanged: () => {},
      })
    );
    expect(screen.queryByRole("button", { name: "Exec round done…" })).toBeNull();
    expect(screen.getByRole("button", { name: "Accept all…" })).toBeTruthy();
  });

  it("keeps Confirm disabled until the preview loads, then sends", async () => {
    const { spy, resolve } = setup();
    const confirm = () =>
      screen.getByRole("button", { name: "Exec round done" }) as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);

    resolve();
    expect(await screen.findByText("Exec rejections")).toBeTruthy();
    await waitFor(() => expect(confirm().disabled).toBe(false));

    fireEvent.click(confirm());
    expect(await screen.findByText(/Sent 2 rejection\(s\) and 1 invite\(s\)/)).toBeTruthy();
    expect(
      spy.mock.calls.some(
        ([url, init]) => String(url).endsWith("/exec-done") && init?.method === "POST"
      )
    ).toBe(true);
  });

  it("stays disabled when something blocks the step", async () => {
    const { resolve } = setup(["1 exec application(s) still need a decision."]);
    resolve();
    expect(await screen.findByText(/still need a decision/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Exec round done" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("offers Recruiting done after Exec round done and lists every email kind", async () => {
    const spy = spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/preview")) {
        expect(url).toContain("step=all");
        return Response.json({
          step: "all",
          emails: [
            { kind: "invite", label: "Project invites (acceptance)", recipientCount: 9 },
            { kind: "returner_congrats", label: "Returner congrats", recipientCount: 7 },
            { kind: "education_congrats", label: "Education congrats", recipientCount: 31 },
            { kind: "rejection", label: "Rejections", recipientCount: 12 },
          ],
          blockers: [],
          warnings: [],
          notes: [],
          alreadyDone: false,
        });
      }
      return Response.json({
        invited: 9,
        returnerCongrats: 7,
        educationCongrats: 31,
        rejected: 12,
      });
    }) as unknown as typeof fetch);
    restore = () => spy.mockRestore();
    render(
      React.createElement(StageActions, {
        semester: { ...semester, execRoundDoneAt: "2026-10-01T00:00:00.000Z" },
        stage: "project_round",
        isSuperuser: true,
        isExec: true,
        onChanged: () => {},
      })
    );
    expect(screen.queryByRole("button", { name: "Exec round done…" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Recruiting done…" }));
    expect(await screen.findByText("Education congrats")).toBeTruthy();
    expect(screen.getByText("31")).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Recruiting done" }) as HTMLButtonElement;
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(await screen.findByText(/Sent 9 invite\(s\), 7 returner congrats/)).toBeTruthy();
  });
});
