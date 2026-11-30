import type { Metadata } from "next";
import { ApplicationForm } from "@/components/ApplicationForm";

export const metadata: Metadata = {
  title: "Exec Application | CSSG",
  description: "Apply for a position on the CS + Social Good executive team.",
};

export default function ExecApplyPage() {
  return <ApplicationForm formKey="exec" />;
}
