import { afterEach, describe, expect, it, spyOn } from "bun:test";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defineForm } from "@internal-tool/shared";
import ApplicationsPage from "../src/app/recruitment/applications/page";
import ApplicationDetailPage from "../src/app/recruitment/applications/[id]/page";

const ME_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SUBMISSION_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const item = {
  id: SUBMISSION_ID,
  formKey: "exec",
  email: "exa@example.com",
  firstName: "Exa",
  lastName: "Candidate",
  track: null,
  rolePreference: null,
  status: "submitted",
  attended: true,
  averageScore: 3.5,
  reviewCount: 2,
  myScore: 5,
  assignmentStatus: null,
  submittedAt: "2026-09-02T12:00:00.000Z",
};

const detail = {
  ...item,
  semesterId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  formTitle: "Exec Application",
  definition: defineForm({
    sections: [
      {
        id: "about",
        title: "About you",
        fields: [{ id: "why", type: "long_text", label: "Why exec?" }],
      },
    ],
  }),
  answers: { why: "To help" },
  gradYear: 2028,
  memberId: null,
  isOutdated: true,
  originalApplicationId: null,
  decisionsLocked: false,
  reviews: [
    { reviewerId: ME_ID, reviewerName: "Me", score: 5, note: "Great", updatedAt: item.submittedAt },
    {
      reviewerId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      reviewerName: "Other Exec",
      score: 2,
      note: null,
      updatedAt: item.submittedAt,
    },
  ],
};

const me = {
  id: "u",
  email: "me@example.com",
  name: "Me",
  member: { id: ME_ID, label: "Me", isSuperuser: false },
  accessRole: "exec",
  positions: [],
};

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  return spyOn(globalThis, "fetch").mockImplementation((async (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => handler(String(input), init)) as unknown as typeof fetch);
}

describe("Applications list", () => {
  let restore: () => void = () => {};
  afterEach(() => restore());

  it("loads the Exec tab and refetches when switching tabs", async () => {
    const spy = mockFetch((url) =>
      url.includes("/semesters")
        ? Response.json({
            items: [{ id: "s1", isCurrent: true, recruitingDoneAt: null }],
            total: 1,
          })
        : Response.json({ items: [item], total: 1 })
    );
    restore = () => spy.mockRestore();
    render(React.createElement(ApplicationsPage));
    expect(await screen.findByText("Exa Candidate")).toBeTruthy();
    expect(screen.getByLabelText("Attended")).toBeTruthy();
    const listCalls = () =>
      spy.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/submissions"));
    expect(listCalls().at(-1)).toContain("tab=exec");

    // Radix tabs switch on mouse down, like a real click.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Education" }), { button: 0 });
    await waitFor(() => expect(listCalls().at(-1)).toContain("tab=education"));
    expect(screen.getByRole("columnheader", { name: "Track" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Accept all…" })).toBeTruthy();
  });
});

describe("Application detail", () => {
  let restore: () => void = () => {};
  afterEach(() => restore());

  async function mount() {
    await act(async () => {
      render(
        React.createElement(ApplicationDetailPage, {
          params: Promise.resolve({ id: SUBMISSION_ID }),
        })
      );
    });
    await screen.findByRole("heading", { name: "Exa Candidate" });
  }

  it("shows answers, the out-of-date banner, attendance and everyone's scores", async () => {
    const spy = mockFetch((url) =>
      url.includes("/me") ? Response.json(me) : Response.json(detail)
    );
    restore = () => spy.mockRestore();
    await mount();
    expect(screen.getByText("To help")).toBeTruthy();
    expect(screen.getByRole("note").textContent).toContain("earlier semester");
    expect(screen.getByText("Attended interest meeting")).toBeTruthy();
    expect(screen.getByText("Other Exec")).toBeTruthy();
    expect(screen.getByText("2/5")).toBeTruthy();
    await waitFor(() =>
      expect((screen.getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("Great")
    );
  });

  it("saves my score and sets the exec status", async () => {
    const spy = mockFetch((url, init) => {
      if (url.includes("/me")) return Response.json(me);
      if (init?.method === "PUT" && url.endsWith("/status")) {
        return Response.json({ ...detail, status: "interviewed" });
      }
      if (init?.method === "PUT") return Response.json({ ...detail, myScore: 3 });
      return Response.json(detail);
    });
    restore = () => spy.mockRestore();
    await mount();

    fireEvent.click(screen.getByRole("radio", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "Save review" }));
    await screen.findByText("Saved.");
    const review = spy.mock.calls.find(([url]) => String(url).endsWith("/my-review"))!;
    expect(JSON.parse(String(review[1]?.body)).score).toBe(3);

    fireEvent.click(screen.getByRole("button", { name: "Interviewed" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Interviewed" }).getAttribute("aria-pressed")).toBe(
        "true"
      )
    );
  });
});
