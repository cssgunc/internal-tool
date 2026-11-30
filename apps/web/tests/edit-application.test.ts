import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defineForm } from "@internal-tool/shared";

const pushed: string[] = [];
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: () => {},
    refresh: () => {},
  }),
  usePathname: () => "/recruitment/applications/x/edit",
  useSearchParams: () => new URLSearchParams(),
}));

// Import after mocking next/navigation.
const { default: EditApplicationPage } =
  await import("../src/app/recruitment/applications/[id]/edit/page");

const ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const detail = {
  id: ID,
  formKey: "new_member",
  email: "pat@example.com",
  firstName: "Pat",
  lastName: "Project",
  track: "project",
  rolePreference: null,
  status: "submitted",
  attended: false,
  averageScore: null,
  reviewCount: 0,
  myScore: null,
  assignmentStatus: null,
  submittedAt: "2026-09-02T12:00:00.000Z",
  semesterId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  formTitle: "New-Member Application",
  definition: defineForm({
    sections: [
      {
        id: "about",
        title: "About you",
        fields: [
          { id: "first_name", type: "short_text", label: "First name", required: true },
          { id: "minors", type: "short_text", label: "Minor(s)" },
        ],
      },
    ],
  }),
  answers: { first_name: "Pat", minors: "Music" },
  gradYear: null,
  memberId: null,
  isOutdated: false,
  originalApplicationId: null,
  decisionsLocked: false,
  reviews: [],
};

describe("Edit application answers", () => {
  let restore = () => {};
  afterEach(() => restore());

  it("starts from the saved answers and sends cleared fields as null", async () => {
    const spy = spyOn(globalThis, "fetch").mockImplementation((async () =>
      Response.json(detail)) as unknown as typeof fetch);
    restore = () => spy.mockRestore();
    await act(async () => {
      render(React.createElement(EditApplicationPage, { params: Promise.resolve({ id: ID }) }));
    });

    const firstName = (await screen.findByLabelText(/First name/)) as HTMLInputElement;
    expect(firstName.value).toBe("Pat");
    fireEvent.change(firstName, { target: { value: "Patricia" } });
    fireEvent.change(screen.getByLabelText("Minor(s)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(pushed).toContain(`/recruitment/applications/${ID}`));
    const [, init] = spy.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(JSON.parse(String(init?.body))).toEqual({
      answers: { first_name: "Patricia", minors: null },
    });
  });
});
