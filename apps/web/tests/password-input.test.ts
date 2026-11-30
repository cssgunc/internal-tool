import { describe, expect, it } from "bun:test";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { PasswordInput } from "../src/components/PasswordInput";

describe("PasswordInput", () => {
  it("shows and hides the password", () => {
    render(
      React.createElement("div", null, [
        React.createElement("label", { key: "l", htmlFor: "pw" }, "Password"),
        React.createElement(PasswordInput, { key: "i", id: "pw", defaultValue: "secret" }),
      ])
    );
    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" }).getAttribute("aria-pressed")).toBe(
      "true"
    );

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input.type).toBe("password");
  });
});
