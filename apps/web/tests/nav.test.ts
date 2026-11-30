import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import React from "react";
import { render, screen } from "@testing-library/react";
import { isActive, navItems } from "../src/lib/nav";

describe("navItems", () => {
  const labels = (role: Parameters<typeof navItems>[0]) => navItems(role).map((item) => item.label);

  it("shows each access role only what it can use", () => {
    expect(labels(null)).toEqual(["Home"]);
    expect(labels("project_member")).toEqual(["Home"]);
    expect(labels("exec")).toEqual(["Home", "Recruitment", "Members"]);
    expect(labels("superuser")).toEqual(["Home", "Recruitment", "Members", "Admin"]);
  });

  it("marks parents of the current page active", () => {
    expect(isActive("/recruitment", "/recruitment/applications/abc")).toBe(true);
    expect(isActive("/", "/recruitment")).toBe(false);
    expect(isActive("/members", "/membership")).toBe(false);
  });
});

describe("AppShell", () => {
  afterEach(() => mock.restore());

  async function renderAt(pathname: string) {
    mock.module("next/navigation", () => ({
      usePathname: () => pathname,
      useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
    }));
    spyOn(globalThis, "fetch").mockImplementation((async () =>
      Response.json({}, { status: 401 })) as unknown as typeof fetch);
    const { AppShell } = await import("../src/components/AppShell");
    render(React.createElement(AppShell, null, React.createElement("p", null, "page")));
  }

  it("has no nav on public pages", async () => {
    await renderAt("/apply/exec");
    expect(screen.getByText("page")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  });

  it("shows the sidebar on signed-in pages", async () => {
    await renderAt("/recruitment");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  });
});
