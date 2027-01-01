import { z } from 'zod';

export const diplomaSchema = z.object({
  dateOfSubmission: z.string(),
  // The abstract; absent when it loads apart from the list.
  description: z.string().optional(),
  // Only doctoral dissertations have one, when it differs from the title.
  englishTitle: z.string().optional(),
  fileId: z.string().nullable(),
  // Only master's theses: the index number shown before the student's name,
  // where it was found by the name and may still change.
  matchedIndex: z.string().optional(),
  member1: z.string(),
  member2: z.string(),
  mentor: z.string(),
  // Only doctoral dissertations: their page in the UKIM repository.
  repositoryUrl: z.string().optional(),
  status: z.string(),
  student: z.string(),
  title: z.string(),
});

export const diplomasResponseSchema = z.array(diplomaSchema);

export const abstractsResponseSchema = z.array(
  z.object({
    dateOfSubmission: z.string(),
    description: z.string(),
    mentor: z.string(),
    student: z.string(),
    title: z.string(),
  }),
);

export const masterThesisSchema = z.object({
  dateOfPresentation: z.string(),
  description: z.string(),
  fileId: z.string().nullable(),
  // The student's index number, found by name where FINKI gives none.
  matchedIndex: z.string().optional(),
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
  abstract: z.string().nullable().optional(),
  // The full text in the UKIM repository.
  document: z.string().nullable().optional(),
  // The matched staff member, whose name is spelled as in the other catalogs.
  mentor: z.object({ name: z.string() }).nullable().optional(),
  mentor_name: z.string().nullable(),
  // YYYY-MM-DD, or YYYY when only the year is known.
  presented: z.string(),
  // The dissertation's page in the UKIM repository.
  repository: z.string().nullable().optional(),
  student_name: z.string(),
  title: z.string().nullable(),
  title_en: z.string().nullable(),
});
/* eslint-enable camelcase -- Re-enable after the Directus schema. */

export const doctoralResponseSchema = z.object({
  data: z.array(doctoralDissertationSchema),
});

export type Abstract = z.infer<typeof abstractsResponseSchema>[number];

export type Diploma = z.infer<typeof diplomaSchema>;

export type DoctoralDissertation = z.infer<typeof doctoralDissertationSchema>;

export type MentorSummary = {
  diplomas: Diploma[];
  mentor: string;
  totalDiplomas: number;
};
