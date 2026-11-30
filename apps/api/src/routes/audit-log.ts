import { Hono } from "hono";
import { auditLogQuerySchema } from "@internal-tool/shared";
import type { AppEnv } from "../lib/session";
import { validate } from "../lib/validation";
import { requireAccess } from "../middleware/access";
import { listAuditLog } from "../services/audit";

// Read-only on purpose: the audit log has no routes that edit or delete entries.
// Superuser only (TDD 3.2 Superuser Admin).
export const auditLogRoutes = new Hono<AppEnv>().get(
  "/",
  requireAccess("superuser"),
  validate("query", auditLogQuerySchema),
  async (c) => {
    return c.json(await listAuditLog(c.req.valid("query")), 200);
  }
);
