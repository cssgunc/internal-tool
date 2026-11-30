import {
  isHoneypotFilled,
  publicFormKeySchema,
  publicFormResponseSchema,
  submitApplicationRequestSchema,
  submitApplicationResponseSchema,
} from "@internal-tool/shared";
import type { PublicFormKey } from "@internal-tool/shared";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { ApiError } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { verifyTurnstile } from "../lib/turnstile";
import { validate } from "../lib/validation";
import { getPublicForm, submitPublicApplication } from "../services/applications";

function formKey(value: string): PublicFormKey {
  const result = publicFormKeySchema.safeParse(value);
  if (!result.success) throw new ApiError(404, "NOT_FOUND", "Form not found.");
  return result.data;
}

// Public application forms (TDD 3 Public Forms & Spam Protection).
export function createPublicFormRoutes(
  limiter: MiddlewareHandler = rateLimit({ windowMs: 60_000, max: 20 })
) {
  return new Hono()
    .get("/:key", async (c) => {
      const form = await getPublicForm(formKey(c.req.param("key")));
      return c.json(publicFormResponseSchema.parse(form), 200);
    })
    .post(
      "/:key/submissions",
      async (c, next) => {
        let body: unknown;
        try {
          body = await c.req.json();
        } catch {
          // Let validate() produce the standard malformed-JSON response.
          return await next();
        }
        // A filled honeypot gets a normal-looking 201 so bots don't learn they were caught.
        if (
          body !== null &&
          typeof body === "object" &&
          "website" in body &&
          isHoneypotFilled((body as Record<string, unknown>).website)
        ) {
          return c.json(
            submitApplicationResponseSchema.parse({ id: crypto.randomUUID(), overwrote: false }),
            201
          );
        }
        await next();
      },
      limiter,
      validate("json", submitApplicationRequestSchema),
      verifyTurnstile,
      async (c) => {
        const result = await submitPublicApplication(
          formKey(c.req.param("key")),
          c.req.valid("json").answers
        );
        return c.json(submitApplicationResponseSchema.parse(result), result.overwrote ? 200 : 201);
      }
    );
}
