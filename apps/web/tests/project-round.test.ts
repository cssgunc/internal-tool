import { afterEach, describe, expect, it, spyOn } from "bun:test";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ProjectRoundPage from "../src/app/recruitment/project-round/page";

const ALPHA = "a1111111-1111-4111-8111-111111111111";
const BETA = "b2222222-2222-4222-8222-222222222222";
const DEV = "d3333333-3333-4333-8333-333333333333";
const PAT = "e4444444-4444-4444-8444-444444444444";

const pool = {
  projects: [
    { id: ALPHA, name: "Alpha" },
    { id: BETA, name: "Beta" },
  ],
  positions: [
    { id: DEV, name: "Developer" },
    { id: "f5555555-5555-4555-8555-555555555555", name: "UI" },
  ],
  myProjectIds: [ALPHA],
  items: [
    {
      id: PAT,
      formKey: "new_member",
      firstName: "Pat",
      lastName: "Project",
      email: "pat@example.com",
      track: "project",
      rolePreference: "backend",
      status: "submitted",
      attended: true,
      averageScore: 4,
      picks: [
        { projectId: ALPHA, pickedBy: "x", pickedByName: "Alpha PM" },
        { projectId: BETA, pickedBy: "y", pickedByName: "Beta Lead" },
      ],
      isContested: true,
      assignment: null,
    },
  ],
};

function mockApi(poolResponse: () => Response) {
  return spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/project-pool")) return poolResponse();
    if (url.includes("/semesters")) {
      return Response.json({
        items: [{ id: "c6666666-6666-4666-8666-666666666666", isCurrent: true }],
        total: 1,
      });
    }
    return Response.json({ assignment: { projectId: ALPHA, status: "confirmed" } });
  }) as unknown as typeof fetch);
}

describe("Project round page", () => {
  let restore = () => {};
  afterEach(() => restore());

  it("explains the round is closed before Exec round done", async () => {
    const spy = mockApi(() =>
      Response.json(
        {
          error: {
            code: "EXEC_ROUND_OPEN",
            message: "The project round opens after Exec round done.",
          },
        },
        { status: 409 }
      )
    );
    restore = () => spy.mockRestore();
    render(React.createElement(ProjectRoundPage));
    expect(await screen.findByText("The project round opens after Exec round done.")).toBeTruthy();
  });

  it("highlights contested applicants and only enables my project's pick", async () => {
    const spy = mockApi(() => Response.json(pool));
    restore = () => spy.mockRestore();
    const { container } = render(React.createElement(ProjectRoundPage));
    expect(await screen.findByText("Contested")).toBeTruthy();
    expect(container.querySelector("tr[data-contested]")).toBeTruthy();
    const alpha = screen.getByLabelText("Alpha pick for Pat Project") as HTMLInputElement;
    const beta = screen.getByLabelText("Beta pick for Pat Project") as HTMLInputElement;
    expect(alpha.disabled).toBe(false);
    expect(beta.disabled).toBe(true);
  });

  it("confirms an applicant with a position and subrole", async () => {
    const spy = mockApi(() => Response.json(pool));
    restore = () => spy.mockRestore();
    render(React.createElement(ProjectRoundPage));
    fireEvent.click(await screen.findByRole("button", { name: "Assign…" }));
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "confirmed" } });
    fireEvent.change(screen.getByLabelText("Subrole"), { target: { value: "fullstack" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(spy.mock.calls.some(([url]) => String(url).endsWith("/assignment"))).toBe(true)
    );
    const [, init] = spy.mock.calls.find(([url]) => String(url).endsWith("/assignment"))!;
    expect(JSON.parse(String(init?.body))).toEqual({
      projectId: ALPHA,
      status: "confirmed",
      interviewNotes: null,
      positionId: DEV,
      devSubrole: "fullstack",
    });
  });
});
