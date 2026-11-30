import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import type { Mock } from "bun:test";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defineForm } from "@internal-tool/shared";
import { ApplicationForm } from "../src/components/ApplicationForm";

// A small stand-in for the new-member form: a track choice, then a section that only
// Project applicants see.
const definition = defineForm({
  sections: [
    {
      id: "start",
      title: "Start",
      fields: [
        {
          id: "track",
          type: "select",
          label: "What are you applying for?",
          required: true,
          options: ["project", "education"],
          optionLabels: { project: "Project Team", education: "Education Team" },
        },
        { id: "email", type: "email", label: "Email", required: true },
      ],
    },
    {
      id: "project",
      title: "Project Team",
      showIf: { field: "track", in: ["project"] },
      fields: [{ id: "skills", type: "long_text", label: "Skills", required: true, maxWords: 5 }],
    },
    {
      id: "optional",
      title: "Optional",
      fields: [{ id: "anything_else", type: "long_text", label: "Anything else?" }],
    },
  ],
});

type TurnstileParams = { callback?: (token: string) => void };

describe("ApplicationForm", () => {
  let fetchSpy: Mock<(...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>>;
  let turnstile: TurnstileParams | null = null;

  beforeEach(() => {
    turnstile = null;
    (globalThis as unknown as { turnstile: unknown }).turnstile = {
      render: (_c: unknown, params: TurnstileParams) => {
        turnstile = params;
        return "widget";
      },
      reset: () => {},
      remove: () => {},
    };
  });
  afterEach(() => fetchSpy.mockRestore());

  function respond(...responses: Response[]) {
    fetchSpy = spyOn(globalThis, "fetch");
    for (const response of responses) fetchSpy.mockResolvedValueOnce(response);
  }

  const openForm = () =>
    Response.json({
      key: "new_member",
      title: "New-Member Application",
      definition,
      closesAt: null,
    });

  async function mount() {
    render(React.createElement(ApplicationForm, { formKey: "new_member" }));
    await screen.findByRole("heading", { name: "Join CSSG!" });
  }

  async function verify() {
    const script = document.getElementById("cloudflare-turnstile-script");
    if (script) await act(async () => void fireEvent.load(script));
    await act(async () => turnstile?.callback?.("cf-token"));
  }

  it("shows the closed state when the form isn't open", async () => {
    respond(Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }));
    render(React.createElement(ApplicationForm, { formKey: "exec" }));
    expect(await screen.findByRole("heading", { name: "Applications are closed" })).toBeTruthy();
  });

  it("pages through visible sections and won't advance past missing answers", async () => {
    respond(openForm());
    await mount();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findAllByText("Required.")).toHaveLength(2);

    // Choosing Project adds the Project Team section.
    fireEvent.click(screen.getByLabelText("Project Team"));
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Step 2 of 3")).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Skills/), {
      target: { value: "one two three four five six" },
    });
    expect(screen.getByText("6 / 5 words")).toBeTruthy();
  });

  it("submits the visible answers with the Turnstile token and honeypot", async () => {
    respond(openForm(), Response.json({ id: "s1", overwrote: false }, { status: 201 }));
    await mount();
    fireEvent.click(screen.getByLabelText("Education Team"));
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "e@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Step 2 of 2");
    await verify();
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByRole("heading", { name: "Application submitted" })).toBeTruthy();
    const [url, init] = fetchSpy.mock.calls[1]!;
    expect(String(url)).toContain("/api/v1/public/forms/new_member/submissions");
    expect(JSON.parse(String(init?.body))).toEqual({
      answers: { track: "education", email: "e@example.com" },
      turnstileToken: "cf-token",
      website: "",
    });
  });

  it("switches to the closed state if the form closes before submitting", async () => {
    respond(
      openForm(),
      Response.json({ error: { code: "FORM_CLOSED", message: "closed" } }, { status: 403 })
    );
    await mount();
    fireEvent.click(screen.getByLabelText("Education Team"));
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "e@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Step 2 of 2");
    await verify();
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByRole("heading", { name: "Applications are closed" })).toBeTruthy();
  });

  it("returns to the page with a server field error", async () => {
    respond(
      openForm(),
      Response.json(
        {
          error: {
            code: "VALIDATION",
            message: "Fix it",
            fields: { email: "Use your UNC email." },
          },
        },
        { status: 400 }
      )
    );
    await mount();
    fireEvent.click(screen.getByLabelText("Education Team"));
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "e@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Step 2 of 2");
    await verify();
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(screen.getByText("Use your UNC email.")).toBeTruthy());
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
  });
});
