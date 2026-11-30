import { afterEach, describe, expect, it, spyOn } from "bun:test";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { EmailSendsCard } from "../src/components/EmailSendsCard";

const SEMESTER = "11111111-1111-4111-8111-111111111111";

describe("EmailSendsCard", () => {
  let restore = () => {};
  afterEach(() => restore());

  it("shows failed sends and resends them", async () => {
    let failed = 2;
    const spy = spyOn(globalThis, "fetch").mockImplementation((async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      if (init?.method === "POST") {
        failed = 0;
        return Response.json({ retried: 2, stillFailed: 0 });
      }
      expect(String(input)).toContain(`/semesters/${SEMESTER}/recruiting/sends`);
      return Response.json({
        items: [
          {
            id: "a1111111-1111-4111-8111-111111111111",
            kind: "rejection",
            recipientCount: 12,
            failedCount: failed,
            sentAt: "2026-11-01T00:00:00.000Z",
          },
        ],
        total: 1,
      });
    }) as unknown as typeof fetch);
    restore = () => spy.mockRestore();

    render(React.createElement(EmailSendsCard, { semesterId: SEMESTER }));
    expect(await screen.findByText("2 failed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resend 2 failed" }));
    expect(await screen.findByText("Resent 2 email(s).")).toBeTruthy();
    expect(screen.queryByText("2 failed")).toBeNull();
  });
});
