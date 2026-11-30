import { afterEach, describe, expect, it, spyOn } from "bun:test";
import type { Mock } from "bun:test";
import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import RecruitmentPage from "../src/app/recruitment/page";

const semester = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Fall 2026",
  term: "fall",
  year: 2026,
  startsOn: "2026-08-17",
  endsOn: "2026-12-11",
  isCurrent: true,
  execRoundDoneAt: null,
  recruitingDoneAt: null,
};

const form = (key: string, title: string, isOpen: boolean) => ({
  id: `${key === "exec" ? "2" : key === "new_member" ? "3" : "4"}2222222-2222-4222-8222-222222222222`,
  key,
  title,
  isPublic: key !== "returning",
  requiresLogin: key === "returning",
  opensAt: isOpen ? "2026-09-01T12:00:00.000Z" : null,
  closesAt: null,
  isOpen,
  submissionCount: isOpen ? 7 : 0,
  unscoredCount: isOpen ? 3 : 0,
});

function mockApi(role: "superuser" | "exec") {
  let open = false;
  const fetchMock = spyOn(globalThis, "fetch").mockImplementation((async (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => {
    const url = String(input);
    if (url.includes("/api/v1/me")) {
      return Response.json({
        id: "u1",
        email: "x@example.com",
        name: "X",
        member: { id: semester.id, label: "X", isSuperuser: role === "superuser" },
        accessRole: role,
        positions: [],
      });
    }
    if (url.includes("/api/v1/semesters")) return Response.json({ items: [semester], total: 1 });
    if (url.includes("/api/v1/interest-checkins")) return Response.json({ items: [], total: 12 });
    if (url.includes("/api/v1/submissions")) return Response.json({ items: [], total: 4 });
    if (url.includes("/api/v1/forms") && init?.method === "PATCH") {
      open = true;
      return Response.json(form("new_member", "New-Member Application", true));
    }
    if (url.includes("/api/v1/forms")) {
      const items = [
        form("exec", "Exec Application", false),
        form("new_member", "New-Member Application", open),
        form("returning", "Returning-Member Form", false),
      ];
      return Response.json({ items, total: 3 });
    }
    throw new Error(`Unexpected request ${url}`);
  }) as unknown as typeof fetch);
  return fetchMock;
}

describe("Recruiting overview", () => {
  let fetchMock: Mock<typeof fetch> | undefined;
  afterEach(() => fetchMock?.mockRestore());

  it("lets a superuser open a form, and shows the stage and counts", async () => {
    fetchMock = mockApi("superuser") as unknown as Mock<typeof fetch>;
    render(React.createElement(RecruitmentPage));
    expect(await screen.findByText("Not started")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();

    const card = screen.getByRole("article", { name: "New-Member Application" });
    fireEvent.click(await within(card).findByRole("button", { name: "Open now" }));

    await waitFor(() => expect(screen.getByText("Applications open")).toBeTruthy());
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(String(patch[0])).toContain("/api/v1/forms/3");
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ closesAt: null });
  });

  it("shows other exec a read-only view", async () => {
    fetchMock = mockApi("exec") as unknown as Mock<typeof fetch>;
    render(React.createElement(RecruitmentPage));
    expect(await screen.findByText("Only a superuser can open or close forms.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open now" })).toBeNull();
  });
});
