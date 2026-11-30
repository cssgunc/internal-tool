import type { Metadata } from "next";
import { ApplicationForm } from "@/components/ApplicationForm";

export const metadata: Metadata = {
  title: "Apply | CSSG",
  description: "Apply to join a CS + Social Good project team or the education team.",
};

export default function ApplyPage() {
  return <ApplicationForm formKey="new_member" />;
}
