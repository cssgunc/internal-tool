import { eq } from "drizzle-orm";
import { ALLOWED_PLACEHOLDERS, escapeHtml, renderTemplate } from "@internal-tool/shared";
import type { EmailKind } from "@internal-tool/shared";
import type { db } from "../db";
import { emailTemplates } from "../db/schema";
import { sendEmail } from "./index";
import type { EmailMessage, SendResult } from "./types";

export type TemplateVars = Record<string, string>;

export type LoadedTemplate = { subject: string; body: string };

// The editable template for one kind (TDD 2.3 Recruiting Emails). Seeded by db:seed.
export async function loadTemplate(
  kind: EmailKind,
  database?: Pick<typeof db, "select">
): Promise<LoadedTemplate> {
  const conn = database ?? (await import("../db")).db;
  const [row] = await conn
    .select({ subject: emailTemplates.subject, body: emailTemplates.body })
    .from(emailTemplates)
    .where(eq(emailTemplates.kind, kind))
    .limit(1);
  if (!row) throw new Error(`Email template "${kind}" is missing. Run bun run db:seed.`);
  return row;
}

// Plain-text fill for the subject and text body. Unknown placeholders are left as is;
// templates are checked against ALLOWED_PLACEHOLDERS when exec save them.
function fillText(template: string, vars: TemplateVars): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? (vars[key] ?? "") : match
  );
}

// Fills a template's placeholders. renderTemplate escapes values for the HTML part, and
// the plain body keeps its line breaks.
export function buildMessage(
  kind: EmailKind,
  template: LoadedTemplate,
  to: string,
  vars: TemplateVars
): EmailMessage {
  const allowed = ALLOWED_PLACEHOLDERS[kind];
  const subject = fillText(template.subject, vars);
  const text = fillText(template.body, vars);
  const html = renderTemplate(escapeHtml(template.body), vars, allowed)
    .rendered.split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return { to, subject, text, html };
}

export async function sendTemplatedEmail(
  kind: EmailKind,
  to: string,
  vars: TemplateVars,
  options: { template?: LoadedTemplate; send?: typeof sendEmail } = {}
): Promise<SendResult> {
  const template = options.template ?? (await loadTemplate(kind));
  return (options.send ?? sendEmail)(buildMessage(kind, template, to, vars));
}
