/**
 * The evaluation set: the five demo samples plus seventeen extra documents,
 * each with the values a correct extraction returns.
 */
import { sampleDocuments } from "../samples/data";

import { generatedDocuments } from "./documents";
import type { TestDocument } from "./types";

const samples: TestDocument[] = sampleDocuments.map((sample) => ({
  id: sample.id,
  path: `public/samples/${sample.file}`,
  about: `Demo sample (${sample.layout.replace("-", " ")}, ${sample.locale})`,
  expected: sample.expected,
  expectedIssues: sample.expectedIssues,
}));

export const testSet: TestDocument[] = [...samples, ...generatedDocuments];
