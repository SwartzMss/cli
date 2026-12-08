import { z } from "zod";

export const JenkinsBuildReferenceSchema = z.object({
  number: z.number(),
  url: z.string().optional(),
  result: z.string().nullable().optional(),
  timestamp: z.number().optional(),
  duration: z.number().optional(),
  building: z.boolean().optional(),
}).passthrough();

export const JenkinsJobSchema = z.object({
  name: z.string(),
  fullName: z.string().optional(),
  url: z.string().optional(),
  color: z.string().optional(),
  buildable: z.boolean().optional(),
  disabled: z.boolean().optional(),
  lastBuild: JenkinsBuildReferenceSchema.nullable().optional(),
  lastSuccessfulBuild: JenkinsBuildReferenceSchema.nullable().optional(),
  lastFailedBuild: JenkinsBuildReferenceSchema.nullable().optional(),
}).passthrough();

export const JenkinsJobBuildsSchema = z.object({
  name: z.string().optional(),
  fullName: z.string().optional(),
  url: z.string().optional(),
  builds: z.array(JenkinsBuildReferenceSchema).optional(),
}).passthrough();

export const JenkinsBuildSchema = z.object({
  number: z.number(),
  url: z.string().optional(),
  displayName: z.string().optional(),
  fullDisplayName: z.string().optional(),
  result: z.string().nullable().optional(),
  building: z.boolean().optional(),
  timestamp: z.number().optional(),
  duration: z.number().optional(),
  estimatedDuration: z.number().optional(),
  description: z.string().nullable().optional(),
  queueId: z.number().optional(),
  artifacts: z.array(z.object({
    fileName: z.string(),
    relativePath: z.string(),
  }).passthrough()).optional(),
}).passthrough();

export type JenkinsBuildReference = z.infer<typeof JenkinsBuildReferenceSchema>;
export type JenkinsJob = z.infer<typeof JenkinsJobSchema>;
export type JenkinsBuild = z.infer<typeof JenkinsBuildSchema>;
