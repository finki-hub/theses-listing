import { z } from 'zod';

export const diplomaSchema = z.object({
  dateOfSubmission: z.string(),
  description: z.string(),
  fileId: z.string().nullable(),
  member1: z.string(),
  member2: z.string(),
  mentor: z.string(),
  status: z.string(),
  student: z.string(),
  title: z.string(),
});

export const diplomasResponseSchema = z.array(diplomaSchema);

export const masterThesisSchema = z.object({
  dateOfPresentation: z.string(),
  description: z.string(),
  fileId: z.string().nullable(),
  member: z.string(),
  mentor: z.string(),
  president: z.string(),
  status: z.string(),
  student: z.string(),
  title: z.string(),
});

export const mastersResponseSchema = z.array(masterThesisSchema);

/* eslint-disable camelcase -- Directus field names. */
export const doctoralDissertationSchema = z.object({
  // The matched staff member, whose name is spelled as in the other catalogs.
  mentor: z.object({ name: z.string() }).nullable().optional(),
  mentor_name: z.string().nullable(),
  presented: z.string(),
  student_name: z.string(),
  title: z.string().nullable(),
  title_en: z.string().nullable(),
});
/* eslint-enable camelcase -- Re-enable after the Directus schema. */

export const doctoralResponseSchema = z.object({
  data: z.array(doctoralDissertationSchema),
});

export type Diploma = z.infer<typeof diplomaSchema>;

export type DoctoralDissertation = z.infer<typeof doctoralDissertationSchema>;

export type MentorSummary = {
  diplomas: Diploma[];
  mentor: string;
  totalDiplomas: number;
};
