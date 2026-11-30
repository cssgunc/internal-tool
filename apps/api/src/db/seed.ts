import { db } from "./index";
import { seedEmailTemplates } from "./seed-email-templates";
import { seedForms } from "./seed-forms";
import { seedPositions } from "./seed-positions";

try {
  await seedPositions(db);
  await seedEmailTemplates(db);
  const addedForms = await seedForms(db);
  console.log(
    addedForms === null
      ? "No current semester, so no recruiting forms were seeded. Make a semester current and rerun."
      : `Seeded ${addedForms} recruiting form(s) for the current semester.`
  );
} finally {
  await db.$client.end();
}
