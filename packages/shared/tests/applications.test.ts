import { describe, expect, it } from "bun:test";
import { isFormOpen, newMemberForm, prepareAnswers } from "../src";

describe("isFormOpen", () => {
  const now = new Date("2026-09-01T12:00:00Z");
  it("is closed until opened, open in its window, and closed after closesAt", () => {
    expect(isFormOpen({ opensAt: null, closesAt: null }, now)).toBe(false);
    expect(isFormOpen({ opensAt: "2026-09-02T00:00:00Z", closesAt: null }, now)).toBe(false);
    expect(isFormOpen({ opensAt: "2026-08-01T00:00:00Z", closesAt: null }, now)).toBe(true);
    expect(
      isFormOpen({ opensAt: "2026-08-01T00:00:00Z", closesAt: "2026-09-01T12:00:00Z" }, now)
    ).toBe(false);
  });
});

describe("prepareAnswers", () => {
  it("normalizes the email and promotes only visible answers", () => {
    const { answers, promoted } = prepareAnswers(newMemberForm, {
      track: "education",
      email: " Jane@Example.com ",
      first_name: " Jane ",
      last_name: "Doe",
      grad_year: 2029,
      role_preference: "backend",
      unknown_field: "dropped",
    });
    expect(promoted).toEqual({
      email: "jane@example.com",
      firstName: "Jane",
      lastName: "Doe",
      track: "education",
      rolePreference: null,
      gradYear: 2029,
    });
    expect(answers.email).toBe("jane@example.com");
    expect(answers.role_preference).toBeUndefined();
    expect(answers.unknown_field).toBeUndefined();
  });
});
